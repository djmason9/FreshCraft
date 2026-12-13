import { hash, verify } from '@node-rs/argon2';
import { createHash, randomBytes } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { collections, ObjectId, type User } from './db';

/**
 * Over HTTPS the cookie uses the `__Host-` prefix: the browser then guarantees it was set
 * by this exact host, over HTTPS, for path "/", and can't be overwritten by a subdomain.
 */
export const sessionCookieName = (secure: boolean) => (secure ? '__Host-fc_session' : 'fc_session');

/** Sessions slide: each use extends them to IDLE_DAYS, but never past MAX_DAYS from sign-in. */
const IDLE_DAYS = 14;
const MAX_DAYS = 60;
const DAY = 86_400_000;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

// OWASP-recommended Argon2id parameters (64 MiB, 3 passes).
const ARGON = { memoryCost: 65536, timeCost: 3, parallelism: 1 } as const;

export async function hashPassword(pw: string) {
	return hash(pw, ARGON);
}

export async function verifyPassword(hashStr: string, pw: string) {
	try {
		return await verify(hashStr, pw);
	} catch {
		return false;
	}
}

/** Hash of a random password; verifying against it makes "no such user" take as long as a wrong password. */
let dummyHash: Promise<string> | null = null;
export async function verifyAgainstDummy(pw: string) {
	dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
	await verifyPassword(await dummyHash, pw);
	return false;
}

/** Returns an error message, or null if the password is acceptable. */
export function passwordProblem(pw: string, email = '', name = ''): string | null {
	if (pw.length < 12) return 'Use a password of at least 12 characters (a few random words works well).';
	if (pw.length > 256) return 'That password is too long.';
	const lower = pw.toLowerCase();
	if (new Set(lower).size < 5) return 'That password is too repetitive.';
	const local = email.split('@')[0]?.toLowerCase();
	if ((local && local.length >= 4 && lower.includes(local)) || (name && name.length >= 4 && lower.includes(name.toLowerCase())))
		return 'Don’t use your name or email in your password.';
	if (/^(password|freshcraft|qwerty|letmein|welcome|admin|123456)/.test(lower)) return 'That password is too easy to guess.';
	return null;
}

export async function createUser(email: string, name: string, password: string): Promise<User> {
	const { users } = await collections();
	const user: User = {
		_id: new ObjectId(),
		email: email.trim().toLowerCase(),
		name: name.trim(),
		passwordHash: await hashPassword(password),
		createdAt: new Date(),
		passwordChangedAt: new Date()
	};
	await users.insertOne(user);
	return user;
}

export async function createSession(userId: ObjectId, meta: { ip?: string; userAgent?: string } = {}) {
	const { sessions } = await collections();
	const token = randomBytes(32).toString('base64url');
	const now = new Date();
	const expiresAt = new Date(now.getTime() + IDLE_DAYS * DAY);
	await sessions.insertOne({
		_id: sha256(token),
		userId,
		expiresAt,
		createdAt: now,
		lastSeenAt: now,
		ip: meta.ip,
		userAgent: meta.userAgent?.slice(0, 300)
	});
	return { token, expiresAt };
}

export async function validateSession(token: string | undefined) {
	if (!token || token.length > 100) return null;
	const { sessions, users } = await collections();
	const session = await sessions.findOne({ _id: sha256(token) });
	const now = Date.now();
	if (!session || session.expiresAt.getTime() < now) return null;
	const hardLimit = (session.createdAt?.getTime() ?? now) + MAX_DAYS * DAY;
	if (hardLimit < now) {
		await sessions.deleteOne({ _id: session._id });
		return null;
	}
	// Extend at most once an hour, to keep writes down.
	if (!session.lastSeenAt || now - session.lastSeenAt.getTime() > 3_600_000) {
		const expiresAt = new Date(Math.min(now + IDLE_DAYS * DAY, hardLimit));
		await sessions.updateOne({ _id: session._id }, { $set: { expiresAt, lastSeenAt: new Date(now) } });
		session.expiresAt = expiresAt;
	}
	const user = await users.findOne({ _id: session.userId }, { projection: { passwordHash: 0, 'totp.secret': 0, 'totp.recoveryCodes': 0 } });
	if (!user) return null;
	return { user, session };
}

export async function invalidateSession(token: string) {
	const { sessions } = await collections();
	await sessions.deleteOne({ _id: sha256(token) });
}

/** Signs a user out everywhere, optionally keeping the current session. */
export async function invalidateOtherSessions(userId: ObjectId, keepToken?: string | null) {
	const { sessions } = await collections();
	const keep = keepToken ? sha256(keepToken) : '';
	const r = await sessions.deleteMany({ userId, _id: { $ne: keep } });
	return r.deletedCount;
}

export async function listSessions(userId: ObjectId, currentToken?: string | null) {
	const { sessions } = await collections();
	const cur = currentToken ? sha256(currentToken) : '';
	const rows = await sessions.find({ userId, expiresAt: { $gt: new Date() } }).sort({ lastSeenAt: -1 }).limit(50).toArray();
	return rows.map((s) => ({
		current: s._id === cur,
		createdAt: s.createdAt?.toISOString() ?? null,
		lastSeenAt: s.lastSeenAt?.toISOString() ?? null,
		ip: s.ip ?? '',
		userAgent: s.userAgent ?? ''
	}));
}

export function setSessionCookie(cookies: Cookies, token: string, expiresAt: Date, secure: boolean) {
	cookies.set(sessionCookieName(secure), token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure,
		expires: expiresAt
	});
}

export function clearSessionCookie(cookies: Cookies, secure: boolean) {
	cookies.delete(sessionCookieName(secure), { path: '/', secure });
}

export { sha256 };
