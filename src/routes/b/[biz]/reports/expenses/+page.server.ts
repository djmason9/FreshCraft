import { requireBusiness } from '#lib/server/guard.ts';
import { expenseReport } from '#lib/server/reports/expenseReport.ts';
import { categoryCatalog, expandCategory } from '#lib/server/catalog.ts';
import { isISODate, todayISO } from '#lib/dates.ts';

export async function load({ locals, params, url }) {
	const { bid } = await requireBusiness(locals, params.biz);
	const year = todayISO().slice(0, 4);
	const from = isISODate(url.searchParams.get('from') ?? '') ? url.searchParams.get('from')! : `${year}-01-01`;
	const to = isISODate(url.searchParams.get('to') ?? '') ? url.searchParams.get('to')! : `${year}-12-31`;
	const category = url.searchParams.get('category');
	const cat = await categoryCatalog(bid, 'expense');
	const report = await expenseReport(bid, from, to, expandCategory(cat.tree, category));
	return { from, to, category: category ?? '', tree: cat.tree, report };
}
