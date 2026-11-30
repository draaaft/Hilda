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

const emptyToUndefined = (value: unknown) => value === null || value === '' ? undefined : value;
const optionalDate = z.preprocess(emptyToUndefined, date.optional());

const posts = defineCollection({
	loader: glob({
		base: './src/content/posts',
		pattern: '*/*.md',
		generateId: ({ entry }) => entry.replace(/\.md$/, ''),
	}),
	schema: ({ image }) => z.object({
		title: z.string(),
		description: z.preprocess(emptyToUndefined, z.string().optional()),
		pubDate: optionalDate,
		update: optionalDate,
		cover: image().optional(),
		coverCredit: z.string().optional(),
	}),
});

export const collections = { posts };
