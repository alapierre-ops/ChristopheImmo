/**
 * Photos redimensionnées par Netlify Image CDN (`/.netlify/images`), à partir des originaux de `public/`.
 * Hors build Netlify (dev, build local), ce service n'existe pas : on sert alors l'original.
 */
const useImageCdn = Boolean(process.env.NETLIFY);

export function resizedImage(src: string, width: number, format?: 'jpg'): string {
	if (!useImageCdn || !src.startsWith('/')) return src;
	const params = new URLSearchParams({ url: src, w: String(width), q: '75' });
	if (format) params.set('fm', format);
	return `/.netlify/images?${params}`;
}

/** `src` (largeur de repli : la première) et `srcset` pour les largeurs données. */
export function responsiveImage(
	src: string,
	widths: [number, ...number[]]
): { src: string; srcset?: string } {
	const fallback = resizedImage(src, widths[0]);
	if (fallback === src) return { src };
	return {
		src: fallback,
		srcset: widths.map((w) => `${resizedImage(src, w)} ${w}w`).join(', '),
	};
}

/** Tailles utilisées par la galerie de la fiche. */
export function getGalleryImages({ images = [] }: { images?: string[] }) {
	return images.map((src) => ({
		main: responsiveImage(src, [800, 480, 1200, 1600]),
		// Une seule taille : avec un srcset, les originaux plus petits s'afficheraient réduits en plein écran
		full: resizedImage(src, 1600),
	}));
}
