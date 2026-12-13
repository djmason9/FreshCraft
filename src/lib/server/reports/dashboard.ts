import { collections, ObjectId, tenant } from '../db';

type MonthSum = { _id: string; t: number };

async function monthly(businessId: ObjectId, coll: 'expenses' | 'income', from: string, to: string) {
	const c = await collections();
	const rows = await c[coll]
		.aggregate<MonthSum>([
			{ $match: { businessId: tenant(businessId), archived: { $ne: true }, date: { $gte: from, $lte: to } } },
			{ $group: { _id: { $substrBytes: ['$date', 0, 7] }, t: { $sum: '$amountCents' } } }
		])
		.toArray();
	return new Map(rows.map((r) => [r._id, r.t]));
}

function months(year: number) {
	return Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
}

/** Everything the dashboard needs in one round of queries. */
export async function dashboardData(businessId: ObjectId, year: number, today: string) {
	const bid = tenant(businessId);
	const { expenses, income, categories } = await collections();
	const firstYearRow = await Promise.all([
		expenses.find({ businessId: bid }).sort({ date: 1 }).limit(1).project<{ date: string }>({ date: 1 }).toArray(),
		income.find({ businessId: bid }).sort({ date: 1 }).limit(1).project<{ date: string }>({ date: 1 }).toArray()
	]);
	const earliest = [firstYearRow[0][0]?.date, firstYearRow[1][0]?.date].filter(Boolean).sort()[0] ?? `${year}-01-01`;
	const firstYear = Math.min(Number(earliest.slice(0, 4)), year);
	// The year picker always offers every year with data through the current year,
	// no matter which year is being viewed (otherwise picking an old year hides the newer ones).
	const thisYear = Number(today.slice(0, 4));
	const pickerFrom = Math.min(Number(earliest.slice(0, 4)), year, thisYear);
	const pickerYears = Array.from({ length: thisYear - pickerFrom + 1 }, (_, i) => pickerFrom + i);

	const allFrom = `${firstYear}-01-01`;
	const allTo = `${year}-12-31`;
	const [incM, expM] = await Promise.all([monthly(bid, 'income', allFrom, allTo), monthly(bid, 'expenses', allFrom, allTo)]);

	const years = Array.from({ length: year - firstYear + 1 }, (_, i) => firstYear + i);
	const series = (y: number) => {
		const ms = months(y);
		const inc = ms.map((m) => incM.get(m) ?? 0);
		const exp = ms.map((m) => expM.get(m) ?? 0);
		return { year: y, income: inc, expenses: exp, net: inc.map((x, i) => x - exp[i]) };
	};
	const byYear = years.map(series);
	const yearTotals = byYear.map((s) => ({
		year: s.year,
		income: s.income.reduce((a, b) => a + b, 0),
		expenses: s.expenses.reduce((a, b) => a + b, 0),
		net: s.net.reduce((a, b) => a + b, 0)
	}));

	// Year-to-date: this year through today vs last year through the same calendar day.
	const isCurrent = today.slice(0, 4) === String(year);
	const cutoffDay = isCurrent ? today.slice(5) : '12-31';
	const cutoffMonth = Number(cutoffDay.slice(0, 2));
	const sumRange = async (coll: 'expenses' | 'income', from: string, to: string) => {
		const c = await collections();
		const r = await c[coll]
			.aggregate<{ t: number }>([
				{ $match: { businessId: bid, archived: { $ne: true }, date: { $gte: from, $lte: to } } },
				{ $group: { _id: null, t: { $sum: '$amountCents' } } }
			])
			.toArray();
		return r[0]?.t ?? 0;
	};
	const ytdFor = async (y: number) => {
		const [inc, exp] = await Promise.all([sumRange('income', `${y}-01-01`, `${y}-${cutoffDay}`), sumRange('expenses', `${y}-01-01`, `${y}-${cutoffDay}`)]);
		return { income: inc, expenses: exp, net: inc - exp };
	};
	const [ytdCur, ytdPrev] = await Promise.all([ytdFor(year), ytdFor(year - 1)]);
	const cur = byYear.find((s) => s.year === year);
	const prev = byYear.find((s) => s.year === year - 1);
	// Income is often booked at month end, so the "month" tiles show the latest month that has income.
	let monthIdx = cutoffMonth - 1;
	while (monthIdx > 0 && (cur?.income[monthIdx] ?? 0) === 0) monthIdx--;
	const thisMonth = {
		month: monthIdx + 1,
		income: cur?.income[monthIdx] ?? 0,
		expenses: cur?.expenses[monthIdx] ?? 0,
		net: cur?.net[monthIdx] ?? 0,
		lastYearIncome: prev?.income[monthIdx] ?? 0,
		lastYearNet: prev?.net[monthIdx] ?? 0
	};

	const from = `${year}-01-01`;
	const to = `${year}-12-31`;
	const match = { businessId: bid, archived: { $ne: true }, date: { $gte: from, $lte: to } };
	const cats = await categories.find({ businessId: bid }).toArray();
	const parentOf = new Map(cats.map((c) => [c._id.toHexString(), c.parentId ? c.parentId.toHexString() : c._id.toHexString()]));
	const catById = new Map(cats.map((c) => [c._id.toHexString(), c]));

	const [byCat, byMerchant, byDay, incomeByPayer, incomeByPayerMonth] = await Promise.all([
		expenses.aggregate<{ _id: ObjectId; t: number }>([{ $match: match }, { $group: { _id: '$categoryId', t: { $sum: '$amountCents' } } }]).toArray(),
		expenses
			.aggregate<{ _id: string; t: number; n: number }>([
				{ $match: match },
				{ $group: { _id: { $toLower: '$merchant' }, name: { $first: '$merchant' }, t: { $sum: '$amountCents' }, n: { $sum: 1 } } },
				{ $sort: { t: -1 } },
				{ $limit: 10 },
				{ $project: { _id: '$name', t: 1, n: 1 } }
			])
			.toArray(),
		expenses.aggregate<{ _id: string; t: number }>([{ $match: match }, { $group: { _id: '$date', t: { $sum: '$amountCents' } } }]).toArray(),
		income
			.aggregate<{ _id: string; t: number }>([{ $match: match }, { $group: { _id: '$payer', t: { $sum: '$amountCents' } } }, { $sort: { t: -1 } }])
			.toArray(),
		income
			.aggregate<{ _id: { p: string; m: string }; t: number }>([
				{ $match: match },
				{ $group: { _id: { p: '$payer', m: { $substrBytes: ['$date', 0, 7] } }, t: { $sum: '$amountCents' } } }
			])
			.toArray()
	]);

	// Roll subcategories up into their parents for the donut, keep subs for the treemap.
	const parentTotals = new Map<string, number>();
	for (const r of byCat) {
		const p = parentOf.get(r._id.toHexString()) ?? r._id.toHexString();
		parentTotals.set(p, (parentTotals.get(p) ?? 0) + r.t);
	}
	const categoryTotals = [...parentTotals]
		.map(([id, t]) => ({ id, name: catById.get(id)?.name ?? 'Uncategorized', color: catById.get(id)?.color ?? '#999', t }))
		.sort((a, b) => b.t - a.t);
	const subTotals = byCat
		.map((r) => {
			const c = catById.get(r._id.toHexString());
			const p = c?.parentId ? catById.get(c.parentId.toHexString()) : c;
			return { name: c?.name ?? '?', parent: p?.name ?? '?', color: p?.color ?? '#999', t: r.t };
		})
		.sort((a, b) => b.t - a.t);

	// Channels: group payers into the top few, everything else "Other".
	const topPayers = incomeByPayer.slice(0, 4).map((p) => p._id);
	const channelName = (p: string) => (topPayers.includes(p) ? p : 'Other');
	const channels = [...new Set(incomeByPayer.map((p) => channelName(p._id)))];
	const ms = months(year);
	const channelMonthly = channels.map((ch) => ({
		name: ch,
		values: ms.map((m) => incomeByPayerMonth.filter((r) => r._id.m === m && channelName(r._id.p) === ch).reduce((s, r) => s + r.t, 0))
	}));

	return {
		year,
		years,
		pickerYears,
		today,
		byYear,
		yearTotals,
		ytd: { current: ytdCur, previous: ytdPrev, cutoffMonth, cutoffDay },
		thisMonth,
		categoryTotals,
		subTotals,
		topMerchants: byMerchant.map((m) => ({ name: m._id, t: m.t, n: m.n })),
		dailyExpenses: byDay.map((d) => [d._id, d.t] as [string, number]).sort((a, b) => a[0].localeCompare(b[0])),
		channels: incomeByPayer.map((p) => ({ name: p._id, t: p.t })),
		channelMonthly
	};
}

export type DashboardData = Awaited<ReturnType<typeof dashboardData>>;
