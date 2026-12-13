import { fail } from '@sveltejs/kit';
import { requireBusiness } from '#lib/server/guard.ts';
import { deleteIncome, listIncome } from '#lib/server/repos/income.ts';
import { categoryCatalog } from '#lib/server/catalog.ts';
import { ObjectId } from '#lib/server/db.ts';
import { plain } from '#lib/serialize.ts';
import { isISODate } from '#lib/dates.ts';

export async function load({ locals, params, url }) {
	const { bid } = await requireBusiness(locals, params.biz);
	const sp = url.searchParams;
	const q = sp.get('q')?.trim() || undefined;
	const from = isISODate(sp.get('from') ?? '') ? sp.get('from')! : undefined;
	const to = isISODate(sp.get('to') ?? '') ? sp.get('to')! : undefined;
	const page = Math.max(1, Number(sp.get('page')) || 1);
	const [list, cat] = await Promise.all([listIncome(bid, { q, from, to }, page, 50), categoryCatalog(bid, 'income')]);
	return { list: plain(list), lookup: cat.lookup, filters: { q: q ?? '', from: from ?? '', to: to ?? '' } };
}

export const actions = {
	delete: async ({ locals, params, request }) => {
		const { bid } = await requireBusiness(locals, params.biz);
		const ids = (await request.formData()).getAll('id').map(String).filter((s) => ObjectId.isValid(s));
		if (!ids.length) return fail(400, { error: 'Select entries to delete' });
		return { deleted: await deleteIncome(bid, ids.map((s) => new ObjectId(s))) };
	}
};
