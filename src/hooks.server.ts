import type { Handle } from '@sveltejs/kit/hooks';
import { redirect } from '@sveltejs/kit';
import { sessionCookieName, setSessionCookie, validateSession } from '#lib/server/auth.ts';
import { startScheduler } from '#lib/server/scheduler.ts';
import { assertProductionConfig } from '#lib/server/config.ts';

import { building } from '$app/env';

if (!building) assertProductionConfig();
startScheduler();

const PUBLIC_PATHS = ['/login', '/signup', '/manifest.webmanifest', '/service-worker.js', '/health'];
const STATIC = /^\/(_app|icons)\/|^\/(favicon\.svg|logo-mark\.svg|robots\.txt)$/;

export const handle: Handle = async ({ event, resolve }) => {
	const secure = event.url.protocol === 'https:';
	const path = event.url.pathname;
	const isStatic = STATIC.test(path);

	event.locals.user = null;
	event.locals.sessionToken = null;
	if (!isStatic) {
		const token = event.cookies.get(sessionCookieName(secure));
		const result = await validateSession(token);
		if (result && token) {
			event.locals.user = result.user;
			event.locals.sessionToken = token;
			setSessionCookie(event.cookies, token, result.session.expiresAt, secure);
		}
	}

	const isPublic = isStatic || PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + '/'));
	if (!event.locals.user && !isPublic) {
		const next = path === '/' ? '' : `?next=${encodeURIComponent(path + event.url.search)}`;
		redirect(303, `/login${next}`);
	}

	// Theme is applied on the server so pages render in the right colours with no flash.
	const pref = event.locals.user?.theme ?? 'system';
	const resolved = pref === 'dark' ? 'dark' : 'light'; // "system" is settled by the inline script before paint
	const response = await resolve(event, {
		transformPageChunk: ({ html }) => html.replace('%fc.themePref%', pref).replace('%fc.theme%', resolved)
	});
	const h = response.headers;
	h.set('X-Content-Type-Options', 'nosniff');
	h.set('X-Frame-Options', 'DENY');
	h.set('Referrer-Policy', 'same-origin');
	h.set('Cross-Origin-Opener-Policy', 'same-origin');
	h.set('Cross-Origin-Resource-Policy', 'same-origin');
	h.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
	if (secure) h.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
	// Financial pages must never sit in a shared/proxy cache or the browser's back-forward cache on a shared computer.
	if (!isStatic && !h.has('Cache-Control')) h.set('Cache-Control', 'no-store');
	return response;
};
