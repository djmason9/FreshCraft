import { fail } from '@sveltejs/kit';
import { requireBusiness } from '#lib/server/guard.ts';
import { deleteRecurring, FREQUENCIES, listRecurring, runDueRecurring, updateRecurring } from '#lib/server/recurring.ts';
import { categoryCatalog } from '#lib/server/catalog.ts';
import { ObjectId } from '#lib/server/db.ts';
import { plain } from '#lib/serialize.ts';
import { toCents } from '#lib/money.ts';
import { todayISO } from '#lib/dates.ts';

export async function load({ locals, params }) {
	const { bid } = await requireBusiness(locals, params.biz);
	const [rows, cat] = await Promise.all([listRecurring(bid), categoryCatalog(bid, 'expense')]);
	return { rows: plain(rows), lookup: cat.lookup, frequencies: FREQUENCIES };
}

const idOf = async (request: Request) => {
	const f = await request.formData();
	const id = String(f.get('id') ?? '');
	return { f, id: ObjectId.isValid(id) ? new ObjectId(id) : null };
};

export const actions = {
	toggle: async ({ locals, params, request }) => {
		const { bid } = await requireBusiness(locals, params.biz);
		const { f, id } = await idOf(request);
		if (!id) return fail(400);
		await updateRecurring(bid, id, { active: f.get('active') === '1' });
		if (f.get('active') === '1') await runDueRecurring(todayISO(), bid);
	},
	update: async ({ locals, params, request }) => {
		const { bid } = await requireBusiness(locals, params.biz);
		const { f, id } = await idOf(request);
		if (!id) return fail(400);
		try {
			const freq = String(f.get('frequency'));
			if (!FREQUENCIES.some((x) => x.value === freq)) throw new Error('Pick a frequency');
			await updateRecurring(bid, id, { amountCents: toCents(String(f.get('amount'))), frequency: freq as never, endDate: String(f.get('endDate') || '') || null });
		} catch (e) {
			return fail(400, { error: (e as Error).message });
		}
	},
	delete: async ({ locals, params, request }) => {
		const { bid } = await requireBusiness(locals, params.biz);
		const { id } = await idOf(request);
		if (id) await deleteRecurring(bid, id);
	}
};
