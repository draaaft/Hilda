import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const date = z.union([
	z.date(),
	z.string()
		.transform((value) => value.replace(/-(\d)(?=-|$)/g, '-0$1'))
		.pipe(z.iso.date())
		.pipe(z.coerce.date()),
]);

const posts = defineCollection({
	loader: glob({
		base: './src/content/posts',
		pattern: '*/*.md',
		generateId: ({ entry }) => entry.replace(/\.md$/, ''),
	}),
	schema: ({ image }) => z.object({
		title: z.string(),
		description: z.string(),
		pubDate: date,
		update: date.optional(),
		cover: image().optional(),
		coverCredit: z.string().optional(),
	}),
});

export const collections = { posts };
