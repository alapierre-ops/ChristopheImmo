import type { PropertyJson } from './properties';
import {
	FIELD_LABELS,
	FIELD_NAMES,
	getFieldText,
	isFieldName,
	setFieldText,
	type FieldName,
} from './property-fields';
import { findPropertyProblem } from './property-validation';

/** Modifications proposées par l'assistant. Rien n'est appliqué sans passer par `applyEdits`. */
export type PropertyEdits = {
	/** Remplacements exacts, dans plusieurs biens et champs à la fois. Appliqués en premier. */
	replacements: { ids: string[]; fields: FieldName[]; find: string; replace: string }[];
	/** Champs réécrits en entier. */
	values: { id: string; field: FieldName; value: string }[];
};

export type FieldChange = {
	id: string;
	title: string;
	field: FieldName;
	label: string;
	before: string;
	after: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null;
const isStringList = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every((item) => typeof item === 'string');

export function isPropertyEdits(value: unknown): value is PropertyEdits {
	if (!isRecord(value)) return false;
	const { replacements, values } = value;
	return (
		Array.isArray(replacements) &&
		replacements.every(
			(r) =>
				isRecord(r) &&
				isStringList(r.ids) &&
				Array.isArray(r.fields) &&
				r.fields.every(isFieldName) &&
				typeof r.find === 'string' &&
				r.find !== '' &&
				typeof r.replace === 'string'
		) &&
		Array.isArray(values) &&
		values.every(
			(v) =>
				isRecord(v) && typeof v.id === 'string' && isFieldName(v.field) && typeof v.value === 'string'
		)
	);
}

export function diffProperties(before: PropertyJson[], after: PropertyJson[]): FieldChange[] {
	const previous = new Map(before.map((p) => [p.id, p]));
	return after.flatMap((property) => {
		const old = previous.get(property.id);
		if (!old) return [];
		return FIELD_NAMES.flatMap((field) => {
			const change = { before: getFieldText(old, field), after: getFieldText(property, field) };
			if (change.before === change.after) return [];
			return { id: property.id, title: old.title, field, label: FIELD_LABELS[field], ...change };
		});
	});
}

/**
 * Applique les modifications à une copie. `missed` : ce qui n'a rien changé (texte introuvable, bien inconnu).
 * `problem` : une annonce valide ne le serait plus, donc rien ne doit être gardé. Une annonce encore incomplète
 * peut être modifiée : c'est l'enregistrement qui demandera de la compléter.
 */
export function applyEdits(properties: PropertyJson[], edits: PropertyEdits) {
	const result: PropertyJson[] = JSON.parse(JSON.stringify(properties));
	const byId = new Map(result.map((p) => [p.id, p]));
	const missed: string[] = [];

	for (const { ids, fields, find, replace } of edits.replacements) {
		let found = false;
		for (const id of ids) {
			const property = byId.get(id);
			if (!property) continue;
			for (const field of fields) {
				const text = getFieldText(property, field);
				if (!text.includes(find)) continue;
				found = true;
				setFieldText(property, field, text.replaceAll(find, () => replace));
			}
		}
		if (!found) missed.push(`Texte introuvable : « ${find} ».`);
	}
	for (const { id, field, value } of edits.values) {
		const property = byId.get(id);
		if (property) setFieldText(property, field, value);
		else missed.push(`Bien introuvable : n° ${id}.`);
	}

	const changes = diffProperties(properties, result);
	const changed = new Set(changes.map(({ id }) => id));
	const targeted = new Set(edits.replacements.flatMap(({ ids }) => ids));
	const unchanged = properties.filter(({ id }) => targeted.has(id) && !changed.has(id));
	if (changed.size && unchanged.length) {
		missed.push(`Rien n'a changé dans : ${unchanged.map(({ title }) => title).join(', ')}.`);
	}
	const problem = findPropertyProblem(
		properties
			.filter((property) => changed.has(property.id) && !findPropertyProblem([property]))
			.map(({ id }) => byId.get(id)!)
	);
	return { properties: result, changes, missed, problem: problem?.message ?? null };
}

/** Annule des modifications, sauf dans les champs retouchés depuis. Renvoie le nombre de champs rétablis. */
export function revertChanges(properties: PropertyJson[], changes: FieldChange[]): number {
	let reverted = 0;
	for (const { id, field, before, after } of changes) {
		const property = properties.find((p) => p.id === id);
		if (!property || getFieldText(property, field) !== after) continue;
		setFieldText(property, field, before);
		reverted++;
	}
	return reverted;
}
