import { createHash } from 'node:crypto';
import type { PropertyJson } from '../properties';
import { filterImageFilenames, isValidFolder } from '../property-images';

export const PROPERTIES_PATH = 'src/data/properties.json';
export const IMAGES_PATH = 'public/images';

export type ImageRef = { folder: string; filename: string };
/** Photo déjà envoyée avec `saveBlob`, à placer dans un dossier au prochain enregistrement. */
export type AddedImage = ImageRef & { blob: string };

export type Snapshot = {
	properties: PropertyJson[];
	/** Version de properties.json, pour refuser d'écraser une modification faite entre-temps. */
	revision: string;
	/** Photos existantes, par dossier. */
	images: Record<string, string[]>;
};

export type Changes = {
	revision: string;
	/** Nouveau contenu complet de properties.json. */
	content: string;
	added: AddedImage[];
	deleted: ImageRef[];
};

export interface AdminStore {
	read(): Promise<Snapshot>;
	saveBlob(data: Buffer): Promise<string>;
	readImage(image: ImageRef): Promise<Buffer | null>;
	/** Applique tous les changements ensemble. Refuse si `revision` n'est plus la version en place. */
	commit(changes: Changes): Promise<void>;
}

/** Même calcul que Git : l'empreinte d'un fichier est connue sans relire GitHub après un commit. */
export function revisionOf(content: string): string {
	const data = Buffer.from(content, 'utf8');
	return createHash('sha1').update(`blob ${data.byteLength}\0`).update(data).digest('hex');
}

export const imagePath = ({ folder, filename }: ImageRef) => `${IMAGES_PATH}/${folder}/${filename}`;

export const conflictMessage =
	'Le site a été modifié ailleurs depuis l’ouverture de cette page. Rechargez-la avant de refaire vos changements.';

/** Regroupe des chemins `public/images/<dossier>/<fichier>` par dossier. */
export function groupImages(paths: string[]): Record<string, string[]> {
	const images: Record<string, string[]> = {};
	for (const path of paths) {
		if (!path.startsWith(`${IMAGES_PATH}/`)) continue;
		const [folder, filename, ...rest] = path.slice(IMAGES_PATH.length + 1).split('/');
		if (!filename || rest.length || !isValidFolder(folder)) continue;
		if (filterImageFilenames([filename]).length) (images[folder] ??= []).push(filename);
	}
	return images;
}

/**
 * En local : les fichiers du projet. En production : un commit GitHub, qui relance la construction du site
 * (les fichiers du dépôt n'existent pas dans la fonction Netlify).
 */
export async function getStore(): Promise<AdminStore> {
	// `import.meta.env.DEV` retire le stockage local (et les photos) de la fonction compilée.
	if (import.meta.env.DEV) return (await import('./local-store')).localStore;
	return (await import('./github-store')).createGitHubStore();
}
