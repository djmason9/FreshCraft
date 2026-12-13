import { fail, redirect } from '@sveltejs/kit';
import { requireBusiness } from '#lib/server/guard.ts';
import { createIncome, payerSuggestions } from '#lib/server/repos/income.ts';
import { categoryCatalog } from '#lib/server/catalog.ts';
import { parseIncomeForm } from '#lib/server/forms.ts';
import { audit } from '#lib/server/repos/businesses.ts';
import { todayISO } from '#lib/dates.ts';

export async function load({ locals, params }) {
	const { bid, business } = await requireBusiness(locals, params.biz);
	const [cat, payers] = await Promise.all([categoryCatalog(bid, 'income'), payerSuggestions(bid)]);
	const sales = cat.tree.find((t) => t.name === 'Sales');
	return {
		tree: cat.tree,
		payers,
		values: { date: todayISO(), payer: '', categoryId: sales?._id ?? '', description: '', amount: '', currency: business.currency }
	};
}

export const actions = {
	save: async ({ locals, params, request }) => {
		const { bid, business, user } = await requireBusiness(locals, params.biz);
		const parsed = parseIncomeForm(await request.formData(), business.currency);
		if (!parsed.ok) return fail(400, { error: parsed.error });
		const doc = await createIncome(bid, parsed.data);
		await audit(bid, user._id, 'create', 'income', doc._id);
		redirect(303, `/b/${params.biz}/income`);
	}
};
