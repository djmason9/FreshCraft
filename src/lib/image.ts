/**
 * Centre-crops a photo to a square and scales it down in the browser, so the
 * upload is small (~20–60 KB) and any EXIF data (GPS location, camera) is dropped.
 */
export async function squarePhoto(file: File, size = 256): Promise<Blob> {
	const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
	const src: CanvasImageSource & { width: number; height: number } = bmp ?? (await loadImage(file));
	const side = Math.min(src.width, src.height);
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = size;
	const ctx = canvas.getContext('2d')!;
	ctx.imageSmoothingQuality = 'high';
	ctx.drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, size, size);
	bmp?.close();
	const blob = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.86));
	// Some browsers can't encode WebP and silently return PNG; JPEG is the smaller fallback.
	const webp = await blob('image/webp');
	if (webp?.type === 'image/webp') return webp;
	const jpeg = await blob('image/jpeg');
	if (!jpeg) throw new Error('Could not read that image.');
	return jpeg;
}

function loadImage(file: File): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const url = URL.createObjectURL(file);
		const img = new Image();
		img.onload = () => {
			URL.revokeObjectURL(url);
			resolve(img);
		};
		img.onerror = () => {
			URL.revokeObjectURL(url);
			reject(new Error('That file isn’t an image this browser can open.'));
		};
		img.src = url;
	});
}
