import { fail, redirect } from '@sveltejs/kit';
import { requireBusiness } from '#lib/server/guard.ts';
import { createExpense, merchantSuggestions, saveReceipt } from '#lib/server/repos/expenses.ts';
import { createRecurringFromExpense, recurringInput } from '#lib/server/recurring.ts';
import { categoryCatalog } from '#lib/server/catalog.ts';
import { parseExpenseForm } from '#lib/server/forms.ts';
import { audit } from '#lib/server/repos/businesses.ts';
import { todayISO } from '#lib/dates.ts';

export async function load({ locals, params }) {
	const { bid, business } = await requireBusiness(locals, params.biz);
	const [cat, merchants] = await Promise.all([categoryCatalog(bid, 'expense'), merchantSuggestions(bid)]);
	return {
		tree: cat.tree,
		merchants,
		values: { date: todayISO(), merchant: '', categoryId: '', description: '', client: '', amount: '', taxes: [], currency: business.currency }
	};
}

export const actions = {
	save: async ({ locals, params, request }) => {
		const { bid, business, user } = await requireBusiness(locals, params.biz);
		const f = await request.formData();
		const parsed = parseExpenseForm(f, business.currency);
		if (!parsed.ok) return fail(400, { error: parsed.error });
		const file = f.get('receipt');
		let receiptFileId = null;
		if (file instanceof File && file.size > 0) {
			try {
				receiptFileId = await saveReceipt(bid, file);
			} catch (e) {
				return fail(400, { error: (e as Error).message });
			}
		}
		const exp = await createExpense(bid, parsed.data, { receiptFileId, source: user.name });
		if (f.get('recurring') === '1') {
			const r = recurringInput.safeParse({ frequency: f.get('frequency'), endDate: String(f.get('endDate') ?? '') });
			if (r.success) await createRecurringFromExpense(bid, exp, r.data.frequency, r.data.endDate);
		}
		await audit(bid, user._id, 'create', 'expense', exp._id);
		redirect(303, `/b/${params.biz}/expenses`);
	}
};
