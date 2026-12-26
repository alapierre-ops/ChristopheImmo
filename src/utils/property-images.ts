const IMAGE_FILENAME = /^[^/\\\0]+\.(jpe?g|png|gif|webp)$/i;

/** Natural numeric order: indus2 before indus10, not between indus19 and indus20. */
export function compareImageFilenames(a: string, b: string): number {
	return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export function isValidImageFilename(name: unknown): name is string {
	return typeof name === 'string' && IMAGE_FILENAME.test(name);
}

/** Un seul niveau de dossier sous `public/images`, sans `..` ni séparateur. */
export function isValidFolder(name: unknown): name is string {
	return typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name);
}

export function applyImageOrder(filenames: string[], order: string[] = []): string[] {
	const files = new Set(filenames);
	const ordered = [...new Set(order)].filter((name) => files.has(name));
	const placed = new Set(ordered);
	const remaining = [...files].filter((name) => !placed.has(name)).sort(compareImageFilenames);
	return [...ordered, ...remaining];
}

export function toImagePaths(folder: string, filenames: string[]): string[] {
	return filenames.map((file) => `/images/${folder}/${file}`);
}

export function filterImageFilenames(files: string[]): string[] {
	return files.filter(isValidImageFilename);
}
