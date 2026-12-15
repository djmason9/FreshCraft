import { z } from 'zod';
import { collections, ObjectId, tenant, type Frequency, type Recurring } from './db';
import { addDays, isISODate, parseISO } from '../dates';
import { datesAfter, datesBefore, MAX_BACKFILL, nextOccurrence } from '../recurrence';

export { nextOccurrence };

export const FREQUENCIES: { value: Frequency; label: string }[] = [
	{ value: 'weekly', label: 'Every Week' },
	{ value: 'biweekly', label: 'Every 2 Weeks' },
	{ value: 'monthly', label: 'Every Month' },
	{ value: 'quarterly', label: 'Every 3 Months' },
	{ value: 'yearly', label: 'Every Year' }
];

export const recurringInput = z.object({
	frequency: z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']),
	endDate: z
		.string()
		.optional()
		.transform((s) => (s ? s : null))
		.refine((s) => s === null || isISODate(s), 'Invalid end date'),
	/** Blank = the expense's own date. */
	startDate: z
		.string()
		.optional()
		.transform((s) => (s ? s : null))
		.refine((s) => s === null || isISODate(s), 'Invalid start date')
});
export type RecurringInput = z.infer<typeof recurringInput>;

/** Read and check the form's "Make Recurring" panel before anything is saved. null = not recurring. */
export function parseRecurringForm(f: FormData, expenseDate: string, today: string) {
	if (f.get('recurring') !== '1') return { ok: true as const, data: null };
	const get = (k: string) => String(f.get(k) ?? '');
	const r = recurringInput.safeParse({ frequency: get('frequency'), endDate: get('endDate'), startDate: get('startDate') });
	if (!r.success) return { ok: false as const, error: r.error.issues[0].message };
	const { frequency, startDate, endDate } = r.data;
	if (startDate && startDate > expenseDate) return { ok: false as const, error: "The recurring start date can't be after the expense date" };
	if (endDate && endDate < expenseDate) return { ok: false as const, error: "The recurring schedule can't stop before the expense date" };
	const day = parseISO(expenseDate).d;
	const n = datesBefore(frequency, expenseDate, day, startDate ?? expenseDate).length + datesAfter(frequency, expenseDate, day, today).length;
	if (n > MAX_BACKFILL) return { ok: false as const, error: TOO_MANY };
	return { ok: true as const, data: r.data };
}
const TOO_MANY = `That would add more than ${MAX_BACKFILL} expenses. Check the start date.`;

/**
 * Make a recurring template from an expense that was just saved.
 * The saved expense is the first occurrence, so the schedule starts at the next one.
 */
export async function createRecurringFromExpense(
	businessId: ObjectId,
	e: { _id: ObjectId; date: string; merchant: string; categoryId: ObjectId; description: string; source: string; amountCents: number; currency: string },
	frequency: Frequency,
	endDate: string | null
) {
	const { recurring, expenses } = await collections();
	const anchorDay = parseISO(e.date).d;
	const doc: Recurring = {
		_id: new ObjectId(),
		businessId: tenant(businessId),
		merchant: e.merchant,
		categoryId: e.categoryId,
		description: e.description,
		source: e.source,
		amountCents: e.amountCents,
		currency: e.currency,
		frequency,
		startDate: e.date,
		endDate,
		nextRunDate: nextOccurrence(frequency, e.date, anchorDay),
		anchorDay,
		active: true,
		createdAt: new Date()
	};
	await recurring.insertOne(doc);
	await expenses.updateOne({ _id: e._id, businessId: doc.businessId }, { $set: { recurringId: doc._id } });
	return doc;
}

export async function listRecurring(businessId: ObjectId) {
	const { recurring } = await collections();
	return recurring.find({ businessId: tenant(businessId) }).sort({ active: -1, merchant: 1 }).toArray();
}

export async function updateRecurring(
	businessId: ObjectId,
	id: ObjectId,
	patch: Partial<Pick<Recurring, 'amountCents' | 'frequency' | 'endDate' | 'active' | 'description' | 'categoryId' | 'merchant'>>
) {
	const { recurring } = await collections();
	await recurring.updateOne({ _id: id, businessId: tenant(businessId) }, { $set: patch });
}

export async function deleteRecurring(businessId: ObjectId, id: ObjectId) {
	const { recurring, expenses } = await collections();
	const bid = tenant(businessId);
	await recurring.deleteOne({ _id: id, businessId: bid });
	// Past expenses stay; they just lose the "Recurring" link.
	await expenses.updateMany({ businessId: bid, recurringId: id }, { $set: { recurringId: null } });
}

/** If a recurring charge is also synced from Etsy/Shopify, make sure it's only counted once. */
async function recheck(businessId: ObjectId, merchant: string, date: string) {
	const { recheckPlatformCharge } = await import('./integrations/sync');
	await recheckPlatformCharge(businessId, merchant, date).catch((e) => console.error('[recurring] recheck failed:', (e as Error).message));
}

