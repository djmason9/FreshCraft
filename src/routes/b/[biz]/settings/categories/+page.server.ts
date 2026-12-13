import { fail } from '@sveltejs/kit';
import { requireBusiness } from '#lib/server/guard.ts';
import { categoryCatalog } from '#lib/server/catalog.ts';
import { createCategory, deleteCategory, renameCategory } from '#lib/server/repos/categories.ts';
import { ObjectId } from '#lib/server/db.ts';

export async function load({ locals, params }) {
	const { bid } = await requireBusiness(locals, params.biz);
	const [expense, income] = await Promise.all([categoryCatalog(bid, 'expense'), categoryCatalog(bid, 'income')]);
	return { expense: expense.tree, income: income.tree };
}

const id = (v: FormDataEntryValue | null) => (v && ObjectId.isValid(String(v)) ? new ObjectId(String(v)) : null);

export const actions = {
	add: async ({ locals, params, request }) => {
		const { bid } = await requireBusiness(locals, params.biz);
		const f = await request.formData();
		const name = String(f.get('name') ?? '').trim();
		const type = f.get('type') === 'income' ? 'income' : 'expense';
		if (!name) return fail(400, { error: 'Enter a name.' });
		await createCategory(bid, { name, accountType: type, parentId: id(f.get('parentId')) });
	},
	rename: async ({ locals, params, request }) => {
		const { bid } = await requireBusiness(locals, params.biz);
		const f = await request.formData();
		const cid = id(f.get('id'));
		const name = String(f.get('name') ?? '').trim();
		if (cid && name) await renameCategory(bid, cid, name);
	},
	delete: async ({ locals, params, request }) => {
		const { bid } = await requireBusiness(locals, params.biz);
		const cid = id((await request.formData()).get('id'));
		if (!cid) return fail(400);
		try {
			await deleteCategory(bid, cid);
		} catch (e) {
			return fail(400, { error: (e as Error).message });
		}
	}
};
