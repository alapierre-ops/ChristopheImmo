import { readdir } from 'fs/promises';
import { join } from 'path';
import {
	applyImageOrder,
	compareImageFilenames,
	filterImageFilenames,
	toImagePaths,
} from './property-images';
import { toDisplayProperty } from './property-display';

interface Property {
	id: string;
	title: string;
	address: string;
	price: number;
	surface: number;
	rooms: number;
	description?: string;
	shortDescription?: string;
	/** Full text with blank lines between paragraphs (after normalization from JSON). */
	longDescription?: string;
	images?: string[];
	imagesFolder?: string;
	/** Filenames in display order (within `imagesFolder`). */
	imageOrder?: string[];
	features: string[];
	priceNote?: string;
	leaseType?: string;
	leasePeriod?: string;
	floor?: string;
	additionalCharges?: {
		edf?: string;
		gdf?: string;
		internet?: string;
		deposit?: string;
	};
	parking?: string;
	isColocation?: boolean;
	colocationPrice?: number | string;
	colocationDetails?: string;
	/**
	 * WGS84 center for an approximate map zone (not exact address).
	 * `radiusMeters` controls the privacy circle size (default 150 m).
	 */
	coordinates?: {
		lat: number;
		lng: number;
		/** Circle radius on the map; omit to use default (~150 m). */
		radiusMeters?: number;
	};
	/** Omit or `true` = listed as available; `false` = shown at the bottom as unavailable. */
	available?: boolean;
}

/** Raw shape in `properties.json`: paragraphs as separate strings for easier editing. */
export type PropertyJson = Omit<Property, 'longDescription'> & {
	longDescription?: string | string[];
};

/** Natural numeric order: indus2 before indus10, not between indus19 and indus20. */
export { compareImageFilenames } from './property-images';

/**
 * Loads images from a folder in the public directory.
 * Uses `imageOrder` when provided, otherwise natural filename sort.
 */
export async function loadImagesFromFolder(
	folderName: string,
	imageOrder?: string[]
): Promise<string[]> {
	try {
		const imagesDir = join(process.cwd(), 'public', 'images', folderName);
		const files = await readdir(imagesDir);
		const imageFiles = filterImageFilenames(files);
		const ordered = applyImageOrder(imageFiles, imageOrder);
		return toImagePaths(folderName, ordered);
	} catch (error) {
		console.warn(`Could not load images from folder ${folderName}:`, error);
		return [];
	}
}

/**
 * Processes properties to ensure all have an images array
 * If imagesFolder is specified, loads images from that folder
 * Otherwise uses the existing images array or returns empty array
 */
export async function processProperties(properties: PropertyJson[]): Promise<Property[]> {
	const processed = await Promise.all(
		properties.map(async (property) => {
			const images = property.imagesFolder
				? await loadImagesFromFolder(property.imagesFolder, property.imageOrder)
				: (property.images ?? []);
			return toDisplayProperty(property, images);
		})
	);

	return processed.sort((a, b) => {
		const aAvailable = a.available !== false;
		const bAvailable = b.available !== false;
		if (aAvailable === bAvailable) return 0;
		return aAvailable ? -1 : 1;
	});
}

export type { Property };

