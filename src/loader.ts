export type ReadFile = (path: string) => Promise<string>;

export interface LoadResult {
	source: string;
	missingIncludes: string[];
	files: string[]; // every file successfully read, entry first, includes in order
	/** Names where a 1-based line of `source` came from, for messages. */
	describeLine: (line: number) => string;
}

/** A run of consecutive `source` lines that came from consecutive file lines. */
interface Segment {
	at: number; // 0-based index of the run's first line in `source`
	file: string;
	line: number; // 1-based line of that first line in `file`
}

const WINDOWS_DRIVE_RE = /^[A-Za-z]:[\\/]/;

/** True for a filesystem path outside the vault: POSIX-absolute, Windows drive, or ~/. */
export function isExternalPath(path: string): boolean {
	return path.startsWith('/') || path.startsWith('~/') || WINDOWS_DRIVE_RE.test(path);
}

/** Resolve a (possibly relative) include path against the including file, POSIX-style. */
export function resolveIncludePath(fromFile: string, includePath: string): string {
	if (isExternalPath(includePath)) {
		// Filesystem-absolute when the journal lives outside the vault,
		// vault-root-relative when it lives inside.
		return isExternalPath(fromFile) ? includePath : includePath.replace(/^\/+/, '');
	}
	const dir = fromFile.includes('/')
		? fromFile.slice(0, fromFile.lastIndexOf('/'))
		: '';
	const root = fromFile.startsWith('/') ? '/' : '';
	const segments = (dir ? dir.split('/') : []).concat(includePath.split('/'));
	const out: string[] = [];
	for (const seg of segments) {
		if (seg === '' || seg === '.') continue;
		if (seg === '..') {
			out.pop();
			continue;
		}
		out.push(seg);
	}
	return root + out.join('/');
}

const INCLUDE_RE = /^\s*!?include\s+(.+?)\s*$/;

/** Read `entryPath` and inline all `include` directives recursively into one string. */
export async function loadJournal(
	entryPath: string,
	read: ReadFile,
): Promise<LoadResult> {
	const missingIncludes: string[] = [];
	const files: string[] = [];
	const visiting = new Set<string>();
	const lines: string[] = [];
	const segments: Segment[] = [];

	async function inline(path: string): Promise<void> {
		if (visiting.has(path)) {
			lines.push(''); // cycle guard
			return;
		}
		visiting.add(path);
		let content: string;
		try {
			content = await read(path);
		} catch {
			missingIncludes.push(path);
			visiting.delete(path);
			lines.push('');
			return;
		}
		files.push(path);
		const fileLines = content.split('\n');
		let resumed = true; // the next line of this file starts a new segment
		for (let i = 0; i < fileLines.length; i++) {
			const line = fileLines[i] ?? '';
			const m = line.match(INCLUDE_RE);
			if (m && m[1] !== undefined) {
				await inline(resolveIncludePath(path, m[1].trim()));
				resumed = true;
				continue;
			}
			if (resumed) {
				segments.push({ at: lines.length, file: path, line: i + 1 });
				resumed = false;
			}
			lines.push(line);
		}
		visiting.delete(path);
	}

	await inline(entryPath);

	const describeLine = (line: number): string => {
		let seg: Segment | undefined;
		for (const s of segments) {
			if (s.at > line - 1) break;
			seg = s;
		}
		if (!seg) return `line ${line}`;
		const fileLine = seg.line + (line - 1 - seg.at);
		return files.length > 1 ? `${seg.file} line ${fileLine}` : `line ${fileLine}`;
	};

	return { source: lines.join('\n'), missingIncludes, files, describeLine };
}
