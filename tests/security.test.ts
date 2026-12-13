import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, stopDb } from './helpers';
import { base32Decode, base32Encode, hotp, newRecoveryCodes, useRecoveryCode, verifyTotp } from '../src/lib/server/security/totp';
import { assertNotLocked, LockedError, loginKeys, recordFailure } from '../src/lib/server/security/throttle';
import { createUser, passwordProblem, validateSession } from '../src/lib/server/auth';
import { mfaStep, passwordStep, safeNext } from '../src/lib/server/security/login';
import { collections } from '../src/lib/server/db';
import { encryptJson } from '../src/lib/server/crypto';
import { sniffReceiptType } from '../src/lib/server/repos/expenses';
import type { Cookies } from '@sveltejs/kit';

beforeAll(startDb);
afterAll(stopDb);

describe('TOTP (RFC 6238 test vectors)', () => {
	const secret = base32Encode(Buffer.from('12345678901234567890'));
	it('base32 round-trips', () => expect(base32Decode(secret).toString()).toBe('12345678901234567890'));
	it('matches the RFC vectors (last 6 digits)', () => {
		expect(hotp(secret, Math.floor(59 / 30))).toBe('287082');
		expect(hotp(secret, Math.floor(1111111109 / 30))).toBe('081804');
		expect(hotp(secret, Math.floor(2000000000 / 30))).toBe('279037');
	});
	it('accepts ±1 step, rejects older and junk', () => {
		const t = 1111111109_000;
		expect(verifyTotp(secret, '081804', t)).toBe(Math.floor(1111111109 / 30));
		expect(verifyTotp(secret, '081804', t + 30_000)).not.toBeNull();
		expect(verifyTotp(secret, '081804', t + 95_000)).toBeNull();
		expect(verifyTotp(secret, 'abcdef', t)).toBeNull();
	});
	it('recovery codes work exactly once', () => {
		const { plain, hashed } = newRecoveryCodes();
		const left = useRecoveryCode(hashed, plain[3].toUpperCase())!;
		expect(left).toHaveLength(9);
		expect(useRecoveryCode(left, plain[3])).toBeNull();
	});
});

describe('passwords and redirects', () => {
	it('rejects weak passwords', () => {
		expect(passwordProblem('short')).toMatch(/12/);
		expect(passwordProblem('aaaaaaaaaaaaaaa')).toMatch(/repetitive/);
		expect(passwordProblem('jordan-secret-pass', 'jordan@x.com')).toMatch(/name or email/);
		expect(passwordProblem('correct horse battery staple')).toBeNull();
	});
	it('only allows same-site redirects after login', () => {
		expect(safeNext('/b/x/expenses')).toBe('/b/x/expenses');
		for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', 'javascript:alert(1)', '/a\r\nSet-Cookie: x'])
			expect(safeNext(bad)).toBe('/');
	});
});

