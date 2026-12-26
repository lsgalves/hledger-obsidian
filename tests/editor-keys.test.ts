import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { journalEnter } from '../src/editor/keys';

/** Press Enter with the cursor at `|`; returns the result the same way, or null. */
function enter(text: string): string | null {
	const anchor = text.indexOf('|');
	const state = EditorState.create({ doc: text.replace('|', ''), selection: { anchor } });
	const spec = journalEnter(state);
	if (!spec) return null;
	const next = state.update(spec).state;
	const head = next.selection.main.head;
	const doc = next.doc.toString();
	return `${doc.slice(0, head)}|${doc.slice(head)}`;
}

describe('journalEnter', () => {
	it('indents the first posting after a transaction header', () => {
		expect(enter('2026-12-05 * Mercado|')).toBe('2026-12-05 * Mercado\n    |');
		expect(enter('2026/1/5 x|\nnext')).toBe('2026/1/5 x\n    |\nnext');
	});

	it('indents after periodic and auto-posting rule headers', () => {
		expect(enter('~ monthly|')).toBe('~ monthly\n    |');
		expect(enter('= expenses:food|')).toBe('= expenses:food\n    |');
	});

	it('ends the transaction on an empty indented line', () => {
		expect(enter('2026-12-05 x\n    a:b  1\n    |')).toBe('2026-12-05 x\n    a:b  1\n\n|');
		expect(enter('\t|\nnext')).toBe('\n|\nnext');
	});

	it('leaves everything else to the default', () => {
		expect(enter('    expenses:food  BRL 1|')).toBeNull();
		expect(enter('; comment|')).toBeNull();
		expect(enter('|')).toBeNull();
		// Not at the end of the line: split it as usual.
		expect(enter('2026-12-05 Mer|cado')).toBeNull();
	});

	it('leaves a selection to the default', () => {
		const state = EditorState.create({
			doc: '2026-12-05 x',
			selection: { anchor: 0, head: 12 },
		});
		expect(journalEnter(state)).toBeNull();
	});
});
