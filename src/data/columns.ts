import painting from '../assets/hero/water-lily-pond.jpg';

const coverCredit = 'Claude Monet, Water Lily Pond, 1900. Art Institute of Chicago, 公有领域。';

export const columns = [
	{ slug: 'blog', name: '博客', description: '成篇的长文（栏目简介占位）。', cover: painting, coverCredit },
	{ slug: 'notes', name: '笔记', description: '课程与自学的笔记（栏目简介占位）。', cover: painting, coverCredit },
	{ slug: 'essays', name: '随笔', description: '生活里的片段和想法（栏目简介占位）。', cover: painting, coverCredit },
] as const;

export type ColumnSlug = (typeof columns)[number]['slug'];
