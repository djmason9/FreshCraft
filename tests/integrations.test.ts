import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { startDb, stopDb } from './helpers';
import { encryptJson, decryptJson } from '../src/lib/server/crypto';
import { classifyLedger, mapLedger, mapReceipt, type EtsyLedgerEntry, type EtsyReceipt } from '../src/lib/server/integrations/etsy';
import { mapBalanceTx, mapOrder, normalizeShop } from '../src/lib/server/integrations/shopify';
import { createIntegration, disconnectIntegration, syncIntegration } from '../src/lib/server/integrations/sync';
import { collections } from '../src/lib/server/db';
import { createUser } from '../src/lib/server/auth';
import { createBusiness } from '../src/lib/server/repos/businesses';
import type { ExternalTx, ProviderClient } from '../src/lib/server/integrations/types';

const etsy = JSON.parse(readFileSync('tests/fixtures/etsy.json', 'utf8')) as { receipts: EtsyReceipt[]; ledger: EtsyLedgerEntry[] };
const shopify = JSON.parse(readFileSync('tests/fixtures/shopify.json', 'utf8'));
const TZ = 'America/Phoenix';

beforeAll(startDb);
afterAll(stopDb);

describe('token encryption', () => {
	it('round-trips and is not plaintext', () => {
		const blob = encryptJson({ accessToken: 'secret-token' });
		expect(blob).not.toContain('secret-token');
		expect(decryptJson(blob)).toEqual({ accessToken: 'secret-token' });
	});
});

describe('Etsy mapping', () => {
	it('counts paid receipts as sales (items + shipping, no tax), skips cancelled', () => {
		const txs = etsy.receipts.map((r) => mapReceipt(r, TZ)).filter(Boolean) as ExternalTx[];
		expect(txs.map((t) => t.amountCents)).toEqual([2899, 1200]);
		expect(txs[0].date).toBe('2026-12-07');
	});
	it('classifies ledger lines', () => {
		expect(etsy.ledger.map(classifyLedger)).toEqual(['ignored', 'fees', 'processing_fees', 'fees', 'shipping_labels', 'ads', 'refund', 'payout', 'tax']);
	});
	it('stores fees positive and refunds negative', () => {
		expect(mapLedger(etsy.ledger[1], TZ).amountCents).toBe(189);
		expect(mapLedger(etsy.ledger[6], TZ).amountCents).toBe(-1200);
	});
});

describe('Shopify mapping', () => {
	it('maps orders and refunds, skips test orders', () => {
		const txs = shopify.orders.flatMap((o: never) => mapOrder(o, TZ));
		expect(txs.map((t: ExternalTx) => [t.kind, t.amountCents, t.date])).toEqual([
			['sales', 5000, '2026-12-07'],
			['refund', -1000, '2026-12-08']
		]);
		expect(mapBalanceTx(shopify.balanceTransactions[0], TZ)!.amountCents).toBe(175);
	});
	it('normalizes store names', () => {
		expect(normalizeShop('https://My-Shop.myshopify.com/admin')).toBe('my-shop.myshopify.com');
		expect(normalizeShop('my-shop')).toBe('my-shop.myshopify.com');
		expect(() => normalizeShop('evil.com')).toThrow();
	});
});

