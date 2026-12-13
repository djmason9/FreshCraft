import { redirect } from '@sveltejs/kit';
import { businessesForUser } from '#lib/server/repos/businesses.ts';

// `?go=` lets PWA shortcuts deep-link into the first business (e.g. go=expenses/new).
const GO = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/;

export async function load({ locals, url }) {
	const list = await businessesForUser(locals.user!._id);
	if (list.length === 0) redirect(303, '/businesses/new');
	const go = url.searchParams.get('go') ?? '';
	redirect(303, `/b/${list[0].slug}${GO.test(go) ? `/${go}` : ''}`);
}