/** Post one occurrence. Idempotent: importHash `rec:<id>:<date>` means a re-run (or two servers) can't double-post. */
async function postOccurrence(r: Recurring, date: string): Promise<boolean> {
	const { expenses } = await collections();
	const now = new Date();
	const res = await expenses.updateOne(
		{ businessId: r.businessId, importHash: `rec:${r._id.toHexString()}:${date}` },
		{
			$setOnInsert: {
				_id: new ObjectId(),
				businessId: r.businessId,
				date,
				merchant: r.merchant,
				categoryId: r.categoryId,
				description: r.description,
				client: '',
				taxes: [],
				amountCents: r.amountCents,
				currency: r.currency,
				source: r.source,
				origin: 'recurring',
				recurringId: r._id,
				receiptFileId: null,
				integrationId: null,
				archived: false,
				createdAt: now,
				updatedAt: now
			}
		},
		{ upsert: true }
	);
	if (res.upsertedCount) await recheck(r.businessId, r.merchant, date);
	return res.upsertedCount > 0;
}

/** Is this charge already in the books (same merchant and amount within 3 days), e.g. entered by hand or imported? */
async function alreadyEntered(r: Recurring, date: string): Promise<boolean> {
	const { expenses } = await collections();
	const merchant = new RegExp(`^\\s*${r.merchant.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');
	return !!(await expenses.findOne(
		{
			businessId: r.businessId,
			merchant,
			amountCents: r.amountCents,
			archived: { $ne: true },
			recurringId: { $ne: r._id },
			date: { $gte: addDays(date, -3), $lte: addDays(date, 3) }
		},
		{ projection: { _id: 1 } }
	));
}

export type Backfill = { created: number; skipped: number };

/** Post past occurrences, leaving out any you already have so nothing is counted twice. */
async function backfill(r: Recurring, dates: string[]): Promise<Backfill> {
	const out = { created: 0, skipped: 0 };
	for (const d of dates) {
		if (r.endDate !== null && d > r.endDate) continue;
		if (await alreadyEntered(r, d)) out.skipped++;
		else if (await postOccurrence(r, d)) out.created++;
	}
	return out;
}

/** Move a schedule's start back to `start`, adding the occurrences in between. Later or equal dates change nothing. */
export async function backdateRecurring(businessId: ObjectId, id: ObjectId, start: string): Promise<Backfill> {
	const { recurring } = await collections();
	const r = await recurring.findOne({ _id: id, businessId: tenant(businessId) });
	if (!r) throw new Error('Schedule not found');
	const dates = datesBefore(r.frequency, r.startDate, r.anchorDay, start);
	if (!dates.length) return { created: 0, skipped: 0 };
	if (dates.length > MAX_BACKFILL) throw new Error(TOO_MANY);
	const res = await backfill(r, dates);
	await recurring.updateOne({ _id: r._id, businessId: r.businessId }, { $set: { startDate: dates[0] } });
	return res;
}

/** Turn a saved expense into a schedule and add every occurrence from its start date up to today. */
export async function startRecurring(businessId: ObjectId, e: Parameters<typeof createRecurringFromExpense>[1], input: RecurringInput, today: string): Promise<Backfill> {
	const { recurring } = await collections();
	const r = await createRecurringFromExpense(businessId, e, input.frequency, input.endDate);
	const past = await backdateRecurring(businessId, r._id, input.startDate ?? e.date);
	const dates = datesAfter(r.frequency, e.date, r.anchorDay, today);
	const since = await backfill(r, dates);
	if (dates.length) {
		const next = nextOccurrence(r.frequency, dates[dates.length - 1], r.anchorDay);
		const ended = r.endDate !== null && next > r.endDate;
		await recurring.updateOne({ _id: r._id, businessId: r.businessId }, { $set: { nextRunDate: next, ...(ended ? { active: false } : {}) } });
	}
	return { created: past.created + since.created, skipped: past.skipped + since.skipped };
}

/** Create every due occurrence up to and including `today`. */
export async function runDueRecurring(today: string, businessId?: ObjectId) {
	const { recurring } = await collections();
	const q: Record<string, unknown> = { active: true, nextRunDate: { $lte: today } };
	if (businessId) q.businessId = businessId;
	let created = 0;
	for await (const r of recurring.find(q)) {
		let next = r.nextRunDate;
		while (next <= today && (r.endDate === null || next <= r.endDate)) {
			if (await postOccurrence(r, next)) created++;
			next = nextOccurrence(r.frequency, next, r.anchorDay);
		}
		const ended = r.endDate !== null && next > r.endDate;
		await recurring.updateOne({ _id: r._id }, { $set: { nextRunDate: next, ...(ended ? { active: false } : {}) } });
	}
	return created;
}
