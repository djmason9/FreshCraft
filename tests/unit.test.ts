import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { toCents, money } from '../src/lib/money';
import { addMonths, lastQuarter } from '../src/lib/dates';
import { nextOccurrence } from '../src/lib/server/recurring';
import { detectKind, normalizeDate, parseExpensesCsv } from '../src/lib/server/import/freshbooks';
import { isGeneralSub } from '../src/lib/server/repos/categories';

describe('money', () => {
	it('parses amounts to integer cents without float drift', () => {
		expect(toCents('1,034.10')).toBe(103410);
		expect(toCents('0.1')).toBe(10);
		expect(toCents('12345.67')).toBe(1234567);
		expect(toCents('(5.00)')).toBe(-500);
		expect(toCents('$12.99')).toBe(1299);
	});
	it('formats', () => expect(money(1234567)).toBe('$12,345.67'));
});

describe('dates', () => {
	it('clamps month ends and keeps the anchor day', () => {
		expect(addMonths('2026-01-31', 1, 31)).toBe('2026-02-28');
		expect(addMonths('2026-02-28', 1, 31)).toBe('2026-03-31');
		expect(addMonths('2024-01-31', 1, 31)).toBe('2024-02-29');
	});
	it('last quarter', () => {
		expect(lastQuarter('2026-12-13')).toMatchObject({ from: '2026-07-01', to: '2026-09-30' });
		expect(lastQuarter('2026-02-01')).toMatchObject({ from: '2025-10-01', to: '2025-12-31' });
	});
	it('normalizes CSV dates', () => {
		expect(normalizeDate('12/7/2026')).toBe('2026-12-07');
		expect(normalizeDate('2026-12-07')).toBe('2026-12-07');
		expect(normalizeDate('nope')).toBeNull();
	});
});

describe('recurring schedule', () => {
	it('monthly on the 31st stays at month end', () => {
		let d = '2026-01-31';
		const out = [];
		for (let i = 0; i < 4; i++) out.push((d = nextOccurrence('monthly', d, 31)));
		expect(out).toEqual(['2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
	});
	it('weekly and yearly', () => {
		expect(nextOccurrence('weekly', '2026-12-28', 28)).toBe('2027-01-04');
		expect(nextOccurrence('yearly', '2024-02-29', 29)).toBe('2025-02-28');
	});
});

describe('FreshBooks CSV parsing', () => {
	const text = readFileSync('examples/freshbooks-expenses-sample.csv', 'utf8');
	it('detects expenses', () => expect(detectKind(text)).toBe('expenses'));
	it('parses rows, taxes and thousands separators', () => {
		const { rows, errors } = parseExpensesCsv(text);
		expect(errors).toEqual([]);
		expect(rows).toHaveLength(5);
		expect(rows[4].amountCents).toBe(103410);
		expect(rows[3].taxes).toEqual([{ name: 'Sales Tax', amountCents: 120 }]);
	});
	it('treats "(general)" subcategories as the parent', () => {
		expect(isGeneralSub('Advertising', 'Advertising (general)')).toBe(true);
		expect(isGeneralSub('Advertising', '')).toBe(true);
		expect(isGeneralSub('Contractors', 'Print Vendor')).toBe(false);
	});
});

describe('merchant suggestions', async () => {
	const { rankMerchants } = await import('../src/lib/merchants');
	const o = (name: string, count: number, last: string | null = '2026-01-01') => ({ name, categoryId: null, count, last });
	const all = [o('Amazon', 120, '2026-12-01'), o('Search Ads Co', 40, '2026-11-30'), o('The Hardware Barn', 3, '2025-06-01'), o('Etsy', 300, '2026-12-07'), o('Craft Supply Co', 9, '2026-10-02'), o('Old Vendor', 0, null)];
	it('empty box → most recently used, never-used merchants left out', () => {
		expect(rankMerchants(all, '', 3).map((x) => x.name)).toEqual(['Amazon', 'Search Ads Co', 'The Hardware Barn']);
		expect(rankMerchants(all, '').some((x) => x.name === 'Old Vendor')).toBe(false);
	});
	it('starts-with beats a word inside the name beats anywhere; case-insensitive', () => {
		const list = [o('Shopify', 10), o('Etsy Shop Fees', 50), o('Workshop', 99)];
		expect(rankMerchants(list, 'SHOP').map((x) => x.name)).toEqual(['Shopify', 'Etsy Shop Fees', 'Workshop']);
	});
	it('more-used merchant wins a tie', () => {
		expect(rankMerchants([o('Apple', 2), o('Apple Store', 30)], 'app').map((x) => x.name)).toEqual(['Apple Store', 'Apple']);
	});
	it('matches inside words and finds merchants never used yet', () => {
		expect(rankMerchants(all, 'barn').map((x) => x.name)).toEqual(['The Hardware Barn']);
		expect(rankMerchants(all, 'vend').map((x) => x.name)).toEqual(['Old Vendor']);
		expect(rankMerchants(all, 'zzz')).toEqual([]);
	});
});
