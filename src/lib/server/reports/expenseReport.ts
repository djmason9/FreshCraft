import { collections, ObjectId, tenant } from '../db';

export type ExpenseReportGroup = {
	id: string;
	name: string;
	icon: string;
	color: string;
	subType: string;
	total: number;
	subs: {
		id: string;
		name: string;
		total: number;
		rows: { id: string; merchant: string; source: string; date: string; description: string; tax1: number; tax2: number; amountCents: number }[];
	}[];
};

/** Expenses grouped by parent → subcategory → rows, like the classic Expense Report. */
export async function expenseReport(businessId: ObjectId, from: string, to: string, categoryIds?: ObjectId[]) {
	const { expenses, categories } = await collections();
	const bid = tenant(businessId);
	const q: Record<string, unknown> = { businessId: bid, archived: { $ne: true }, date: { $gte: from, $lte: to } };
	if (categoryIds?.length) q.categoryId = { $in: categoryIds };
	const [rows, cats] = await Promise.all([expenses.find(q).sort({ date: -1 }).toArray(), categories.find({ businessId: bid }).toArray()]);
	const catById = new Map(cats.map((c) => [c._id.toHexString(), c]));
	const groups = new Map<string, ExpenseReportGroup>();

	for (const e of rows) {
		const c = catById.get(e.categoryId.toHexString());
		const parent = c?.parentId ? catById.get(c.parentId.toHexString()) : c;
		const pid = parent?._id.toHexString() ?? 'none';
		if (!groups.has(pid)) {
			groups.set(pid, {
				id: pid,
				name: parent?.name ?? 'Uncategorized',
				icon: parent?.icon ?? 'shapes',
				color: parent?.color ?? '#999',
				subType: parent?.subType ?? 'Operating Expense',
				total: 0,
				subs: []
			});
		}
		const g = groups.get(pid)!;
		const subName = c?.parentId ? c.name : `${g.name} (general)`;
		const sid = c?._id.toHexString() ?? 'none';
		let sub = g.subs.find((s) => s.id === sid);
		if (!sub) g.subs.push((sub = { id: sid, name: subName, total: 0, rows: [] }));
		sub.rows.push({
			id: e._id.toHexString(),
			merchant: e.merchant,
			source: e.source,
			date: e.date,
			description: e.description,
			tax1: e.taxes[0]?.amountCents ?? 0,
			tax2: e.taxes[1]?.amountCents ?? 0,
			amountCents: e.amountCents
		});
		sub.total += e.amountCents;
		g.total += e.amountCents;
	}
	const list = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
	for (const g of list) g.subs.sort((a, b) => a.name.localeCompare(b.name));
	return { groups: list, total: list.reduce((s, g) => s + g.total, 0), count: rows.length };
}
