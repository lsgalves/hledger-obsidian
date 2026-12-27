import { parseLedgerToCooked, type Cooked } from 'hledger-parser';
import { parseAmount } from './amount';
import { splitTransactions } from './chunks';
import type { Journal, Posting, Transaction } from './types';

/** Describes where a line of the (include-inlined) source came from. */
export type DescribeLine = (line: number) => string;

const MAX_QUOTED = 60;

function quote(text: string): string {
	return text.length > MAX_QUOTED ? `${text.slice(0, MAX_QUOTED)}…` : text;
}

/** Parse one transaction, or return null when the parser cannot read it. */
function parseChunk(text: string): Cooked.Transaction | null {
	try {
		const result = parseLedgerToCooked(text);
		if (result.lexErrors.length > 0 || result.parseErrors.length > 0) return null;
		const txns = result.cookedJournal.transactions;
		return txns.length === 1 ? (txns[0] ?? null) : null;
	} catch {
		// The parser throws (instead of reporting) on some inputs.
		return null;
	}
}

/**
 * Parse hledger source into a normalized, sorted domain Journal. Never throws:
 * a transaction the parser cannot read is skipped and reported in `errors`.
 */
export function buildModel(
	source: string,
	describeLine: DescribeLine = (line) => `line ${line}`,
): Journal {
	const { chunks, unknown } = splitTransactions(source);
	const errors: { line: number; message: string }[] = unknown.map((u) => ({
		line: u.line,
		message: `Ignored an unrecognized line at ${describeLine(u.line)}: ${quote(u.text)}`,
	}));
	const parsed: Cooked.Transaction[] = [];
	for (const chunk of chunks) {
		const txn = parseChunk(chunk.text);
		if (txn) parsed.push(txn);
		else
			errors.push({
				line: chunk.line,
				message: `Skipped a transaction that could not be parsed at ${describeLine(chunk.line)}: ${quote(chunk.header)}`,
			});
	}
	errors.sort((a, b) => a.line - b.line);

	const transactions: Transaction[] = [];
	const commodities = new Set<string>();
	const accounts = new Set<string>();

	for (const txn of parsed) {
		const date = new Date(txn.date.year, txn.date.month - 1, txn.date.day);
		const description =
			typeof txn.description === 'string'
				? txn.description
				: [txn.description.payee, txn.description.memo]
						.filter((s) => s)
						.join(' | ');

		const explicit: Posting[] = [];
		const elided: { account: string; parts: string[] }[] = [];

		for (const p of txn.postings) {
			const parts = p.account.name;
			const account = parts.join(':');
			accounts.add(account);
			if (p.amount) {
				const commodity = p.amount.commodity ?? '';
				commodities.add(commodity);
				explicit.push({
					account,
					parts,
					commodity,
					amount: parseAmount(p.amount.number, p.amount.sign),
				});
			} else {
				elided.push({ account, parts });
			}
		}

		const postings: Posting[] = [...explicit];
		if (elided.length > 0) {
			const sums = new Map<string, number>();
			for (const p of explicit) {
				sums.set(p.commodity, (sums.get(p.commodity) ?? 0) + p.amount);
			}
			for (const e of elided) {
				for (const [commodity, sum] of sums) {
					if (sum === 0) continue;
					postings.push({
						account: e.account,
						parts: e.parts,
						commodity,
						amount: -sum,
					});
				}
			}
		}

		transactions.push({ date, description, status: txn.status, postings });
	}

	transactions.sort((a, b) => a.date.getTime() - b.date.getTime());

	return {
		transactions,
		commodities: [...commodities].sort(),
		accounts: [...accounts].sort(),
		errors: errors.map((e) => e.message),
	};
}
