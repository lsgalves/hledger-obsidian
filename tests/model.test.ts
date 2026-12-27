import { describe, expect, it } from 'vitest';
import { buildModel } from '../src/model';

const SAMPLE = `2026-01-05 Salário
    assets:bank          7700.00 BRL
    income:salary

2026/01/10 * Mercado
    expenses:food:groceries    240,50 BRL
    assets:bank
`;

describe('buildModel', () => {
	it('parses a journal whose last line has no newline', () => {
		const j = buildModel(SAMPLE.trimEnd());
		expect(j.errors).toEqual([]);
		expect(j.transactions).toHaveLength(2);
	});

	it('parses a journal with lines holding only blanks', () => {
		const j = buildModel(SAMPLE.replace('\n\n', '\n    \n') + '\t \n        ');
		expect(j.errors).toEqual([]);
		expect(j.transactions).toHaveLength(2);
	});

	it.each(['', '\n', '  \n\n\t'])('parses an empty journal (%j)', (source) => {
		const j = buildModel(source);
		expect(j.errors).toEqual([]);
		expect(j.transactions).toEqual([]);
	});

	it('parses transactions sorted by date', () => {
		const j = buildModel(SAMPLE);
		expect(j.errors).toEqual([]);
		expect(j.transactions).toHaveLength(2);
		expect(j.transactions[0]!.date).toEqual(new Date(2026, 0, 5));
		expect(j.transactions[0]!.description).toBe('Salário');
		expect(j.transactions[1]!.status).toBe('cleared');
	});

	it('infers the elided posting amount per commodity', () => {
		const j = buildModel(SAMPLE);
		// Salário: income:salary is elided → -(7700) BRL
		const salary = j.transactions[0]!.postings.find(
			(p) => p.account === 'income:salary',
		);
		expect(salary).toBeDefined();
		expect(salary!.amount).toBe(-7700);
		expect(salary!.commodity).toBe('BRL');
		// Mercado: assets:bank elided → -(240.5) BRL
		const bank = j.transactions[1]!.postings.find(
			(p) => p.account === 'assets:bank',
		);
		expect(bank!.amount).toBe(-240.5);
	});

	it('collects distinct commodities and accounts', () => {
		const j = buildModel(SAMPLE);
		expect(j.commodities).toEqual(['BRL']);
		expect(j.accounts).toContain('expenses:food:groceries');
		expect(j.accounts).toContain('income:salary');
	});

	it('parses a number-first commodity directive format sample', () => {
		const j = buildModel(`commodity 1,000.00 EGP

2026-01-01 Test
    assets:cash     EGP 100.00
    equity:u        EGP -100.00
`);
		expect(j.errors).toEqual([]);
		expect(j.transactions).toHaveLength(1);
		expect(j.commodities).toEqual(['EGP']);
	});

	it('parses number-first D directives and format subdirectives', () => {
		const j = buildModel(`D 1,000.00 BRL

commodity EGP
  format 1,000.00 EGP  ; display sample

2026-01-01 Test
    assets:cash     EGP 100.00
    equity:u
`);
		expect(j.errors).toEqual([]);
		expect(j.transactions).toHaveLength(1);
	});
});
