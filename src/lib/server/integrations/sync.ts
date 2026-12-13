import { collections, ObjectId, tenant, type Integration, type Origin, type Provider } from '../db';
import { decryptJson, encryptJson } from '../crypto';
import { resolveCategory } from '../repos/categories';
import { addDays, todayISO } from '../../dates';
import { EtsyClient, type EtsyCredentials } from './etsy';
import { ShopifyClient, type ShopifyCredentials } from './shopify';
import { DEFAULT_MAPPING, EXPENSE_KINDS, INCOME_KINDS, KIND_LABELS, type ExternalTx, type ProviderClient } from './types';

const PROVIDER_NAME: Record<Provider, string> = { etsy: 'Etsy', shopify: 'Shopify' };

export async function defaultMapping(businessId: ObjectId, provider: Provider) {
	const mapping: Record<string, string> = {};
	for (const [kind, [parent, sub]] of Object.entries(DEFAULT_MAPPING[provider])) {
		const type = INCOME_KINDS.includes(kind as never) ? 'income' : 'expense';
		mapping[kind] = (await resolveCategory(businessId, type, parent, sub)).toHexString();
	}
	return mapping;
}

const NOT_SYNCED = { $nin: ['etsy', 'shopify'] as Origin[] };
/** A synced charge matches a manual/recurring expense of the same amount within this many days. */
const MATCH_DAYS = 3;
/** Subscriptions may be billed a few days off and with tax added, so they match more loosely. */
const SUBSCRIPTION_DAYS = 5;

const dayNum = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000;

/**
 * The last day your books already cover this platform by hand: imported/manual sales
 * ("Online Sales" totals) or platform fees, ads and labels. Syncing must start after it,
 * or those days would be counted twice. Null if nothing covers the platform yet.
 */
export async function manualCoverage(businessId: ObjectId, provider: Provider): Promise<string | null> {
	const { expenses, income, categories } = await collections();
	const bid = tenant(businessId);
	const mapping = await defaultMapping(bid, provider);
	const feeCats = EXPENSE_KINDS.filter((k) => k !== 'subscription').map((k) => new ObjectId(mapping[k]));
	const salesCats = (await categories.find({ businessId: bid, accountType: 'income', name: /online sales|etsy sales|shopify sales/i }).toArray()).map((c) => c._id);
	const rx = new RegExp(PROVIDER_NAME[provider], 'i');
	const [e, i] = await Promise.all([
		expenses.find({ businessId: bid, origin: NOT_SYNCED, archived: { $ne: true }, merchant: rx, categoryId: { $in: feeCats } }).sort({ date: -1 }).limit(1).toArray(),
		income
			.find({ businessId: bid, origin: NOT_SYNCED, archived: { $ne: true }, $or: [{ categoryId: { $in: salesCats } }, { payer: rx }, { payer: /online sales/i }] })
			.sort({ date: -1 })
			.limit(1)
			.toArray()
	]);
	return [e[0]?.date, i[0]?.date].filter((d): d is string => !!d).sort().pop() ?? null;
}

/** Suggested first day to sync: the day after your books stop covering the platform by hand. */
export async function suggestedSyncFrom(businessId: ObjectId, provider: Provider) {
	const covered = await manualCoverage(businessId, provider);
	return covered ? addDays(covered, 1) : `${todayISO().slice(0, 4)}-01-01`;
}

export class OverlapError extends Error {}

/** Refuses a start date inside the range your books already cover, so nothing is counted twice. */
export async function assertSafeSyncFrom(businessId: ObjectId, provider: Provider, syncFrom: string) {
	const covered = await manualCoverage(businessId, provider);
	if (covered && syncFrom <= covered) {
		const name = PROVIDER_NAME[provider];
		throw new OverlapError(
			`Your books already include ${name} sales and fees through ${covered}. Start syncing on ${addDays(covered, 1)} or later so nothing is counted twice.`
		);
	}
}

