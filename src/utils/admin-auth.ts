import { createHmac, timingSafeEqual } from 'node:crypto';
import type { APIContext } from 'astro';

const SESSION_COOKIE = 'admin_session';
const SESSION_MAX_AGE_SEC = 24 * 60 * 60;

function getAdminSecret(): string | undefined {
	return import.meta.env.ADMIN_PASSWORD;
}

function signPayload(payload: string, secret: string): string {
	return createHmac('sha256', secret).update(payload).digest('hex');
}

export function createSessionToken(secret: string): string {
	const expires = Date.now() + SESSION_MAX_AGE_SEC * 1000;
	const payload = `admin:${expires}`;
	const signature = signPayload(payload, secret);
	return Buffer.from(`${payload}:${signature}`).toString('base64url');
}

export function verifySessionToken(token: string, secret: string): boolean {
	try {
		const decoded = Buffer.from(token, 'base64url').toString('utf8');
		const lastColon = decoded.lastIndexOf(':');
		if (lastColon === -1) return false;

		const payload = decoded.slice(0, lastColon);
		const signature = decoded.slice(lastColon + 1);
		const [prefix, expiresStr] = payload.split(':');
		if (prefix !== 'admin' || !expiresStr) return false;

		const expires = Number(expiresStr);
		if (!Number.isFinite(expires) || Date.now() > expires) return false;

		const expected = signPayload(payload, secret);
		const sigBuf = Buffer.from(signature);
		const expectedBuf = Buffer.from(expected);
		if (sigBuf.length !== expectedBuf.length) return false;
		return timingSafeEqual(sigBuf, expectedBuf);
	} catch {
		return false;
	}
}

export function getSessionCookie(context: APIContext): string | undefined {
	return context.cookies.get(SESSION_COOKIE)?.value;
}

export function isAdminAuthenticated(context: APIContext): boolean {
	const secret = getAdminSecret();
	if (!secret) return false;
	const token = getSessionCookie(context);
	if (!token) return false;
	return verifySessionToken(token, secret);
}

export function setSessionCookie(context: APIContext, secret: string): void {
	const token = createSessionToken(secret);
	context.cookies.set(SESSION_COOKIE, token, {
		httpOnly: true,
		secure: import.meta.env.PROD,
		sameSite: 'strict',
		path: '/',
		maxAge: SESSION_MAX_AGE_SEC,
	});
}

export function clearSessionCookie(context: APIContext): void {
	context.cookies.delete(SESSION_COOKIE, { path: '/' });
}

export function requireAdmin(context: APIContext): Response | null {
	if (!getAdminSecret()) {
		return new Response(
			JSON.stringify({ error: 'Admin non configuré (ADMIN_PASSWORD manquant).' }),
			{ status: 503, headers: { 'Content-Type': 'application/json' } }
		);
	}
	if (!isAdminAuthenticated(context)) {
		return new Response(JSON.stringify({ error: 'Non autorisé.' }), {
			status: 401,
			headers: { 'Content-Type': 'application/json' },
		});
	}
	return null;
}

export function verifyPassword(password: string): boolean {
	const secret = getAdminSecret();
	if (!secret) return false;
	const a = Buffer.from(password);
	const b = Buffer.from(secret);
	if (a.length !== b.length) return false;
	return timingSafeEqual(a, b);
}
