import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:4321/';
const output = new URL('./debug/shots/', import.meta.url);
const shots = {
	default: '',
	left: '?view=-1,0',
	right: '?view=1,0',
	up: '?view=0,-1',
	down: '?view=0,1',
	'scroll-half': '?scroll=0.5',
	'scroll-end': '?scroll=1',
	layers: '?debug=layers',
	crop: '?debug=crop',
	'realscroll-half': '?view=0,0',
	'realscroll-after': '?view=0,0',
};

const browser = await chromium.launch();
try {
	await mkdir(output, { recursive: true });
	for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
		const page = await browser.newPage({ viewport });
		for (const [name, query] of Object.entries(shots)) {
			await page.goto(new URL(query, base).href);
			await page.locator('canvas.hero-canvas[data-rendering="active"]').waitFor();
			if (name.startsWith('realscroll-')) {
				const half = name === 'realscroll-half';
				const hero = page.locator('section.hero--scroll');
				await hero.evaluate((section, half) => {
					const { top, bottom } = section.getBoundingClientRect();
					const offset = half ? top + (section.offsetHeight - innerHeight) / 2 : bottom;
					window.scrollTo(0, scrollY + offset);
				}, half);
				await page.waitForTimeout(half ? 1500 : 800);
				const target = half ? hero.locator('.stage') : page.locator('#content');
				assert.ok(Math.abs(await target.evaluate((element) => element.getBoundingClientRect().top)) <= 1,
					`${name}: expected the ${half ? 'stage' : 'content'} at the top of the viewport`);
			} else {
				await page.waitForTimeout(800);
			}
			const path = fileURLToPath(new URL(`${viewport.width}x${viewport.height}-${name}.png`, output));
			await page.screenshot({ path });
			console.log(path);
		}
		await page.close();
	}
} finally {
	await browser.close();
}