/**
 * Marks synced charges that are already in the books as their own manual or recurring expense
 * (e.g. the monthly Etsy subscription), so the roll-ups leave them out. Re-run on every sync and
 * whenever a matching expense is added/changed, so the result doesn't depend on which came first.
 */
async function matchManualCharges(integration: Integration, dates: string[]) {
	const { externalTx, expenses } = await collections();
	if (!dates.length) return;
	const sorted = [...dates].sort();
	const lo = addDays(sorted[0], -SUBSCRIPTION_DAYS);
	const hi = addDays(sorted[sorted.length - 1], SUBSCRIPTION_DAYS);
	const txs = await externalTx.find({ integrationId: integration._id, date: { $in: sorted }, kind: { $in: EXPENSE_KINDS } }).sort({ date: 1, amountCents: -1 }).toArray();
	const manual = await expenses
		.find({
			businessId: integration.businessId,
			origin: NOT_SYNCED,
			archived: { $ne: true },
			merchant: new RegExp(PROVIDER_NAME[integration.provider], 'i'),
			// Only entries on/after the sync start: older month-end totals are covered by the start date.
			date: { $gte: lo > integration.syncFrom ? lo : integration.syncFrom, $lte: hi }
		})
		.toArray();
	const claimed = new Set(
		(await externalTx.find({ integrationId: integration._id, date: { $nin: sorted }, matchedExpenseId: { $type: 'objectId' } }, { projection: { matchedExpenseId: 1 } }).toArray()).map((t) =>
			t.matchedExpenseId!.toHexString()
		)
	);
	const ops = [];
	for (const t of txs) {
		const isSub = t.kind === 'subscription';
		const m = manual.find(
			(e) =>
				!claimed.has(e._id.toHexString()) &&
				Math.abs(dayNum(e.date) - dayNum(t.date)) <= (isSub ? SUBSCRIPTION_DAYS : MATCH_DAYS) &&
				(isSub ? Math.abs(e.amountCents - t.amountCents) <= Math.max(100, t.amountCents * 0.2) : e.amountCents === t.amountCents)
		);
		if (m) claimed.add(m._id.toHexString());
		if ((t.matchedExpenseId?.toHexString() ?? null) !== (m?._id.toHexString() ?? null))
			ops.push({ updateOne: { filter: { _id: t._id }, update: { $set: { matchedExpenseId: m?._id ?? null } } } });
	}
	if (ops.length) await externalTx.bulkWrite(ops, { ordered: false });
}

/**
 * Call after a manual/recurring expense is created, changed or deleted: if it looks like a
 * platform charge, re-check matches around its date so it's never counted twice.
 */
export async function recheckPlatformCharge(businessId: ObjectId, merchant: string, ...dates: string[]) {
	const provider = (Object.keys(PROVIDER_NAME) as Provider[]).find((p) => new RegExp(PROVIDER_NAME[p], 'i').test(merchant));
	if (!provider || !dates.length) return;
	const { integrations } = await collections();
	for (const integ of await integrations.find({ businessId: tenant(businessId), provider }).toArray()) {
		const days = new Set<string>();
		for (const d of dates) for (let k = -SUBSCRIPTION_DAYS; k <= SUBSCRIPTION_DAYS; k++) days.add(addDays(d, k));
		await rebuildRollups(integ, days);
	}
}

/** Manual/imported entries that overlap the synced range and would be double-counted. */
export async function overlapReport(businessId: ObjectId, provider: Provider, syncFrom: string) {
	const { expenses, income } = await collections();
	const bid = tenant(businessId);
		const rx = new RegExp(PROVIDER_NAME[provider], 'i');
	const [exp, inc] = await Promise.all([
		expenses.countDocuments({ businessId: bid, merchant: rx, origin: NOT_SYNCED, archived: { $ne: true }, date: { $gte: syncFrom } }),
		income.countDocuments({ businessId: bid, origin: NOT_SYNCED, archived: { $ne: true }, date: { $gte: syncFrom }, $or: [{ payer: rx }, { description: rx }, { payer: /online sales/i }] })
	]);
	return { expenses: exp, income: inc };
}

