import { Annotation, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, redo, undo } from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import { hledgerHighlighting } from './highlight';
import { INDENT, journalKeymap } from './keys';

/** Marks content replaced by the plugin (file loads), as opposed to user edits. */
const programmatic = Annotation.define<boolean>();

/**
 * Plain-text journal editor: a CodeMirror instance (the one Obsidian itself ships,
 * so it behaves the same on desktop and mobile) with hledger syntax highlighting.
 */
export class JournalEditor {
	private view: EditorView;
	private onChange: () => void;
	/** Line ending of the loaded file, preserved on save. */
	private lineBreak = '\n';

	constructor(parent: HTMLElement, onChange: () => void) {
		this.onChange = onChange;
		this.view = new EditorView({ parent, state: this.createState('') });
	}

	private createState(doc: string): EditorState {
		const extensions: Extension[] = [
			history(),
			keymap.of([...journalKeymap, ...defaultKeymap, ...historyKeymap]),
			indentUnit.of(INDENT),
			EditorState.tabSize.of(INDENT.length),
			EditorView.lineWrapping,
			hledgerHighlighting,
			EditorView.updateListener.of((update) => {
				if (!update.docChanged) return;
				const fromUser = update.transactions.some(
					(tr) => tr.docChanged && !tr.annotation(programmatic),
				);
				if (fromUser) this.onChange();
			}),
		];
		return EditorState.create({ doc, extensions });
	}

	getValue(): string {
		const { doc } = this.view.state;
		return doc.sliceString(0, doc.length, this.lineBreak);
	}

	/**
	 * Replace the content without reporting a change. `reset` starts over (another
	 * file): it drops the undo history and the cursor; otherwise both are kept.
	 */
	setValue(text: string, reset: boolean): void {
		if (!reset && text === this.getValue()) return;
		this.lineBreak = text.includes('\r\n') ? '\r\n' : '\n';
		if (reset) {
			this.view.setState(this.createState(text));
			return;
		}
		const { state } = this.view;
		const next = state.toText(text);
		const { anchor, head } = state.selection.main;
		this.view.dispatch({
			changes: { from: 0, to: state.doc.length, insert: next },
			selection: {
				anchor: Math.min(anchor, next.length),
				head: Math.min(head, next.length),
			},
			annotations: programmatic.of(true),
		});
	}

	undo(): void {
		undo(this.view);
	}

	redo(): void {
		redo(this.view);
	}

	focus(): void {
		this.view.focus();
	}

	destroy(): void {
		this.view.destroy();
	}
}