describe('sync engine', () => {

	it('rolls up per day and kind, and re-syncing is idempotent', async () => {
		const u = await createUser('sync@example.com', 'S', 'password123');
		const b = await createBusiness(u._id, { name: 'Sync Shop' });
		const integ = await createIntegration(b._id, { provider: 'etsy', shopId: '42', shopName: 'ExampleShop', credentials: { accessToken: 'x' }, syncFrom: '2026-12-01' });
		const txs = [
			...(etsy.receipts.map((r) => mapReceipt(r, TZ)).filter(Boolean) as ExternalTx[]),
			...etsy.ledger.map((e) => mapLedger(e, TZ))
		];
		const fake: ProviderClient = { fetchTransactions: async () => txs };
		await syncIntegration(integ._id, { client: fake });
		await syncIntegration(integ._id, { client: fake, full: true });

		const { income, expenses, externalTx } = await collections();
		expect(await externalTx.countDocuments({ integrationId: integ._id })).toBe(11);
		const inc = await income.find({ businessId: b._id }).sort({ amountCents: -1 }).toArray();
		// one sales line (2899 + 1200) and one refunds line (-1200), both on Dec 7 local time
		expect(inc.map((i) => i.amountCents)).toEqual([4099, -1200]);
		expect(inc.every((i) => i.payer === 'Etsy' && i.origin === 'etsy')).toBe(true);
		const exp = await expenses.find({ businessId: b._id }).toArray();
		const byDesc = Object.fromEntries(exp.map((e) => [e.description.split(' ·')[0], e.amountCents]));
		expect(byDesc).toEqual({ 'Platform fees': 209, 'Payment processing fees': 110, 'Shipping labels': 431, Advertising: 250 });

		await disconnectIntegration(b._id, integ._id);
		expect(await income.countDocuments({ businessId: b._id })).toBe(0);
		expect(await expenses.countDocuments({ businessId: b._id })).toBe(0);
	});
});

