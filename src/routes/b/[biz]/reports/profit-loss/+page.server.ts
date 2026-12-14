import { requireBusiness } from '#lib/server/guard.ts';
import { monthColumns, profitAndLoss } from '#lib/server/reports/pnl.ts';
import { lastQuarter, quarterPeriod, todayISO, yearPeriod, endOfMonth, fromParts, MONTHS, type Period } from '#lib/dates.ts';

export type PnlView = 'year' | 'month' | 'quarter' | 'compare' | 'percent';

export async function load({ locals, params, url }) {
	const { bid } = await requireBusiness(locals, params.biz);
	const today = todayISO();
	const thisYear = Number(today.slice(0, 4));
	const y = Number(url.searchParams.get('year'));
	const year = Number.isInteger(y) && y > 1990 && y <= thisYear ? y : thisYear;
	const v = url.searchParams.get('view');
	const view: PnlView = v === 'month' || v === 'quarter' || v === 'compare' || v === 'percent' ? v : 'year';

	let columns: Period[];
	let total: Period | null;
	let range: Period;
	if (view === 'month') {
		columns = monthColumns(year);
		total = { ...yearPeriod(year), label: 'Total' };
		range = yearPeriod(year);
	} else if (view === 'quarter') {
		const q = year === thisYear ? lastQuarter(today) : quarterPeriod(year, 4);
		const [qy, qm] = [Number(q.from.slice(0, 4)), Number(q.from.slice(5, 7))];
		columns = [0, 1, 2].map((i) => ({ from: fromParts(qy, qm + i, 1), to: endOfMonth(qy, qm + i), label: MONTHS[qm + i - 1] }));
		total = { ...q, label: 'Total' };
		range = q;
	} else if (view === 'compare') {
		columns = [yearPeriod(year), yearPeriod(year - 1)];
		total = null;
		range = yearPeriod(year);
	} else {
		columns = [];
		total = { ...yearPeriod(year), label: 'Total' };
		range = yearPeriod(year);
	}
	const report = await profitAndLoss(bid, columns.length ? columns : [total!], columns.length ? total : null);
	// Monthly series for the chart above the table.
	const monthly = await profitAndLoss(bid, monthColumns(year), null);
	// Current year: months after this one haven't happened yet (greyed out in the table).
	const lastMonth = view === 'month' && year === thisYear ? Number(today.slice(5, 7)) - 1 : -1;
	return {
		view,
		lastMonth,
		year,
		range,
		report,
		chart: { income: monthly.income.totals, expenses: monthly.expenses.totals, net: monthly.netProfit }
	};
}
