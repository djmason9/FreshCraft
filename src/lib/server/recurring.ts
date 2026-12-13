import { z } from 'zod';
import { collections, ObjectId, tenant, type Frequency, type Recurring } from './db';
import { addDays, addMonths, isISODate, parseISO } from '../dates';

export const FREQUENCIES: { value: Frequency; label: string }[] = [
	{ value: 'weekly', label: 'Every Week' },
	{ value: 'biweekly', label: 'Every 2 Weeks' },
	{ value: 'monthly', label: 'Every Month' },
	{ value: 'quarterly', label: 'Every 3 Months' },
	{ value: 'yearly', label: 'Every Year' }
];

/** The next occurrence after `date`. Monthly schedules stick to their anchor day (31st stays end-of-month). */
export function nextOccurrence(freq: Frequency, date: string, anchorDay: number): string {
	switch (freq) {
		case 'weekly':
			return addDays(date, 7);
		case 'biweekly':
			return addDays(date, 14);
		case 'monthly':
			return addMonths(date, 1, anchorDay);
		case 'quarterly':
			return addMonths(date, 3, anchorDay);
		case 'yearly':
			return addMonths(date, 12, anchorDay);
	}
}

export const recurringInput = z.object({
	frequency: z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']),
	endDate: z
		.string()
		.optional()
		.transform((s) => (s ? s : null))
		.refine((s) => s === null || isISODate(s), 'Invalid end date')
});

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

/**
 * Create every due occurrence up to and including `today`. Idempotent: each occurrence
 * has importHash `rec:<id>:<date>`, so a re-run (or two servers) can't double-post.
 */
/** If a recurring charge is also synced from Etsy/Shopify, make sure it's only counted once. */
async function recheck(businessId: ObjectId, merchant: string, date: string) {
	const { recheckPlatformCharge } = await import('./integrations/sync');
	await recheckPlatformCharge(businessId, merchant, date).catch((e) => console.error('[recurring] recheck failed:', (e as Error).message));
}

export async function runDueRecurring(today: string, businessId?: ObjectId) {
	const { recurring, expenses } = await collections();
	const q: Record<string, unknown> = { active: true, nextRunDate: { $lte: today } };
	if (businessId) q.businessId = businessId;
	let created = 0;
	for await (const r of recurring.find(q)) {
		let next = r.nextRunDate;
		while (next <= today && (r.endDate === null || next <= r.endDate)) {
			const now = new Date();
			const res = await expenses.updateOne(
				{ businessId: r.businessId, importHash: `rec:${r._id.toHexString()}:${next}` },
				{
					$setOnInsert: {
						_id: new ObjectId(),
						businessId: r.businessId,
						date: next,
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
			created += res.upsertedCount;
			if (res.upsertedCount) await recheck(r.businessId, r.merchant, next);
			next = nextOccurrence(r.frequency, next, r.anchorDay);
		}
		const ended = r.endDate !== null && next > r.endDate;
		await recurring.updateOne({ _id: r._id }, { $set: { nextRunDate: next, ...(ended ? { active: false } : {}) } });
	}
	return created;
}
