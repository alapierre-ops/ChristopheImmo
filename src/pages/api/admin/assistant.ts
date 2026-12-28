import type { APIRoute } from 'astro';
import { askAssistant, isAssistantEnabled, type ChatMessage } from '../../../utils/admin/assistant';
import { requireAdmin } from '../../../utils/admin/auth';
import { AdminError, errorResponse, json, readJson } from '../../../utils/admin/http';
import type { PropertyJson } from '../../../utils/properties';

export const prerender = false;

const MAX_REQUEST_LENGTH = 4000;
/** Les annonces font environ 25 Ko : largement assez, sans laisser passer une demande hors de prix. */
const MAX_PROPERTIES_LENGTH = 200_000;
const MAX_HISTORY = 12;

const isChatMessage = (value: any): value is ChatMessage =>
	(value?.role === 'user' || value?.role === 'assistant') &&
	typeof value.content === 'string' &&
	value.content.trim() !== '' &&
	value.content.length <= MAX_REQUEST_LENGTH * 2;

const isDraft = (value: any): value is PropertyJson =>
	typeof value?.id === 'string' && Array.isArray(value.features);

export const GET: APIRoute = (context) =>
	requireAdmin(context) ?? json({ enabled: isAssistantEnabled() });

export const POST: APIRoute = async (context) => {
	const denied = requireAdmin(context);
	if (denied) return denied;
	try {
		const { request, history, properties, selectedId } = await readJson(context.request);
		if (typeof request !== 'string' || !request.trim()) throw new AdminError('Écrivez votre demande.');
		if (request.length > MAX_REQUEST_LENGTH) throw new AdminError('Votre demande est trop longue.');
		if (
			!Array.isArray(history) ||
			!history.every(isChatMessage) ||
			!Array.isArray(properties) ||
			!properties.every(isDraft) ||
			JSON.stringify(properties).length > MAX_PROPERTIES_LENGTH
		) {
			throw new AdminError('Requête invalide.');
		}
		// La conversation envoyée doit commencer par un message de l'utilisateur.
		const recent = history.slice(-MAX_HISTORY);
		const start = recent.findIndex(({ role }) => role === 'user');
		return json(
			await askAssistant(
				request.trim(),
				start < 0 ? [] : recent.slice(start),
				properties,
				typeof selectedId === 'string' ? selectedId : null
			)
		);
	} catch (error) {
		return errorResponse(error);
	}
};
