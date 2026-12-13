import { fail } from '@sveltejs/kit';
import { requireBusiness } from '#lib/server/guard.ts';
import { deleteExpenses, findPossibleDuplicates, listExpenses } from '#lib/server/repos/expenses.ts';
import { categoryCatalog, expandCategory } from '#lib/server/catalog.ts';
import { audit } from '#lib/server/repos/businesses.ts';
import { ObjectId } from '#lib/server/db.ts';
import { plain } from '#lib/serialize.ts';
import { addDays, isISODate, todayISO } from '#lib/dates.ts';

export async function load({ locals, params, url }) {
	const { bid } = await requireBusiness(locals, params.biz);
	const sp = url.searchParams;
	const q = sp.get('q')?.trim() || undefined;
	const from = isISODate(sp.get('from') ?? '') ? sp.get('from')! : undefined;
	const to = isISODate(sp.get('to') ?? '') ? sp.get('to')! : undefined;
	const category = sp.get('category');
	const page = Math.max(1, Number(sp.get('page')) || 1);
	const cat = await categoryCatalog(bid, 'expense');
	const [list, dupes] = await Promise.all([
		listExpenses(bid, { q, from, to, categoryIds: expandCategory(cat.tree, category) }, page, 50),
		findPossibleDuplicates(bid, addDays(todayISO(), -90))
	]);
	return {
		list: plain(list),
		categories: cat,
		filters: { q: q ?? '', from: from ?? '', to: to ?? '', category: category ?? '' },
		duplicates: dupes
	};
}

export const actions = {
	delete: async ({ locals, params, request }) => {
		const { bid, user } = await requireBusiness(locals, params.biz);
		const ids = (await request.formData()).getAll('id').map(String).filter((s) => ObjectId.isValid(s));
		if (!ids.length) return fail(400, { error: 'Select expenses to delete' });
		const n = await deleteExpenses(bid, ids.map((s) => new ObjectId(s)));
		await audit(bid, user._id, 'delete', 'expense', null, { ids });
		return { deleted: n };
	}
};
