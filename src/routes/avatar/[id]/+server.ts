import { error } from '@sveltejs/kit';
import { ObjectId } from 'mongodb';
import { collections } from '#lib/server/db.ts';
import { getAvatar } from '#lib/server/repos/profile.ts';

/** A user's profile photo. Visible to that user and to people who share a business with them. */
export async function GET({ locals, params }) {
	const me = locals.user;
	if (!me) error(401, 'Sign in first');
	if (!ObjectId.isValid(params.id)) error(404, 'Not found');
	const id = new ObjectId(params.id);
	if (!id.equals(me._id)) {
		const { memberships } = await collections();
		const mine = await memberships.find({ userId: me._id }).project<{ businessId: ObjectId }>({ businessId: 1 }).toArray();
		const shared = await memberships.findOne({ userId: id, businessId: { $in: mine.map((m) => m.businessId) } });
		if (!shared) error(404, 'Not found');
	}
	const a = await getAvatar(id);
	if (!a) error(404, 'Not found');
	return new Response(new Uint8Array(a.data.buffer), {
		headers: {
			'Content-Type': a.type,
			// URLs carry ?v=<version>, so a changed photo gets a new URL.
			'Cache-Control': 'private, max-age=31536000, immutable',
			'Content-Security-Policy': "default-src 'none'; sandbox",
			'Content-Disposition': 'inline; filename="avatar"'
		}
	});
}
