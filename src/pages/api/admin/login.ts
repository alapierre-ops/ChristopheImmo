import type { APIRoute } from 'astro';
import { isAuthenticated, login } from '../../../utils/admin/auth';
import { errorResponse, json, readJson } from '../../../utils/admin/http';

export const prerender = false;

export const GET: APIRoute = (context) => json({ authenticated: isAuthenticated(context) });

export const POST: APIRoute = async (context) => {
	try {
		const { password } = await readJson(context.request);
		return await login(context, password);
	} catch (error) {
		return errorResponse(error);
	}
};
