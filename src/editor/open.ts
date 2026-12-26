import { Notice, Platform } from 'obsidian';
import type HledgerPlugin from '../main';
import { isExternalPath } from '../loader';
import { VIEW_TYPE_JOURNAL_FILE } from './file-view';
import { VIEW_TYPE_JOURNAL_PATH } from './path-view';

/** Open a journal file (main or included) as text, reusing a tab already showing it. */
export async function openJournalEditor(
	plugin: HledgerPlugin,
	path: string,
): Promise<void> {
	const { workspace, vault } = plugin.app;
	const external = isExternalPath(path);
	if (external && !Platform.isDesktop) {
		new Notice('Hledger: journal files outside the vault are desktop-only.');
		return;
	}
	// Files Obsidian indexes get its native file view; anything else is edited by path.
	const file = external ? null : vault.getFileByPath(path);
	const type = file ? VIEW_TYPE_JOURNAL_FILE : VIEW_TYPE_JOURNAL_PATH;
	const state = file ? { file: file.path } : { path };

	for (const leaf of workspace.getLeavesOfType(type)) {
		const open = leaf.getViewState().state;
		if (open?.file === path || open?.path === path) {
			await workspace.revealLeaf(leaf);
			return;
		}
	}
	const leaf = workspace.getLeaf('tab');
	await leaf.setViewState({ type, state, active: true });
	await workspace.revealLeaf(leaf);
}
