import { describe, expect, it } from 'vitest';
import { buildModel } from '../src/model';

// Valid hledger that hledger-parser rejects, crashes on, or stops reading at.
// Most of these came out of issue #1.

const TXN = `2026-03-01 Test
    assets:cash     10 AUD
    equity:u
`;

/** One transaction whose first posting carries `amount`. */
const withAmount = (amount: string): string =>
	`2026-03-01 Test\n    a:b   ${amount}\n    equity:u\n`;

describe('amounts the parser cannot lex', () => {
	it.each([
		['1 ETH', 1, 'ETH'],
		['0.5 ETH', 0.5, 'ETH'],
		['-2 eth', -2, 'eth'],
		['100.00 EGP', 100, 'EGP'],
		['10 EUR', 10, 'EUR'],
		['1,50 EUR', 1.5, 'EUR'],
		['1.234,56 EUR', 1234.56, 'EUR'],
		['1 000,00 EUR', 1000, 'EUR'],
		['-1,000. AUD', -1000, 'AUD'],
		['.5 AUD', 0.5, 'AUD'],
		['-.5 AUD', -0.5, 'AUD'],
		['$.50', 0.5, '$'],
		['1 BTC {100 AUD}', 1, 'BTC'],
		['1 BTC {{100 AUD}}', 1, 'BTC'],
		['1 BTC {=100 AUD} [2026-01-01]', 1, 'BTC'],
		['1 BTC @ 2 ETH', 1, 'BTC'],
		['1 AUD = 5 ETH', 1, 'AUD'],
		// Already fine; must stay that way.
		['ETH 1', 1, 'ETH'],
		['1 "ETH"', 1, 'ETH'],
		['1 HEX', 1, 'HEX'],
		['R$ 1.234,56', 1234.56, 'R$'],
	])('reads "%s"', (amount, value, commodity) => {
		const j = buildModel(withAmount(amount));
		expect(j.errors).toEqual([]);
		expect(j.transactions).toHaveLength(1);
		const posting = j.transactions[0]!.postings[0]!;
		expect(posting.amount).toBe(value);
		expect(posting.commodity).toBe(commodity);
	});

	it('leaves account names and comments alone', () => {
		const j = buildModel(
			`2026-03-01 Test\n    expenses:10 Euros {x}  3 EUR  ; paid 5 EUR .5\n    equity:u\n`,
		);
		expect(j.errors).toEqual([]);
		expect(j.transactions[0]!.postings[0]).toMatchObject({
			account: 'expenses:10 Euros {x}',
			amount: 3,
			commodity: 'EUR',
		});
	});
});

describe('layout the parser cannot read', () => {
	it.each([
		['a blank line at the top', `\n${TXN}`, 1],
		['several blank lines at the top', `\n\n\n${TXN}`, 1],
		['a line holding only blanks', `${TXN}    \n${TXN}`, 2],
		['a line holding only a tab', `${TXN}\t\n${TXN}`, 2],
		['no final newline', TXN.trimEnd(), 1],
		['a last comment line with no newline', `${TXN}; end`, 1],
		['Windows line endings', `${TXN}  \n${TXN}`.replace(/\n/g, '\r\n'), 2],
		['a byte order mark', `\uFEFF${TXN}`, 1],
		['postings indented by one space', TXN.replace(/^ {4}/gm, ' '), 1],
		['postings indented by a tab', TXN.replace(/^ {4}/gm, '\t'), 1],
		['transactions with no blank line between', `${TXN}${TXN}`, 2],
		['a block comment', `comment\n2020-01-01 no\n  a  1\nend comment\n${TXN}`, 1],
		['an unterminated block comment', `${TXN}comment\n2020-01-01 no\n`, 1],
	])('reads a journal with %s', (_name, source, count) => {
		const j = buildModel(source);
		expect(j.errors).toEqual([]);
		expect(j.transactions).toHaveLength(count);
	});
});

describe('directives and rules', () => {
	it.each([
		'decimal-mark .',
		'alias checking = assets:bank',
		'payee Some payee',
		'tag project',
		'N AUD',
		'D 1,000.00 AUD',
		'commodity 1 000,00 EUR',
		'commodity 1,000.00 EGP',
		'commodity AUD\n    format 1,000.00 AUD  ; sample',
		'commodity kwh\n  ;note electricity',
		'commodity "BEP.UN"',
		'account assets:cash\n    note the wallet',
		'account assets:cash  ; type: A',
		'P 2026-01-01 BTC 30 ETH',
		'P 2026-01-01 00:00:00 BTC 100 AUD',
		'apply account business',
		'~ monthly\n    expenses:rent  1000 AUD\n    assets:bank',
		'= expenses\n    (budget)  *-1',
		'i 2026-03-01 09:00:00 work\no 2026-03-01 10:00:00',
	])('does not lose the transactions around "%s"', (directive) => {
		const j = buildModel(`${directive}\n\n${TXN}\n${directive}\n${TXN}`);
		expect(j.errors).toEqual([]);
		expect(j.transactions).toHaveLength(2);
	});

	it('applies the default year to dates written without one', () => {
		const j = buildModel(`Y 2021\n\n03-05 A\n    a  1\n    b\n\nyear 2022\n3/6 B\n    a  1\n    b\n`);
		expect(j.errors).toEqual([]);
		expect(j.transactions.map((t) => t.date)).toEqual([
			new Date(2021, 2, 5),
			new Date(2022, 2, 6),
		]);
	});
});

describe('transactions the parser cannot read', () => {
	const BAD = `2026-03-02 Broken\n    assets:cash     10 AUD @\n    equity:u\n`;

	it('skips only the bad transaction and says where it is', () => {
		const j = buildModel(`${TXN}\n${BAD}\n${TXN}`);
		expect(j.transactions).toHaveLength(2);
		expect(j.errors).toEqual([
			'Skipped a transaction that could not be parsed at line 5: 2026-03-02 Broken',
		]);
	});

	it('uses the given line description', () => {
		const j = buildModel(BAD, (line) => `sub.journal line ${line + 10}`);
		expect(j.errors[0]).toContain('at sub.journal line 11:');
	});

	it('reports top-level lines it does not recognize', () => {
		const j = buildModel(`${TXN}\nJan 5 coffee\n    a  1\n    b\n`);
		expect(j.transactions).toHaveLength(1);
		expect(j.errors).toEqual(['Ignored an unrecognized line at line 5: Jan 5 coffee']);
	});
});
