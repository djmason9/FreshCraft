import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { startDb, stopDb } from './helpers';
import { collections, ObjectId, tenant } from '../src/lib/server/db';
import { createUser } from '../src/lib/server/auth';
import { createBusiness } from '../src/lib/server/repos/businesses';
import { detectKind, importExpenses, importIncome, parseExpensesCsv, parseIncomeCsv } from '../src/lib/server/import/freshbooks';
import { monthColumns, profitAndLoss } from '../src/lib/server/reports/pnl';
import { listExpenses, createExpense } from '../src/lib/server/repos/expenses';
import { createRecurringFromExpense, runDueRecurring } from '../src/lib/server/recurring';
import { resolveCategory } from '../src/lib/server/repos/categories';
import { yearPeriod } from '../src/lib/dates';

beforeAll(startDb);
afterAll(stopDb);

describe('sample import', () => {
	it('imports, keeps identical rows, and skips on re-import', async () => {
		const u = await createUser('sample@example.com', 'Sam', 'password123');
		const b = await createBusiness(u._id, { name: 'Sample Shop' });
		const { rows } = parseExpensesCsv(readFileSync('examples/freshbooks-expenses-sample.csv', 'utf8'));
		expect(await importExpenses(b._id, rows)).toMatchObject({ inserted: 5, skipped: 0 });
		expect(await importExpenses(b._id, rows)).toMatchObject({ inserted: 0, skipped: 5 });
		const list = await listExpenses(b._id, {});
		expect(list.total).toBe(5);
		expect(list.totalCents).toBe(12050 + 4500 + 4500 + 2120 + 103410);
	});
});

describe('tenancy', () => {
	it('refuses queries without a business and never leaks across businesses', async () => {
		expect(() => tenant(undefined)).toThrow(/Tenancy/);
		const u = await createUser('t@example.com', 'T', 'password123');
		const a = await createBusiness(u._id, { name: 'Alpha' });
		const b = await createBusiness(u._id, { name: 'Beta' });
		const cat = await resolveCategory(a._id, 'expense', 'Supplies');
		await createExpense(a._id, { date: '2026-03-01', merchant: 'A only', categoryId: cat.toHexString(), description: '', client: '', amountCents: 999, taxes: [], currency: 'USD' });
		expect((await listExpenses(b._id, {})).total).toBe(0);
		expect((await listExpenses(a._id, {})).total).toBe(1);
	});
});

describe('recurring', () => {
	it('creates each missed occurrence exactly once', async () => {
		const u = await createUser('r@example.com', 'R', 'password123');
		const b = await createBusiness(u._id, { name: 'Recurring Co' });
		const cat = await resolveCategory(b._id, 'expense', 'Utilities', 'Internet');
		const e = await createExpense(b._id, { date: '2026-01-31', merchant: 'Internet Provider', categoryId: cat.toHexString(), description: '', client: '', amountCents: 8000, taxes: [], currency: 'USD' });
		await createRecurringFromExpense(b._id, e, 'monthly', null);
		expect(await runDueRecurring('2026-04-30', b._id)).toBe(3); // Feb 28, Mar 31, Apr 30
		expect(await runDueRecurring('2026-04-30', b._id)).toBe(0);
		const dates = (await listExpenses(b._id, {})).rows.map((r) => r.date).sort();
		expect(dates).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
	});
});

const dir = 'data/import';
const realFiles = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.csv')) : [];

// Runs only on a machine with your FreshBooks exports in data/import/ (git-ignored).
describe.skipIf(realFiles.length === 0)('real FreshBooks data matches the FreshBooks reports', () => {
	let businessId: ObjectId;
	let expenseRows = 0;
	beforeAll(async () => {
		const u = await createUser('owner@example.com', 'Owner', 'password123');
		const b = await createBusiness(u._id, { name: 'Real Books' });
		businessId = b._id;
		for (const f of realFiles) {
			const text = readFileSync(`${dir}/${f}`, 'utf8');
			const kind = detectKind(text);
			if (kind === 'unknown') continue; // e.g. a P&L report export, used below as a check
			if (kind === 'expenses') {
				const { rows, errors } = parseExpensesCsv(text);
				expect(errors).toEqual([]);
				expenseRows += rows.length;
				await importExpenses(businessId, rows, 'seed');
			} else {
				const { rows, errors } = parseIncomeCsv(text);
				expect(errors).toEqual([]);
				await importIncome(businessId, rows, 'seed');
			}
		}
	});

	it('imports every expense row from every year file', async () => {
		const { expenses } = await collections();
		expect(expenseRows).toBeGreaterThanOrEqual(388 + 306 + 256); // at least 2024–2026
		expect(await expenses.countDocuments({ businessId })).toBe(expenseRows);
	});

	// Your own figures never live in this file: every number is checked against your
	// FreshBooks P&L export in data/import/profit_loss.csv, which stays out of git.
	const pnlFile = `${dir}/profit_loss.csv`;
	it.skipIf(!existsSync(pnlFile))('every line of the FreshBooks P&L export matches ours', async () => {
		const lines = readFileSync(pnlFile, 'utf8').trim().split(/\r?\n/).map((l) => l.split(','));
		const year = Number(lines[0][2].slice(0, 4));
		const p = await profitAndLoss(businessId, monthColumns(year), yearPeriod(year));
		const cents = (cells: string[]) => cells.slice(2, 15).map((x) => Math.round(Number(x) * 100));
		const ours = (parent: string, sub: string) => {
			const i = p.expenses.rows.findIndex((r) => r.depth === 0 && r.name === parent);
			if (i < 0) return undefined;
			for (let j = i + 1; j < p.expenses.rows.length && p.expenses.rows[j].depth === 1; j++)
				if (p.expenses.rows[j].name === sub) return p.expenses.rows[j].values;
			return sub === `${parent} (general)` ? p.expenses.rows[i].values : undefined;
		};
		let inExpenses = false;
		let checked = 0;
		for (const l of lines) {
			if (l[0] === 'Less Expenses') inExpenses = true;
			else if (l[0] === 'Total Expenses') expect(p.expenses.totals, 'Total Expenses').toEqual(cents(l));
			else if (l[0].startsWith('Net Profit')) expect(p.netProfit, 'Net Profit').toEqual(cents(l));
			else if (l[0] === 'Gross Profit') expect(p.grossProfit, 'Gross Profit').toEqual(cents(l));
			else if (inExpenses && l.length > 14) {
				expect(ours(l[0], l[1]), `${l[0]} › ${l[1]}`).toEqual(cents(l));
				checked++;
			}
		}
		expect(checked).toBeGreaterThan(10);
	});
});

