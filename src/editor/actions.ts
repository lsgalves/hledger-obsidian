import { type ItemView, Platform } from 'obsidian';
import type HledgerPlugin from '../main';
import type { JournalEditor } from './journal-editor';

/** Header actions shared by both journal editor views. */
export function addEditorActions(
	view: ItemView,
	plugin: HledgerPlugin,
	editor: JournalEditor,
): void {
	view.addAction('wallet', 'Open dashboard', () => {
		void plugin.activateView();
	});
	// Touch keyboards have no undo shortcut.
	if (Platform.isMobile) {
		view.addAction('redo-2', 'Redo', () => editor.redo());
		view.addAction('undo-2', 'Undo', () => editor.undo());
	}
}
