<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import PnlTable from '#lib/components/PnlTable.svelte';
	import Chart from '#lib/components/Chart.svelte';
	import { axes, barStyle, GRID, lineSeries, tooltip, type ChartTheme } from '#lib/charts.ts';
	import { formatDate, MONTHS } from '#lib/dates.ts';
	import { money } from '#lib/money.ts';

	let { data } = $props();
	const base = $derived(`/b/${data.business.slug}/reports/profit-loss`);
	const cur = $derived(data.business.currency);
	const tabs = $derived([
		{ v: 'year', label: data.year === new Date().getFullYear() ? 'This Year' : String(data.year) },
		{ v: 'month', label: 'By Month' },
		{ v: 'quarter', label: 'Last Quarter' },
		{ v: 'compare', label: `${data.year} vs ${data.year - 1}` },
		{ v: 'percent', label: '% of Income' }
	]);
	const years = $derived(Array.from({ length: 8 }, (_, i) => new Date().getFullYear() - i));
	const option = (t: ChartTheme) => ({
		grid: GRID,
		tooltip: tooltip(t, cur),
		...axes(t, MONTHS, { currency: cur }),
		series: [
			{ name: 'Income', type: 'bar', data: data.chart.income, itemStyle: barStyle(t.income, t.surface), barMaxWidth: 20 },
			{ name: 'Expenses', type: 'bar', data: data.chart.expenses, itemStyle: barStyle(t.expense, t.surface), barMaxWidth: 20 },
			{ ...lineSeries('Net profit', data.chart.net, t.net, t.surface), showSymbol: true }
		]
	});
	const exportHref = $derived(
		data.view === 'month'
			? `/b/${data.business.slug}/reports/export?type=pnl-monthly&year=${data.year}`
			: `/b/${data.business.slug}/reports/export?type=pnl&view=${data.view}&year=${data.year}`
	);
	/** Summary tiles show the Total column when there is one (By Month, Last Quarter), else the first column. */
	const at = $derived(data.report.totalIndex >= 0 ? data.report.totalIndex : 0);
</script>

<svelte:head><title>Profit and Loss · {data.business.name}</title></svelte:head>

<div class="page-head">
	<div>
		<a class="crumb no-print" href="/b/{data.business.slug}/reports"><Icon name="chevron-left" size={16} /> Reports</a>
		<h1>Profit and Loss</h1>
	</div>
	<div class="actions no-print">
		<a class="btn btn-ghost" href="{base}/monthly?year={data.year}"><Icon name="table" size={18} /> Monthly grid</a>
		<a class="btn btn-ghost" href={exportHref} download><Icon name="download" size={18} /> CSV</a>
		<button class="btn btn-go" onclick={() => print()}><Icon name="print" size={18} /> Print / PDF</button>
	</div>
</div>

<div class="card card-pad">
	<h2 class="title">Profit and Loss</h2>
	<p class="muted sub">{data.business.reportName} · {formatDate(data.range.from)} – {formatDate(data.range.to)}</p>

	<div class="toolbar no-print">
		<nav class="tabs">
			{#each tabs as t (t.v)}
				<a href="{base}?view={t.v}&year={data.year}" aria-current={data.view === t.v ? 'page' : undefined} data-sveltekit-noscroll>{t.label}</a>
			{/each}
		</nav>
		<form method="GET">
			<input type="hidden" name="view" value={data.view} />
			<select name="year" aria-label="Year" onchange={(e) => e.currentTarget.form?.requestSubmit()} style="width:auto">
				{#each years as y (y)}<option value={y} selected={y === data.year}>{y}</option>{/each}
			</select>
		</form>
	</div>

	<div class="summary">
		<div><span class="muted small">Income</span><b>{money(data.report.income.totals[at], cur)}</b></div>
		<div><span class="muted small">Expenses</span><b>{money(data.report.expenses.totals[at], cur)}</b></div>
		<div><span class="muted small">Net profit</span><b class:pos={data.report.netProfit[at] >= 0} class:neg={data.report.netProfit[at] < 0}>{money(data.report.netProfit[at], cur)}</b></div>
	</div>

	<div class="no-print" style="margin:0 -1rem 1rem">
		<Chart
			title="By month, {data.year}"
			{option}
			height={220}
			legend={[
				{ name: 'Income', color: 'var(--series-income)' },
				{ name: 'Expenses', color: 'var(--series-expense)' },
				{ name: 'Net profit', color: 'var(--series-net)' }
			]}
			table={{ head: ['Month', 'Income', 'Expenses', 'Net'], rows: MONTHS.map((m, i) => [m, money(data.chart.income[i], cur), money(data.chart.expenses[i], cur), money(data.chart.net[i], cur)]) }}
		/>
	</div>

	{#if data.view === 'month'}
		<PnlTable report={data.report} currency={cur} mode="grid" trailingTotal hideEmpty lastMonth={data.lastMonth} />
	{:else}
		<PnlTable report={data.report} currency={cur} percentOfIncome={data.view === 'percent'} changeColumn={data.view === 'compare'} />
	{/if}
</div>

<style>
	.title {
		color: var(--brand);
		font-size: 1.6rem;
	}
	.sub {
		margin: 0.25rem 0 1rem;
	}
	.toolbar {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		margin-bottom: 1rem;
	}
	.summary {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.75rem;
		margin-bottom: 1rem;
	}
	.summary div {
		display: flex;
		flex-direction: column;
		padding: 0.75rem;
		background: var(--sunken);
		border-radius: var(--radius-sm);
	}
	.summary b {
		font-size: clamp(1rem, 3vw, 1.35rem);
		color: var(--navy);
	}
	.summary b.pos {
		color: var(--positive);
	}
	.summary b.neg {
		color: var(--negative);
	}
</style>
