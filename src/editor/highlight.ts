import { StreamLanguage, type StringStream, syntaxTree } from '@codemirror/language';
import { type Extension, RangeSetBuilder } from '@codemirror/state';
import {
	Decoration,
	type DecorationSet,
	type EditorView,
	ViewPlugin,
	type ViewUpdate,
} from '@codemirror/view';

/** What the rest of the current line holds, decided by how the line starts. */
type LineKind = 'header' | 'posting' | 'account' | 'amount' | 'plain';

export interface HledgerState {
	inBlockComment: boolean;
	line: LineKind;
	/** True until the first token after a transaction date (where the status mark goes). */
	afterDate: boolean;
}

const DATE_RE = /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/;
const SECONDARY_DATE_RE = /^=(?:\d{4}[-/.])?\d{1,2}[-/.]\d{1,2}/;
const DIRECTIVE_RE =
	/^(?:!?include|account|alias|end aliases|apply account|end apply account|apply tag|end apply tag|apply year|end apply year|commodity|decimal-mark|payee|tag|year|[DPYNCA])(?=\s|$)/;
/** An account name: runs of non-blanks joined by single spaces (two spaces end it). */
const ACCOUNT_RE = /^(?:[^ \t;]| (?=[^ \t;]))+/;
const NUMBER_RE = /^[-+]?\d[\d.,]*/;

/** Tokenize the start of a line and record what kind of line it is. */
function lineStart(stream: StringStream, state: HledgerState): string | null {
	state.afterDate = false;
	if (state.inBlockComment) {
		if (stream.match(/^end comment\s*$/)) state.inBlockComment = false;
		stream.skipToEnd();
		return 'comment';
	}
	if (stream.match(/^comment\s*$/)) {
		state.inBlockComment = true;
		return 'comment';
	}
	if (stream.match(/^[;#*]/)) {
		stream.skipToEnd();
		return 'comment';
	}
	if (stream.match(DATE_RE)) {
		state.line = 'header';
		state.afterDate = true;
		return 'atom';
	}
	// Periodic (~) and auto-posting (=) rules.
	if (stream.match(/^[~=]/)) {
		state.line = 'plain';
		return 'keyword';
	}
	const directive = stream.match(DIRECTIVE_RE);
	if (directive && directive !== true) {
		state.line = directive[0] === 'account' ? 'account' : 'plain';
		return 'keyword';
	}
	if (stream.eatSpace()) {
		state.line = 'posting';
		return null;
	}
	state.line = 'plain';
	return rest(stream, state);
}

/** Tokenize anything after the start of a line. */
function rest(stream: StringStream, state: HledgerState): string | null {
	if (stream.eatSpace()) return null;
	if (stream.peek() === ';') {
		stream.skipToEnd();
		return 'comment';
	}
	const afterDate = state.afterDate;
	state.afterDate = false;
	switch (state.line) {
		case 'header':
			if (afterDate && stream.match(SECONDARY_DATE_RE)) {
				state.afterDate = true;
				return 'atom';
			}
			if (afterDate && stream.match(/^[*!](?=\s|$)/)) return 'operator';
			break;
		case 'posting':
			if (stream.match(/^[*!](?=\s)/)) return 'operator';
			if (stream.match(ACCOUNT_RE)) {
				state.line = 'amount';
				return 'propertyName';
			}
			break;
		case 'account':
			if (stream.match(ACCOUNT_RE)) {
				state.line = 'plain';
				return 'propertyName';
			}
			break;
		case 'amount':
			if (stream.match(NUMBER_RE)) return 'number';
			if (stream.match(/^(?:@@?|==?\*?)/)) return 'operator';
			// Commodity symbol or other single character.
			stream.next();
			return null;
		case 'plain':
			break;
	}
	if (!stream.match(/^[^;]+/)) stream.next();
	return null;
}

/** Stream tokenizer for hledger journals; exported for tests. */
export const hledgerStreamParser = {
	name: 'hledger',
	startState: (): HledgerState => ({
		inBlockComment: false,
		line: 'plain',
		afterDate: false,
	}),
	token(stream: StringStream, state: HledgerState): string | null {
		return stream.sol() ? lineStart(stream, state) : rest(stream, state);
	},
};

const hledgerLanguage = StreamLanguage.define(hledgerStreamParser);

/** One mark per token style the tokenizer emits, styled in styles.css. */
const TOKEN_MARKS: Record<string, Decoration> = Object.fromEntries(
	['atom', 'comment', 'keyword', 'number', 'operator', 'propertyName'].map((name) => [
		name,
		Decoration.mark({ class: `hledger-tok-${name}` }),
	]),
);

function tokenDecorations(view: EditorView): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const tree = syntaxTree(view.state);
	let end = 0;
	for (const { from, to } of view.visibleRanges) {
		tree.iterate({
			from,
			to,
			enter: (node) => {
				const mark = TOKEN_MARKS[node.name];
				if (!mark || node.from < end) return;
				builder.add(node.from, node.to, mark);
				end = node.to;
			},
		});
	}
	return builder.finish();
}

/**
 * Colors tokens by the name of their syntax node. CodeMirror's usual
 * syntaxHighlighting() cannot be used here: the StreamLanguage that Obsidian ships
 * does not attach standard highlight tags to its tokens.
 */
const tokenHighlighter = ViewPlugin.fromClass(
	class {
		decorations: DecorationSet;

		constructor(view: EditorView) {
			this.decorations = tokenDecorations(view);
		}

		update(update: ViewUpdate): void {
			if (
				update.docChanged ||
				update.viewportChanged ||
				syntaxTree(update.startState) !== syntaxTree(update.state)
			) {
				this.decorations = tokenDecorations(update.view);
			}
		}
	},
	{ decorations: (plugin) => plugin.decorations },
);

/** Lightweight syntax highlighting for hledger journals. */
export const hledgerHighlighting: Extension = [hledgerLanguage, tokenHighlighter];
