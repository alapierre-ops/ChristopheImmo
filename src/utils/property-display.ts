import type { Property, PropertyJson } from './properties';

/**
 * À part de `properties.ts`, qui lit `public/images` sur le disque : l'aperçu tourne dans la fonction Netlify,
 * et cet import y ferait copier toutes les photos, au-delà de la taille autorisée.
 */

function normalizeLongDescription(desc: string | string[] | undefined): string | undefined {
	if (!Array.isArray(desc)) return desc;
	return desc
		.map((p) => p.trim())
		.filter(Boolean)
		.join('\n\n');
}

/** Annonce prête à afficher, avec ses photos déjà connues. */
export function toDisplayProperty(property: PropertyJson, images: string[]): Property {
	return { ...property, longDescription: normalizeLongDescription(property.longDescription), images };
}
