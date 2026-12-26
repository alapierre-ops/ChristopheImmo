import type { APIRoute } from 'astro';
import type { PropertyJson } from '../../../utils/properties';
import { requireAdmin } from '../../../utils/admin-auth';
import { readPropertiesFile, savePropertiesFile } from '../../../utils/properties-store';

export const prerender = false;

export const GET: APIRoute = async (context) => {
	const authError = requireAdmin(context);
	if (authError) return authError;

	try {
		const properties = await readPropertiesFile();
		return new Response(JSON.stringify({ properties }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Erreur de lecture.';
		return new Response(JSON.stringify({ error: message }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' },
		});
	}
};

export const PUT: APIRoute = async (context) => {
	const authError = requireAdmin(context);
	if (authError) return authError;

	let body: { properties?: PropertyJson[] };
	try {
		body = await context.request.json();
	} catch {
		return new Response(JSON.stringify({ error: 'Corps JSON invalide.' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	if (!body.properties) {
		return new Response(JSON.stringify({ error: 'Champ "properties" requis.' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	try {
		const result = await savePropertiesFile(body.properties);
		return new Response(JSON.stringify({ ok: true, ...result }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Erreur de sauvegarde.';
		return new Response(JSON.stringify({ error: message }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}
};
