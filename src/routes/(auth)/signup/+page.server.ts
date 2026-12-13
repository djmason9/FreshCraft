import { error, fail, redirect } from '@sveltejs/kit';
import { collections } from '#lib/server/db.ts';
import { createSession, createUser, passwordProblem, setSessionCookie } from '#lib/server/auth.ts';
import { config } from '#lib/server/config.ts';
import { assertNotLocked, LockedError, recordFailure } from '#lib/server/security/throttle.ts';

const CLOSED = 'Sign-ups are closed on this server. Ask the owner to add you from Settings → People.';

/** Only the first account (the owner) can sign up, unless ALLOW_SIGNUP=true. */
async function signupOpen() {
	if (config.openSignup) return true;
	const { users } = await collections();
	return (await users.estimatedDocumentCount()) === 0;
}

export async function load({ locals }) {
	if (locals.user) redirect(303, '/');
	if (!(await signupOpen())) error(403, CLOSED);
}

export const actions = {
	default: async ({ request, cookies, url, getClientAddress }) => {
		if (!(await signupOpen())) error(403, CLOSED);
		const ip = getClientAddress();
		const key = [{ key: `signup:${ip}`, free: 10 }];
		try {
			await assertNotLocked(key);
		} catch (e) {
			if (e instanceof LockedError) return fail(429, { name: '', email: '', error: e.message });
			throw e;
		}
		const f = await request.formData();
		const name = String(f.get('name') ?? '').trim().slice(0, 100);
		const email = String(f.get('email') ?? '').trim().toLowerCase().slice(0, 254);
		const password = String(f.get('password') ?? '');
		if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, { name, email, error: 'Enter your name and a valid email.' });
		const problem = passwordProblem(password, email, name);
		if (problem) return fail(400, { name, email, error: problem });
		const { users } = await collections();
		if (await users.findOne({ email })) {
			await recordFailure(key);
			return fail(400, { name, email, error: 'An account with that email already exists.' });
		}
		const user = await createUser(email, name, password);
		const s = await createSession(user._id, { ip, userAgent: request.headers.get('user-agent') ?? '' });
		setSessionCookie(cookies, s.token, s.expiresAt, url.protocol === 'https:');
		redirect(303, '/businesses/new');
	}
};
