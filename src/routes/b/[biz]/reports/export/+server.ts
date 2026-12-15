import { error } from '@sveltejs/kit';
import Papa from 'papaparse';
import { requireBusiness } from '#lib/server/guard.ts';
import { monthColumns, profitAndLoss } from '#lib/server/reports/pnl.ts';
import { pnlCsvRows } from '#lib/server/reports/pnlCsv.ts';
import { expenseReport } from '#lib/server/reports/expenseReport.ts';
import { categoryCatalog, expandCategory } from '#lib/server/catalog.ts';
import { isISODate, todayISO, yearPeriod } from '#lib/dates.ts';

const d = (c: number) => (c / 100).toFixed(2);

export async function GET({ locals, params, url }) {
	const { bid, business } = await requireBusiness(locals, params.biz);
	const type = url.searchParams.get('type');
	const year = Number(url.searchParams.get('year')) || Number(todayISO().slice(0, 4));
	let rows: string[][];
	let name: string;
	if (type === 'pnl-monthly' || type === 'pnl') {
		const view = url.searchParams.get('view');
		// Like FreshBooks' export: every month of the year plus a Total. Only "this year vs last" keeps its two year columns.
		const compare = type === 'pnl' && view === 'compare';
		const r = compare
			? await profitAndLoss(bid, [yearPeriod(year), yearPeriod(year - 1)], null)
			: await profitAndLoss(bid, monthColumns(year), { ...yearPeriod(year), label: 'Total' });
		rows = pnlCsvRows(r, business.reportName, business.currency);
		name = `profit-and-loss-${year}${compare ? `-vs-${year - 1}` : ''}`;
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
