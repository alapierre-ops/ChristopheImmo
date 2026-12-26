import { isValidFolder, isValidImageFilename } from './property-images';
import type { PropertyJson } from './properties';

export type PropertyProblem = { id?: string; message: string };

const TEXT_FIELDS = [
	'description',
	'shortDescription',
	'priceNote',
	'leaseType',
	'leasePeriod',
	'floor',
	'parking',
	'colocationDetails',
] as const;

const isPositive = (value: unknown) =>
	typeof value === 'number' && Number.isFinite(value) && value > 0;
const isOptionalText = (value: unknown) => value === undefined || typeof value === 'string';
const isTextList = (value: unknown) =>
	Array.isArray(value) && value.every((item) => typeof item === 'string');

/** Premier problème trouvé, ou `null`. Une annonce mal formée casserait la construction du site. */
export function findPropertyProblem(properties: PropertyJson[]): PropertyProblem | null {
	if (!Array.isArray(properties)) return { message: 'Liste des biens invalide.' };
	const ids = new Set<string>();

	for (const p of properties) {
		if (!p || typeof p !== 'object') return { message: 'Liste des biens invalide.' };
		if (typeof p.id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(p.id)) {
			return { message: 'Un bien a une référence invalide.' };
		}
		const name = typeof p.title === 'string' && p.title.trim() ? `« ${p.title} »` : `Bien n° ${p.id}`;
		const problem = (message: string) => ({ id: p.id, message: `${name} : ${message}` });

		if (ids.has(p.id)) return problem('référence déjà utilisée.');
		ids.add(p.id);

		if (typeof p.title !== 'string' || !p.title.trim()) return problem('le titre est obligatoire.');
		if (typeof p.address !== 'string' || !p.address.trim()) {
			return problem("l'adresse est obligatoire.");
		}
		if (!isPositive(p.price)) return problem('le loyer doit être supérieur à 0.');
		if (!isPositive(p.surface)) return problem('la surface doit être supérieure à 0.');
		if (!isPositive(p.rooms)) return problem('le nombre de pièces doit être supérieur à 0.');

		for (const field of TEXT_FIELDS) {
			if (!isOptionalText(p[field])) return problem(`champ « ${field} » invalide.`);
		}
		if (!isOptionalText(p.colocationPrice) && typeof p.colocationPrice !== 'number') {
			return problem('prix de colocation invalide.');
		}
		if (!isTextList(p.features)) return problem('équipements invalides.');
		if (!isOptionalText(p.longDescription) && !isTextList(p.longDescription)) {
			return problem('description invalide.');
		}
		if (p.additionalCharges !== undefined) {
			const charges = p.additionalCharges;
			if (!charges || typeof charges !== 'object' || !Object.values(charges).every(isOptionalText)) {
				return problem('charges invalides.');
			}
		}
		if (p.images !== undefined && !isTextList(p.images)) return problem('photos invalides.');
		if (p.imagesFolder !== undefined && !isValidFolder(p.imagesFolder)) {
			return problem('dossier de photos invalide.');
		}
		if (
			p.imageOrder !== undefined &&
			!(Array.isArray(p.imageOrder) && p.imageOrder.every(isValidImageFilename))
		) {
			return problem('ordre des photos invalide.');
		}
		if (p.coordinates !== undefined) {
			const { lat, lng, radiusMeters } = p.coordinates ?? {};
			const inRange = (value: unknown, max: number) =>
				typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= max;
			if (!inRange(lat, 90) || !inRange(lng, 180)) return problem('position sur la carte invalide.');
			if (radiusMeters !== undefined && !isPositive(radiusMeters)) {
				return problem('le rayon de la zone doit être supérieur à 0.');
			}
		}
	}
	return null;
}
