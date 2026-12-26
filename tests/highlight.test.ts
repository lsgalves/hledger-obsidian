import { describe, expect, it } from 'vitest';
import { StringStream } from '@codemirror/language';
import { hledgerStreamParser } from '../src/editor/highlight';

/** Tokenize whole lines; returns the styled tokens of each line as [text, style]. */
function tokenize(source: string): [string, string][][] {
	const state = hledgerStreamParser.startState();
	return source.split('\n').map((line) => {
		const stream = new StringStream(line, 4, 4);
		const tokens: [string, string][] = [];
		while (!stream.eol()) {
			stream.start = stream.pos;
			const style = hledgerStreamParser.token(stream, state);
			// A token that consumes nothing would hang the editor.
			expect(stream.pos).toBeGreaterThan(stream.start);
			if (style) tokens.push([stream.current(), style]);
		}
		return tokens;
	});
}

describe('hledger highlighting', () => {
	it('marks the date, status and trailing comment of a transaction header', () => {
		expect(tokenize('2026-01-05 * (123) Mercado ; semana')).toEqual([
			[
				['2026-01-05', 'atom'],
				['*', 'operator'],
				['; semana', 'comment'],
			],
		]);
	});

	it('marks a secondary date', () => {
		expect(tokenize('2026/01/05=2026/01/07 ! Aluguel')[0]).toEqual([
			['2026/01/05', 'atom'],
			['=2026/01/07', 'atom'],
			['!', 'operator'],
		]);
	});

	it('does not treat a later * in the description as a status', () => {
		expect(tokenize('2026-01-05 Pizza * 2')[0]).toEqual([['2026-01-05', 'atom']]);
	});

	it('splits a posting into account and amount', () => {
		expect(tokenize('    expenses:food market  BRL 1.234,56 ; note')[0]).toEqual([
			['expenses:food market', 'propertyName'],
			['1.234,56', 'number'],
			['; note', 'comment'],
		]);
	});

	it('handles negative amounts, costs and balance assertions', () => {
		expect(tokenize('    assets:broker  -10 AAPL @ $150.00 = 5 AAPL')[0]).toEqual([
			['assets:broker', 'propertyName'],
			['-10', 'number'],
			['@', 'operator'],
			['150.00', 'number'],
			['=', 'operator'],
			['5', 'number'],
		]);
	});

	it('marks a posting status and an amountless posting', () => {
		expect(tokenize('    * assets:bank')[0]).toEqual([
			['*', 'operator'],
			['assets:bank', 'propertyName'],
		]);
	});

	it('marks comment lines and indented comments', () => {
		expect(tokenize('; top\n# hash\n* org\n    ; posting comment')).toEqual([
			[['; top', 'comment']],
			[['# hash', 'comment']],
			[['* org', 'comment']],
			[['; posting comment', 'comment']],
		]);
	});

	it('marks block comments until end comment', () => {
		const lines = tokenize('comment\n2026-01-01 not a date\nend comment\n2026-01-02 x');
		expect(lines[0]).toEqual([['comment', 'comment']]);
		expect(lines[1]).toEqual([['2026-01-01 not a date', 'comment']]);
		expect(lines[2]).toEqual([['end comment', 'comment']]);
		expect(lines[3]).toEqual([['2026-01-02', 'atom']]);
	});

	it('marks directives, and the account name of an account directive', () => {
		expect(tokenize('account assets:bank  ; type: A')[0]).toEqual([
			['account', 'keyword'],
			['assets:bank', 'propertyName'],
			['; type: A', 'comment'],
		]);
		expect(tokenize('include 2026.journal')[0]).toEqual([['include', 'keyword']]);
		expect(tokenize('P 2026-01-01 USD 5,50 BRL')[0]).toEqual([['P', 'keyword']]);
		expect(tokenize('~ monthly')[0]).toEqual([['~', 'keyword']]);
	});

	it('does not mistake ordinary words for directives', () => {
		expect(tokenize('accounting notes')[0]).toEqual([]);
		expect(tokenize('Payment')[0]).toEqual([]);
	});
});
