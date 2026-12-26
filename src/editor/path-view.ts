import { ItemView, Notice, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import type HledgerPlugin from '../main';
import { addEditorActions } from './actions';
import { JournalEditor } from './journal-editor';

export const VIEW_TYPE_JOURNAL_PATH = 'hledger-journal-path';

const SAVE_DELAY_MS = 1000;

/**
 * Text editor for a journal file Obsidian does not index: one outside the vault
 * (desktop only) or in a hidden folder. Reads and writes by path through JournalIO.
 */
export class JournalPathView extends ItemView {
	private plugin: HledgerPlugin;
	private editor: JournalEditor;
	private editorEl: HTMLElement;
	private messageEl: HTMLElement;
	private path = '';
	/** Content as last read from or written to disk; null while nothing is loaded. */
	private lastSaved: string | null = null;
	private saveTimer: number | null = null;
	private pending: Promise<void> = Promise.resolve();

	constructor(leaf: WorkspaceLeaf, plugin: HledgerPlugin) {
		super(leaf);
		this.plugin = plugin;
		this.contentEl.addClass('hledger-editor-view');
		this.messageEl = this.contentEl.createDiv({ cls: 'hledger-empty' });
		this.messageEl.hide();
		this.editorEl = this.contentEl.createDiv({ cls: 'hledger-editor' });
		this.editor = new JournalEditor(this.editorEl, () => this.scheduleSave());
		addEditorActions(this, plugin, this.editor);
	}

	getViewType(): string {
		return VIEW_TYPE_JOURNAL_PATH;
	}

	getIcon(): string {
		return 'scroll-text';
	}

	getDisplayText(): string {
		return this.path ? this.path.slice(this.path.lastIndexOf('/') + 1) : 'Journal';
	}

	getState(): Record<string, unknown> {
		return { path: this.path };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const path = (state as { path?: unknown } | null)?.path;
		if (typeof path === 'string' && path !== this.path) {
			await this.save();
			this.path = path;
			// The header title was filled in before the path was known.
			this.containerEl.find('.view-header-title')?.setText(this.getDisplayText());
			await this.loadFromDisk();
		}
		await super.setState(state, result);
	}

	async onClose(): Promise<void> {
		await this.save();
		this.editor.destroy();
	}

	private get dirty(): boolean {
		return this.lastSaved !== null && this.editor.getValue() !== this.lastSaved;
	}

	private async loadFromDisk(): Promise<void> {
		try {
			const text = await this.plugin.io.read(this.path);
			this.lastSaved = text;
			this.editor.setValue(text, true);
			this.messageEl.hide();
			this.editorEl.show();
		} catch (err) {
			this.lastSaved = null;
			this.editorEl.hide();
			this.messageEl.setText(`Could not read ${this.path} — ${String(err)}`);
			this.messageEl.show();
		}
	}

	/** Pick up a change made on disk, unless there are unsaved edits here. */
	async syncFromDisk(): Promise<void> {
		if (!this.path || this.dirty) return;
		if (this.lastSaved === null) {
			await this.loadFromDisk();
			return;
		}
		try {
			const text = await this.plugin.io.read(this.path);
			if (this.dirty || text === this.lastSaved) return;
			this.lastSaved = text;
			this.editor.setValue(text, false);
		} catch {
			// The file went away; keep what is on screen.
		}
	}

	private scheduleSave(): void {
		if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
		this.saveTimer = window.setTimeout(() => void this.save(), SAVE_DELAY_MS);
	}

	/** Write unsaved edits to disk now. Saves run one at a time, in order. */
	save(): Promise<void> {
		if (this.saveTimer !== null) {
			window.clearTimeout(this.saveTimer);
			this.saveTimer = null;
		}
		this.pending = this.pending.then(() => this.write());
		return this.pending;
	}

	private async write(): Promise<void> {
		if (!this.dirty) return;
		const previous = this.lastSaved;
		const text = this.editor.getValue();
		this.lastSaved = text;
		try {
			await this.plugin.io.write(this.path, text);
			this.plugin.refreshViews();
		} catch (err) {
			this.lastSaved = previous;
			new Notice(`Hledger: failed to save ${this.path} — ${String(err)}`);
		}
	}
}
