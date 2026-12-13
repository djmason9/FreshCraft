import { collections, ObjectId, tenant, type AccountType, type Category } from '../db';
import { MONTHS, endOfMonth, fromParts, type Period } from '../../dates';

export type PnlRow = {
	id: string;
	name: string;
	icon: string;
	color: string;
	depth: 0 | 1;
	values: number[];
	total: number;
};

export type PnlSection = { rows: PnlRow[]; totals: number[]; total: number };

export type PnlReport = {
	columns: Period[];
	income: PnlSection;
	cogs: PnlSection;
	expenses: PnlSection;
	grossProfit: number[];
	netProfit: number[];
	/** Index of the summary column (Year Total) when present, else -1. */
	totalIndex: number;
};

/** Pure: turn per-(category, month) sums into P&L rows. Exported for tests. */
export function buildSection(
	cats: Category[],
	accountType: AccountType,
	sums: Map<string, Map<string, number>>, // categoryId -> month(YYYY-MM) -> cents
	columns: Period[],
	monthToCols: (month: string) => number[]
): PnlSection {
	const n = columns.length;
	const valuesFor = (catId: string) => {
		const v = new Array(n).fill(0);
		for (const [month, cents] of sums.get(catId) ?? []) for (const c of monthToCols(month)) v[c] += cents;
		return v;
	};
	const parents = cats.filter((c) => c.accountType === accountType && !c.parentId).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
	const rows: PnlRow[] = [];
	const totals = new Array(n).fill(0);
	for (const p of parents) {
		const own = valuesFor(p._id.toHexString());
		const kids = cats
			.filter((c) => c.parentId?.equals(p._id))
			.map((c) => ({ c, v: valuesFor(c._id.toHexString()) }))
			.filter((k) => k.v.some((x) => x !== 0))
			.sort((a, b) => a.c.name.localeCompare(b.c.name));
		const sum = own.map((x, i) => x + kids.reduce((s, k) => s + k.v[i], 0));
		if (!sum.some((x) => x !== 0)) continue;
		const row = (id: string, name: string, depth: 0 | 1, values: number[]): PnlRow => ({
			id,
			name,
			icon: p.icon,
			color: p.color,
			depth,
			values,
			total: values[n - 1]
		});
		rows.push(row(p._id.toHexString(), p.name, 0, sum));
		if (kids.length) {
			if (own.some((x) => x !== 0)) rows.push(row(p._id.toHexString() + ':own', `${p.name} (general)`, 1, own));
			for (const k of kids) rows.push(row(k.c._id.toHexString(), k.c.name, 1, k.v));
		}
		sum.forEach((x, i) => (totals[i] += x));
	}
	return { rows, totals, total: totals[n - 1] ?? 0 };
}

async function sumsByCategoryMonth(businessId: ObjectId, from: string, to: string) {
	const { expenses, income } = await collections();
	const pipeline = [
		{ $match: { businessId: tenant(businessId), archived: { $ne: true }, date: { $gte: from, $lte: to } } },
		{ $group: { _id: { c: '$categoryId', m: { $substrBytes: ['$date', 0, 7] } }, t: { $sum: '$amountCents' } } }
	];
	type G = { _id: { c: ObjectId; m: string }; t: number };
	const [e, i] = await Promise.all([expenses.aggregate<G>(pipeline).toArray(), income.aggregate<G>(pipeline).toArray()]);
	const map = new Map<string, Map<string, number>>();
	for (const g of [...e, ...i]) {
		const k = g._id.c.toHexString();
		if (!map.has(k)) map.set(k, new Map());
		const mm = map.get(k)!;
		mm.set(g._id.m, (mm.get(g._id.m) ?? 0) + g.t);
	}
	return map;
}

/**
 * Columns are periods whose bounds fall on whole months. The last column is the
 * summary (e.g. Year Total) when `withTotal` is set.
 */
export async function profitAndLoss(businessId: ObjectId, columns: Period[], withTotal: Period | null): Promise<PnlReport> {
	const { categories } = await collections();
	const cols = withTotal ? [...columns, withTotal] : columns;
	const from = cols.reduce((a, c) => (c.from < a ? c.from : a), cols[0].from);
	const to = cols.reduce((a, c) => (c.to > a ? c.to : a), cols[0].to);
	const [cats, sums] = await Promise.all([categories.find({ businessId: tenant(businessId) }).toArray(), sumsByCategoryMonth(businessId, from, to)]);
	const monthToCols = (month: string) => {
		const out: number[] = [];
		cols.forEach((c, i) => {
			if (month >= c.from.slice(0, 7) && month <= c.to.slice(0, 7)) out.push(i);
		});
		return out;
	};
	// When there is no summary column, a section's "total" is its last column.
	const income = buildSection(cats, 'income', sums, cols, monthToCols);
	const cogs = buildSection(cats, 'cogs', sums, cols, monthToCols);
	const expenses = buildSection(cats, 'expense', sums, cols, monthToCols);
	const grossProfit = cols.map((_, i) => income.totals[i] - cogs.totals[i]);
	const netProfit = cols.map((_, i) => grossProfit[i] - expenses.totals[i]);
	return { columns: cols, income, cogs, expenses, grossProfit, netProfit, totalIndex: withTotal ? cols.length - 1 : -1 };
}

export function monthColumns(year: number): Period[] {
	return MONTHS.map((label, i) => ({ from: fromParts(year, i + 1, 1), to: endOfMonth(year, i + 1), label }));
}
