import type { APIRoute } from 'astro';
import { logout } from '../../../utils/admin/auth';

export const prerender = false;

export const POST: APIRoute = (context) => logout(context);
