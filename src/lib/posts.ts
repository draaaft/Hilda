import type { ImageMetadata } from 'astro';
import { getCollection } from 'astro:content';
import { columns, type ColumnSlug } from '../data/columns';
import { base } from './urls';

export interface ListPost {
	slug: string;
	title: string;
	column: ColumnSlug;
	date?: string;
	blurb?: string;
	href: string;
	cover: ImageMetadata;
}

export async function getArticles() {
	return (await getCollection('posts')).map((entry) => {
		const [folder, slug] = entry.id.split('/');
		const column = columns.find(({ slug }) => slug === folder);
		if (!column || !slug) throw new Error(`Invalid post path: ${entry.id}`);
		return { entry, column, slug, cover: entry.data.cover ?? column.cover };
	});
}

export async function getPosts(): Promise<ListPost[]> {
	const articles = (await getArticles()).map(({ entry, column, slug, cover }) => ({
		slug,
		title: entry.data.title,
		column: column.slug,
		date: entry.data.pubDate && isoDate(entry.data.pubDate),
		blurb: entry.data.description,
		href: `${base}${column.slug}/${encodeURIComponent(slug)}/`,
		cover,
	}));
	return articles.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.slug.localeCompare(b.slug));
}

export async function getMoreReading(column: ColumnSlug, slug: string) {
	return (await getPosts())
		.filter((post) => post.column !== column || post.slug !== slug)
		.sort((a, b) => Number(b.column === column) - Number(a.column === column))
		.slice(0, 2);
}

export function isoDate(date: Date) {
	return date.toISOString().slice(0, 10);
}

export function readingMinutes(body: string) {
	// shortcut: counts words in Markdown source, use parsed text if markup skews estimates.
	const han = body.match(/\p{Script=Han}/gu)?.length ?? 0;
	const words = body.match(/\p{Script=Latin}+(?:['’]\p{Script=Latin}+)*/gu)?.length ?? 0;
	return Math.max(1, Math.ceil(han / 400 + words / 200));
}
