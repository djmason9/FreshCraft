import { z } from 'zod';
import { GridFSBucket } from 'mongodb';
import { collections, ObjectId, tenant, type Expense, type Origin } from '../db';
import { isISODate } from '../../dates';

export const expenseInput = z.object({
	date: z.string().refine(isISODate, 'Pick a date'),
	merchant: z.string().trim().min(1, 'Add a merchant').max(200),
	categoryId: z.string().refine((s) => ObjectId.isValid(s), 'Pick a category'),
	description: z.string().trim().max(2000).default(''),
	client: z.string().trim().max(200).default(''),
	amountCents: z.number().int(),
	taxes: z
		.array(z.object({ name: z.string().trim().max(50), amountCents: z.number().int() }))
		.max(2)
		.default([]),
	currency: z.string().length(3).default('USD')
});
export type ExpenseInput = z.infer<typeof expenseInput>;

export type ExpenseFilter = {
	q?: string;
	from?: string;
	to?: string;
	categoryIds?: ObjectId[];
	origin?: Origin;
	includeArchived?: boolean;
};

function buildQuery(businessId: ObjectId, f: ExpenseFilter) {
	const q: Record<string, unknown> = { businessId: tenant(businessId) };
	if (!f.includeArchived) q.archived = { $ne: true };
	if (f.from || f.to) q.date = { ...(f.from ? { $gte: f.from } : {}), ...(f.to ? { $lte: f.to } : {}) };
	if (f.categoryIds?.length) q.categoryId = { $in: f.categoryIds };
	if (f.origin) q.origin = f.origin;
	if (f.q) {
		const rx = new RegExp(f.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
		q.$or = [{ merchant: rx }, { description: rx }, { client: rx }];
	}
	return q;
}

export async function listExpenses(businessId: ObjectId, f: ExpenseFilter, page = 1, pageSize = 50) {
	const { expenses } = await collections();
	const q = buildQuery(businessId, f);
	const [rows, total, sum] = await Promise.all([
		expenses
			.find(q)
			.sort({ date: -1, createdAt: -1 })
			.skip((page - 1) * pageSize)
			.limit(pageSize)
			.toArray(),
		expenses.countDocuments(q),
		expenses.aggregate<{ t: number }>([{ $match: q }, { $group: { _id: null, t: { $sum: '$amountCents' } } }]).toArray()
	]);
	return { rows, total, totalCents: sum[0]?.t ?? 0, page, pageSize };
}

export async function getExpense(businessId: ObjectId, id: ObjectId) {
	const { expenses } = await collections();
	return expenses.findOne({ _id: id, businessId: tenant(businessId) });
}

/** Etsy/Shopify charges entered by hand must not also be counted from the sync. */
async function recheck(businessId: ObjectId, merchant: string, ...dates: string[]) {
	const { recheckPlatformCharge } = await import('../integrations/sync');
	await recheckPlatformCharge(businessId, merchant, ...dates).catch((e) => console.error('[expenses] recheck failed:', (e as Error).message));
}

export async function createExpense(
	businessId: ObjectId,
	input: ExpenseInput,
	extra: Partial<Pick<Expense, 'source' | 'origin' | 'recurringId' | 'importHash' | 'receiptFileId' | 'integrationId'>> = {}
) {
	const { expenses } = await collections();
	const now = new Date();
	const doc: Expense = {
		_id: new ObjectId(),
		businessId: tenant(businessId),
		date: input.date,
		merchant: input.merchant,
		categoryId: new ObjectId(input.categoryId),
		description: input.description,
		client: input.client,
		taxes: input.taxes,
		amountCents: input.amountCents,
		currency: input.currency,
		source: extra.source ?? '',
		origin: extra.origin ?? 'manual',
		recurringId: extra.recurringId ?? null,
		importHash: extra.importHash ?? null,
		receiptFileId: extra.receiptFileId ?? null,
		integrationId: extra.integrationId ?? null,
		archived: false,
		createdAt: now,
		updatedAt: now
	};
	await expenses.insertOne(doc);
	await rememberMerchant(businessId, doc.merchant, doc.categoryId);
	await recheck(businessId, doc.merchant, doc.date);
	return doc;
}

export async function updateExpense(businessId: ObjectId, id: ObjectId, input: ExpenseInput, receiptFileId?: ObjectId | null) {
	const { expenses } = await collections();
	const existing = await getExpense(businessId, id);
	if (!existing) throw new Error('Expense not found');
	if (existing.origin === 'etsy' || existing.origin === 'shopify') {
		throw new Error('Synced entries are read-only. Re-sync the integration instead.');
	}
	const set: Partial<Expense> = {
		date: input.date,
		merchant: input.merchant,
		categoryId: new ObjectId(input.categoryId),
		description: input.description,
		client: input.client,
		taxes: input.taxes,
		amountCents: input.amountCents,
		currency: input.currency,
		updatedAt: new Date()
	};
	if (receiptFileId !== undefined) set.receiptFileId = receiptFileId;
	await expenses.updateOne({ _id: id, businessId: tenant(businessId) }, { $set: set });
	await rememberMerchant(businessId, input.merchant, new ObjectId(input.categoryId));
	await recheck(businessId, existing.merchant, existing.date);
	if (input.merchant !== existing.merchant || input.date !== existing.date) await recheck(businessId, input.merchant, input.date);
}

export async function deleteExpenses(businessId: ObjectId, ids: ObjectId[]) {
	const { expenses } = await collections();
	const bid = tenant(businessId);
	const docs = await expenses.find({ businessId: bid, _id: { $in: ids }, origin: { $nin: ['etsy', 'shopify'] } }).toArray();
	for (const d of docs) if (d.receiptFileId) await deleteReceipt(bid, d.receiptFileId).catch(() => {});
	const r = await expenses.deleteMany({ businessId: bid, _id: { $in: docs.map((d) => d._id) } });
	for (const d of docs) await recheck(bid, d.merchant, d.date);
	return r.deletedCount;
}

export async function setArchived(businessId: ObjectId, ids: ObjectId[], archived: boolean) {
	const { expenses } = await collections();
	const bid = tenant(businessId);
	await expenses.updateMany({ businessId: bid, _id: { $in: ids } }, { $set: { archived, updatedAt: new Date() } });
	for (const d of await expenses.find({ businessId: bid, _id: { $in: ids } }, { projection: { merchant: 1, date: 1 } }).toArray()) await recheck(bid, d.merchant, d.date);
}

/**
 * Same merchant + amount within 3 days, both entered by you: likely a duplicate.
 * Synced Etsy/Shopify rows are left out: each is a separate platform charge
 * (ad spend is often the same amount day after day), so they aren't duplicates.
 */
export async function findPossibleDuplicates(businessId: ObjectId, since: string) {
	const { expenses } = await collections();
	const rows = await expenses
		.aggregate<{ _id: { merchant: string; amountCents: number }; items: { id: ObjectId; date: string }[] }>([
			{ $match: { businessId: tenant(businessId), archived: { $ne: true }, date: { $gte: since }, recurringId: null, origin: { $nin: ['etsy', 'shopify'] } } },
			{ $group: { _id: { merchant: { $toLower: '$merchant' }, amountCents: '$amountCents' }, items: { $push: { id: '$_id', date: '$date' } } } },
			{ $match: { 'items.1': { $exists: true } } }
		])
		.toArray();
	const groups: { id: string; date: string }[][] = [];
	for (const r of rows) {
		const items = r.items.sort((a, b) => a.date.localeCompare(b.date));
		for (let i = 1; i < items.length; i++) {
			const gap = (Date.parse(items[i].date) - Date.parse(items[i - 1].date)) / 86_400_000;
			if (gap <= 3) groups.push([items[i - 1], items[i]].map((x) => ({ id: x.id.toHexString(), date: x.date })));
		}
	}
	return groups;
}

export type MerchantSuggestion = { name: string; categoryId: string | null; count: number; last: string | null };

/**
 * Merchants for the type-ahead, most recently used first, with how often each is used.
 * Names come from your own expenses (so old merchants show up too); the remembered
 * default category comes from the `merchants` collection.
 */
export async function merchantSuggestions(businessId: ObjectId): Promise<MerchantSuggestion[]> {
	const bid = tenant(businessId);
	const { merchants, expenses } = await collections();
	const [saved, used] = await Promise.all([
		merchants.find({ businessId: bid }).limit(2000).toArray(),
		expenses
			.aggregate<{ _id: string; name: string; count: number; last: string; categoryId: ObjectId }>([
				{ $match: { businessId: bid, archived: { $ne: true }, merchant: { $nin: ['', null] } } },
				{ $sort: { date: -1 } },
				{ $group: { _id: { $toLower: { $trim: { input: '$merchant' } } }, name: { $first: '$merchant' }, count: { $sum: 1 }, last: { $first: '$date' }, categoryId: { $first: '$categoryId' } } },
				{ $sort: { last: -1 } },
				{ $limit: 2000 }
			])
			.toArray()
	]);
	const byKey = new Map(saved.map((m) => [m.key, m]));
	const out: MerchantSuggestion[] = used.map((u) => {
		const m = byKey.get(u._id);
		byKey.delete(u._id);
		return { name: m?.name ?? u.name.trim(), categoryId: (m?.defaultCategoryId ?? u.categoryId)?.toHexString() ?? null, count: u.count, last: u.last };
	});
	for (const m of byKey.values()) out.push({ name: m.name, categoryId: m.defaultCategoryId?.toHexString() ?? null, count: 0, last: null });
	return out;
}

async function rememberMerchant(businessId: ObjectId, name: string, categoryId: ObjectId) {
	const { merchants } = await collections();
	const key = name.trim().toLowerCase();
	if (!key) return;
	await merchants.updateOne(
		{ businessId: tenant(businessId), key },
		{ $set: { defaultCategoryId: categoryId }, $setOnInsert: { _id: new ObjectId(), name: name.trim() } },
		{ upsert: true }
	);
}

/* ---------------- Receipts (GridFS) ---------------- */

async function bucket() {
	const { db } = await collections();
	return new GridFSBucket(db, { bucketName: 'receipts' });
}

export const RECEIPT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];
export const RECEIPT_MAX_BYTES = 15 * 1024 * 1024;

