import type { EditorState, TransactionSpec } from '@codemirror/state';
import type { KeyBinding } from '@codemirror/view';
import { indentLess, indentMore } from '@codemirror/commands';

/** Indentation of a posting line. */
export const INDENT = '    ';

/** A line that opens a transaction, a periodic rule (~) or an auto-posting rule (=). */
const HEADER_RE = /^(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|[~=])/;

/**
 * What Enter does at the end of a line, so that a transaction can be typed without
 * reaching for the indent — which matters most on a phone keyboard:
 * after a transaction header the next line is indented for the first posting, and
 * Enter on an empty indented line drops the indent, ending the transaction.
 * Returns null where the default (keep the current indentation) applies.
 */
export function journalEnter(state: EditorState): TransactionSpec | null {
	const { main, ranges } = state.selection;
	if (ranges.length > 1 || !main.empty) return null;
	const line = state.doc.lineAt(main.head);
	if (main.head !== line.to) return null;
	if (HEADER_RE.test(line.text)) {
		return {
			changes: { from: main.head, insert: `\n${INDENT}` },
			selection: { anchor: main.head + 1 + INDENT.length },
		};
	}
	if (line.length > 0 && !/\S/.test(line.text)) {
		return {
			changes: { from: line.from, to: line.to, insert: '\n' },
			selection: { anchor: line.from + 1 },
		};
	}
	return null;
}

export const journalKeymap: KeyBinding[] = [
	{
		key: 'Enter',
		run: (view) => {
			const spec = journalEnter(view.state);
			if (!spec) return false;
			view.dispatch(spec, { scrollIntoView: true, userEvent: 'input' });
			return true;
		},
	},
	{
		// Tab inserts a posting indent at the cursor, or indents the selected lines.
		key: 'Tab',
		run: (view) => {
			if (!view.state.selection.main.empty) return indentMore(view);
			view.dispatch(view.state.replaceSelection(INDENT), {
				scrollIntoView: true,
				userEvent: 'input',
			});
			return true;
		},
		shift: indentLess,
	},
];
