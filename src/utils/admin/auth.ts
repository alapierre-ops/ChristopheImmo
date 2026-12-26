import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { APIContext } from 'astro';
import { getSecret } from 'astro:env/server';
import { json } from './http';

const SESSION_COOKIE = 'admin_session';
const SESSION_MAX_AGE_SEC = 24 * 60 * 60;
/** Le dépôt et l'adresse /admin sont publics : seul le mot de passe protège le site. */
const MIN_PASSWORD_LENGTH = 12;

/** Lu à l'exécution, jamais via `import.meta.env` : la valeur serait copiée dans le code compilé. */
function getPassword(): string | undefined {
	const password = getSecret('ADMIN_PASSWORD');
	if (!password) return undefined;
	if (import.meta.env.PROD && password.length < MIN_PASSWORD_LENGTH) return undefined;
	return password;
}

function notConfigured(): Response {
	return json(
		{
			error: `Espace admin non configuré : ADMIN_PASSWORD manquant ou trop court (${MIN_PASSWORD_LENGTH} caractères minimum).`,
		},
		503
	);
}

function safeEqual(a: string, b: string): boolean {
	const hash = (value: string) => createHash('sha256').update(value).digest();
	return timingSafeEqual(hash(a), hash(b));
}

function sign(expires: string, password: string): string {
	return createHmac('sha256', password).update(`admin:${expires}`).digest('hex');
}

function isValidToken(token: string, password: string): boolean {
	const [expires, signature] = token.split('.');
	if (!expires || !signature || !(Number(expires) > Date.now())) return false;
	return safeEqual(signature, sign(expires, password));
}

export function isAuthenticated(context: APIContext): boolean {
	const password = getPassword();
	const token = context.cookies.get(SESSION_COOKIE)?.value;
	return Boolean(password && token && isValidToken(token, password));
}

/** Réponse d'erreur à renvoyer telle quelle, ou `null` si la personne est connectée. */
export function requireAdmin(context: APIContext): Response | null {
	if (!getPassword()) return notConfigured();
	if (!isAuthenticated(context)) return json({ error: 'Session expirée, reconnectez-vous.' }, 401);
	return null;
}

export async function login(context: APIContext, attempt: unknown): Promise<Response> {
	const password = getPassword();
	if (!password) return notConfigured();

	if (typeof attempt !== 'string' || !safeEqual(attempt, password)) {
		// Ralentit les essais en série.
		await new Promise((resolve) => setTimeout(resolve, 1000));
		return json({ error: 'Mot de passe incorrect.' }, 401);
	}

	const expires = String(Date.now() + SESSION_MAX_AGE_SEC * 1000);
	context.cookies.set(SESSION_COOKIE, `${expires}.${sign(expires, password)}`, {
		httpOnly: true,
		secure: import.meta.env.PROD,
		sameSite: 'strict',
		path: '/',
		maxAge: SESSION_MAX_AGE_SEC,
	});
	return json({ ok: true });
}

export function logout(context: APIContext): Response {
	context.cookies.delete(SESSION_COOKIE, { path: '/' });
	return json({ ok: true });
}