/** Hide overlapping manual entries from reports (reversible: they're archived, not deleted). */
export async function archiveOverlap(businessId: ObjectId, provider: Provider, syncFrom: string) {
	const { expenses, income } = await collections();
	const bid = tenant(businessId);
		const rx = new RegExp(PROVIDER_NAME[provider], 'i');
	await expenses.updateMany({ businessId: bid, merchant: rx, origin: NOT_SYNCED, date: { $gte: syncFrom } }, { $set: { archived: true } });
	await income.updateMany(
		{ businessId: bid, origin: NOT_SYNCED, date: { $gte: syncFrom }, $or: [{ payer: rx }, { description: rx }, { payer: /online sales/i }] },
		{ $set: { archived: true } }
	);
}

export function clientFor(integration: Integration): ProviderClient {
	const save = async (creds: unknown) => {
		const { integrations } = await collections();
		await integrations.updateOne({ _id: integration._id }, { $set: { credentials: encryptJson(creds) } });
	};
	if (integration.provider === 'etsy') {
		return new EtsyClient(decryptJson<EtsyCredentials>(integration.credentials), integration.shopId, save);
	}
	return new ShopifyClient(decryptJson<ShopifyCredentials>(integration.credentials), save);
}

/** Store raw transactions; returns the set of dates that changed. */
export async function storeTransactions(integration: Integration, txs: ExternalTx[]) {
	const { externalTx } = await collections();
	const dates = new Set<string>();
	if (!txs.length) return dates;
	const ops = txs.map((t) => ({
		updateOne: {
			filter: { businessId: integration.businessId, provider: integration.provider, externalId: t.externalId },
			update: {
				$set: { integrationId: integration._id, kind: t.kind, date: t.date, amountCents: t.amountCents, currency: t.currency, label: t.label, raw: t.raw },
				$setOnInsert: { _id: new ObjectId() }
			},
			upsert: true
		}
	}));
	for (let i = 0; i < ops.length; i += 500) await externalTx.bulkWrite(ops.slice(i, i + 500), { ordered: false });
	for (const t of txs) dates.add(t.date);
	return dates;
}

/**
 * Rebuild the daily roll-up entries (one per kind per day) for the given dates.
 * Idempotent: entries are keyed by importHash `int:<integration>:<kind>:<date>`.
 */
export async function rebuildRollups(integration: Integration, dates: Iterable<string>) {
	const { externalTx, income, expenses } = await collections();
	const list = [...dates];
	if (!list.length) return;
	const name = PROVIDER_NAME[integration.provider];
	const iid = integration._id.toHexString();
	await matchManualCharges(integration, list);
	const sums = await externalTx
		.aggregate<{ _id: { d: string; k: string }; t: number; n: number; c: string }>([
			{ $match: { integrationId: integration._id, date: { $in: list }, matchedExpenseId: { $not: { $type: 'objectId' } } } },
			{ $group: { _id: { d: '$date', k: '$kind' }, t: { $sum: '$amountCents' }, n: { $sum: 1 }, c: { $first: '$currency' } } }
		])
		.toArray();
	const now = new Date();
	for (const date of list) {
		for (const kind of [...INCOME_KINDS, ...EXPENSE_KINDS]) {
			const s = sums.find((x) => x._id.d === date && x._id.k === kind);
			const hash = `int:${iid}:${kind}:${date}`;
			const isIncome = INCOME_KINDS.includes(kind);
			const coll = isIncome ? income : expenses;
			if (!s || s.t === 0) {
				await coll.deleteOne({ businessId: integration.businessId, importHash: hash });
				continue;
			}
			const categoryId = new ObjectId(integration.mapping[kind] ?? integration.mapping.fees);
			const description = `${KIND_LABELS[kind]} · ${s.n} transaction${s.n === 1 ? '' : 's'} (${integration.shopName})`;
			const base = {
				date,
				categoryId,
				description,
				amountCents: s.t,
				currency: s.c,
				origin: integration.provider,
				integrationId: integration._id,
				archived: false,
				updatedAt: now
			};
			if (isIncome) {
				await income.updateOne(
					{ businessId: integration.businessId, importHash: hash },
					{ $set: { ...base, payer: name }, $setOnInsert: { _id: new ObjectId(), businessId: integration.businessId, createdAt: now } },
					{ upsert: true }
				);
			} else {
				await expenses.updateOne(
					{ businessId: integration.businessId, importHash: hash },
					{
						$set: { ...base, merchant: name, source: `${name} sync` },
						$setOnInsert: { _id: new ObjectId(), businessId: integration.businessId, client: '', taxes: [], receiptFileId: null, recurringId: null, createdAt: now }
					},
					{ upsert: true }
				);
			}
		}
	}
}

