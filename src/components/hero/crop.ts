export const HERO_POSITION = { x: 0.55, y: 0.43 };
export const HERO_ZOOM = 1.06;

export function heroCrop(viewWidth: number, viewHeight: number, imageWidth: number, imageHeight: number) {
	const ratio = (viewWidth / viewHeight) / (imageWidth / imageHeight);
	const sx = Math.min(1, ratio);
	const sy = Math.min(1, 1 / ratio);
	return [HERO_POSITION.x * (1 - sx), HERO_POSITION.y * (1 - sy), sx, sy] as const;
}
