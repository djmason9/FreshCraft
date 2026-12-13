import { requireBusiness } from '#lib/server/guard.ts';
import { businessesForUser } from '#lib/server/repos/businesses.ts';
import { plain } from '#lib/serialize.ts';

export async function load({ locals, params }) {
	const { business, role, user } = await requireBusiness(locals, params.biz);
	const all = await businessesForUser(user._id);
	return {
		business: plain(business),
		role,
		user: { id: user._id.toHexString(), name: user.name, email: user.email, avatarV: user.avatarV ?? null },
		businesses: all.map((b) => ({ slug: b.slug, name: b.name }))
	};
}
