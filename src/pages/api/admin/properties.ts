import type { APIRoute } from 'astro';
import { requireAdmin } from '../../../utils/admin/auth';
import { AdminError, errorResponse, json, readJson } from '../../../utils/admin/http';
import {
	getStore,
	imagePath,
	revisionOf,
	type AddedImage,
	type ImageRef,
	type Snapshot,
} from '../../../utils/admin/store';
import type { PropertyJson } from '../../../utils/properties';
import { isValidFolder, isValidImageFilename } from '../../../utils/property-images';
import { findPropertyProblem } from '../../../utils/property-validation';

export const prerender = false;

const isImageRef = (value: any): value is ImageRef =>
	isValidFolder(value?.folder) && isValidImageFilename(value?.filename);
const isAddedImage = (value: any): value is AddedImage =>
	isImageRef(value) && /^[0-9a-f]{40}$/.test((value as AddedImage).blob);

/** Photos des biens supprimés, sauf si un autre bien utilise le même dossier. */
function orphanImages(before: Snapshot, after: PropertyJson[]): ImageRef[] {
	const kept = new Set(after.map((p) => p.imagesFolder));
	const removed = new Set(before.properties.map((p) => p.imagesFolder).filter((f) => !kept.has(f)));
	return [...removed].flatMap((folder) =>
		folder ? (before.images[folder] ?? []).map((filename) => ({ folder, filename })) : []
	);
}

export const GET: APIRoute = async (context) => {
	const denied = requireAdmin(context);
	if (denied) return denied;
	try {
		return json(await (await getStore()).read());
	} catch (error) {
		return errorResponse(error);
	}
};

export const PUT: APIRoute = async (context) => {
	const denied = requireAdmin(context);
	if (denied) return denied;
	try {
		const { properties, revision, added, deleted } = await readJson(context.request);
		if (
			typeof revision !== 'string' ||
			!Array.isArray(added) ||
			!added.every(isAddedImage) ||
			!Array.isArray(deleted) ||
			!deleted.every(isImageRef)
		) {
			throw new AdminError('Requête invalide.');
		}
		const problem = findPropertyProblem(properties as PropertyJson[]);
		if (problem) throw new AdminError(problem.message);

		const store = await getStore();
		const list = properties as PropertyJson[];
		const before = await store.read();
		const content = `${JSON.stringify(list, null, 2)}\n`;
		const addedPaths = new Set(added.map(imagePath));
		const removed = new Map(
			[...deleted, ...orphanImages(before, list)]
				.filter((image) => !addedPaths.has(imagePath(image)))
				.map((image) => [imagePath(image), image])
		);
		await store.commit({ revision, content, added, deleted: [...removed.values()] });

		const images: Snapshot['images'] = {};
		for (const [folder, filenames] of Object.entries(before.images)) {
			images[folder] = filenames.filter((filename) => !removed.has(imagePath({ folder, filename })));
		}
		for (const { folder, filename } of added) {
			images[folder] = [...new Set([...(images[folder] ?? []), filename])];
		}
		return json({ properties: list, revision: revisionOf(content), images } satisfies Snapshot);
	} catch (error) {
		return errorResponse(error);
	}
};
