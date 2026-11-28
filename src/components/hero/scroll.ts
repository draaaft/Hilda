export function smoothstep(p: number) {
	return p * p * (3 - 2 * p);
}

/** Returns eased scroll progress relative to the hero section. */
export function scrollProgress(hero: HTMLElement) {
	const range = hero.offsetHeight - window.innerHeight;
	if (range <= 0) return 0;
	return smoothstep(Math.max(0, Math.min(1, -hero.getBoundingClientRect().top / range)));
}

/** Calls back when scroll progress may have changed. */
export function watchScroll(callback: () => void, signal: AbortSignal) {
	window.addEventListener('scroll', callback, { signal, passive: true });
	window.addEventListener('resize', callback, { signal });
}
