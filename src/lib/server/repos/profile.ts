import { Binary, type ObjectId } from 'mongodb';
import { collections, THEMES, type Avatar, type Theme } from '../db.ts';
import { sniffReceiptType } from './expenses.ts';

/** The browser crops/resizes to 256 px before upload, so real uploads are ~20–60 KB. */
export const AVATAR_MAX_BYTES = 512 * 1024;
const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const isTheme = (v: unknown): v is Theme => typeof v === 'string' && (THEMES as readonly string[]).includes(v);

export async function setTheme(userId: ObjectId, theme: Theme) {
	const { users } = await collections();
	await users.updateOne({ _id: userId }, { $set: { theme } });
}

/**
 * Stores a profile photo. The type comes from the file's own bytes (never the
 * browser's claim), and only plain raster formats are allowed — no SVG, which
 * can carry script.
 */
export async function saveAvatar(userId: ObjectId, file: File): Promise<number> {
	if (!file || file.size === 0) throw new Error('Choose a photo first.');
	if (file.size > AVATAR_MAX_BYTES) throw new Error('That photo is too large. Try a smaller one (under 512 KB).');
	const buf = Buffer.from(await file.arrayBuffer());
	const type = sniffReceiptType(buf);
	if (!type || !(AVATAR_TYPES as readonly string[]).includes(type)) throw new Error('Photos must be a JPEG, PNG or WebP image.');
	const { avatars, users } = await collections();
	const v = Date.now();
	await avatars.replaceOne({ _id: userId }, { data: new Binary(buf), type: type as Avatar['type'], updatedAt: new Date(v) }, { upsert: true });
	await users.updateOne({ _id: userId }, { $set: { avatarV: v } });
	return v;
}

export async function removeAvatar(userId: ObjectId) {
	const { avatars, users } = await collections();
	await avatars.deleteOne({ _id: userId });
	await users.updateOne({ _id: userId }, { $unset: { avatarV: '' } });
}

export async function getAvatar(userId: ObjectId) {
	const { avatars } = await collections();
	return avatars.findOne({ _id: userId });
}