describe('never double-counts what is already in the books', () => {
	// A typical migrated set of books: FreshBooks month-end Etsy totals through Nov 30, plus a monthly
	// $12.50 Etsy subscription as its own expense (manual on Dec 7, then a recurring copy).
	const tx = (id: string, kind: ExternalTx['kind'], date: string, amountCents: number): ExternalTx => ({
		externalId: id, kind, date, amountCents, currency: 'USD', label: id, raw: {}
	});
	const client = (txs: ExternalTx[]): ProviderClient => ({ fetchTransactions: async () => txs });

	async function setup() {
		const { resolveCategory } = await import('../src/lib/server/repos/categories');
		const { createExpense } = await import('../src/lib/server/repos/expenses');
		const { createIncome } = await import('../src/lib/server/repos/income');
		const u = await createUser(`dup-${Math.random()}@example.com`, 'D', 'a-very-long-password-1');
		const b = await createBusiness(u._id, { name: `Dup Co ${Math.random()}` });
		const fees = await resolveCategory(b._id, 'expense', 'Professional Services', 'Etsy Fees');
		const subs = await resolveCategory(b._id, 'expense', 'Other Expenses', 'Subscriptions/Dues/Memberships');
		const sales = await resolveCategory(b._id, 'income', 'Sales', 'Online Sales');
		const base = { client: '', taxes: [], currency: 'USD', description: '' };
		await createExpense(b._id, { ...base, date: '2026-11-30', merchant: 'Etsy', categoryId: fees.toHexString(), amountCents: 31000 }, { origin: 'import' });
		await createExpense(b._id, { ...base, date: '2026-12-07', merchant: 'Etsy', categoryId: subs.toHexString(), amountCents: 1250 }, { origin: 'import' });
		await createIncome(b._id, { date: '2026-11-30', payer: 'Online Sales', categoryId: sales.toHexString(), description: '', amountCents: 150000, currency: 'USD' });
		return { b, subs, base };
	}
	const totals = async (bid: import('mongodb').ObjectId, date: string) => {
		const { expenses, income } = await collections();
		const e = await expenses.find({ businessId: bid, date, archived: { $ne: true } }).toArray();
		const i = await income.find({ businessId: bid, date, archived: { $ne: true } }).toArray();
		return { exp: e.reduce((s, x) => s + x.amountCents, 0), inc: i.reduce((s, x) => s + x.amountCents, 0), expRows: e.length };
	};

	it('starts the day after the month-end totals and refuses earlier dates', async () => {
		const { suggestedSyncFrom, assertSafeSyncFrom } = await import('../src/lib/server/integrations/sync');
		const { b } = await setup();
		expect(await suggestedSyncFrom(b._id, 'etsy')).toBe('2026-12-01'); // not Dec 8: the subscription doesn't count as coverage
		expect(await suggestedSyncFrom(b._id, 'shopify')).toBe('2026-12-01'); // "Online Sales" covered both shops
		await expect(assertSafeSyncFrom(b._id, 'etsy', '2026-11-15')).rejects.toThrow(/through 2026-11-30/);
		await expect(assertSafeSyncFrom(b._id, 'etsy', '2026-11-30')).rejects.toThrow();
		await expect(assertSafeSyncFrom(b._id, 'etsy', '2026-12-01')).resolves.toBeUndefined();
	});

	it('skips a synced charge that is already a manual expense, and counts everything else once', async () => {
		const { b } = await setup();
		const integ = await createIntegration(b._id, { provider: 'etsy', shopId: `s-${Math.random()}`, shopName: 'Shop', credentials: {}, syncFrom: '2026-12-01' });
		const fake = client([
			tx('r1', 'sales', '2026-12-07', 2899),
			tx('l1', 'fees', '2026-12-07', 189),
			tx('l2', 'subscription', '2026-12-07', 1250) // same charge as the manual $12.50
		]);
		await syncIntegration(integ._id, { client: fake });
		await syncIntegration(integ._id, { client: fake }); // re-sync is idempotent
		expect(await totals(b._id, '2026-12-07')).toMatchObject({ exp: 1250 + 189, inc: 2899 });
	});

	it('works in either order: a recurring copy created after the sync removes the synced one', async () => {
		const { createExpense } = await import('../src/lib/server/repos/expenses');
		const { b, subs, base } = await setup();
		const integ = await createIntegration(b._id, { provider: 'etsy', shopId: `s-${Math.random()}`, shopName: 'Shop', credentials: {}, syncFrom: '2026-12-01' });
		// January: the sync sees the subscription before the recurring expense exists…
		await syncIntegration(integ._id, { client: client([tx('l9', 'subscription', '2027-01-07', 1250)]) });
		expect((await totals(b._id, '2027-01-07')).exp).toBe(1250);
		// …then the recurring expense is created: still counted once.
		await createExpense(b._id, { ...base, date: '2027-01-07', merchant: 'Etsy', categoryId: subs.toHexString(), amountCents: 1250 }, { origin: 'recurring' });
		expect(await totals(b._id, '2027-01-07')).toMatchObject({ exp: 1250, expRows: 1 });
	});

	it('a later FreshBooks import skips rows the sync already covers', async () => {
		const { importExpenses, importIncome } = await import('../src/lib/server/import/freshbooks');
		const { b } = await setup();
		await createIntegration(b._id, { provider: 'etsy', shopId: `s-${Math.random()}`, shopName: 'Shop', credentials: {}, syncFrom: '2026-12-01' });
		const row = { parent: 'Professional Services', sub: 'Etsy Fees', source: '', client: '', description: '', taxes: [], currency: 'USD' };
		const r = await importExpenses(b._id, [
			{ ...row, date: '2026-12-31', merchant: 'Etsy', amountCents: 30000 },
			{ ...row, date: '2026-12-31', merchant: 'Google Ads', parent: 'Advertising', sub: 'Advertising (general)', amountCents: 5000 },
			{ ...row, date: '2026-10-31', merchant: 'Etsy', amountCents: 28000 }
		]);
		expect(r).toMatchObject({ inserted: 2, skippedSynced: 1 });
		const ri = await importIncome(b._id, [
			{ date: '2026-12-31', parent: 'Sales', sub: 'Online Sales', payer: 'Online Sales', description: '', amountCents: 250000, currency: 'USD' },
			{ date: '2026-12-31', parent: 'Sales', sub: 'Other', payer: 'Client X', description: 'Consulting', amountCents: 50000, currency: 'USD' }
		]);
		expect(ri).toMatchObject({ inserted: 1, skippedSynced: 1 });
	});
});
