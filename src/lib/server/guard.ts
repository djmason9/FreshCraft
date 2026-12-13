import { error, redirect } from '@sveltejs/kit';
import { businessForMember } from './repos/businesses';

/**
 * Every /b/[biz] load, action and endpoint calls this. Layout loads alone don't
 * protect form actions or +server endpoints, so each one re-checks membership.
 */
export async function requireBusiness(locals: App.Locals, slug: string) {
	if (!locals.user) redirect(303, '/login');
	const found = await businessForMember(slug, locals.user._id);
	if (!found) error(404, 'Business not found');
	return { user: locals.user, business: found.business, role: found.role, bid: found.business._id };
}

export function requireOwner(role: string) {
	if (role !== 'owner') error(403, 'Only the business owner can do that');
}
