import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { AdminError } from './http';
import {
	conflictMessage,
	groupImages,
	imagePath,
	IMAGES_PATH,
	PROPERTIES_PATH,
	revisionOf,
	type AdminStore,
} from './store';

const inProject = (path: string) => join(process.cwd(), path);
const blobPath = (id: string) => join(tmpdir(), 'christopheimmo-admin', id);

export const localStore: AdminStore = {
	async read() {
		const raw = await readFile(inProject(PROPERTIES_PATH), 'utf8');
		const files = await readdir(inProject(IMAGES_PATH), { recursive: true });
		return {
			properties: JSON.parse(raw),
			revision: revisionOf(raw),
			images: groupImages(files.map((file) => `${IMAGES_PATH}/${file}`)),
		};
	},

	async saveBlob(data) {
		const id = createHash('sha1').update(data).digest('hex');
		await mkdir(dirname(blobPath(id)), { recursive: true });
		await writeFile(blobPath(id), data);
		return id;
	},

	async readImage(image) {
		return readFile(inProject(imagePath(image))).catch(() => null);
	},

	async commit({ revision, content, added, deleted }) {
		if (revisionOf(await readFile(inProject(PROPERTIES_PATH), 'utf8')) !== revision) {
			throw new AdminError(conflictMessage, 409);
		}
		const photos = await Promise.all(
			added.map(async (image) => ({ image, data: await readFile(blobPath(image.blob)) }))
		);
		for (const { image, data } of photos) {
			const path = inProject(imagePath(image));
			await mkdir(dirname(path), { recursive: true });
			await writeFile(path, data);
		}
		await writeFile(inProject(PROPERTIES_PATH), content);
		for (const image of deleted) await rm(inProject(imagePath(image)), { force: true });
	},
};
