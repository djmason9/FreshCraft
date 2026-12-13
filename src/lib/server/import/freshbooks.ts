/**
 * CSV import for FreshBooks exports (and generic CSVs with similar columns).
 * Pure parsing is separated from the database writes so it can be unit-tested
 * and used for the import preview.
 */
import Papa from 'papaparse';
import { createHash } from 'node:crypto';
import { toCents } from '../../money';
import { collections, ObjectId, tenant } from '../db';
import { resolveCategory } from '../repos/categories';

export type ParsedExpense = {
	date: string;
	parent: string;
	sub: string;
	source: string;
	merchant: string;
	client: string;
	description: string;
	taxes: { name: string; amountCents: number }[];
	amountCents: number;
	currency: string;
};

export type ParsedIncome = {
	date: string;
	parent: string;
	sub: string;
	payer: string;
	description: string;
	amountCents: number;
	currency: string;
};

export type ParseResult<T> = { rows: T[]; errors: { line: number; message: string }[] };

/** Accepts YYYY-MM-DD, MM/DD/YYYY and M/D/YY. */
export function normalizeDate(s: string): string | null {
	const t = s.trim();
	let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
	if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
	m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
	if (m) {
		const y = m[3].length === 2 ? `20${m[3]}` : m[3];
		return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
	}
	return null;
}

function readCsv(text: string) {
	const res = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ''), {
		header: true,
		skipEmptyLines: 'greedy',
		transformHeader: (h) => h.trim()
	});
	return res;
}

/** Find a column by any of several header names (case-insensitive). */
function pick(row: Record<string, string>, ...names: string[]): string {
	for (const n of names) {
		for (const k of Object.keys(row)) {
			if (k.toLowerCase() === n.toLowerCase()) return (row[k] ?? '').trim();
		}
	}
	return '';
}

export function detectKind(text: string): 'expenses' | 'income' | 'unknown' {
	const header = (text.replace(/^﻿/, '').split(/\r?\n/, 1)[0] ?? '').toLowerCase();
	if (header.includes('merchant') && header.includes('amount')) return 'expenses';
	if (header.includes('amount') && /(client|payer|customer|source|income|invoice|payment)/.test(header)) return 'income';
	return 'unknown';
}

export function parseExpensesCsv(text: string): ParseResult<ParsedExpense> {
	const res = readCsv(text);
	const rows: ParsedExpense[] = [];
	const errors: ParseResult<ParsedExpense>['errors'] = [];
	res.data.forEach((r, i) => {
		const line = i + 2;
		const date = normalizeDate(pick(r, 'Date'));
		if (!date) return errors.push({ line, message: `Unreadable date "${pick(r, 'Date')}"` });
		let amountCents: number;
		try {
			amountCents = toCents(pick(r, 'Amount', 'Total', 'Grand Total'));
		} catch (e) {
			return errors.push({ line, message: (e as Error).message });
		}
		const taxes = [1, 2]
			.map((n) => ({ name: pick(r, `Tax ${n} Type`), amountCents: toCents(pick(r, `Tax ${n} Amount`) || '0') }))
			.filter((t) => t.amountCents !== 0 || t.name);
		const parent = pick(r, 'Parent Category', 'Category') || 'Other Expenses';
		rows.push({
			date,
			parent,
			sub: pick(r, 'Subcategory', 'Sub Category'),
			source: pick(r, 'Source'),
			merchant: pick(r, 'Merchant', 'Vendor') || 'Unknown',
			client: pick(r, 'Client'),
			description: pick(r, 'Description', 'Notes'),
			taxes,
			amountCents,
			currency: pick(r, 'Currency') || 'USD'
		});
	});
	for (const e of res.errors) errors.push({ line: (e.row ?? 0) + 2, message: e.message });
	return { rows, errors };
}

export function parseIncomeCsv(text: string): ParseResult<ParsedIncome> {
	const res = readCsv(text);
	const rows: ParsedIncome[] = [];
	const errors: ParseResult<ParsedIncome>['errors'] = [];
	res.data.forEach((r, i) => {
		const line = i + 2;
		const date = normalizeDate(pick(r, 'Date', 'Payment Date', 'Date Paid', 'Issue Date'));
		if (!date) return errors.push({ line, message: 'Unreadable date' });
		let amountCents: number;
		try {
			amountCents = toCents(pick(r, 'Amount', 'Amount Paid', 'Total', 'Grand Total', 'Paid'));
		} catch (e) {
			return errors.push({ line, message: (e as Error).message });
		}
		// FreshBooks "Payments Collected": "Payment for" is either an invoice number or
		// "Other Income: <type>" (e.g. "Other Income: Online Sales").
		const paymentFor = pick(r, 'Payment for', 'Payment For');
		const typed = paymentFor.match(/^[^:]+:\s*(.+)$/);
		const sub = pick(r, 'Subcategory') || (typed ? typed[1] : paymentFor ? 'Invoice Payments' : '');
		rows.push({
			date,
			parent: pick(r, 'Parent Category', 'Category') || 'Sales',
			sub,
			payer: pick(r, 'Client Name', 'Client', 'Payer', 'Customer', 'Source', 'Organization') || sub || 'Sales',
			description: pick(r, 'Description', 'Notes') || (typed ? '' : paymentFor ? `Invoice ${paymentFor}` : ''),
			amountCents,
			currency: pick(r, 'Currency') || 'USD'
		});
	});
	return { rows, errors };
}

