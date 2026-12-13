import { requireBusiness } from '#lib/server/guard.ts';
import { monthColumns, profitAndLoss } from '#lib/server/reports/pnl.ts';
import { todayISO, yearPeriod } from '#lib/dates.ts';

const VIEWS = ['amounts', 'change', 'heat'] as const;
export type GridView = (typeof VIEWS)[number];

export async function load({ locals, params, url }) {
	const { bid } = await requireBusiness(locals, params.biz);
	const today = todayISO();
	const thisYear = Number(today.slice(0, 4));
	const y = Number(url.searchParams.get('year'));
	const year = Number.isInteger(y) && y > 1990 && y <= thisYear ? y : thisYear;
	const v = url.searchParams.get('view');
	const view: GridView = (VIEWS as readonly string[]).includes(v ?? '') ? (v as GridView) : 'amounts';
	const showEmpty = url.searchParams.get('empty') === '1';
	// For the current year, the current month is still in progress and later ones haven't happened.
	const lastMonth = year === thisYear ? Number(today.slice(5, 7)) - 1 : -1;
	const report = await profitAndLoss(bid, monthColumns(year), { ...yearPeriod(year), label: 'Year Total' });
	return { year, view, showEmpty, lastMonth, report };
}
