import type { PropertyJson } from './properties';

/**
 * Champs modifiables d'une annonce, lus et écrits sous forme de texte :
 * le formulaire, l'assistant et l'avant/après utilisent les mêmes règles.
 */
export const FIELD_LABELS = {
	title: 'Titre',
	address: 'Adresse affichée',
	price: 'Loyer total',
	surface: 'Surface',
	rooms: 'Pièces',
	priceNote: 'Précision sur le loyer',
	shortDescription: 'Description courte',
	longDescription: 'Description complète',
	features: 'Équipements',
	floor: 'Étage',
	parking: 'Parking',
	leaseType: 'Type de bail',
	leasePeriod: 'Période de bail',
	'additionalCharges.edf': 'Électricité',
	'additionalCharges.gdf': 'Gaz',
	'additionalCharges.internet': 'Internet',
	'additionalCharges.deposit': 'Caution',
	isColocation: 'Proposé en colocation',
	colocationPrice: 'Loyer par personne',
	colocationDetails: 'Détails de la colocation',
	available: 'Disponible à la location',
} as const;

export type FieldName = keyof typeof FIELD_LABELS;
export const FIELD_NAMES = Object.keys(FIELD_LABELS) as FieldName[];

export const isFieldName = (name: unknown): name is FieldName =>
	typeof name === 'string' && Object.hasOwn(FIELD_LABELS, name);

const NUMBER_FIELDS: FieldName[] = ['price', 'surface', 'rooms'];
const YES = 'oui';
const NO = 'non';

/** Donne une valeur à un champ, ou retire le champ s'il est vide. */
export function assign(target: Record<string, unknown>, key: string, value: unknown) {
	if (value === undefined || value === '') delete target[key];
	else target[key] = value;
}

export function getFieldText(property: PropertyJson, name: FieldName): string {
	if (name === 'available') return property.available !== false ? YES : NO;
	if (name === 'isColocation') return property.isColocation ? YES : NO;
	if (name === 'features') return property.features.join('\n');
	if (name === 'longDescription') {
		const text = property.longDescription ?? '';
		return Array.isArray(text) ? text.join('\n\n') : text;
	}
	const [key, charge] = name.split('.');
	const value = (property as Record<string, any>)[key];
	return String((charge ? value?.[charge] : value) ?? '');
}

/** Ne touche que le champ donné : le reste de l'annonce garde exactement sa forme d'origine. */
export function setFieldText(property: PropertyJson, name: FieldName, value: string) {
	const target = property as unknown as Record<string, any>;
	const text = value.trim();
	const [key, charge] = name.split('.');

	if (name === 'available') assign(target, name, text === NO ? false : undefined);
	else if (name === 'isColocation') assign(target, name, text === YES || undefined);
	else if (name === 'features') {
		property.features = text.split('\n').map((line) => line.trim()).filter(Boolean);
	} else if (name === 'longDescription') {
		property.longDescription = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
	} else if (charge) {
		const charges = { ...target[key] };
		assign(charges, charge, text);
		assign(target, key, Object.keys(charges).length ? charges : undefined);
	} else if (NUMBER_FIELDS.includes(name)) target[name] = Number(text.replace(',', '.'));
	else if (name === 'title' || name === 'address') target[name] = text;
	else assign(target, name, text);
}
