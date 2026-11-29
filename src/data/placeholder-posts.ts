import type { ColumnSlug } from './columns';

export interface PlaceholderPost {
	slug: string;
	title: string;
	column: ColumnSlug;
	date: string;
	blurb: string;
}

export const placeholderPosts = ([
	{ slug: 'physics-nobel-2025', title: '2025 物理诺贝尔奖：隧穿效应、约瑟夫森结与量子计算', column: 'blog', date: '2025-12-06', blurb: '（摘要占位）' },
	{ slug: 'homepage-design', title: '网站首页设计', column: 'blog', date: '2026-11-29', blurb: '（摘要占位）' },
	{ slug: 'using-lines', title: '线条的应用', column: 'blog', date: '2025-10-23', blurb: '（摘要占位）' },
	{ slug: 'engineer-with-agent', title: 'Engineer with agent', column: 'blog', date: '2026-10-18', blurb: '（摘要占位）' },
	{ slug: 'cs2680-overview', title: 'CS2680 · 课程概览', column: 'notes', date: '2026-09-07', blurb: '（摘要占位）' },
	{ slug: 'cs2680-agent-use-1', title: 'CS2680 · Agent Use（一）', column: 'notes', date: '2026-10-12', blurb: '（摘要占位）' },
	{ slug: 'cs2680-agent-use-2', title: 'CS2680 · Agent Use（二）', column: 'notes', date: '2026-11-13', blurb: '（摘要占位）' },
	{ slug: 'cs2680-agent-design-1', title: 'CS2680 · Agent Design（一）', column: 'notes', date: '2026-11-20', blurb: '（摘要占位）' },
	{ slug: 'api-and-sdk', title: 'API 与 SDK', column: 'notes', date: '2026-10-28', blurb: '（摘要占位）' },
	{ slug: 'llm-input', title: 'LLM 的输入处理', column: 'notes', date: '2026-11-02', blurb: '（摘要占位）' },
	{ slug: 'python-project-setup', title: 'Python 项目初始化与版本管理', column: 'notes', date: '2025-12-14', blurb: '（摘要占位）' },
	{ slug: 'numeric-precision', title: '精度：整数与浮点数的编码', column: 'notes', date: '2025-11-08', blurb: '（摘要占位）' },
	{ slug: 'deque-and-list', title: 'deque 与 list', column: 'notes', date: '2025-11-02', blurb: '（摘要占位）' },
	{ slug: 'pku-at-night', title: '9.24 夜游北大', column: 'essays', date: '2025-09-24', blurb: '（摘要占位）' },
	{ slug: 'here-and-now', title: '此时！此地！', column: 'essays', date: '2026-09-24', blurb: '（摘要占位）' },
	{ slug: 'ai-and-ai4s', title: '我对 AI 以及 AI4S 的态度', column: 'essays', date: '2026-11-23', blurb: '（摘要占位）' },
	{ slug: 'on-enduring-hardship', title: '论"吃苦精神"', column: 'essays', date: '2025-12-02', blurb: '（摘要占位）' },
] satisfies PlaceholderPost[]).sort((a, b) => b.date.localeCompare(a.date));
