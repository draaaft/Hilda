const TAU = 2 * Math.PI;
const clamp = (value: number) => Math.max(-1, Math.min(1, value));

/** Advances a damped spring toward a target and returns the new position and velocity. */
export function spring(x: number, v: number, target: number, dt: number, omega: number, zeta: number) {
	v += (omega * omega * (target - x) - 2 * zeta * omega * v) * dt;
	return [x + v * dt, v] as const;
}

export function heroInput(signal: AbortSignal) {
	const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
	let lastMove = performance.now();
	let outside = false;
	let mouseX = 0;
	let mouseY = 0;
	let viewX = 0;
	let viewY = 0;
	let velocityX = 0;
	let velocityY = 0;
	let idleWeight = 0;

	window.addEventListener('pointermove', (event) => {
		if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
		mouseX = clamp(2 * event.clientX / window.innerWidth - 1);
		mouseY = clamp(2 * event.clientY / window.innerHeight - 1);
		lastMove = performance.now();
		outside = false;
	}, { signal, passive: true });
	document.documentElement.addEventListener('pointerleave', (event) => {
		if (event.pointerType === 'mouse' || event.pointerType === 'pen') outside = true;
	}, { signal });

	return (now: number, dt: number, time: number) => {
		const idle = outside || !finePointer.matches || now - lastMove >= 2000;
		idleWeight = Math.max(0, Math.min(1, idleWeight + (idle ? dt / 1.5 : -dt / 0.4)));
		const weight = idleWeight ** 2 * (3 - 2 * idleWeight);
		const phase = TAU * time / 23;
		const targetX = mouseX * (1 - weight) + 0.35 * Math.sin(phase) * weight;
		const targetY = mouseY * (1 - weight) + 0.35 * Math.sin(1.37 * phase + 1.1) * weight;
		// Slightly underdamped so pointer motion carries a little momentum.
		[viewX, velocityX] = spring(viewX, velocityX, targetX, dt, 4, 0.58);
		[viewY, velocityY] = spring(viewY, velocityY, targetY, dt, 4, 0.58);
		return [viewX, viewY] as const;
	};
}