/** Sync one integration. Re-fetches the last 14 days each time to catch late fees and refunds. */
export async function syncIntegration(integrationId: ObjectId, opts: { full?: boolean; client?: ProviderClient } = {}) {
	const { integrations } = await collections();
	const integration = await integrations.findOne({ _id: integrationId });
	if (!integration) throw new Error('Integration not found');
	await integrations.updateOne({ _id: integration._id }, { $set: { lastSyncStatus: 'running', lastSyncError: null } });
	try {
		const today = todayISO();
		const resume = integration.lastSyncAt && !opts.full ? addDays(integration.lastSyncAt.toISOString().slice(0, 10), -14) : integration.syncFrom;
		const from = resume > integration.syncFrom ? resume : integration.syncFrom;
		const client = opts.client ?? clientFor(integration);
		const txs = await client.fetchTransactions(from, today);
		const dates = await storeTransactions(integration, txs);
		await rebuildRollups(integration, dates);
		await integrations.updateOne({ _id: integration._id }, { $set: { lastSyncStatus: 'ok', lastSyncAt: new Date(), lastSyncError: null } });
		return { fetched: txs.length, days: dates.size };
	} catch (e) {
		await integrations.updateOne({ _id: integration._id }, { $set: { lastSyncStatus: 'error', lastSyncError: (e as Error).message.slice(0, 500) } });
		throw e;
	}
}

export async function syncAllIntegrations() {
	const { integrations } = await collections();
	for (const i of await integrations.find({}).toArray()) {
		try {
			const r = await syncIntegration(i._id);
			console.log(`[integrations] ${i.provider}/${i.shopName}: ${r.fetched} transactions`);
		} catch (e) {
			console.error(`[integrations] ${i.provider}/${i.shopName} failed:`, (e as Error).message);
		}
	}
}

/** Remove an integration and everything it synced. */
export async function disconnectIntegration(businessId: ObjectId, id: ObjectId) {
	const { integrations, externalTx, income, expenses } = await collections();
	const bid = tenant(businessId);
	await Promise.all([
		income.deleteMany({ businessId: bid, integrationId: id }),
		expenses.deleteMany({ businessId: bid, integrationId: id }),
		externalTx.deleteMany({ businessId: bid, integrationId: id })
	]);
	await integrations.deleteOne({ _id: id, businessId: bid });
}

export async function createIntegration(
	businessId: ObjectId,
	input: { provider: Provider; shopId: string; shopName: string; credentials: unknown; syncFrom: string }
) {
	const { integrations } = await collections();
	const bid = tenant(businessId);
	const mapping = await defaultMapping(bid, input.provider);
	const res = await integrations.findOneAndUpdate(
		{ businessId: bid, provider: input.provider, shopId: input.shopId },
		{
			$set: { shopName: input.shopName, credentials: encryptJson(input.credentials), syncFrom: input.syncFrom },
			$setOnInsert: { _id: new ObjectId(), lastSyncAt: null, lastSyncStatus: 'never', lastSyncError: null, mapping, createdAt: new Date() }
		},
		{ upsert: true, returnDocument: 'after' }
	);
	return res!;
}
