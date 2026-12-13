import { fail } from '@sveltejs/kit';
import QRCode from 'qrcode';
import { requireBusiness } from '#lib/server/guard.ts';
import { collections, type User } from '#lib/server/db.ts';
import { hashPassword, invalidateOtherSessions, listSessions, passwordProblem, verifyPassword } from '#lib/server/auth.ts';
import { decryptJson, encryptJson } from '#lib/server/crypto.ts';
import { assertNotLocked, clearFailures, LockedError, recordFailure } from '#lib/server/security/throttle.ts';
import { newRecoveryCodes, newTotpSecret, otpauthUrl, verifyTotp } from '#lib/server/security/totp.ts';

async function fullUser(locals: App.Locals) {
	const { users } = await collections();
	return (await users.findOne({ _id: locals.user!._id })) as User;
}

/** Re-checks the password before sensitive changes; throttled so a stolen session can't guess it. */
async function reauth(user: User, password: string) {
	const key = [{ key: `reauth:${user._id.toHexString()}`, free: 5 }];
	await assertNotLocked(key);
	if (!(await verifyPassword(user.passwordHash, password))) {
		await recordFailure(key);
		return false;
	}
	await clearFailures([key[0].key]);
	return true;
}

type Section = 'password' | 'totp' | 'sessions';
const bad = (section: Section, error: string, extra: Record<string, unknown> = {}) => fail(400, { section, error, ...extra });

async function guarded<T>(section: Section, fn: () => Promise<T>) {
	try {
		return await fn();
	} catch (e) {
		if (e instanceof LockedError) return fail(429, { section, error: e.message });
		throw e;
	}
}

export async function load({ locals, params }) {
	await requireBusiness(locals, params.biz);
	const u = await fullUser(locals);
	let setup: { qr: string; secret: string } | null = null;
	if (u.totp && !u.totp.enabled) {
		const secret = decryptJson<string>(u.totp.secret);
		const url = otpauthUrl(secret, u.email);
		setup = { qr: await QRCode.toDataURL(url, { margin: 1, width: 220, errorCorrectionLevel: 'M' }), secret: secret.replace(/(.{4})/g, '$1 ').trim() };
	}
	return {
		email: u.email,
		totpEnabled: !!u.totp?.enabled,
		recoveryLeft: u.totp?.enabled ? u.totp.recoveryCodes.length : 0,
		setup,
		passwordChangedAt: u.passwordChangedAt?.toISOString() ?? null,
		sessions: await listSessions(u._id, locals.sessionToken)
	};
}

export const actions = {
	password: async ({ locals, request }) =>
		guarded('password', async () => {
			const f = await request.formData();
			const u = await fullUser(locals);
			if (!(await reauth(u, String(f.get('current') ?? '')))) return bad('password', 'Your current password is not right.');
			const next = String(f.get('next') ?? '');
			const problem = passwordProblem(next, u.email, u.name);
			if (problem) return bad('password', problem);
			if (await verifyPassword(u.passwordHash, next)) return bad('password', 'Choose a different password from your current one.');
			const { users } = await collections();
			await users.updateOne({ _id: u._id }, { $set: { passwordHash: await hashPassword(next), passwordChangedAt: new Date() } });
			const n = await invalidateOtherSessions(u._id, locals.sessionToken);
			return { section: 'password', ok: `Password changed${n ? ` and ${n} other device${n === 1 ? '' : 's'} signed out` : ''}.` };
		}),

	startTotp: async ({ locals, request }) =>
		guarded('totp', async () => {
			const u = await fullUser(locals);
			if (u.totp?.enabled) return bad('totp', 'Two-step verification is already on.');
			if (!(await reauth(u, String((await request.formData()).get('password') ?? '')))) return bad('totp', 'Your password is not right.');
			const { users } = await collections();
			await users.updateOne({ _id: u._id }, { $set: { totp: { secret: encryptJson(newTotpSecret()), enabled: false, recoveryCodes: [] } } });
			return { section: 'totp' };
		}),

	confirmTotp: async ({ locals, request }) =>
		guarded('totp', async () => {
			const u = await fullUser(locals);
			if (!u.totp || u.totp.enabled) return bad('totp', 'Start setup again.');
			const key = [{ key: `mfa-setup:${u._id.toHexString()}`, free: 10 }];
			await assertNotLocked(key);
			const step = verifyTotp(decryptJson<string>(u.totp.secret), String((await request.formData()).get('code') ?? ''));
			if (step === null) {
				await recordFailure(key);
				return bad('totp', 'That code didn’t match. Check your phone’s clock is set automatically, then try the newest code.');
			}
			const codes = newRecoveryCodes();
			const { users } = await collections();
			await users.updateOne({ _id: u._id }, { $set: { 'totp.enabled': true, 'totp.lastStep': step, 'totp.recoveryCodes': codes.hashed, 'totp.enabledAt': new Date() } });
			const n = await invalidateOtherSessions(u._id, locals.sessionToken);
			return { section: 'totp', ok: `Two-step verification is on${n ? `; ${n} other device${n === 1 ? '' : 's'} signed out` : ''}.`, recoveryCodes: codes.plain };
		}),

	cancelTotp: async ({ locals }) => {
		const u = await fullUser(locals);
		if (u.totp && !u.totp.enabled) {
			const { users } = await collections();
			await users.updateOne({ _id: u._id }, { $unset: { totp: '' } });
		}
		return { section: 'totp' };
	},

	disableTotp: async ({ locals, request }) =>
		guarded('totp', async () => {
			const f = await request.formData();
			const u = await fullUser(locals);
			if (!u.totp?.enabled) return bad('totp', 'Two-step verification is already off.');
			if (!(await reauth(u, String(f.get('password') ?? '')))) return bad('totp', 'Your password is not right.');
			if (verifyTotp(decryptJson<string>(u.totp.secret), String(f.get('code') ?? '')) === null) return bad('totp', 'That code didn’t match.');
			const { users } = await collections();
			await users.updateOne({ _id: u._id }, { $unset: { totp: '' } });
			return { section: 'totp', ok: 'Two-step verification is off. Turn it back on soon: it’s your best protection.' };
		}),

	newRecoveryCodes: async ({ locals, request }) =>
		guarded('totp', async () => {
			const u = await fullUser(locals);
			if (!u.totp?.enabled) return bad('totp', 'Turn on two-step verification first.');
			if (!(await reauth(u, String((await request.formData()).get('password') ?? '')))) return bad('totp', 'Your password is not right.');
			const codes = newRecoveryCodes();
			const { users } = await collections();
			await users.updateOne({ _id: u._id }, { $set: { 'totp.recoveryCodes': codes.hashed } });
			return { section: 'totp', ok: 'New recovery codes made. The old ones no longer work.', recoveryCodes: codes.plain };
		}),

	signOutOthers: async ({ locals }) => {
		const n = await invalidateOtherSessions(locals.user!._id, locals.sessionToken);
		return { section: 'sessions', ok: n ? `Signed out ${n} other device${n === 1 ? '' : 's'}.` : 'No other devices were signed in.' };
	}
};
