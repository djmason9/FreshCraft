import { fail } from '@sveltejs/kit';
import { requireBusiness, requireOwner } from '#lib/server/guard.ts';
import { collections, ObjectId } from '#lib/server/db.ts';
import { etsyConfigured, etsyRedirectUri } from '#lib/server/integrations/etsy.ts';
import { normalizeShop, ShopifyClient, type ShopifyCredentials } from '#lib/server/integrations/shopify.ts';
import { archiveOverlap, assertSafeSyncFrom, createIntegration, disconnectIntegration, overlapReport, suggestedSyncFrom, syncIntegration } from '#lib/server/integrations/sync.ts';
import { categoryCatalog } from '#lib/server/catalog.ts';
import { KIND_LABELS } from '#lib/server/integrations/types.ts';
import { isISODate } from '#lib/dates.ts';
import { audit } from '#lib/server/repos/businesses.ts';

export async function load({ locals, params, url }) {
	const { bid } = await requireBusiness(locals, params.biz);
	const { integrations } = await collections();
	const list = await integrations.find({ businessId: bid }).sort({ createdAt: 1 }).toArray();
	const [exp, inc] = await Promise.all([categoryCatalog(bid, 'expense'), categoryCatalog(bid, 'income')]);
	const lookup = { ...exp.lookup, ...inc.lookup };
	const items = await Promise.all(
		list.map(async (i) => ({
			id: i._id.toHexString(),
			provider: i.provider,
			shopName: i.shopName,
			syncFrom: i.syncFrom,
			lastSyncAt: i.lastSyncAt?.toISOString() ?? null,
			status: i.lastSyncStatus,
			error: i.lastSyncError,
			mapping: Object.entries(i.mapping).map(([k, v]) => ({ kind: KIND_LABELS[k] ?? k, category: lookup[v] ? (lookup[v].parent ? `${lookup[v].parent} › ${lookup[v].name}` : lookup[v].name) : '—' })),
			overlap: await overlapReport(bid, i.provider, i.syncFrom)
		}))
	);
	return {
		items,
		etsyConfigured: etsyConfigured(),
		etsyRedirect: etsyRedirectUri(),
		suggested: { etsy: await suggestedSyncFrom(bid, 'etsy'), shopify: await suggestedSyncFrom(bid, 'shopify') },
		etsyError: url.searchParams.get('etsy_error')
	};
}

async function owned(bid: ObjectId, id: string) {
	const { integrations } = await collections();
	if (!ObjectId.isValid(id)) return null;
	return integrations.findOne({ _id: new ObjectId(id), businessId: bid });
}

export const actions = {
	shopify: async ({ locals, params, request }) => {
		const { bid, role, user } = await requireBusiness(locals, params.biz);
		requireOwner(role);
		const f = await request.formData();
		const syncFrom = String(f.get('syncFrom') ?? '');
		if (!isISODate(syncFrom)) return fail(400, { shopifyError: 'Pick a start date.' });
		let creds: ShopifyCredentials;
		try {
			const shop = normalizeShop(String(f.get('shop') ?? ''));
			const token = String(f.get('accessToken') ?? '').trim();
			const clientId = String(f.get('clientId') ?? '').trim();
			const clientSecret = String(f.get('clientSecret') ?? '').trim();
			if (token) creds = { mode: 'token', shop, accessToken: token };
			else if (clientId && clientSecret) creds = { mode: 'client', shop, clientId, clientSecret };
			else return fail(400, { shopifyError: 'Enter the app’s client ID and secret, or an Admin API access token.' });
			await assertSafeSyncFrom(bid, 'shopify', syncFrom);
			const client = new ShopifyClient(creds, async (c) => void (creds = c));
			const info = await client.shopInfo();
			const integ = await createIntegration(bid, { provider: 'shopify', shopId: info.myshopifyDomain, shopName: info.name, credentials: creds, syncFrom });
			await audit(bid, user._id, 'connect', 'integration', integ._id, { provider: 'shopify' });
			await syncIntegration(integ._id).catch(() => {});
		} catch (e) {
			return fail(400, { shopifyError: (e as Error).message });
		}
		return { ok: 'Shopify connected.' };
	},
	sync: async ({ locals, params, request }) => {
		const { bid } = await requireBusiness(locals, params.biz);
		const i = await owned(bid, String((await request.formData()).get('id')));
		if (!i) return fail(404);
		try {
			const r = await syncIntegration(i._id);
			return { ok: `Synced ${r.fetched} transactions across ${r.days} days.` };
		} catch (e) {
			return fail(400, { error: (e as Error).message });
		}
	},
	syncFrom: async ({ locals, params, request }) => {
		const { bid, role } = await requireBusiness(locals, params.biz);
		requireOwner(role);
		const f = await request.formData();
		const i = await owned(bid, String(f.get('id')));
		const d = String(f.get('syncFrom') ?? '');
		if (!i || !isISODate(d)) return fail(400, { error: 'Pick a valid date.' });
		try {
			await assertSafeSyncFrom(bid, i.provider, d);
		} catch (e) {
			return fail(400, { error: (e as Error).message });
		}
		const { integrations, income, expenses, externalTx } = await collections();
		await integrations.updateOne({ _id: i._id }, { $set: { syncFrom: d } });
		// Drop anything synced before the new start date, then re-sync fully.
		await Promise.all([
			income.deleteMany({ businessId: bid, integrationId: i._id, date: { $lt: d } }),
			expenses.deleteMany({ businessId: bid, integrationId: i._id, date: { $lt: d } }),
			externalTx.deleteMany({ businessId: bid, integrationId: i._id, date: { $lt: d } })
		]);
		try {
			await syncIntegration(i._id, { full: true });
		} catch (e) {
			return fail(400, { error: (e as Error).message });
		}
		return { ok: 'Start date updated and re-synced.' };
	},
	archiveOverlap: async ({ locals, params, request }) => {
		const { bid, role } = await requireBusiness(locals, params.biz);
		requireOwner(role);
		const i = await owned(bid, String((await request.formData()).get('id')));
		if (!i) return fail(404);
		await archiveOverlap(bid, i.provider, i.syncFrom);
		return { ok: 'Overlapping manual entries were archived (hidden from reports).' };
	},
	disconnect: async ({ locals, params, request }) => {
		const { bid, role, user } = await requireBusiness(locals, params.biz);
		requireOwner(role);
		const i = await owned(bid, String((await request.formData()).get('id')));
		if (!i) return fail(404);
		await disconnectIntegration(bid, i._id);
		await audit(bid, user._id, 'disconnect', 'integration', i._id, { provider: i.provider });
		return { ok: `${i.shopName} disconnected and its synced entries removed.` };
	}
};
