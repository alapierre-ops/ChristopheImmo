export type DiffPart = { type: 'same' | 'removed' | 'added'; text: string };

/** Différence mot à mot entre deux textes. Les espaces et retours à la ligne sont gardés. */
export function diffWords(before: string, after: string): DiffPart[] {
	const a = before.match(/\s+|\S+/g) ?? [];
	const b = after.match(/\s+|\S+/g) ?? [];

	// Plus longue suite commune, depuis la fin.
	const lengths = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			lengths[i][j] =
				a[i] === b[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
		}
	}

	const parts: DiffPart[] = [];
	const push = (type: DiffPart['type'], text: string) => {
		const last = parts.at(-1);
		if (last?.type === type) last.text += text;
		else parts.push({ type, text });
	};
	let i = 0;
	let j = 0;
	while (i < a.length || j < b.length) {
		if (i < a.length && j < b.length && a[i] === b[j]) {
			push('same', a[i++]);
			j++;
		} else if (i < a.length && (j === b.length || lengths[i + 1][j] >= lengths[i][j + 1])) {
			push('removed', a[i++]);
		} else push('added', b[j++]);
	}
	return parts;
}

/** Raccourcit les longs passages inchangés, en gardant quelques mots autour de chaque changement. */
export function shortenDiff(parts: DiffPart[], context = 40): DiffPart[] {
	return parts.map((part, index) => {
		if (part.type !== 'same') return part;
		const start = index > 0 ? part.text.slice(0, context) : '';
		const end = index < parts.length - 1 ? part.text.slice(-context) : '';
		if (part.text.length <= start.length + end.length + 5) return part;
		return { ...part, text: `${start}…${end}` };
	});
}
