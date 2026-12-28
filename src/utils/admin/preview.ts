import type { APIContext } from 'astro';
import type { Property, PropertyJson } from '../properties';
import { toDisplayProperty } from '../property-display';
import { findPropertyProblem } from '../property-validation';
import { requireAdmin } from './auth';
import { AdminError, errorResponse, readJson } from './http';

const isImage = (src: unknown): src is string =>
	typeof src === 'string' && /^(\/images\/|blob:)/.test(src);

/** Annonce non enregistrée envoyée par l'admin pour un aperçu, ou la réponse à renvoyer telle quelle. */
export async function readPreview(
	context: Pick<APIContext, 'request' | 'cookies' | 'redirect'>
): Promise<Property | Response> {
	if (context.request.method !== 'POST') return context.redirect('/admin');
	const denied = requireAdmin(context as APIContext);
	if (denied) return denied;
	try {
		const { property, images } = await readJson(context.request);
		const problem = findPropertyProblem([property as PropertyJson]);
		if (problem) throw new AdminError(`Aperçu impossible. ${problem.message}`);
		if (!Array.isArray(images) || !images.every(isImage)) throw new AdminError('Requête invalide.');
		return toDisplayProperty(property as PropertyJson, images);
	} catch (error) {
		return errorResponse(error);
	}
}
