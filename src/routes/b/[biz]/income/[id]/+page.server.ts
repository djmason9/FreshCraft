import { error, fail, redirect } from '@sveltejs/kit';
import { requireBusiness } from '#lib/server/guard.ts';
import { deleteIncome, getIncome, payerSuggestions, updateIncome } from '#lib/server/repos/income.ts';
import { categoryCatalog } from '#lib/server/catalog.ts';
import { parseIncomeForm } from '#lib/server/forms.ts';
import { audit } from '#lib/server/repos/businesses.ts';
import { ObjectId } from '#lib/server/db.ts';
import { amount } from '#lib/money.ts';

async function find(bid: ObjectId, id: string) {
	if (!ObjectId.isValid(id)) error(404, 'Not found');
	const r = await getIncome(bid, new ObjectId(id));
	if (!r) error(404, 'Not found');
	return r;
}

export async function load({ locals, params }) {
	const { bid } = await requireBusiness(locals, params.biz);
	const r = await find(bid, params.id);
	const [cat, payers] = await Promise.all([categoryCatalog(bid, 'income'), payerSuggestions(bid)]);
	return {
		origin: r.origin,
		tree: cat.tree,
		payers,
		values: { date: r.date, payer: r.payer, categoryId: r.categoryId.toHexString(), description: r.description, amount: amount(r.amountCents).replace(/,/g, ''), currency: r.currency }
	};
}

export const actions = {
	save: async ({ locals, params, request }) => {
		const { bid, business, user } = await requireBusiness(locals, params.biz);
		const r = await find(bid, params.id);
		const parsed = parseIncomeForm(await request.formData(), business.currency);
		if (!parsed.ok) return fail(400, { error: parsed.error });
		try {
			await updateIncome(bid, r._id, parsed.data);
		} catch (e) {
			return fail(400, { error: (e as Error).message });
		}
		await audit(bid, user._id, 'update', 'income', r._id);
		redirect(303, `/b/${params.biz}/income`);
	},
	delete: async ({ locals, params }) => {
		const { bid, user } = await requireBusiness(locals, params.biz);
		const r = await find(bid, params.id);
		await deleteIncome(bid, [r._id]);
		await audit(bid, user._id, 'delete', 'income', r._id);
		redirect(303, `/b/${params.biz}/income`);
	}
};
