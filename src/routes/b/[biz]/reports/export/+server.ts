import { error } from '@sveltejs/kit';
import Papa from 'papaparse';
import { requireBusiness } from '#lib/server/guard.ts';
import { monthColumns, profitAndLoss, type PnlReport } from '#lib/server/reports/pnl.ts';
import { expenseReport } from '#lib/server/reports/expenseReport.ts';
import { categoryCatalog, expandCategory } from '#lib/server/catalog.ts';
import { isISODate, todayISO, yearPeriod } from '#lib/dates.ts';

const d = (c: number) => (c / 100).toFixed(2);

function pnlRows(r: PnlReport) {
	const out: string[][] = [['Account', ...r.columns.map((c) => c.label)]];
	const sec = (label: string, s: PnlReport['income']) => {
		out.push([label, ...s.totals.map(d)]);
		for (const row of s.rows) out.push([(row.depth ? '    ' : '  ') + row.name, ...row.values.map(d)]);
	};
	sec('Income', r.income);
	sec('Cost of Goods Sold', r.cogs);
	out.push(['Gross Profit', ...r.grossProfit.map(d)]);
	sec('Expenses', r.expenses);
	out.push(['Net Profit', ...r.netProfit.map(d)]);
	return out;
}

export async function GET({ locals, params, url }) {
	const { bid, business } = await requireBusiness(locals, params.biz);
	const type = url.searchParams.get('type');
	const year = Number(url.searchParams.get('year')) || Number(todayISO().slice(0, 4));
	let rows: string[][];
	let name: string;
	if (type === 'pnl-monthly' || type === 'pnl') {
		const view = url.searchParams.get('view');
		const r =
			type === 'pnl-monthly'
				? await profitAndLoss(bid, monthColumns(year), { ...yearPeriod(year), label: 'Year Total' })
				: view === 'compare'
					? await profitAndLoss(bid, [yearPeriod(year), yearPeriod(year - 1)], null)
					: await profitAndLoss(bid, [{ ...yearPeriod(year), label: 'Total' }], null);
		rows = pnlRows(r);
		name = `profit-and-loss-${year}${type === 'pnl-monthly' ? '-monthly' : ''}`;
	} else if (type === 'expenses') {
		const from = isISODate(url.searchParams.get('from') ?? '') ? url.searchParams.get('from')! : `${year}-01-01`;
		const to = isISODate(url.searchParams.get('to') ?? '') ? url.searchParams.get('to')! : `${year}-12-31`;
		const cat = await categoryCatalog(bid, 'expense');
		const r = await expenseReport(bid, from, to, expandCategory(cat.tree, url.searchParams.get('category')));
		rows = [['Date', 'Parent Category', 'Subcategory', 'Merchant', 'Source', 'Description', 'Tax 1', 'Tax 2', 'Amount', 'Currency']];
		for (const g of r.groups) for (const s of g.subs) for (const e of s.rows) rows.push([e.date, g.name, s.name, e.merchant, e.source, e.description, d(e.tax1), d(e.tax2), d(e.amountCents), business.currency]);
		name = `expenses-${from}-to-${to}`;
	} else error(400, 'Unknown export type');
	return new Response('﻿' + Papa.unparse(rows), {
		headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"` }
	});
}
