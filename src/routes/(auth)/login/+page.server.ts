import { fail, redirect } from '@sveltejs/kit';
import { collections } from '#lib/server/db.ts';
import { config } from '#lib/server/config.ts';
import { LockedError } from '#lib/server/security/throttle.ts';
import { mfaStep, passwordStep, pendingMfa, safeNext } from '#lib/server/security/login.ts';

export async function load({ locals, cookies }) {
	if (locals.user) redirect(303, '/');
	const { users } = await collections();
	const noUsers = (await users.estimatedDocumentCount()) === 0;
	return { allowSignup: config.openSignup || noUsers, mfa: !!(await pendingMfa(cookies)) };
}

const ctxOf = (e: { cookies: import('@sveltejs/kit').Cookies; getClientAddress: () => string; request: Request; url: URL }) => ({
	cookies: e.cookies,
	ip: e.getClientAddress(),
	userAgent: e.request.headers.get('user-agent') ?? '',
	secure: e.url.protocol === 'https:'
});

export const actions = {
	login: async (e) => {
		const f = await e.request.formData();
		const email = String(f.get('email') ?? '').trim().toLowerCase().slice(0, 254);
		const password = String(f.get('password') ?? '').slice(0, 256);
		try {
			const r = await passwordStep(email, password, safeNext(e.url.searchParams.get('next')), ctxOf(e));
			if (r.kind === 'error') return fail(400, { email, error: r.message });
			if (r.kind === 'mfa') return { mfa: true };
			redirect(303, r.next);
		} catch (err) {
			if (err instanceof LockedError) return fail(429, { email, error: err.message });
			throw err;
		}
	},
	verify: async (e) => {
		const f = await e.request.formData();
		const code = String(f.get('code') ?? '').slice(0, 40);
		try {
			const r = await mfaStep(code, ctxOf(e));
			if (r.kind === 'error') return fail(400, { mfa: !!(await pendingMfa(e.cookies)), error: r.message });
			if (r.kind === 'session') redirect(303, safeNext(r.next));
		} catch (err) {
			if (err instanceof LockedError) return fail(429, { mfa: true, error: err.message });
			throw err;
		}
	}
};
