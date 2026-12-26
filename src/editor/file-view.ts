import { TextFileView, type WorkspaceLeaf } from 'obsidian';
import type HledgerPlugin from '../main';
import { addEditorActions } from './actions';
import { JournalEditor } from './journal-editor';

export const VIEW_TYPE_JOURNAL_FILE = 'hledger-journal-file';

/** File extensions opened as journals from the file explorer. */
export const JOURNAL_EXTENSIONS = ['journal', 'ledger'];

/**
 * Text editor for a journal file inside the vault. Obsidian's TextFileView does the
 * loading, debounced saving, and reloading when the file changes underneath.
 */
export class JournalFileView extends TextFileView {
	private editor: JournalEditor;

	constructor(leaf: WorkspaceLeaf, plugin: HledgerPlugin) {
		super(leaf);
		this.contentEl.addClass('hledger-editor-view');
		this.editor = new JournalEditor(
			this.contentEl.createDiv({ cls: 'hledger-editor' }),
			() => this.requestSave(),
		);
		addEditorActions(this, plugin, this.editor);
	}

	getViewType(): string {
		return VIEW_TYPE_JOURNAL_FILE;
	}

	getIcon(): string {
		return 'scroll-text';
	}

	/** Lets one tab move between journal files without rebuilding the view. */
	canAcceptExtension(extension: string): boolean {
		return JOURNAL_EXTENSIONS.includes(extension);
	}

	getViewData(): string {
		return this.editor.getValue();
	}

	setViewData(data: string, clear: boolean): void {
		this.editor.setValue(data, clear);
	}

	clear(): void {
		this.editor.setValue('', true);
	}

	async onClose(): Promise<void> {
		await super.onClose();
		this.editor.destroy();
	}
}
