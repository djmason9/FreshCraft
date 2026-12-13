import { redirect } from '@sveltejs/kit';
import { timingSafeEqual } from 'node:crypto';
import { requireBusiness, requireOwner } from '#lib/server/guard.ts';
import { etsyWhoAmI, exchangeCode } from '#lib/server/integrations/etsy.ts';
import { assertSafeSyncFrom, createIntegration, suggestedSyncFrom, syncIntegration } from '#lib/server/integrations/sync.ts';
import { audit } from '#lib/server/repos/businesses.ts';

export async function GET({ locals, cookies, url }) {
	const raw = cookies.get('fc_etsy_oauth');
	cookies.delete('fc_etsy_oauth', { path: '/integrations/etsy' });
	if (!raw) redirect(303, '/');
	const st = JSON.parse(raw) as { state: string; verifier: string; biz: string; syncFrom: string };
	const back: (msg?: string) => never = (msg) => redirect(303, `/b/${st.biz}/integrations${msg ? `?etsy_error=${encodeURIComponent(msg)}` : ''}`);
	const { bid, role, user } = await requireBusiness(locals, st.biz);
	requireOwner(role);

	const state = url.searchParams.get('state') ?? '';
	if (state.length !== st.state.length || !timingSafeEqual(Buffer.from(state), Buffer.from(st.state))) back('The Etsy sign-in expired or did not match. Please try again.');
	const err = url.searchParams.get('error');
	if (err) back(url.searchParams.get('error_description') ?? err);
	const code = url.searchParams.get('code');
	if (!code) back('Etsy did not return an authorization code.');

	let integrationId;
	try {
		const syncFrom = st.syncFrom || (await suggestedSyncFrom(bid, 'etsy'));
		await assertSafeSyncFrom(bid, 'etsy', syncFrom);
		const creds = await exchangeCode(code!, st.verifier);
		const shop = await etsyWhoAmI(creds);
		const integ = await createIntegration(bid, {
			provider: 'etsy',
			shopId: shop.shopId,
			shopName: shop.shopName,
			credentials: creds,
			syncFrom
		});
		integrationId = integ._id;
		await audit(bid, user._id, 'connect', 'integration', integ._id, { provider: 'etsy' });
	} catch (e) {
		back((e as Error).message);
	}
	await syncIntegration(integrationId!).catch(() => {});
	return back();
}
