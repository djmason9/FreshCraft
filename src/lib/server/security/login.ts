/**
 * The sign-in flow: password (throttled, constant-time for unknown emails) → optional
 * 2FA step (throttled, single-use codes) → new session.
 */
import type { Cookies } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import { collections, ObjectId, type User } from '../db';
import { createSession, setSessionCookie, sha256, verifyAgainstDummy, verifyPassword } from '../auth';
import { decryptJson } from '../crypto';
import { assertNotLocked, clearFailures, LIMITS, loginKeys, recordFailure } from './throttle';
import { useRecoveryCode, verifyTotp } from './totp';

export const MFA_COOKIE = 'fc_mfa';
const MFA_MINUTES = 5;

export function safeNext(n: string | null | undefined) {
	return n && /^\/(?![/\\])/.test(n) && !/[\r\n]/.test(n) ? n : '/';
}

export type LoginResult = { kind: 'session'; next: string } | { kind: 'mfa' } | { kind: 'error'; message: string };

type Ctx = { cookies: Cookies; ip: string; userAgent: string; secure: boolean };

async function startSession(userId: ObjectId, ctx: Ctx) {
	const s = await createSession(userId, { ip: ctx.ip, userAgent: ctx.userAgent });
	setSessionCookie(ctx.cookies, s.token, s.expiresAt, ctx.secure);
}

export async function passwordStep(email: string, password: string, next: string, ctx: Ctx): Promise<LoginResult> {
	const keys = loginKeys(ctx.ip, email);
	await assertNotLocked(keys); // throws LockedError
	const { users, mfaTickets } = await collections();
	const user = email ? await users.findOne({ email }) : null;
	const ok = user ? await verifyPassword(user.passwordHash, password) : await verifyAgainstDummy(password);
	if (!user || !ok) {
		await recordFailure(keys);
		console.warn(`[auth] failed login for ${JSON.stringify(email)} from ${ctx.ip}`);
		return { kind: 'error', message: 'That email and password don’t match.' };
	}
	await clearFailures([keys[0].key]);
	if (user.totp?.enabled) {
		const token = randomBytes(32).toString('base64url');
		await mfaTickets.insertOne({ _id: sha256(token), userId: user._id, next, attempts: 0, expireAt: new Date(Date.now() + MFA_MINUTES * 60_000) });
		ctx.cookies.set(MFA_COOKIE, token, { path: '/login', httpOnly: true, sameSite: 'strict', secure: ctx.secure, maxAge: MFA_MINUTES * 60 });
		return { kind: 'mfa' };
	}
	await startSession(user._id, ctx);
	return { kind: 'session', next };
}

export async function pendingMfa(cookies: Cookies) {
	const token = cookies.get(MFA_COOKIE);
	if (!token) return null;
	const { mfaTickets } = await collections();
	const t = await mfaTickets.findOne({ _id: sha256(token) });
	return t && t.expireAt > new Date() ? t : null;
}

/** Second step: a 6-digit authenticator code or a one-time recovery code. */
export async function mfaStep(code: string, ctx: Ctx): Promise<LoginResult> {
	const ticket = await pendingMfa(ctx.cookies);
	if (!ticket) return { kind: 'error', message: 'Your sign-in timed out. Enter your password again.' };
	const key = { key: `mfa:${ticket.userId.toHexString()}`, free: LIMITS.mfa };
	await assertNotLocked([key]);
	const { users, mfaTickets } = await collections();
	const user = (await users.findOne({ _id: ticket.userId })) as User | null;
	if (!user?.totp?.enabled) return { kind: 'error', message: 'Your sign-in timed out. Enter your password again.' };

	let ok = false;
	const step = verifyTotp(decryptJson<string>(user.totp.secret), code);
	if (step !== null && step > (user.totp.lastStep ?? -1)) {
		// Conditional update: a code can only ever be used once, even by two requests at the same instant.
		const r = await users.updateOne(
			{ _id: user._id, $or: [{ 'totp.lastStep': { $exists: false } }, { 'totp.lastStep': { $lt: step } }] },
			{ $set: { 'totp.lastStep': step } }
		);
		ok = r.modifiedCount === 1;
	} else if (step === null && code.replace(/\s/g, '').length > 6) {
		const remaining = useRecoveryCode(user.totp.recoveryCodes, code);
		if (remaining) {
			const r = await users.updateOne({ _id: user._id, 'totp.recoveryCodes': user.totp.recoveryCodes }, { $set: { 'totp.recoveryCodes': remaining } });
			ok = r.modifiedCount === 1;
			if (ok) console.warn(`[auth] recovery code used for ${user.email}; ${remaining.length} left`);
		}
	}
	if (!ok) {
		await recordFailure([key]);
		await mfaTickets.updateOne({ _id: ticket._id }, { $inc: { attempts: 1 } });
		if (ticket.attempts + 1 >= LIMITS.mfa) {
			await mfaTickets.deleteOne({ _id: ticket._id });
			ctx.cookies.delete(MFA_COOKIE, { path: '/login' });
			return { kind: 'error', message: 'Too many wrong codes. Enter your password again.' };
		}
		console.warn(`[auth] wrong 2FA code for ${user.email} from ${ctx.ip}`);
		return { kind: 'error', message: 'That code didn’t work. Codes change every 30 seconds.' };
	}
	await clearFailures([key.key]);
	await mfaTickets.deleteOne({ _id: ticket._id });
	ctx.cookies.delete(MFA_COOKIE, { path: '/login' });
	await startSession(user._id, ctx);
	return { kind: 'session', next: ticket.next };
}