/**
 * Stable per-row hash so re-importing the same file skips rows already imported.
 * Identical rows within one file (e.g. two $42.55 samples on the same day) get an
 * occurrence counter so both are kept.
 */
function hashRows<T>(rows: T[], keyOf: (r: T) => string, prefix: string) {
	const seen = new Map<string, number>();
	return rows.map((r) => {
		const k = keyOf(r);
		const n = (seen.get(k) ?? 0) + 1;
		seen.set(k, n);
		return `${prefix}:` + createHash('sha256').update(`${k}#${n}`).digest('hex').slice(0, 32);
	});
}

export type ImportSummary = { inserted: number; skipped: number; total: number; skippedSynced: number };

/**
 * Rows the Etsy/Shopify sync already brings in: platform charges (merchant Etsy/Shopify) and
 * online sales on or after an integration's start date. Importing them too would double-count.
 */
async function syncedRanges(businessId: ObjectId) {
	const { integrations } = await collections();
	const list = await integrations.find({ businessId }, { projection: { provider: 1, syncFrom: 1 } }).toArray();
	const name = (p: string) => (p === 'etsy' ? 'Etsy' : 'Shopify');
	const salesFrom = list.map((i) => i.syncFrom).sort()[0] ?? null;
	return {
		expense: (merchant: string, date: string) => list.some((i) => date >= i.syncFrom && new RegExp(name(i.provider), 'i').test(merchant)),
		income: (payer: string, sub: string, date: string) =>
			list.some((i) => date >= i.syncFrom && new RegExp(name(i.provider), 'i').test(payer)) ||
			(salesFrom !== null && date >= salesFrom && /online sales/i.test(`${payer} ${sub}`))
	};
}

export async function importExpenses(businessId: ObjectId, rows: ParsedExpense[], origin: 'import' | 'seed' = 'import'): Promise<ImportSummary> {
	const { expenses, merchants } = await collections();
	const bid = tenant(businessId);
	const cache = new Map<string, ObjectId>();
	const hashes = hashRows(rows, (r) => [r.date, r.merchant, r.amountCents, r.parent, r.sub, r.description].join('|'), 'fbx');
	const existing = new Set(
		(await expenses.find({ businessId: bid, importHash: { $in: hashes } }, { projection: { importHash: 1 } }).toArray()).map((e) => e.importHash)
	);
	const now = new Date();
	const docs = [];
	const merchantCats = new Map<string, { name: string; cat: ObjectId }>();
	const synced = await syncedRanges(bid);
	let skippedSynced = 0;
	for (let i = 0; i < rows.length; i++) {
		if (existing.has(hashes[i])) continue;
		const r = rows[i];
		if (synced.expense(r.merchant, r.date)) {
			skippedSynced++;
			continue;
		}
		const categoryId = await resolveCategory(bid, 'expense', r.parent, r.sub, cache);
		merchantCats.set(r.merchant.toLowerCase(), { name: r.merchant, cat: categoryId });
		docs.push({
			_id: new ObjectId(),
			businessId: bid,
			date: r.date,
			merchant: r.merchant,
			categoryId,
			description: r.description,
			client: r.client,
			taxes: r.taxes,
			amountCents: r.amountCents,
			currency: r.currency,
			source: r.source,
			origin,
			recurringId: null,
			receiptFileId: null,
			integrationId: null,
			importHash: hashes[i],
			archived: false,
			createdAt: now,
			updatedAt: now
		});
	}
	if (docs.length) await expenses.insertMany(docs, { ordered: false });
	for (const [key, m] of merchantCats) {
		await merchants.updateOne(
			{ businessId: bid, key },
			{ $set: { defaultCategoryId: m.cat }, $setOnInsert: { _id: new ObjectId(), name: m.name } },
			{ upsert: true }
		);
	}
	return { inserted: docs.length, skipped: rows.length - docs.length - skippedSynced, total: rows.length, skippedSynced };
}

export async function importIncome(businessId: ObjectId, rows: ParsedIncome[], origin: 'import' | 'seed' = 'import'): Promise<ImportSummary> {
	const { income } = await collections();
	const bid = tenant(businessId);
	const cache = new Map<string, ObjectId>();
	const hashes = hashRows(rows, (r) => [r.date, r.payer, r.amountCents, r.parent, r.sub, r.description].join('|'), 'fbi');
	const existing = new Set(
		(await income.find({ businessId: bid, importHash: { $in: hashes } }, { projection: { importHash: 1 } }).toArray()).map((e) => e.importHash)
	);
	const now = new Date();
	const docs = [];
	const synced = await syncedRanges(bid);
	let skippedSynced = 0;
	for (let i = 0; i < rows.length; i++) {
		if (existing.has(hashes[i])) continue;
		const r = rows[i];
		if (synced.income(r.payer, r.sub, r.date)) {
			skippedSynced++;
			continue;
		}
		docs.push({
			_id: new ObjectId(),
			businessId: bid,
			date: r.date,
			payer: r.payer,
			categoryId: await resolveCategory(bid, 'income', r.parent, r.sub, cache),
			description: r.description,
			amountCents: r.amountCents,
			currency: r.currency,
			origin,
			integrationId: null,
			importHash: hashes[i],
			archived: false,
			createdAt: now,
			updatedAt: now
		});
	}
	if (docs.length) await income.insertMany(docs, { ordered: false });
	return { inserted: docs.length, skipped: rows.length - docs.length - skippedSynced, total: rows.length, skippedSynced };
}
