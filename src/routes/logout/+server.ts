import { redirect } from '@sveltejs/kit';
import { clearSessionCookie, invalidateSession } from '#lib/server/auth.ts';

export async function POST({ locals, cookies, url }) {
	if (locals.sessionToken) await invalidateSession(locals.sessionToken);
	clearSessionCookie(cookies, url.protocol === 'https:');
	redirect(303, '/login');
}
