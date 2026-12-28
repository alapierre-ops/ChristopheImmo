import type { PropertyJson } from './properties';
import { FIELD_LABELS, getFieldText, type FieldName } from './property-fields';

/**
 * Contradictions à l'intérieur d'une annonce : les dates, loyers et cautions sont écrits à la fois
 * dans les champs et dans les textes. Ce sont des avertissements, jamais des blocages.
 */
export function findInconsistencies(property: PropertyJson): string[] {
	return [
		...checkLeaseDates(property),
		...checkRentPerPerson(property),
		...checkRentInText(property),
		...checkDeposit(property),
		...checkElectricity(property),
	];
}

const TEXTS: FieldName[] = ['shortDescription', 'longDescription'];

/** Sans accents : « 1er aout » s'écrit aussi. */
const MONTHS = [
	'janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin',
	'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre',
];
const MONTH_PATTERN = MONTHS.join('|').replace('fe', 'f[eé]').replace('aout', 'ao[uû]t').replace('de', 'd[eé]');
const withoutAccents = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '');

/** Ni un numéro de téléphone (06.12.34.56.78) ni un morceau de nombre plus long. */
const DATE = new RegExp(
	String.raw`(?<![\d/.])(\d{1,2})[/.](\d{1,2})[/.](\d{4}|\d{2})(?!\d|[/.]\d)|(?<!\d)(\d{1,2})(?:er)?\s+(${MONTH_PATTERN})\s+(\d{4})`,
	'gi'
);
/** Ce qui relie le début et la fin d'une période : « du … au … », « … jusqu'au … », « … - … ». */
const PERIOD_LINK = /^\s*(?:(?:jusqu['’])?au|[-–])\s*$/i;
/** De quoi parle une date : du bail, ou d'autre chose. Le mot le plus proche avant la date l'emporte. */
const LEASE_WORDS = /\b(?:bail|disponible|libre|libér|louer|location)/gi;
const OTHER_WORDS = /\b(?:visit|festival|travaux|diagnostic|DPE\b|fermé|fermeture|vacances|congés)/gi;

/** « 415 », « 1 100 », « 1.100 » ou « 382,50 ». */
const NUMBER = String.raw`(?<!\d)(\d{1,3}(?:[ .\u00a0\u202f]\d{3}(?!\d))+|\d+)(?:[.,](\d{1,2})(?!\d))?`;
const AMOUNT = String.raw`${NUMBER}\s*€`;

type FoundDate = { value: number; written: string; start: number; end: number };

function findDates(text: string): FoundDate[] {
	return [...text.matchAll(DATE)].flatMap((match) => {
		const [written, day, month, year, dayInWords, monthName, fullYear] = match;
		const d = Number(day ?? dayInWords);
		const m = month ? Number(month) : MONTHS.indexOf(withoutAccents(monthName.toLowerCase())) + 1;
		const y = Number(year ?? fullYear);
		if (d < 1 || d > 31 || m < 1 || m > 12) return [];
		const value = (y < 100 ? 2000 + y : y) * 10000 + m * 100 + d;
		return [{ value, written, start: match.index, end: match.index + written.length }];
	});
}

/** `null` si la phrase, avant cette position, ne parle ni du bail ni d'autre chose. */
function isAboutLease(text: string, position: number): boolean | null {
	const sentence = text.slice(0, position).split(/[.\n]/).at(-1)!.slice(-80);
	const lastIndex = (words: RegExp) => [...sentence.matchAll(words)].at(-1)?.index ?? -1;
	const lease = lastIndex(LEASE_WORDS);
	const other = lastIndex(OTHER_WORDS);
	return lease === other ? null : lease > other;
}

/** Dates du texte qui ne vont pas avec le bail : une période différente, ou une date en dehors. */
function findWrongDates(text: string, leaseStart: number, leaseEnd: number): string[] {
	const dates = findDates(text);
	const wrong: string[] = [];
	for (let i = 0; i < dates.length; i++) {
		const date = dates[i];
		const next = dates[i + 1];
		const aboutLease = isAboutLease(text, date.start);
		if (next && PERIOD_LINK.test(text.slice(date.end, next.start))) {
			// Une période sans autre précision est celle du bail ; une date seule peut être n'importe quoi.
			i++;
			if (aboutLease === false) continue;
			if (date.value !== leaseStart) wrong.push(date.written);
			if (next.value !== leaseEnd) wrong.push(next.written);
		} else if (aboutLease && (date.value < leaseStart || date.value > leaseEnd)) {
			wrong.push(date.written);
		}
	}
	return [...new Set(wrong)];
}

const toAmount = (whole: string, decimals = '') =>
	Number(`${whole.replace(/\D/g, '')}.${decimals || 0}`);

function findAmounts(text: string, before = '', after = ''): number[] {
	const matches = text.matchAll(new RegExp(before + AMOUNT + after, 'gi'));
	return [...matches].map(([, whole, decimals]) => toAmount(whole, decimals));
}

/** Nombres d'un champ court comme « 425-445 » ou « 425/445 € ». */
const findNumbers = (text: string) =>
	[...text.matchAll(new RegExp(NUMBER, 'g'))].map(
		([, whole, decimals]) => toAmount(whole, decimals)
	);

const unique = (values: number[]) => [...new Set(values)];
const list = (values: string[]) =>
	values.length < 2 ? values.join('') : `${values.slice(0, -1).join(', ')} et ${values.at(-1)}`;
const euros = (values: number[]) => list(unique(values).map((value) => `${value} €`));
const label = (name: FieldName) => `« ${FIELD_LABELS[name]} »`;

function checkLeaseDates(property: PropertyJson): string[] {
	const period = getFieldText(property, 'leasePeriod');
	const dates = findDates(period).map(({ value }) => value);
	if (dates.length < 2) return [];
	const start = Math.min(...dates);
	const end = Math.max(...dates);
	return TEXTS.flatMap((name) => {
		const wrong = findWrongDates(getFieldText(property, name), start, end);
		if (!wrong.length) return [];
		const found = list(wrong.map((written) => `le ${written}`));
		return `${label(name)} mentionne ${found}, mais la période de bail est « ${period} ».`;
	});
}

function checkRentPerPerson(property: PropertyJson): string[] {
	const text = getFieldText(property, 'colocationPrice');
	const prices = findNumbers(text).filter((price) => price > 0);
	const total = Number(property.price);
	if (!property.isColocation || !prices.length || !(total > 0)) return [];
	const min = Math.min(...prices);
	const max = Math.max(...prices);
	// Au moins deux colocataires, chacun payant entre le plus petit et le plus grand loyer annoncé.
	const people = Math.max(2, Math.ceil(total / max));
	if (total >= people * min && total <= people * max) return [];
	return [
		`Le loyer par personne (${text} €) ne correspond pas au loyer total (${total} €) : pour 2 personnes, ce serait ${total / 2} € chacune.`,
	];
}

function checkRentInText(property: PropertyJson): string[] {
	const known = [
		Number(property.price),
		...(property.isColocation ? findNumbers(getFieldText(property, 'colocationPrice')) : []),
	];
	// Trop loin des loyers connus, le montant parle d'autre chose (charges, total sur l'année).
	const rents = known.filter((amount) => amount > 0);
	const minimum = Math.min(...rents) / 2;
	const maximum = Math.max(...rents) * 2;
	return TEXTS.flatMap((name) => {
		const text = getFieldText(property, name);
		const wrong = [
			...findAmounts(text, String.raw`(?<!\bcaution\b[^.\n]{0,80})\bsoit\s+`, String.raw`(?!\s+(?:tout|avec))`),
			...findAmounts(text, '', String.raw`(?:\s+CC)?(?:\s+par\s+|\s*/\s*)(?:colocataire|personne)`),
		].filter((amount) => amount >= minimum && amount <= maximum && !known.includes(amount));
		return wrong.length
			? `${label(name)} annonce un loyer de ${euros(wrong)}, mais les champs de loyer indiquent ${euros(known)}.`
			: [];
	});
}

function checkDeposit(property: PropertyJson): string[] {
	const field = getFieldText(property, 'additionalCharges.deposit');
	// « 425/445 € » donne deux montants, « 1 mois de loyer » aucun.
	const known = /^[\d\s.,/€-]+$/.test(field) ? findNumbers(field) : findAmounts(field);
	if (!known.length) return [];
	const wrong = findAmounts(
		getFieldText(property, 'longDescription'),
		String.raw`\bcaution\b[^€\n.]{0,30}?`
	).filter((amount) => !known.includes(amount));
	return wrong.length
		? [`${label('longDescription')} annonce une caution de ${euros(wrong)}, mais le champ « Caution » indique ${field}.`]
		: [];
}

function checkElectricity(property: PropertyJson): string[] {
	const field = getFieldText(property, 'additionalCharges.edf');
	const known = [...findAmounts(field), ...findAmounts(getFieldText(property, 'additionalCharges.gdf'))];
	if (!known.length) return [];
	// Le premier montant après le mot, dans la même phrase et sans passer à un autre sujet.
	const wrong = findAmounts(
		getFieldText(property, 'longDescription'),
		String.raw`(?:\bEDF\b|électricité)(?:(?!\b(?:caution|loyer|charges|eau|wifi|internet|teom|taxes?|parking|ménage)\b)[^€\n.]){0,80}?`
	).filter((amount) => !known.includes(amount));
	return wrong.length
		? [`${label('longDescription')} parle de ${euros(wrong)} pour l'électricité, mais le champ « Électricité » indique « ${field} ».`]
		: [];
}
