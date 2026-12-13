import { z } from 'zod';
import { collections, ObjectId, tenant, type Income, type Origin } from '../db';
import { isISODate } from '../../dates';

export const incomeInput = z.object({
	date: z.string().refine(isISODate, 'Pick a date'),
	payer: z.string().trim().min(1, 'Who paid you?').max(200),
	categoryId: z.string().refine((s) => ObjectId.isValid(s), 'Pick a category'),
	description: z.string().trim().max(2000).default(''),
	amountCents: z.number().int(),
	currency: z.string().length(3).default('USD')
});
export type IncomeInput = z.infer<typeof incomeInput>;

export type IncomeFilter = { q?: string; from?: string; to?: string; origin?: Origin; payer?: string };

function buildQuery(businessId: ObjectId, f: IncomeFilter) {
	const q: Record<string, unknown> = { businessId: tenant(businessId), archived: { $ne: true } };
	if (f.from || f.to) q.date = { ...(f.from ? { $gte: f.from } : {}), ...(f.to ? { $lte: f.to } : {}) };
	if (f.origin) q.origin = f.origin;
	if (f.payer) q.payer = f.payer;
	if (f.q) {
		const rx = new RegExp(f.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
		q.$or = [{ payer: rx }, { description: rx }];
	}
	return q;
}

export async function listIncome(businessId: ObjectId, f: IncomeFilter, page = 1, pageSize = 50) {
	const { income } = await collections();
	const q = buildQuery(businessId, f);
	const [rows, total, sum] = await Promise.all([
		income.find(q).sort({ date: -1, createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).toArray(),
		income.countDocuments(q),
		income.aggregate<{ t: number }>([{ $match: q }, { $group: { _id: null, t: { $sum: '$amountCents' } } }]).toArray()
	]);
	return { rows, total, totalCents: sum[0]?.t ?? 0, page, pageSize };
}

export async function getIncome(businessId: ObjectId, id: ObjectId) {
	const { income } = await collections();
	return income.findOne({ _id: id, businessId: tenant(businessId) });
}

export async function createIncome(
	businessId: ObjectId,
	input: IncomeInput,
	extra: Partial<Pick<Income, 'origin' | 'importHash' | 'integrationId'>> = {}
) {
	const { income } = await collections();
	const now = new Date();
	const doc: Income = {
		_id: new ObjectId(),
		businessId: tenant(businessId),
		date: input.date,
		payer: input.payer,
		categoryId: new ObjectId(input.categoryId),
		description: input.description,
		amountCents: input.amountCents,
		currency: input.currency,
		origin: extra.origin ?? 'manual',
		importHash: extra.importHash ?? null,
		integrationId: extra.integrationId ?? null,
		archived: false,
		createdAt: now,
		updatedAt: now
	};
	await income.insertOne(doc);
	return doc;
}

export async function updateIncome(businessId: ObjectId, id: ObjectId, input: IncomeInput) {
	const { income } = await collections();
	const existing = await getIncome(businessId, id);
	if (!existing) throw new Error('Income entry not found');
	if (existing.origin === 'etsy' || existing.origin === 'shopify') {
		throw new Error('Synced entries are read-only. Re-sync the integration instead.');
	}
	await income.updateOne(
		{ _id: id, businessId: tenant(businessId) },
		{
			$set: {
				date: input.date,
				payer: input.payer,
				categoryId: new ObjectId(input.categoryId),
				description: input.description,
				amountCents: input.amountCents,
				currency: input.currency,
				updatedAt: new Date()
			}
		}
	);
}

export async function deleteIncome(businessId: ObjectId, ids: ObjectId[]) {
	const { income } = await collections();
	const r = await income.deleteMany({ businessId: tenant(businessId), _id: { $in: ids }, origin: { $nin: ['etsy', 'shopify'] } });
	return r.deletedCount;
}

export async function payerSuggestions(businessId: ObjectId) {
	const { income } = await collections();
	return (await income.distinct('payer', { businessId: tenant(businessId) })).sort();
}
