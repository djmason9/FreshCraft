import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { startDb, stopDb } from './helpers';
import { collections, ObjectId, tenant } from '../src/lib/server/db';
import { createUser } from '../src/lib/server/auth';
import { createBusiness } from '../src/lib/server/repos/businesses';
import { detectKind, importExpenses, importIncome, parseExpensesCsv, parseIncomeCsv } from '../src/lib/server/import/freshbooks';
import { monthColumns, profitAndLoss } from '../src/lib/server/reports/pnl';
import { listExpenses, createExpense } from '../src/lib/server/repos/expenses';
import { backdateRecurring, createRecurringFromExpense, listRecurring, parseRecurringForm, runDueRecurring, startRecurring } from '../src/lib/server/recurring';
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

	const setup = async (email: string) => {
		const u = await createUser(email, 'R', 'password123');
		const b = await createBusiness(u._id, { name: email });
		const cat = (await resolveCategory(b._id, 'expense', 'Other Expenses', 'Computer')).toHexString();
		const add = (date: string, amountCents = 2179, merchant = 'Software Co') =>
			createExpense(b._id, { date, merchant, categoryId: cat, description: '', client: '', amountCents, taxes: [], currency: 'USD' });
		const dates = async () => (await listExpenses(b._id, {}, 1, 500)).rows.map((r) => r.date).sort();
		return { bid: b._id, add, dates };
	};
	const input = (startDate: string | null = null, endDate: string | null = null) => ({ frequency: 'monthly' as const, startDate, endDate });

	it('backdates an existing schedule, skipping charges already entered', async () => {
		const { bid, add, dates } = await setup('back@example.com');
		await add('2026-09-17', 545); // different amount: not the same charge
		await add('2026-03-14', 2179, 'SOFTWARE CO'); // the March charge, entered by hand
		const r = await createRecurringFromExpense(bid, await add('2026-12-15'), 'monthly', null);
		expect(await backdateRecurring(bid, r._id, '2025-09-01')).toEqual({ created: 14, skipped: 1 });
		const d = await dates();
		expect(d).toHaveLength(17);
		expect(d[0]).toBe('2025-09-15');
		expect(d).not.toContain('2026-03-15');
		expect(await backdateRecurring(bid, r._id, '2025-09-01')).toEqual({ created: 0, skipped: 0 });
		expect(await backdateRecurring(bid, r._id, '2026-06-01')).toEqual({ created: 0, skipped: 0 });
		expect(await runDueRecurring('2026-12-15', bid)).toBe(0);
		expect((await listRecurring(bid))[0]).toMatchObject({ startDate: '2025-09-15', nextRunDate: '2027-01-15', active: true });
	});

	it('fills from a start date up to today when the schedule is created', async () => {
		const a = await setup('fill@example.com');
		expect(await startRecurring(a.bid, await a.add('2026-10-31'), input('2026-08-31'), '2026-12-15')).toEqual({ created: 3, skipped: 0 });
		expect(await a.dates()).toEqual(['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30']);
		expect((await listRecurring(a.bid))[0].nextRunDate).toBe('2026-12-31');
		const b = await setup('ended@example.com');
		await startRecurring(b.bid, await b.add('2026-01-10'), input(null, '2026-03-20'), '2026-12-15');
		expect(await b.dates()).toEqual(['2026-01-10', '2026-02-10', '2026-03-10']);
		expect((await listRecurring(b.bid))[0].active).toBe(false);
	});

	it("can't backdate another business's schedule", async () => {
		const a = await setup('own1@example.com');
		const b = await setup('own2@example.com');
		const r = await createRecurringFromExpense(a.bid, await a.add('2026-12-15'), 'monthly', null);
		await expect(backdateRecurring(b.bid, r._id, '2025-09-15')).rejects.toThrow(/not found/);
		expect(await a.dates()).toHaveLength(1);
	});

	it('rejects bad start dates before saving', () => {
		const form = (startDate: string, frequency = 'monthly') => {
			const f = new FormData();
			for (const [k, v] of Object.entries({ recurring: '1', frequency, startDate })) f.set(k, v);
			return parseRecurringForm(f, '2026-12-15', '2026-12-15');
		};
		expect(form('2025-09-15').ok).toBe(true);
		expect(form('').ok).toBe(true);
		expect(form('2026-12-16').ok).toBe(false);
		expect(form('0205-09-15', 'weekly').ok).toBe(false);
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

