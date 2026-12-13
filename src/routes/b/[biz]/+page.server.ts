import { requireBusiness } from '#lib/server/guard.ts';
import { dashboardData } from '#lib/server/reports/dashboard.ts';
import { todayISO } from '#lib/dates.ts';

export async function load({ locals, params, url }) {
	const { bid } = await requireBusiness(locals, params.biz);
	const today = todayISO();
	const thisYear = Number(today.slice(0, 4));
	const y = Number(url.searchParams.get('year'));
	const year = Number.isInteger(y) && y > 1990 && y <= thisYear ? y : thisYear;
	return { dash: await dashboardData(bid, year, today) };
}
