import { error, redirect } from '@sveltejs/kit';
import { requireBusiness, requireOwner } from '#lib/server/guard.ts';
import { etsyAuthorizeUrl, etsyConfigured, pkce } from '#lib/server/integrations/etsy.ts';
import { isISODate } from '#lib/dates.ts';
import { assertSafeSyncFrom, suggestedSyncFrom } from '#lib/server/integrations/sync.ts';

export async function GET({ locals, params, cookies, url }) {
	const { bid, role } = await requireBusiness(locals, params.biz);
	requireOwner(role);
	if (!etsyConfigured()) error(400, 'Set ETSY_API_KEY and ETSY_SHARED_SECRET on the server first.');
	const asked = url.searchParams.get('syncFrom') ?? '';
	const syncFrom = isISODate(asked) ? asked : await suggestedSyncFrom(bid, 'etsy');
	try {
		await assertSafeSyncFrom(bid, 'etsy', syncFrom);
	} catch (e) {
		redirect(303, `/b/${params.biz}/integrations?etsy_error=${encodeURIComponent((e as Error).message)}`);
	}
	const p = pkce();
	cookies.set('fc_etsy_oauth', JSON.stringify({ state: p.state, verifier: p.verifier, biz: params.biz, syncFrom }), {
		path: '/integrations/etsy',
		httpOnly: true,
		sameSite: 'lax',
		secure: url.protocol === 'https:',
		maxAge: 600
	});
	redirect(303, etsyAuthorizeUrl(p.state, p.challenge), { external: true });
}
