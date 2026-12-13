/**
 * Brute-force protection for logins, 2FA codes and password re-entry. Counters live in
 * MongoDB (TTL-expired), so they survive restarts.
 *
 * Each key allows `free` failures, then locks for a growing time: 15 min, 1 h, 6 h, 24 h.
 * Keys are checked together, e.g. per IP + email (stops guessing one account) and
 * per IP (stops spraying many accounts from one address).
 */
import { collections } from '../db';

const LOCKS_MIN = [15, 60, 360, 1440];

export const LIMITS = {
	ipEmail: 5, // wrong passwords for one account from one address
	email: 20, // wrong passwords for one account from anywhere
	ip: 30, // wrong passwords from one address, any account
	mfa: 5 // wrong 2FA codes per user
};

export type ThrottleKey = { key: string; free: number };

export class LockedError extends Error {
	constructor(public until: Date) {
		const mins = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60_000));
		super(`Too many attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
	}
}

/** Throws LockedError if any key is locked. Call before checking the password. */
export async function assertNotLocked(keys: ThrottleKey[]) {
	const { throttle } = await collections();
	const docs = await throttle.find({ _id: { $in: keys.map((k) => k.key) } }).toArray();
	const until = docs
		.map((d) => d.lockedUntil)
		.filter((d): d is Date => !!d && d > new Date())
		.sort((a, b) => b.getTime() - a.getTime())[0];
	if (until) throw new LockedError(until);
}

export async function recordFailure(keys: ThrottleKey[]) {
	const { throttle } = await collections();
	for (const { key, free } of keys) {
		const doc = await throttle.findOneAndUpdate(
			{ _id: key },
			{ $inc: { failures: 1 }, $set: { expireAt: new Date(Date.now() + 2 * 86_400_000) } },
			{ upsert: true, returnDocument: 'after' }
		);
		const n = doc?.failures ?? 1;
		if (n >= free && (n - free) % free === 0) {
			const level = Math.min(Math.floor((n - free) / free), LOCKS_MIN.length - 1);
			const lockedUntil = new Date(Date.now() + LOCKS_MIN[level] * 60_000);
			await throttle.updateOne({ _id: key }, { $set: { lockedUntil, expireAt: new Date(lockedUntil.getTime() + 2 * 86_400_000) } });
		}
	}
}

export async function clearFailures(keys: string[]) {
	const { throttle } = await collections();
	await throttle.deleteMany({ _id: { $in: keys } });
}

export const loginKeys = (ip: string, email: string): ThrottleKey[] => [
	{ key: `ipemail:${ip}|${email}`, free: LIMITS.ipEmail },
	{ key: `email:${email}`, free: LIMITS.email },
	{ key: `ip:${ip}`, free: LIMITS.ip }
];
