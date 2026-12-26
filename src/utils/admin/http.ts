/** Erreur dont le message est destiné à la personne qui utilise l'admin. */
export class AdminError extends Error {
	constructor(
		message: string,
		readonly status = 400
	) {
		super(message);
	}
}

export function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
	});
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') throw new AdminError('Requête invalide.');
	return body;
}

export function errorResponse(error: unknown): Response {
	if (error instanceof AdminError) return json({ error: error.message }, error.status);
	console.error('[admin]', error);
	return json({ error: 'Erreur du serveur. Réessayez dans un instant.' }, 500);
}
