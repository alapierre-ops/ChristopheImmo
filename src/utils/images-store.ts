import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
	deleteGitHubFile,
	hasGitHubConfig,
	listGitHubDirectory,
	putGitHubFile,
} from './github-store';
import {
	applyImageOrder,
	filterImageFilenames,
	sanitizeImageFilename,
	toImagePaths,
} from './property-images';
import type { PropertyJson } from './properties';
import { readPropertiesFile, savePropertiesFile } from './properties-store';

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const IMAGES_ROOT = join(process.cwd(), 'public', 'images');

export type PropertyImageItem = {
	filename: string;
	url: string;
};

export type PropertyImagesPayload = {
	folder: string;
	images: PropertyImageItem[];
	order: string[];
};

function imagesDir(folder: string): string {
	return join(IMAGES_ROOT, folder);
}

function githubImagePath(folder: string, filename: string): string {
	return `public/images/${folder}/${filename}`;
}

async function listFilenames(folder: string): Promise<string[]> {
	try {
		const files = await readdir(imagesDir(folder));
		return filterImageFilenames(files);
	} catch {
		if (hasGitHubConfig()) {
			return filterImageFilenames(await listGitHubDirectory(`public/images/${folder}`));
		}
		return [];
	}
}

async function getPropertyById(propertyId: string): Promise<PropertyJson> {
	const properties = await readPropertiesFile();
	const property = properties.find((p) => p.id === propertyId);
	if (!property) throw new Error('Propriété introuvable.');
	if (!property.imagesFolder?.trim()) {
		throw new Error('Définissez un dossier images pour cette propriété.');
	}
	return property;
}

async function updatePropertyImageOrder(
	propertyId: string,
	order: string[]
): Promise<PropertyJson> {
	const properties = await readPropertiesFile();
	const index = properties.findIndex((p) => p.id === propertyId);
	if (index === -1) throw new Error('Propriété introuvable.');

	const property = properties[index];
	if (!property.imagesFolder?.trim()) {
		throw new Error('Définissez un dossier images pour cette propriété.');
	}

	const filenames = await listFilenames(property.imagesFolder);
	const nextOrder = applyImageOrder(filenames, order);
	properties[index] = {
		...property,
		imageOrder: nextOrder.length ? nextOrder : undefined,
	};

	await savePropertiesFile(properties);
	return properties[index];
}

export async function listPropertyImages(propertyId: string): Promise<PropertyImagesPayload> {
	const property = await getPropertyById(propertyId);
	const folder = property.imagesFolder!.trim();
	const filenames = await listFilenames(folder);
	const order = applyImageOrder(filenames, property.imageOrder);

	return {
		folder,
		order,
		images: toImagePaths(folder, order).map((url, index) => ({
			filename: order[index]!,
			url,
		})),
	};
}

async function writeImageLocally(folder: string, filename: string, data: Buffer): Promise<void> {
	const dir = imagesDir(folder);
	await mkdir(dir, { recursive: true });
	await writeFile(join(dir, filename), data);
}

async function deleteImageLocally(folder: string, filename: string): Promise<void> {
	await unlink(join(imagesDir(folder), filename));
}

async function persistImage(
	folder: string,
	filename: string,
	data: Buffer,
	message: string
): Promise<'local' | 'github' | 'local+github'> {
	if (import.meta.env.DEV) {
		await writeImageLocally(folder, filename, data);
		if (hasGitHubConfig()) {
			await putGitHubFile(githubImagePath(folder, filename), data, message);
			return 'local+github';
		}
		return 'local';
	}

	if (hasGitHubConfig()) {
		await putGitHubFile(githubImagePath(folder, filename), data, message);
		return 'github';
	}

	throw new Error(
		'En production, configurez GITHUB_TOKEN et GITHUB_REPO pour gérer les images.'
	);
}

async function removeImage(
	folder: string,
	filename: string,
	message: string
): Promise<'local' | 'github' | 'local+github'> {
	if (import.meta.env.DEV) {
		await deleteImageLocally(folder, filename);
		if (hasGitHubConfig()) {
			await deleteGitHubFile(githubImagePath(folder, filename), message);
			return 'local+github';
		}
		return 'local';
	}

	if (hasGitHubConfig()) {
		await deleteGitHubFile(githubImagePath(folder, filename), message);
		return 'github';
	}

	throw new Error(
		'En production, configurez GITHUB_TOKEN et GITHUB_REPO pour gérer les images.'
	);
}

export async function uploadPropertyImages(
	propertyId: string,
	files: { name: string; data: Buffer }[]
): Promise<{ uploaded: string[]; property: PropertyJson }> {
	if (!files.length) throw new Error('Aucun fichier reçu.');

	const property = await getPropertyById(propertyId);
	const folder = property.imagesFolder!.trim();
	const uploaded: string[] = [];

	for (const file of files) {
		if (file.data.byteLength > MAX_IMAGE_BYTES) {
			throw new Error(`Fichier trop volumineux : ${file.name} (max 12 Mo).`);
		}
		const filename = sanitizeImageFilename(file.name);
		await persistImage(folder, filename, file.data, `chore(admin): add ${folder}/${filename}`);
		uploaded.push(filename);
	}

	const filenames = await listFilenames(folder);
	const currentOrder = property.imageOrder ?? [];
	const nextOrder = applyImageOrder(filenames, [...currentOrder, ...uploaded]);
	const updated = await updatePropertyImageOrder(propertyId, nextOrder);

	return { uploaded, property: updated };
}

export async function deletePropertyImage(
	propertyId: string,
	filename: string
): Promise<PropertyJson> {
	const safeName = sanitizeImageFilename(filename);
	const property = await getPropertyById(propertyId);
	const folder = property.imagesFolder!.trim();

	await removeImage(folder, safeName, `chore(admin): delete ${folder}/${safeName}`);

	const filenames = await listFilenames(folder);
	const nextOrder = (property.imageOrder ?? filenames).filter((name) => name !== safeName);
	return updatePropertyImageOrder(propertyId, nextOrder);
}

export async function reorderPropertyImages(
	propertyId: string,
	order: string[]
): Promise<PropertyJson> {
	const property = await getPropertyById(propertyId);
	const filenames = await listFilenames(property.imagesFolder!.trim());
	const safeOrder = order.map(sanitizeImageFilename);
	const unknown = safeOrder.filter((name) => !filenames.includes(name));
	if (unknown.length) {
		throw new Error(`Images inconnues dans l'ordre : ${unknown.join(', ')}`);
	}
	return updatePropertyImageOrder(propertyId, safeOrder);
}
