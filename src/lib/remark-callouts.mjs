export default function remarkCallouts() {
	/** @param {import('mdast').Root | import('mdast').Parent} parent */
	function transform(parent) {
		for (const node of parent.children) {
			if (node.type === 'blockquote') {
				const paragraph = node.children[0];
				const first = paragraph?.type === 'paragraph' && paragraph.children[0];
				const match = first && first.type === 'text' && /^\[!([a-z][\w-]*)\](?=\s|$)[ \t]*/i.exec(first.value);
				if (match && paragraph.type === 'paragraph' && first.type === 'text') {
					first.value = first.value.slice(match[0].length);
					const type = match[1];
					const split = paragraph.children.findIndex((child) => child.type === 'break' || (child.type === 'text' && child.value.includes('\n')));
					const title = paragraph.children.splice(0, split < 0 ? paragraph.children.length : split);
					const boundary = paragraph.children.shift();
					if (boundary?.type === 'text') {
						const newline = boundary.value.indexOf('\n');
						title.push({ type: 'text', value: boundary.value.slice(0, newline) });
						paragraph.children.unshift({ type: 'text', value: boundary.value.slice(newline + 1) });
					}
					if (!paragraph.children.length) node.children.shift();
					node.data = { hName: 'aside', hProperties: { className: ['callout'], 'data-type': type.toLowerCase() } };
					node.children.unshift({
						type: 'paragraph',
						data: { hProperties: { className: ['callout-title'] } },
						children: [{
							type: 'strong',
							data: { hName: 'span', hProperties: { className: ['lab'] } },
							children: [{ type: 'text', value: type.toUpperCase() }],
						}, ...title],
					});
				}
			}
			if ('children' in node) transform(node);
		}
	}
	return transform;
}
