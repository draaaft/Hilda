// @ts-check
import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkCallouts from './src/lib/remark-callouts.mjs';

function rehypeScrollableTables() {
	/** @param {import('hast').Root | import('hast').Element} node */
	function wrapTables(node) {
		node.children = node.children.map((child) => {
			if (child.type !== 'element') return child;
			if (child.tagName !== 'table') {
				wrapTables(child);
				return child;
			}
			return {
				type: 'element', tagName: 'div',
				properties: { className: ['table-scroll'], tabIndex: 0, role: 'region', ariaLabel: '表格' },
				children: [child],
			};
		});
	}
	return wrapTables;
}

// https://astro.build/config
export default defineConfig({
	devToolbar: { enabled: false },
	markdown: {
		processor: unified({
			remarkPlugins: [remarkMath, remarkCallouts],
			rehypePlugins: [rehypeKatex, rehypeScrollableTables],
			remarkRehype: { footnoteLabel: '脚注' },
		}),
		shikiConfig: { theme: 'github-dark' },
	},
	site: 'https://draaaft.github.io',
    base: '/Hilda',
});
