import type { APIRoute } from 'astro';
import { requireAdmin } from '../../../utils/admin/auth';
import { AdminError, errorResponse, json } from '../../../utils/admin/http';
import { getStore } from '../../../utils/admin/store';
import { isValidFolder, isValidImageFilename } from '../../../utils/property-images';

export const prerender = false;

/** Netlify refuse les corps de plus de 6 Mo une fois encodés en base64, soit environ 4,5 Mo. */
const MAX_BYTES = 4.5 * 1024 * 1024;

const TYPES: Record<string, string> = { png: 'image/png', gif: 'image/gif', webp: 'image/webp' };

/** Photo enregistrée mais pas encore en ligne : le site met une à deux minutes à se reconstruire. */
export const GET: APIRoute = async (context) => {
	const denied = requireAdmin(context);
	if (denied) return denied;
	try {
		const folder = context.url.searchParams.get('folder');
		const filename = context.url.searchParams.get('filename');
		if (!isValidFolder(folder) || !isValidImageFilename(filename)) {
			throw new AdminError('Photo invalide.');
		}
		const data = await (await getStore()).readImage({ folder, filename });
		if (!data) throw new AdminError('Photo introuvable.', 404);
		const extension = filename.split('.').pop()!.toLowerCase();
		return new Response(new Uint8Array(data), {
			headers: {
				'Content-Type': TYPES[extension] ?? 'image/jpeg',
				'Cache-Control': 'private, max-age=3600',
			},
		});
	} catch (error) {
		return errorResponse(error);
	}
};

/** Reçoit une photo JPEG (déjà réduite par le navigateur) et renvoie son identifiant, à joindre à l'enregistrement. */
export const POST: APIRoute = async (context) => {
	const denied = requireAdmin(context);
	if (denied) return denied;
	try {
		const data = Buffer.from(await context.request.arrayBuffer());
		if (data.byteLength > MAX_BYTES) throw new AdminError('Photo trop lourde.', 413);
		if (data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) {
			throw new AdminError('Ce fichier n’est pas une photo JPEG.');
		}
		return json({ blob: await (await getStore()).saveBlob(data) });
	} catch (error) {
		return errorResponse(error);
	}
};