/** Identify a receipt from its first bytes; the browser-supplied type is not trusted. */
export function sniffReceiptType(b: Buffer): string | null {
	if (b.length < 12) return null;
	if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
	if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
	if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
	if (b.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
	if (b.toString('latin1', 4, 8) === 'ftyp') {
		const brand = b.toString('latin1', 8, 12);
		if (/^(heic|heix|hevc|hevx|heim|heis)$/.test(brand)) return 'image/heic';
		if (/^(mif1|msf1)$/.test(brand)) return 'image/heif';
	}
	return null;
}

export async function saveReceipt(businessId: ObjectId, file: File): Promise<ObjectId> {
	if (file.size > RECEIPT_MAX_BYTES) throw new Error('Receipt is larger than 15 MB');
	const buf = Buffer.from(await file.arrayBuffer());
	const type = sniffReceiptType(buf);
	if (!type || !RECEIPT_TYPES.includes(type)) throw new Error('Receipts must be a JPEG, PNG, WebP, HEIC image or a PDF');
	const name = (file.name || 'receipt').replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'receipt';
	const b = await bucket();
	const id = new ObjectId();
	await new Promise<void>((resolve, reject) => {
		const up = b.openUploadStreamWithId(id, name, {
			metadata: { businessId: tenant(businessId), contentType: type }
		});
		up.on('error', reject).on('finish', () => resolve());
		up.end(buf);
	});
	return id;
}

export async function openReceipt(businessId: ObjectId, id: ObjectId) {
	const b = await bucket();
	const [file] = await b.find({ _id: id, 'metadata.businessId': tenant(businessId) }).toArray();
	if (!file) return null;
	return { file, stream: b.openDownloadStream(id) };
}

export async function deleteReceipt(businessId: ObjectId, id: ObjectId) {
	const b = await bucket();
	const [file] = await b.find({ _id: id, 'metadata.businessId': tenant(businessId) }).toArray();
	if (file) await b.delete(id);
}
