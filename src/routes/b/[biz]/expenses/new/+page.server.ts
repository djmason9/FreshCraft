import { fail, redirect } from '@sveltejs/kit';
import { requireBusiness } from '#lib/server/guard.ts';
import { createExpense, getExpense, merchantSuggestions, saveReceipt } from '#lib/server/repos/expenses.ts';
import { parseRecurringForm, startRecurring } from '#lib/server/recurring.ts';
import { categoryCatalog } from '#lib/server/catalog.ts';
import { parseExpenseForm } from '#lib/server/forms.ts';
import { audit } from '#lib/server/repos/businesses.ts';
import { ObjectId } from '#lib/server/db.ts';
import { amount } from '#lib/money.ts';
import { todayISO } from '#lib/dates.ts';

export async function load({ locals, params, url }) {
	const { bid, business } = await requireBusiness(locals, params.biz);
	const [cat, merchants] = await Promise.all([categoryCatalog(bid, 'expense'), merchantSuggestions(bid)]);
	// ?from=<id> duplicates an expense: same details, dated today. The receipt and recurring schedule belong to the original.
	const from = url.searchParams.get('from') ?? '';
	const src = ObjectId.isValid(from) ? await getExpense(bid, new ObjectId(from)) : null;
	const copy = src && src.origin !== 'etsy' && src.origin !== 'shopify' ? src : null;
	const plainAmt = (c: number) => amount(c).replace(/,/g, '');
	return {
		duplicate: !!copy,
		tree: cat.tree,
		merchants,
		values: copy
			? {
					date: todayISO(),
					merchant: copy.merchant,
					categoryId: copy.categoryId.toHexString(),
					description: copy.description,
					client: copy.client,
					amount: plainAmt(copy.amountCents),
					taxes: copy.taxes.map((t) => ({ name: t.name, amount: plainAmt(t.amountCents) })),
					currency: copy.currency
				}
			: { date: todayISO(), merchant: '', categoryId: '', description: '', client: '', amount: '', taxes: [], currency: business.currency }
	};
}

export const actions = {
	save: async ({ locals, params, request }) => {
		const { bid, business, user } = await requireBusiness(locals, params.biz);
		const f = await request.formData();
		const parsed = parseExpenseForm(f, business.currency);
		if (!parsed.ok) return fail(400, { error: parsed.error });
		const rec = parseRecurringForm(f, parsed.data.date, todayISO());
		if (!rec.ok) return fail(400, { error: rec.error });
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
		if (rec.data) await startRecurring(bid, exp, rec.data, todayISO());
		await audit(bid, user._id, 'create', 'expense', exp._id);
		redirect(303, `/b/${params.biz}/expenses`);
	}
};
