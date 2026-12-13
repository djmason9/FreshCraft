/**
 * Time-based one-time passwords (RFC 6238: HMAC-SHA1, 6 digits, 30 s), as used by
 * Google Authenticator, 1Password, Authy, etc. Plus one-time recovery codes.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP = 30;

export function base32Encode(buf: Buffer): string {
	let bits = 0;
	let value = 0;
	let out = '';
	for (const byte of buf) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			out += B32[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}
	if (bits > 0) out += B32[(value << (5 - bits)) & 31];
	return out;
}

export function base32Decode(s: string): Buffer {
	const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, '');
	let bits = 0;
	let value = 0;
	const out: number[] = [];
	for (const ch of clean) {
		value = (value << 5) | B32.indexOf(ch);
		bits += 5;
		if (bits >= 8) {
			out.push((value >>> (bits - 8)) & 255);
			bits -= 8;
		}
	}
	return Buffer.from(out);
}

/** A new 160-bit secret, base32 encoded. */
export const newTotpSecret = () => base32Encode(randomBytes(20));

export function hotp(secret: string, counter: number): string {
	const msg = Buffer.alloc(8);
	msg.writeBigUInt64BE(BigInt(counter));
	const h = createHmac('sha1', base32Decode(secret)).update(msg).digest();
	const o = h[h.length - 1] & 15;
	const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
	return String(n % 1_000_000).padStart(6, '0');
}

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP);

/**
 * Checks a code against the current step ±1 (clock drift). Returns the matching step,
 * or null. Callers must reject steps <= the last one used, so a code can't be replayed.
 */
export function verifyTotp(secret: string, code: string, now = Date.now()): number | null {
	const c = code.replace(/\s/g, '');
	if (!/^\d{6}$/.test(c)) return null;
	const step = currentStep(now);
	for (const s of [step - 1, step, step + 1]) {
		if (timingSafeEqual(Buffer.from(hotp(secret, s)), Buffer.from(c))) return s;
	}
	return null;
}

export function otpauthUrl(secret: string, account: string, issuer = 'FreshCraft') {
	const label = encodeURIComponent(`${issuer}:${account}`);
	return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP}`;
}

// ── recovery codes ─────────────────────────────────────────────────────────
const hashCode = (c: string) => createHash('sha256').update(c.toLowerCase().replace(/[^a-z0-9]/g, '')).digest('hex');

/** 10 codes like "k7m2-p9xq-4tnw" (60 bits each). Returns plain codes to show once + their hashes to store. */
export function newRecoveryCodes(count = 10) {
	const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
	const plain = Array.from({ length: count }, () => {
		const b = randomBytes(12);
		const s = Array.from(b, (x) => alphabet[x % alphabet.length]).join('');
		return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
	});
	return { plain, hashed: plain.map(hashCode) };
}

/** Returns the remaining hashes if `code` matched one (it is used up), else null. */
export function useRecoveryCode(hashes: string[], code: string): string[] | null {
	const h = hashCode(code);
	if (h.length !== 64 || !hashes.includes(h)) return null;
	return hashes.filter((x) => x !== h);
}
