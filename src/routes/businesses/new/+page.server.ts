import { fail, redirect } from '@sveltejs/kit';
import { createBusiness } from '#lib/server/repos/businesses.ts';

export const actions = {
	default: async ({ request, locals }) => {
		const f = await request.formData();
		const name = String(f.get('name') ?? '').trim();
		const currency = String(f.get('currency') ?? 'USD').toUpperCase();
		if (!name) return fail(400, { error: 'Give your business a name.' });
		if (!/^[A-Z]{3}$/.test(currency)) return fail(400, { error: 'Currency must be a 3-letter code like USD.' });
		const b = await createBusiness(locals.user!._id, { name, currency, reportName: locals.user!.name });
		redirect(303, `/b/${b.slug}`);
	}
};
