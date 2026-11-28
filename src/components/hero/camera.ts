import { HERO_ZOOM, type heroCrop } from './crop';

export type Vec2 = readonly [number, number];
type Depth = { z: number } | { plane: { y0: number; z0: number; y1: number; z1: number } };
export type Layer = Depth & { id: string; file: string; bbox: [number, number, number, number] };
export type Manifest = { image: [number, number]; pivotZ: number; layers: Layer[] };

function farZ(layer: Depth) {
	return 'z' in layer ? layer.z : Math.max(layer.plane.z0, layer.plane.z1);
}

/** Sorts layers from far to near, breaking ties by ID. */
export function drawOrder(layers: Layer[]) {
	return [...layers].sort((a, b) => farZ(b) - farZ(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Returns the largest absolute parallax multiplier, including both endpoints of each plane. */
export function maxParallax(layers: Layer[], pivotZ: number) {
	return Math.max(...layers.flatMap((layer) => ('z' in layer ? [layer.z] : [layer.plane.z0, layer.plane.z1])
		.map((z) => Math.abs(1 - pivotZ / z))));
}

/** Returns the normalized view and the look offset, look range, and parallax scale in image UV. */
export function heroCamera([ox, oy, sx, sy]: ReturnType<typeof heroCrop>, view: Vec2, p: number, w: number, maximum: number) {
	const V: Vec2 = [view[0], Math.max(-1, Math.min(1, view[1] + w * 0.25 * (p - 0.5)))];
	const K: Vec2 = [0.022 * sx / HERO_ZOOM, 0.015 * sy / HERO_ZOOM];
	function lookLimit(offset: number, scale: number, shift: number) {
		const center = offset + scale / 2;
		return Math.max(0, Math.min(center, 1 - center) - scale / (2 * HERO_ZOOM) - Math.abs(shift) * maximum);
	}
	const Lmax: Vec2 = [lookLimit(ox, sx, V[0] * K[0]), lookLimit(oy, sy, V[1] * K[1])];
	const gazeY = w * (-0.55 * (1 - p) + 0.85 * p) * Lmax[1];
	const look = (i: 0 | 1, gaze: number) => Math.max(-Lmax[i], Math.min(Lmax[i], gaze + view[i] * Lmax[i] * 0.45));
	const L: Vec2 = [look(0, 0), look(1, gazeY)];
	return { L, V, Lmax, K };
}
