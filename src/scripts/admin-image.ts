const MAX_SIDE = 2400;
/** Sous la limite de Netlify (environ 4,5 Mo par envoi). */
const MAX_BYTES = 4 * 1024 * 1024;

/**
 * Réduit une photo et la convertit en JPEG avant l'envoi. Le passage par un canvas retire aussi
 * les métadonnées, dont la position GPS du logement.
 */
export async function preparePhoto(file: File): Promise<Blob> {
	const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
		throw new Error(`« ${file.name} » n'est pas une photo lisible par ce navigateur.`);
	});
	const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(bitmap.width * scale);
	canvas.height = Math.round(bitmap.height * scale);

	const context = canvas.getContext('2d')!;
	context.fillStyle = '#fff';
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();

	for (const quality of [0.85, 0.7, 0.5]) {
		const blob = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, 'image/jpeg', quality)
		);
		if (blob && blob.size <= MAX_BYTES) return blob;
	}
	throw new Error(`« ${file.name} » est trop lourde.`);
}
