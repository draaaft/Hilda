/** Waits for fonts and returns a redraw function for the title mask. */
export async function createTitleMask(canvas: HTMLCanvasElement, title: HTMLHeadingElement) {
	await document.fonts.ready;
	const text = title.firstChild;
	if (!(text instanceof Text)) throw new Error('Missing hero title text.');
	const range = document.createRange();
	range.selectNodeContents(text);
	const mask = document.createElement('canvas');
	const ctx = mask.getContext('2d');
	if (!ctx) throw new Error('Could not create the title mask context.');

	return () => {
		mask.width = canvas.width;
		mask.height = canvas.height;
		const ratio = canvas.width / canvas.clientWidth;
		const { fontWeight, fontSize, fontFamily, letterSpacing } = getComputedStyle(title);
		const spacing = (parseFloat(letterSpacing) || 0) * ratio;
		const rect = range.getBoundingClientRect();
		const origin = canvas.getBoundingClientRect();
		ctx.font = `${fontWeight} ${parseFloat(fontSize) * ratio}px ${fontFamily}`;
		ctx.textBaseline = 'alphabetic';
		let x = (rect.left - origin.left) * ratio;
		const y = (rect.top - origin.top) * ratio + ctx.measureText(text.data).fontBoundingBoxAscent;
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, mask.width, mask.height);
		ctx.fillStyle = '#fff';
		if (typeof ctx.letterSpacing === 'string') {
			ctx.letterSpacing = `${spacing}px`;
			ctx.fillText(text.data, x, y);
		} else {
			for (const character of text.data) {
				ctx.fillText(character, x, y);
				x += ctx.measureText(character).width + spacing;
			}
		}
		return mask;
	};
}
