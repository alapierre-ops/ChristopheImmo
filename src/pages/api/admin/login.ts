import type { APIRoute } from 'astro';
import {
	isAdminAuthenticated,
	requireAdmin,
	setSessionCookie,
	verifyPassword,
} from '../../../utils/admin-auth';

export const prerender = false;

export const POST: APIRoute = async (context) => {
	if (!import.meta.env.ADMIN_PASSWORD) {
		return new Response(
			JSON.stringify({ error: 'ADMIN_PASSWORD non configuré sur le serveur.' }),
			{ status: 503, headers: { 'Content-Type': 'application/json' } }
		);
	}

	let body: { password?: string };
	try {
		body = await context.request.json();
	} catch {
		return new Response(JSON.stringify({ error: 'Corps JSON invalide.' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	if (!body.password || !verifyPassword(body.password)) {
		return new Response(JSON.stringify({ error: 'Mot de passe incorrect.' }), {
			status: 401,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	setSessionCookie(context, import.meta.env.ADMIN_PASSWORD);
	return new Response(JSON.stringify({ ok: true }), {
		status: 200,
		headers: { 'Content-Type': 'application/json' },
	});
};

export const GET: APIRoute = async (context) => {
	return new Response(
		JSON.stringify({ authenticated: isAdminAuthenticated(context) }),
		{ status: 200, headers: { 'Content-Type': 'application/json' } }
	);
};
