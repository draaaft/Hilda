import { heroCrop, HERO_ZOOM } from './crop';
import { heroInput } from './input';
import { fragmentShader, vertexShader } from './shaders';

async function decodeTexture(file: string) {
	const image = new Image();
	image.src = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/hero/${file}`;
	await image.decode();
	return image;
}

function upload(gl: WebGL2RenderingContext, unit: number, image: HTMLImageElement, data: boolean, texture = gl.createTexture()) {
	if (!texture) throw new Error('Could not allocate a texture.');
	gl.activeTexture(gl.TEXTURE0 + unit);
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
	gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
	gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, data ? gl.NONE : gl.BROWSER_DEFAULT_WEBGL);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, unit === 0 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	if (unit === 0) gl.generateMipmap(gl.TEXTURE_2D);
	if (gl.getError() !== gl.NO_ERROR) throw new Error('Texture upload failed.');
	return texture;
}

function createProgram(gl: WebGL2RenderingContext) {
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
	gl.useProgram(program);
	return program;
}

export async function renderHero(canvas: HTMLCanvasElement, painting: HTMLImageElement) {
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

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
		console.warn('Hero is using the static painting:', reason);
	}

	try {
		const context = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
		if (!context) throw new Error('WebGL2 is unavailable.');
		const gl = context;
		canvas.addEventListener('webglcontextlost', () => fallback('WebGL2 context lost.'), { signal });
		const debug = [null, 'depth', 'masks', 'crop'].indexOf(new URLSearchParams(location.search).get('debug'));
		const [soft, depth, masks] = await Promise.all([
			decodeTexture('painting-soft.webp'), decodeTexture('depth.png'), decodeTexture('masks.png'), painting.decode(),
		]);
		if (signal.aborted) return;
		const program = createProgram(gl);
		gl.uniform1f(gl.getUniformLocation(program, 'uZoom'), HERO_ZOOM);
		gl.uniform1i(gl.getUniformLocation(program, 'uDebug'), debug);
		const resolution = gl.getUniformLocation(program, 'uRes');
		const crop = gl.getUniformLocation(program, 'uCrop');
		const view = gl.getUniformLocation(program, 'uView');

		const paintTexture = upload(gl, 0, painting, false);
		upload(gl, 1, soft, false);
		upload(gl, 2, depth, true);
		upload(gl, 3, masks, true);
		['uPaint', 'uSoft', 'uDepth', 'uMask'].forEach((name, unit) => gl.uniform1i(gl.getUniformLocation(program, name), unit));

		const getView = heroInput(signal);
		let currentSrc = painting.currentSrc;
		let visible = false;
		let dirty = true;
		let last: number | undefined;
		let time = 0;
		const active = () => visible && !document.hidden && !signal.aborted;
		const schedule = () => {
			if (active() && frame === undefined && (debug !== 3 || dirty)) frame = requestAnimationFrame(draw);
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
				if (dirty) {
					const { clientWidth: width, clientHeight: height } = canvas;
					if (!width || !height) return;
					if (painting.currentSrc !== currentSrc && painting.complete) {
						upload(gl, 0, painting, false, paintTexture);
						currentSrc = painting.currentSrc;
					}
					const ratio = Math.min(devicePixelRatio, 1.5);
					const pixelWidth = Math.round(width * ratio);
					const pixelHeight = Math.round(height * ratio);
					if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
					if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
					gl.viewport(0, 0, canvas.width, canvas.height);
					gl.uniform2f(resolution, canvas.width, canvas.height);
					gl.uniform4f(crop, ...heroCrop(width, height, painting.naturalWidth, painting.naturalHeight));
					dirty = false;
				}
				const dt = last === undefined ? 0 : Math.min((now - last) / 1000, 0.05);
				last = now;
				time += dt;
				gl.uniform2f(view, ...getView(now, dt, time));
				gl.drawArrays(gl.TRIANGLES, 0, 3);
				if (!canvas.dataset.rendering) {
					if (gl.getError() !== gl.NO_ERROR) throw new Error('The first frame could not be drawn.');
					canvas.dataset.rendering = debug === 3 ? 'crop' : 'active';
				}
				schedule();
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
		intersectionObserver.observe(canvas);
		painting.addEventListener('load', invalidate, { signal });
		painting.addEventListener('error', () => fallback('The painting could not be loaded.'), { signal });
		window.addEventListener('resize', invalidate, { signal });
		document.addEventListener('visibilitychange', sync, { signal });
	} catch (error) {
		fallback(error);
	}
}
