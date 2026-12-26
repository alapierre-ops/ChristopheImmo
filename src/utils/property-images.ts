const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];

/** Natural numeric order: indus2 before indus10, not between indus19 and indus20. */
export function compareImageFilenames(a: string, b: string): number {
	return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export function isImageFilename(name: string): boolean {
	const lower = name.toLowerCase();
	return IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function sanitizeImageFilename(name: string): string {
	const base = name.replace(/[/\\]/g, '').replace(/\.\./g, '').trim();
	if (!base || !isImageFilename(base)) {
		throw new Error('Nom de fichier image invalide.');
	}
	return base;
}

export function applyImageOrder(filenames: string[], order?: string[]): string[] {
	const uniqueFiles = [...new Set(filenames)];
	if (!order?.length) {
		return [...uniqueFiles].sort(compareImageFilenames);
	}

	const fileSet = new Set(uniqueFiles);
	const ordered = order.filter((name) => fileSet.has(name));
	const remaining = uniqueFiles
		.filter((name) => !order.includes(name))
		.sort(compareImageFilenames);
	return [...ordered, ...remaining];
}

export function toImagePaths(folder: string, filenames: string[]): string[] {
	return filenames.map((file) => `/images/${folder}/${file}`);
}

export function filterImageFilenames(files: string[]): string[] {
	return files.filter(isImageFilename);
}
