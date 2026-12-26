import type { APIRoute } from 'astro';
import { requireAdmin } from '../../../utils/admin-auth';
import {
	deletePropertyImage,
	listPropertyImages,
	reorderPropertyImages,
	uploadPropertyImages,
} from '../../../utils/images-store';

export const prerender = false;

export const GET: APIRoute = async (context) => {
	const authError = requireAdmin(context);
	if (authError) return authError;

	const propertyId = context.url.searchParams.get('propertyId');
	if (!propertyId) {
		return new Response(JSON.stringify({ error: 'Paramètre propertyId requis.' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	try {
		const payload = await listPropertyImages(propertyId);
		return new Response(JSON.stringify(payload), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Erreur de lecture.';
		return new Response(JSON.stringify({ error: message }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}
};

export const POST: APIRoute = async (context) => {
	const authError = requireAdmin(context);
	if (authError) return authError;

	const form = await context.request.formData();
	const propertyId = form.get('propertyId');
	if (typeof propertyId !== 'string' || !propertyId.trim()) {
		return new Response(JSON.stringify({ error: 'Champ propertyId requis.' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	const uploads: { name: string; data: Buffer }[] = [];
	for (const value of form.values()) {
		if (value instanceof File && value.size > 0) {
			const data = Buffer.from(await value.arrayBuffer());
			uploads.push({ name: value.name, data });
		}
	}

	try {
		const result = await uploadPropertyImages(propertyId, uploads);
		const images = await listPropertyImages(propertyId);
		return new Response(
			JSON.stringify({
				ok: true,
				uploaded: result.uploaded,
				imageOrder: result.property.imageOrder,
				...images,
			}),
			{ status: 200, headers: { 'Content-Type': 'application/json' } }
		);
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Erreur upload.';
		return new Response(JSON.stringify({ error: message }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}
};

export const PUT: APIRoute = async (context) => {
	const authError = requireAdmin(context);
	if (authError) return authError;

	let body: { propertyId?: string; order?: string[] };
	try {
		body = await context.request.json();
	} catch {
		return new Response(JSON.stringify({ error: 'Corps JSON invalide.' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	if (!body.propertyId || !Array.isArray(body.order)) {
		return new Response(JSON.stringify({ error: 'propertyId et order requis.' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	try {
		const property = await reorderPropertyImages(body.propertyId, body.order);
		const images = await listPropertyImages(body.propertyId);
		return new Response(
			JSON.stringify({ ok: true, imageOrder: property.imageOrder, ...images }),
			{ status: 200, headers: { 'Content-Type': 'application/json' } }
		);
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Erreur de réordonnancement.';
		return new Response(JSON.stringify({ error: message }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}
};

export const DELETE: APIRoute = async (context) => {
	const authError = requireAdmin(context);
	if (authError) return authError;

	let body: { propertyId?: string; filename?: string };
	try {
		body = await context.request.json();
	} catch {
		return new Response(JSON.stringify({ error: 'Corps JSON invalide.' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	if (!body.propertyId || !body.filename) {
		return new Response(JSON.stringify({ error: 'propertyId et filename requis.' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	try {
		const property = await deletePropertyImage(body.propertyId, body.filename);
		const images = await listPropertyImages(body.propertyId);
		return new Response(
			JSON.stringify({ ok: true, imageOrder: property.imageOrder, ...images }),
			{ status: 200, headers: { 'Content-Type': 'application/json' } }
		);
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Erreur de suppression.';
		return new Response(JSON.stringify({ error: message }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}
};
