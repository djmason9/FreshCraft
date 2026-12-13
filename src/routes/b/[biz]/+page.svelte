<script lang="ts">
	import Chart from '#lib/components/Chart.svelte';
	import KpiTile from '#lib/components/KpiTile.svelte';
	import { axes, barStyle, GRID, lineSeries, tooltip, type ChartTheme } from '#lib/charts.ts';
	import { money, moneyCompact, percent } from '#lib/money.ts';
	import { MONTHS } from '#lib/dates.ts';

	let { data } = $props();
	const d = $derived(data.dash);
	const cur = $derived(data.business.currency);
	const base = $derived(`/b/${data.business.slug}`);
	const thisYear = $derived(d.byYear.find((s) => s.year === d.year)!);
	const lastYear = $derived(d.byYear.find((s) => s.year === d.year - 1));
	const isCurrentYear = $derived(d.today.startsWith(String(d.year)));
	const monthName = $derived(MONTHS[d.thisMonth.month - 1]);
	const ytdLabel = $derived(isCurrentYear ? 'YTD' : String(d.year));
	const change = (a: number, b: number) => (b === 0 ? null : (a - b) / Math.abs(b));
	const cumulative = (a: number[]) => a.reduce<number[]>((acc, x, i) => (acc.push((acc[i - 1] ?? 0) + x), acc), []);
	const mm = (c: number) => money(c, cur);
	const upTo = (a: number[]) => (isCurrentYear ? a.slice(0, d.ytd.cutoffMonth) : a);

	const monthlyOption = (t: ChartTheme) => ({
		grid: GRID,
		tooltip: tooltip(t, cur),
		...axes(t, MONTHS, { currency: cur }),
		series: [
			{ name: 'Income', type: 'bar', data: thisYear.income, itemStyle: barStyle(t.income, t.surface), barGap: '10%', barMaxWidth: 22 },
			{ name: 'Expenses', type: 'bar', data: thisYear.expenses, itemStyle: barStyle(t.expense, t.surface), barMaxWidth: 22 },
			{ ...lineSeries('Net profit', upTo(thisYear.net), t.net, t.surface), showSymbol: true, z: 5 }
		]
	});

	const netCompareOption = (t: ChartTheme) => ({
		grid: GRID,
		tooltip: tooltip(t, cur),
		...axes(t, MONTHS, { currency: cur }),
		series: [
			...(lastYear ? [lineSeries(String(d.year - 1), lastYear.net, t.prev, t.surface, { dashed: true })] : []),
			{ ...lineSeries(String(d.year), upTo(thisYear.net), t.net, t.surface), showSymbol: true }
		]
	});

	const cumulativeOption = (t: ChartTheme) => ({
		grid: GRID,
		tooltip: tooltip(t, cur),
		...axes(t, MONTHS, { currency: cur }),
		series: [
			...(lastYear ? [lineSeries(`${d.year - 1} profit`, cumulative(lastYear.net), t.prev, t.surface, { dashed: true })] : []),
			lineSeries(`${d.year} profit`, upTo(cumulative(thisYear.net)), t.net, t.surface, { area: true }),
			lineSeries(`${d.year} income`, upTo(cumulative(thisYear.income)), t.income, t.surface)
		]
	});

	const yearsOption = (t: ChartTheme) => ({
		grid: GRID,
		tooltip: tooltip(t, cur),
		...axes(t, d.yearTotals.map((y) => String(y.year)), { currency: cur }),
		series: [
			{ name: 'Income', type: 'bar', data: d.yearTotals.map((y) => y.income), itemStyle: barStyle(t.income, t.surface), barMaxWidth: 28 },
			{ name: 'Expenses', type: 'bar', data: d.yearTotals.map((y) => y.expenses), itemStyle: barStyle(t.expense, t.surface), barMaxWidth: 28 },
			{ ...lineSeries('Net profit', d.yearTotals.map((y) => y.net), t.net, t.surface), showSymbol: true }
		]
	});

	const topCats = $derived(d.categoryTotals.slice(0, 10));
	const categoryOption = (t: ChartTheme) => ({
		grid: { ...GRID, right: 56 },
		tooltip: tooltip(t, cur),
		...axes(t, topCats.map((c) => c.name), { horizontal: true, currency: cur }),
		series: [
			{
				name: 'Spent',
				type: 'bar',
				data: topCats.map((c) => c.t),
				itemStyle: barStyle(t.expense, t.surface, true),
				barMaxWidth: 18,
				label: { show: true, position: 'right', color: t.ink2, fontSize: 11, formatter: (p: { value: number }) => moneyCompact(p.value, cur) }
			}
		]
	});

	const merchantOption = (t: ChartTheme) => ({
		grid: { ...GRID, right: 56 },
		tooltip: tooltip(t, cur),
		...axes(t, d.topMerchants.map((m) => m.name), { horizontal: true, currency: cur }),
		series: [
			{
				name: 'Spent',
				type: 'bar',
				data: d.topMerchants.map((m) => m.t),
				itemStyle: barStyle(t.expense, t.surface, true),
				barMaxWidth: 18,
				label: { show: true, position: 'right', color: t.ink2, fontSize: 11, formatter: (p: { value: number }) => moneyCompact(p.value, cur) }
			}
		]
	});

	const channelColor = (t: ChartTheme, i: number, name: string) => (name === 'Other' ? t.other : t.channels[i] ?? t.other);
	const channelOption = (t: ChartTheme) => ({
		grid: GRID,
		tooltip: tooltip(t, cur),
		...axes(t, MONTHS, { currency: cur }),
		series: d.channelMonthly.map((c, i) => ({
			name: c.name,
			type: 'bar',
			stack: 'ch',
			data: c.values,
			barMaxWidth: 26,
			itemStyle: { ...barStyle(channelColor(t, i, c.name), t.surface), borderRadius: i === d.channelMonthly.length - 1 ? [4, 4, 0, 0] : 0, borderWidth: 2 }
		}))
	});

	const maxDay = $derived(Math.max(1, ...d.dailyExpenses.map((x) => x[1])));
	const heatOption = (t: ChartTheme) => ({
		tooltip: {
			...tooltip(t, cur, 'item'),
			formatter: (p: { value: [string, number] }) => `${p.value[0]}<br/><b>${money(p.value[1], cur)}</b> spent`
		},
		visualMap: { show: false, min: 0, max: maxDay, inRange: { color: t.seq.slice(1) } },
		calendar: {
			range: String(d.year),
			cellSize: ['auto', 14],
			top: 24,
			left: 32,
			right: 8,
			bottom: 4,
			itemStyle: { color: t.seq[0], borderColor: t.surface, borderWidth: 2 },
			splitLine: { show: false },
			yearLabel: { show: false },
			dayLabel: { color: t.ink2, fontSize: 10, firstDay: 0, nameMap: ['S', 'M', 'T', 'W', 'T', 'F', 'S'] },
			monthLabel: { color: t.ink2, fontSize: 10 }
		},
		series: [{ type: 'heatmap', coordinateSystem: 'calendar', data: d.dailyExpenses }]
	});

	const monthRows = $derived(MONTHS.map((m, i) => [m, mm(thisYear.income[i]), mm(thisYear.expenses[i]), mm(thisYear.net[i])]));
