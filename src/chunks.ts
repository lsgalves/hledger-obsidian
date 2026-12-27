/**
 * Splits journal source into one piece per transaction, so that a construct the
 * parser cannot handle costs one transaction instead of the whole journal.
 *
 * hledger-parser throws or stops reading on many things hledger accepts, and
 * the dashboard only needs transactions. So directives, rules and comments are
 * never sent to the parser, and each transaction is rewritten into the subset of
 * the syntax the parser is known to handle.
 */

export interface TxnChunk {
	/** 1-based line of the transaction header in the source. */
	line: number;
	/** The header line as written, for messages. */
	header: string;
	/** Parser-ready text: optional year directive, header, indented lines. */
	text: string;
}

export interface SplitResult {
	chunks: TxnChunk[];
	/** Top-level lines that are neither a transaction, a comment nor a directive. */
	unknown: { line: number; text: string }[];
}

const INDENT = '    ';
const YEAR_RE = /^(?:Y|year|apply year)\s*(\d{4,5})\b/;
const YEARLESS_DATE_RE = /^\d{1,2}[-/.]\d{1,2}(?![-/.\d])/;

// Everything hledger reads at the start of a line besides transactions: its own
// directives, periodic (~) and auto posting (=) rules, timeclock entries, and
// the Ledger directives it accepts and ignores.
const DIRECTIVE_RE =
	/^(?:[~=]|--|(?:account|alias|commodity|decimal-mark|include|!include|payee|tag|year|assert|bucket|capture|check|define|eval|expr|python|value|apply (?:account|year|fixed|tag)|end(?: aliases| tag| apply (?:account|year|fixed|tag))?|[ACDNPYbhio])(?=\s|$))/;

// "{100 AUD}", "{{100 AUD}}", "{=100 AUD}" and a following "[2026-01-01]".
const LOT_RE = /\{\{?[^}]*\}?\}(?:[ \t]*\[[^\]]*\])?/g;
const LEADING_DOT_RE = /(^|[^\d.,])\.(?=\d)/g;
// The parser's number token swallows a following "E" as an exponent mark, so
// "1 ETH" or "10 EUR" never lex. A quoted commodity is read correctly.
const E_COMMODITY_RE = /(\d[.,]?[ \t]+)([Ee][a-zA-Z\p{Sc}]*)(?![\w"])/gu;

function normalizeAmount(amount: string): string {
	return amount
		.replace(LOT_RE, '')
		.replace(LEADING_DOT_RE, '$10.')
		.replace(E_COMMODITY_RE, '$1"$2"');
}

/** Rewrite one indented transaction line (a posting or a comment). */
function normalizeIndentedLine(line: string): string {
	const body = line.trim();
	if (body.startsWith(';')) return INDENT + body;
	// The account ends at the first run of two or more blanks.
	const m = body.match(/^(.+?)([ \t]{2,})(.*)$/);
	if (!m) return INDENT + body;
	const [, account = '', gap = '', rest = ''] = m;
	const semi = rest.indexOf(';');
	const amount = semi < 0 ? rest : rest.slice(0, semi);
	const comment = semi < 0 ? '' : rest.slice(semi);
	return INDENT + account + gap + normalizeAmount(amount) + comment;
}

export function splitTransactions(source: string): SplitResult {
	const chunks: TxnChunk[] = [];
	const unknown: SplitResult['unknown'] = [];
	let current: { line: number; header: string; lines: string[] } | null = null;
	let year: string | null = null;
	let inBlockComment = false;

	const close = (): void => {
		if (!current) return;
		chunks.push({
			line: current.line,
			header: current.header,
			text: current.lines.join('\n') + '\n',
		});
		current = null;
	};

	const lines = source.replace(/^\uFEFF/, '').split('\n');
	for (let i = 0; i < lines.length; i++) {
		const line = (lines[i] ?? '').replace(/\s+$/, '');
		if (inBlockComment) {
			if (line === 'end comment') inBlockComment = false;
			continue;
		}
		if (line === '') {
			close();
			continue;
		}
		if (/^[ \t]/.test(line)) {
			// Indented lines outside a transaction belong to a directive.
			if (current) current.lines.push(normalizeIndentedLine(line));
			continue;
		}
		close();
		if (/^[;#*]/.test(line)) continue;
		if (line === 'comment') {
			inBlockComment = true;
			continue;
		}
		if (/^\d/.test(line)) {
			const head =
				year && YEARLESS_DATE_RE.test(line) ? [`Y ${year}`, line] : [line];
			current = { line: i + 1, header: line, lines: head };
			continue;
		}
		const y = line.match(YEAR_RE);
		if (y?.[1]) year = y[1];
		else if (!DIRECTIVE_RE.test(line)) unknown.push({ line: i + 1, text: line });
	}
	close();
	return { chunks, unknown };
}
