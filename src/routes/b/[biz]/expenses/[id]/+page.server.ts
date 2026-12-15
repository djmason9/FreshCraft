import { error, fail, redirect } from '@sveltejs/kit';
import { requireBusiness } from '#lib/server/guard.ts';
import { deleteExpenses, deleteReceipt, getExpense, merchantSuggestions, saveReceipt, updateExpense } from '#lib/server/repos/expenses.ts';
import { categoryCatalog } from '#lib/server/catalog.ts';
import { parseExpenseForm } from '#lib/server/forms.ts';
import { audit } from '#lib/server/repos/businesses.ts';
import { collections, ObjectId } from '#lib/server/db.ts';
import { amount } from '#lib/money.ts';
import { todayISO } from '#lib/dates.ts';
import { FREQUENCIES, parseRecurringForm, startRecurring } from '#lib/server/recurring.ts';

async function find(bid: ObjectId, id: string) {
	if (!ObjectId.isValid(id)) error(404, 'Expense not found');
	const e = await getExpense(bid, new ObjectId(id));
	if (!e) error(404, 'Expense not found');
	return e;
}

export async function load({ locals, params }) {
	const { bid } = await requireBusiness(locals, params.biz);
	const e = await find(bid, params.id);
	const [cat, merchants] = await Promise.all([categoryCatalog(bid, 'expense'), merchantSuggestions(bid)]);
	let recurringLabel: string | null = null;
	if (e.recurringId) {
		const { recurring } = await collections();
		const r = await recurring.findOne({ _id: e.recurringId, businessId: bid });
		if (r) recurringLabel = `${FREQUENCIES.find((f) => f.value === r.frequency)?.label ?? r.frequency}${r.active ? '' : ' (stopped)'}`;
	}
	let receiptIsPdf = false;
	if (e.receiptFileId) {
		const { db } = await collections();
		const meta = await db.collection('receipts.files').findOne({ _id: e.receiptFileId });
		receiptIsPdf = meta?.metadata?.contentType === 'application/pdf';
	}
	const plainAmt = (c: number) => amount(c).replace(/,/g, '');
	return {
		id: e._id.toHexString(),
		origin: e.origin,
		tree: cat.tree,
		merchants,
		values: {
			date: e.date,
			merchant: e.merchant,
			categoryId: e.categoryId.toHexString(),
			description: e.description,
			client: e.client,
			amount: plainAmt(e.amountCents),
			taxes: e.taxes.map((t) => ({ name: t.name, amount: plainAmt(t.amountCents) })),
			currency: e.currency
		},
		receiptUrl: e.receiptFileId ? `/b/${params.biz}/receipts/${e.receiptFileId.toHexString()}` : null,
		receiptIsPdf,
		recurringLabel,
		createdAt: e.createdAt.toISOString(),
		source: e.source
	};
}

export const actions = {
	save: async ({ locals, params, request }) => {
		const { bid, business, user } = await requireBusiness(locals, params.biz);
		const e = await find(bid, params.id);
		const f = await request.formData();
		const parsed = parseExpenseForm(f, business.currency);
		if (!parsed.ok) return fail(400, { error: parsed.error });
		// An expense that already belongs to a schedule is managed on the Recurring page.
		const rec = e.recurringId ? null : parseRecurringForm(f, parsed.data.date, todayISO());
		if (rec && !rec.ok) return fail(400, { error: rec.error });
		let receiptFileId: ObjectId | null | undefined = undefined;
		const file = f.get('receipt');
		try {
			if (file instanceof File && file.size > 0) receiptFileId = await saveReceipt(bid, file);
			else if (f.get('removeReceipt') === '1') receiptFileId = null;
			await updateExpense(bid, e._id, parsed.data, receiptFileId);
		} catch (err) {
			return fail(400, { error: (err as Error).message });
		}
		if (receiptFileId !== undefined && e.receiptFileId) await deleteReceipt(bid, e.receiptFileId).catch(() => {});
		if (rec?.data) await startRecurring(bid, await find(bid, params.id), rec.data, todayISO());
		await audit(bid, user._id, 'update', 'expense', e._id);
		redirect(303, `/b/${params.biz}/expenses`);
	},
	delete: async ({ locals, params }) => {
		const { bid, user } = await requireBusiness(locals, params.biz);
		const e = await find(bid, params.id);
		await deleteExpenses(bid, [e._id]);
		await audit(bid, user._id, 'delete', 'expense', e._id);
		redirect(303, `/b/${params.biz}/expenses`);
	}
};