</script>

<svelte:head><title>Dashboard · {data.business.name}</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Dashboard</h1>
		<p class="muted" style="margin:.2rem 0 0">{data.business.name} · {d.year}</p>
	</div>
	<div class="actions">
		<form method="GET" class="row">
			<label class="sr-only" for="year">Year</label>
			<select id="year" name="year" onchange={(e) => e.currentTarget.form?.requestSubmit()} style="width:auto">
				{#each [...d.pickerYears].reverse() as y (y)}<option value={y} selected={y === d.year}>{y}</option>{/each}
			</select>
		</form>
		<a class="btn btn-go" href="{base}/expenses/new">New Expense</a>
	</div>
</div>

<section class="kpis">
	<KpiTile
		label="{monthName} income"
		value={mm(d.thisMonth.income)}
		delta={change(d.thisMonth.income, d.thisMonth.lastYearIncome)}
		deltaLabel="vs {monthName} {d.year - 1}"
	/>
	<KpiTile
		label="{monthName} profit"
		value={mm(d.thisMonth.net)}
		delta={change(d.thisMonth.net, d.thisMonth.lastYearNet)}
		deltaLabel="vs {monthName} {d.year - 1}"
	/>
	<KpiTile
		label="Income {ytdLabel}"
		value={mm(d.ytd.current.income)}
		delta={change(d.ytd.current.income, d.ytd.previous.income)}
		deltaLabel="vs same period {d.year - 1}"
	/>
	<KpiTile
		label="Expenses {ytdLabel}"
		value={mm(d.ytd.current.expenses)}
		delta={change(d.ytd.current.expenses, d.ytd.previous.expenses)}
		deltaLabel="vs same period {d.year - 1}"
		goodWhenUp={false}
	/>
	<KpiTile
		label="Net profit {ytdLabel}"
		value={mm(d.ytd.current.net)}
		delta={change(d.ytd.current.net, d.ytd.previous.net)}
		deltaLabel="vs same period {d.year - 1}"
	/>
	<KpiTile
		label="Profit margin {ytdLabel}"
		value={percent(d.ytd.current.income ? d.ytd.current.net / d.ytd.current.income : 0, 1)}
		sub="{d.year - 1}: {percent(d.ytd.previous.income ? d.ytd.previous.net / d.ytd.previous.income : 0, 1)}"
	/>
</section>

<section class="charts">
	<div class="wide">
		<Chart
			title="Income vs expenses by month"
			subtitle="{d.year}, with net profit"
			option={monthlyOption}
			height={300}
			legend={[
				{ name: 'Income', color: 'var(--series-income)' },
				{ name: 'Expenses', color: 'var(--series-expense)' },
				{ name: 'Net profit', color: 'var(--series-net)' }
			]}
			table={{ head: ['Month', 'Income', 'Expenses', 'Net'], rows: monthRows }}
		/>
	</div>
	<Chart
		title="Net profit by month"
		subtitle="{d.year} vs {d.year - 1}"
		option={netCompareOption}
		legend={[
			{ name: String(d.year), color: 'var(--series-net)' },
			{ name: String(d.year - 1), color: 'var(--series-prev)', dashed: true }
		]}
		table={{ head: ['Month', String(d.year), String(d.year - 1)], rows: MONTHS.map((m, i) => [m, mm(thisYear.net[i]), mm(lastYear?.net[i] ?? 0)]) }}
	/>
	<Chart
		title="Running total for the year"
		subtitle="Cumulative income and profit"
		option={cumulativeOption}
		legend={[
			{ name: `${d.year} income`, color: 'var(--series-income)' },
			{ name: `${d.year} profit`, color: 'var(--series-net)' },
			{ name: `${d.year - 1} profit`, color: 'var(--series-prev)', dashed: true }
		]}
		table={{
			head: ['Month', 'Income to date', 'Profit to date', `${d.year - 1} profit to date`],
			rows: MONTHS.map((m, i) => [m, mm(cumulative(thisYear.income)[i]), mm(cumulative(thisYear.net)[i]), mm(lastYear ? cumulative(lastYear.net)[i] : 0)])
		}}
	/>
	<Chart
		title="Where the money went"
		subtitle="Expenses by category, {d.year}"
		option={categoryOption}
		height={Math.max(220, topCats.length * 30)}
		table={{ head: ['Category', 'Spent'], rows: d.categoryTotals.map((c) => [c.name, mm(c.t)]) }}
	/>
	<Chart
		title="Top merchants"
		subtitle="Biggest spend, {d.year}"
		option={merchantOption}
		height={Math.max(220, d.topMerchants.length * 30)}
		table={{ head: ['Merchant', 'Spent', 'Count'], rows: d.topMerchants.map((m) => [m.name, mm(m.t), m.n]) }}
	/>
	{#if d.channelMonthly.length}
		<Chart
			title="Income by source"
			subtitle="Monthly, {d.year}"
			option={channelOption}
			legend={d.channelMonthly.map((c, i) => ({ name: c.name, color: c.name === 'Other' ? 'var(--ch-other)' : `var(--ch-${i + 1})` }))}
			table={{ head: ['Source', 'Total'], rows: d.channels.map((c) => [c.name, mm(c.t)]) }}
		/>
	{/if}
	<Chart
		title="Every year"
		subtitle="{d.years[0]}–{d.years[d.years.length - 1]}"
		option={yearsOption}
		legend={[
			{ name: 'Income', color: 'var(--series-income)' },
			{ name: 'Expenses', color: 'var(--series-expense)' },
			{ name: 'Net profit', color: 'var(--series-net)' }
		]}
		table={{ head: ['Year', 'Income', 'Expenses', 'Net'], rows: d.yearTotals.map((y) => [y.year, mm(y.income), mm(y.expenses), mm(y.net)]) }}
	/>
	<div class="wide">
		<Chart
			title="Spending calendar"
			subtitle="Darker days = more spent"
			option={heatOption}
			height={150}
			table={{ head: ['Date', 'Spent'], rows: d.dailyExpenses.map(([day, t]) => [day, mm(t)]) }}
		/>
	</div>
</section>

<style>
	.kpis {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.75rem;
		margin-bottom: 1rem;
	}
	.charts {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
	}
	@media (min-width: 700px) {
		.kpis {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
	@media (min-width: 1100px) {
		.kpis {
			grid-template-columns: repeat(6, minmax(0, 1fr));
		}
		.charts {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.wide {
			grid-column: 1 / -1;
		}
	}
</style>