describe('receipt sniffing ignores the claimed type', () => {
	it('detects real files and rejects HTML pretending to be an image', () => {
		expect(sniffReceiptType(Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj'))).toBe('application/pdf');
		expect(sniffReceiptType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).toBe('image/png');
		expect(sniffReceiptType(Buffer.from('<html><script>alert(1)</script></html>'))).toBeNull();
		expect(sniffReceiptType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
	});
});

function fakeCookies(): Cookies {
	const jar = new Map<string, string>();
	return {
		get: (n: string) => jar.get(n),
		getAll: () => [...jar].map(([name, value]) => ({ name, value })),
		set: (n: string, v: string) => void jar.set(n, v),
		delete: (n: string) => void jar.delete(n),
		serialize: () => ''
	} as unknown as Cookies;
}

describe('login flow', () => {
	it('locks an account after 5 wrong passwords from one address', async () => {
		await createUser('lock@example.com', 'Lock', 'a-very-long-password-1');
		const ctx = { cookies: fakeCookies(), ip: '203.0.113.9', userAgent: 'test', secure: true };
		for (let i = 0; i < 5; i++) expect((await passwordStep('lock@example.com', 'wrong', '/', ctx)).kind).toBe('error');
		await expect(passwordStep('lock@example.com', 'a-very-long-password-1', '/', ctx)).rejects.toBeInstanceOf(LockedError);
		// a different address is not locked by this
		const other = { ...ctx, ip: '198.51.100.7', cookies: fakeCookies() };
		expect((await passwordStep('lock@example.com', 'a-very-long-password-1', '/', other)).kind).toBe('session');
	});

	it('locks an address that sprays many accounts', async () => {
		const keys = loginKeys('192.0.2.50', 'x@example.com');
		for (let i = 0; i < 30; i++) await recordFailure([keys[2]]);
		await expect(assertNotLocked(loginKeys('192.0.2.50', 'anyone@example.com'))).rejects.toBeInstanceOf(LockedError);
	});

	it('takes as long for an unknown email as for a wrong password', async () => {
		await createUser('timing@example.com', 'T', 'a-very-long-password-2');
		const time = async (email: string) => {
			const t = performance.now();
			await passwordStep(email, 'nope-nope-nope', '/', { cookies: fakeCookies(), ip: `10.0.0.${Math.random() * 250 | 0}`, userAgent: '', secure: true });
			return performance.now() - t;
		};
		await time('nobody@example.com'); // warm the dummy hash
		const known = await time('timing@example.com');
		const unknown = await time('nobody2@example.com');
		expect(unknown / known).toBeGreaterThan(0.5);
		expect(unknown / known).toBeLessThan(2);
	});

	it('requires a fresh TOTP code when 2FA is on, and never accepts the same code twice', async () => {
		const secret = base32Encode(Buffer.from('abcdefghijabcdefghij'));
		const u = await createUser('mfa@example.com', 'M', 'a-very-long-password-3');
		const { users } = await collections();
		await users.updateOne({ _id: u._id }, { $set: { totp: { secret: encryptJson(secret), enabled: true, recoveryCodes: [] } } });

		const ctx = { cookies: fakeCookies(), ip: '10.1.1.1', userAgent: 'test', secure: true };
		expect((await passwordStep('mfa@example.com', 'a-very-long-password-3', '/x', ctx)).kind).toBe('mfa');
		expect(ctx.cookies.get('__Host-fc_session')).toBeUndefined(); // password alone gives no session
		expect((await mfaStep('000000', ctx)).kind).toBe('error');
		const code = hotp(secret, Math.floor(Date.now() / 30_000));
		expect(await mfaStep(code, ctx)).toEqual({ kind: 'session', next: '/x' });
		const token = ctx.cookies.get('__Host-fc_session');
		expect((await validateSession(token))?.user.email).toBe('mfa@example.com');

		// replay: same code, new sign-in attempt
		const ctx2 = { ...ctx, cookies: fakeCookies() };
		expect((await passwordStep('mfa@example.com', 'a-very-long-password-3', '/', ctx2)).kind).toBe('mfa');
		expect((await mfaStep(code, ctx2)).kind).toBe('error');
	});
});

describe('profile photos and theme', () => {
	const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
	const file = (b: Buffer, name: string, type: string) => new File([new Uint8Array(b)], name, { type });

	it('stores a real image and bumps the version, then removes it', async () => {
		const { saveAvatar, removeAvatar, getAvatar } = await import('../src/lib/server/repos/profile');
		const u = await createUser('photo@example.com', 'Photo Person', 'a-long-enough-passphrase');
		const v = await saveAvatar(u._id, file(png, 'me.png', 'image/png'));
		const { users } = await collections();
		expect((await users.findOne({ _id: u._id }))?.avatarV).toBe(v);
		expect((await getAvatar(u._id))?.type).toBe('image/png');
		await removeAvatar(u._id);
		expect(await getAvatar(u._id)).toBeNull();
		expect((await users.findOne({ _id: u._id }))?.avatarV).toBeUndefined();
	});

	it('refuses SVG, HTML dressed up as a PNG, and oversized files', async () => {
		const { saveAvatar } = await import('../src/lib/server/repos/profile');
		const u = await createUser('photo2@example.com', 'Photo Two', 'a-long-enough-passphrase');
		const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>');
		await expect(saveAvatar(u._id, file(svg, 'x.svg', 'image/svg+xml'))).rejects.toThrow(/JPEG, PNG or WebP/);
		const html = Buffer.from('<html><script>alert(1)</script></html>');
		await expect(saveAvatar(u._id, file(html, 'x.png', 'image/png'))).rejects.toThrow(/JPEG, PNG or WebP/);
		const pdf = Buffer.from('%PDF-1.7 ......................');
		await expect(saveAvatar(u._id, file(pdf, 'x.png', 'image/png'))).rejects.toThrow(/JPEG, PNG or WebP/);
		const big = Buffer.concat([png, Buffer.alloc(600 * 1024)]);
		await expect(saveAvatar(u._id, file(big, 'big.png', 'image/png'))).rejects.toThrow(/too large/);
	});

	it('only accepts known themes', async () => {
		const { isTheme } = await import('../src/lib/server/repos/profile');
		expect(['system', 'light', 'dark'].every(isTheme)).toBe(true);
		expect(isTheme('neon')).toBe(false);
		expect(isTheme('"><script>')).toBe(false);
	});
});
