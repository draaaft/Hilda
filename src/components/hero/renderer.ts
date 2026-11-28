import { drawOrder, heroCamera, maxParallax, type Manifest, type Vec2 } from './camera';
import { heroCrop, HERO_ZOOM } from './crop';
import { heroInput, spring } from './input';
import { scrollProgress, smoothstep, watchScroll } from './scroll';
import { finalShader, layerShader, vertexShader } from './shaders';
import { createTitleMask } from './titleMask';

const LAYERS_URL = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/hero/layers`;
const REST: Vec2 = [0, 0];
const SWATCHES = [
	[125, 135, 160], [75, 190, 90], [244, 196, 55], [240, 116, 110],
	[67, 160, 245], [75, 235, 213], [190, 103, 223],
];

async function loadManifest(signal: AbortSignal) {
	const response = await fetch(`${LAYERS_URL}/manifest.json`, { signal });
	if (!response.ok) throw new Error(`Layer manifest request failed (${response.status}).`);
	const manifest: Manifest = await response.json();
	const positive = (value: number) => Number.isFinite(value) && value > 0;
	if (!Array.isArray(manifest.image) || manifest.image.length !== 2 || !manifest.image.every(positive)
		|| !positive(manifest.pivotZ) || !Array.isArray(manifest.layers) || !manifest.layers.length) {
		throw new Error('Invalid layer manifest.');
	}
	for (const layer of manifest.layers) {
		const { bbox, file, id } = layer;
		const validDepth = 'z' in layer ? positive(layer.z) : layer.plane && (
			positive(layer.plane.z0) && positive(layer.plane.z1)
			&& Number.isFinite(layer.plane.y0) && Number.isFinite(layer.plane.y1)
			&& layer.plane.y0 >= 0 && layer.plane.y1 <= 1 && layer.plane.y1 > layer.plane.y0
		);
		if (typeof id !== 'string' || typeof file !== 'string' || !/^[\w-]+\.webp$/.test(file)
			|| !Array.isArray(bbox) || bbox.length !== 4 || !bbox.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)
			|| bbox[2] <= bbox[0] || bbox[3] <= bbox[1] || !validDepth) {
			throw new Error('Invalid layer entry.');
		}
	}
	const layers = drawOrder(manifest.layers);
	if (!layers[0].bbox.every((v, i) => v === Number(i >= 2))) throw new Error('Missing full-image base layer.');
	return { ...manifest, layers };
}

async function decodeLayer(file: string) {
	const image = new Image();
	image.src = `${LAYERS_URL}/${file}`;
	await image.decode();
	return image;
}

function createTexture(gl: WebGL2RenderingContext, minFilter: number) {
	const texture = gl.createTexture();
	if (!texture) throw new Error('Could not allocate a texture.');
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	return texture;
}

function createProgram(gl: WebGL2RenderingContext, fragmentShader: string) {
	const program = gl.createProgram();
	if (!program) throw new Error('Could not allocate a shader program.');
	for (const [type, source] of [[gl.VERTEX_SHADER, vertexShader], [gl.FRAGMENT_SHADER, fragmentShader]] as const) {
		const shader = gl.createShader(type);
		if (!shader) throw new Error('Could not allocate a shader.');
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader compilation failed.');
		gl.attachShader(program, shader);
		gl.deleteShader(shader);
	}
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Shader linking failed.');
	return program;
}

function debugView(params: URLSearchParams, cropOnly: boolean): Vec2 | undefined {
	if (cropOnly) return REST;
	const parts = params.get('view')?.split(',');
	if (parts?.length === 2 && parts.every((part) => part.trim() && Number.isFinite(Number(part)))) {
		const clamp = (part: string) => Math.max(-1, Math.min(1, Number(part)));
		return [clamp(parts[0]), clamp(parts[1])];
	}
}

export async function renderHero(canvas: HTMLCanvasElement) {
	const section = canvas.closest<HTMLElement>('section.hero');
	if (!section || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
	const hero = section;

	const events = new AbortController();
	const { signal } = events;
	let frame: number | undefined;
	let resizeObserver: ResizeObserver | undefined;
	let intersectionObserver: IntersectionObserver | undefined;
	function fallback(reason: unknown) {
		if (signal.aborted) return;
		events.abort();
		resizeObserver?.disconnect();
		intersectionObserver?.disconnect();
		if (frame !== undefined) cancelAnimationFrame(frame);
		delete canvas.dataset.rendering;
		delete canvas.dataset.debug;
		hero.classList.remove('hero--scroll', 'hero--title-b');
		console.warn('Hero is using the static painting:', reason);
	}

	try {
		const context = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
		if (!context) throw new Error('WebGL2 is unavailable.');
		const gl = context;
		canvas.addEventListener('webglcontextlost', () => fallback('WebGL2 context lost.'), { signal });
		const params = new URLSearchParams(location.search);
		const debug = params.get('debug');
		const title = params.get('title') !== 'a' ? hero.querySelector<HTMLHeadingElement>('h1.title') : null;
		const cropOnly = debug === 'crop';
		const timeParam = params.get('time')?.trim();
		const fixedTime = timeParam && Number.isFinite(Number(timeParam)) ? Number(timeParam) : undefined;
		const liveWater = !cropOnly && fixedTime === undefined;
		const scroll = params.get('scroll')?.trim();
		const fixedScroll = scroll && Number.isFinite(Number(scroll)) ? Math.max(0, Math.min(1, Number(scroll))) : undefined;
		const fixedView = debugView(params, cropOnly) ?? (fixedScroll === undefined ? undefined : REST);
		const liveScroll = !cropOnly && fixedScroll === undefined;
		const { image, pivotZ, layers } = await loadManifest(signal);
		const images = await Promise.all(layers.map((layer) => decodeLayer(layer.file)));
		const drawTitleMask = title ? await createTitleMask(canvas, title) : undefined;
		if (signal.aborted) return;

		const layerProgram = createProgram(gl, layerShader);
		const finalProgram = createProgram(gl, finalShader);
		const uniform = (name: string) => gl.getUniformLocation(layerProgram, name);
		const crop = uniform('uCrop');
		const look = uniform('uLook');
		const shift = uniform('uShift');
		const bounds = uniform('uBounds');
		const invZ = uniform('uInvZ');
		const plane = uniform('uPlane');
		const tint = uniform('uTint');
		const waterTime = uniform('uTime');
		const water = uniform('uWater');
		const kind = uniform('uKind');
		gl.useProgram(layerProgram);
		gl.uniform1f(uniform('uZoom'), HERO_ZOOM);
		gl.uniform1f(uniform('uPivot'), pivotZ);
		gl.useProgram(finalProgram);
		gl.uniform1i(gl.getUniformLocation(finalProgram, 'uReadingLayer'), Number(!cropOnly));

		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
		const textures = images.map((decoded) => {
			const texture = createTexture(gl, gl.LINEAR);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, decoded);
			if (gl.getError() !== gl.NO_ERROR) throw new Error('Layer texture upload failed.');
			return texture;
		});
		const scene = createTexture(gl, gl.LINEAR_MIPMAP_LINEAR);
		if (drawTitleMask) {
			gl.uniform1i(gl.getUniformLocation(finalProgram, 'uTitleWindow'), 1);
			gl.uniform1i(gl.getUniformLocation(finalProgram, 'uTitle'), 1);
			gl.activeTexture(gl.TEXTURE1);
			createTexture(gl, gl.LINEAR);
			gl.activeTexture(gl.TEXTURE0);
		}
		const framebuffer = gl.createFramebuffer();
		if (!framebuffer) throw new Error('Could not allocate a framebuffer.');
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		const maximum = maxParallax(layers, pivotZ);
		const getView = fixedView ? undefined : heroInput(signal);
		let currentCrop: ReturnType<typeof heroCrop>;
		let visible = false;
		let dirty = true;
		let last: number | undefined;
		let time = 0;
		let scrollDirty = liveScroll;
		let p = fixedScroll ?? 0;
		let ps = p;
		let scrollVelocity = 0;
		let blend = liveScroll ? 0 : Number(!cropOnly);
		const active = () => visible && !document.hidden && !signal.aborted;
		const schedule = () => {
			if (active() && frame === undefined && (liveWater || getView || dirty || scrollDirty
				|| (liveScroll && (blend < 1 || ps !== p || scrollVelocity !== 0)))) {
				frame = requestAnimationFrame(draw);
			}
		};
		const sync = () => {
			if (!active()) {
				if (frame !== undefined) cancelAnimationFrame(frame);
				frame = last = undefined;
			}
			schedule();
		};
		const invalidate = () => {
			dirty = true;
			schedule();
		};
		function draw(now: number) {
			frame = undefined;
			if (!active()) return;
			try {
				gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
				gl.useProgram(layerProgram);
				const resized = dirty;
				if (dirty) {
					const { clientWidth: width, clientHeight: height } = canvas;
					if (!width || !height) return;
					const ratio = Math.min(devicePixelRatio, 1.5);
					const pixelWidth = Math.max(1, Math.round(width * ratio));
					const pixelHeight = Math.max(1, Math.round(height * ratio));
					if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
					if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
					gl.bindTexture(gl.TEXTURE_2D, scene);
					gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, pixelWidth, pixelHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
					gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, scene, 0);
					if (gl.getError() !== gl.NO_ERROR || gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
						throw new Error('Could not allocate the scene framebuffer.');
					}
					gl.viewport(0, 0, pixelWidth, pixelHeight);
					currentCrop = heroCrop(width, height, ...image);
					gl.uniform4f(crop, ...currentCrop);
					if (drawTitleMask) {
						gl.activeTexture(gl.TEXTURE1);
						gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
						gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, drawTitleMask());
						gl.activeTexture(gl.TEXTURE0);
					}
					dirty = false;
				}
				const elapsed = last === undefined ? 0 : (now - last) / 1000;
				const dt = Math.min(elapsed, 0.05);
				last = now;
				time += dt;
				if (scrollDirty) {
					p = scrollProgress(hero);
					scrollDirty = false;
				}
				if (liveScroll) {
					blend = Math.min(1, blend + elapsed / 1.2);
					// Underdamped so the gaze glides on briefly after the wheel stops.
					[ps, scrollVelocity] = spring(ps, scrollVelocity, p, dt, 5.3, 0.66);
					if (Math.abs(p - ps) < 0.0001 && Math.abs(scrollVelocity) < 0.001) [ps, scrollVelocity] = [p, 0];
				}
				const { L, V, K } = heroCamera(currentCrop, getView?.(now, dt, time) ?? fixedView ?? REST, ps, smoothstep(blend), maximum);
				gl.uniform2f(look, ...L);
				gl.uniform2f(shift, V[0] * K[0], V[1] * K[1]);
				gl.uniform1f(waterTime, fixedTime ?? time);
				gl.uniform1f(water, cropOnly ? 0 : liveWater ? smoothstep(Math.min(1, time / 1.5)) : 1);

				gl.disable(gl.BLEND);
				layers.forEach((layer, i) => {
					if (i === 1) gl.enable(gl.BLEND);
					gl.bindTexture(gl.TEXTURE_2D, textures[i]);
					gl.uniform4f(bounds, ...layer.bbox);
					gl.uniform1f(invZ, 'z' in layer ? 1 / layer.z : 0);
					gl.uniform1i(kind, layer.id === 'L4_reflect' ? 1 : layer.id === 'L5_lilies' ? 2 : 0);
					if ('plane' in layer) {
						const { y0, y1, z0, z1 } = layer.plane;
						gl.uniform4f(plane, y0, y1, 1 / z0, 1 / z1);
					}
					if (debug === 'layers') {
						const [r, g, b] = SWATCHES[Number(layer.id[1])] ?? SWATCHES[0];
						gl.uniform4f(tint, r / 255, g / 255, b / 255, 0.3);
					}
					gl.drawArrays(gl.TRIANGLES, 0, 3);
				});

				gl.bindFramebuffer(gl.FRAMEBUFFER, null);
				gl.disable(gl.BLEND);
				gl.bindTexture(gl.TEXTURE_2D, scene);
				gl.generateMipmap(gl.TEXTURE_2D);
				gl.useProgram(finalProgram);
				gl.drawArrays(gl.TRIANGLES, 0, 3);
				if (resized && gl.getError() !== gl.NO_ERROR) throw new Error('The scene could not be drawn.');
				if (!canvas.dataset.rendering) {
					if (debug === 'crop' || debug === 'layers' || (debug === 'title' && drawTitleMask)) canvas.dataset.debug = debug;
					canvas.dataset.rendering = 'active';
					hero.classList.add('hero--scroll');
					if (drawTitleMask) hero.classList.add('hero--title-b');
					scrollDirty = liveScroll;
				}
				schedule();
				if (frame === undefined) last = undefined;
			} catch (error) {
				fallback(error);
			}
		}

		resizeObserver = new ResizeObserver(invalidate);
		resizeObserver.observe(canvas);
		intersectionObserver = new IntersectionObserver(([entry]) => {
			visible = entry.intersectionRatio >= 0.001;
			sync();
		}, { threshold: 0.001 });
		intersectionObserver.observe(hero);
		window.addEventListener('resize', invalidate, { signal });
		if (liveScroll) watchScroll(() => {
			scrollDirty = true;
			schedule();
		}, signal);
		document.addEventListener('visibilitychange', sync, { signal });
	} catch (error) {
		fallback(error);
	}
}
