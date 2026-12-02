import painting from '../assets/hero/water-lily-pond.jpg';

const coverCredit = 'Claude Monet, Water Lily Pond, 1900. Art Institute of Chicago, 公有领域。';

export const columns = [
	{ slug: 'blog', name: '博客', description: '博客就是博客的意思', cover: painting, coverCredit },
	{ slug: 'notes', name: '笔记', description: '自用的笔记，欢迎监工❍⩊❍', cover: painting, coverCredit },
	{ slug: 'essays', name: '随笔', description: '一些日常的，随手记下的内容', cover: painting, coverCredit },
] as const;

export type ColumnSlug = (typeof columns)[number]['slug'];
