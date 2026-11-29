import type { ImageMetadata } from 'astro';
import { getCollection } from 'astro:content';
import { columns, type ColumnSlug } from '../data/columns';
import { placeholderPosts } from '../data/placeholder-posts';

export interface ListPost {
	slug: string;
	title: string;
	column: ColumnSlug;
	date: string;
	blurb: string;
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

async function getArticleRows(): Promise<ListPost[]> {
	return (await getArticles()).map(({ entry, column, slug, cover }) => ({
		slug,
		title: entry.data.title,
		column: column.slug,
		date: isoDate(entry.data.pubDate),
		blurb: entry.data.description,
		href: `/${column.slug}/${encodeURIComponent(slug)}`,
		cover,
	}));
}

export async function getMoreReading(column: ColumnSlug, slug: string) {
	return (await getArticleRows())
		.filter((post) => post.column !== column || post.slug !== slug)
		.sort((a, b) => Number(b.column === column) - Number(a.column === column) || b.date.localeCompare(a.date))
		.slice(0, 2);
}

export async function getPosts(): Promise<ListPost[]> {
	const articles = await getArticleRows();
	const placeholders = placeholderPosts.map((post) => ({
		...post,
		href: '#',
		cover: columns.find(({ slug }) => slug === post.column)!.cover,
	}));
	return [...articles, ...placeholders].sort((a, b) => b.date.localeCompare(a.date));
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
