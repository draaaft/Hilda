const TAU = 2 * Math.PI;
const clamp = (value: number) => Math.max(-1, Math.min(1, value));

export function heroInput(signal: AbortSignal) {
	const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
	let lastMove = performance.now();
	let outside = false;
	let mouseX = 0;
	let mouseY = 0;
	let viewX = 0;
	let viewY = 0;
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
		const smoothing = 1 - Math.exp(-4 * dt);
		viewX += (targetX - viewX) * smoothing;
		viewY += (targetY - viewY) * smoothing;
		return [viewX, viewY] as const;
	};
}
