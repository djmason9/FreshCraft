<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import Chart from '#lib/components/Chart.svelte';
	import { axes, barStyle, GRID, tooltip, type ChartTheme } from '#lib/charts.ts';
	import { amount, money, moneyCompact } from '#lib/money.ts';
	import { formatDate } from '#lib/dates.ts';
	let { data } = $props();
	const cur = $derived(data.business.currency);
	let showFilters = $state(false);
	const sorted = $derived([...data.report.groups].sort((a, b) => b.total - a.total));
	const option = (t: ChartTheme) => ({
		grid: { ...GRID, right: 56 },
		tooltip: tooltip(t, cur),
		...axes(t, sorted.map((g) => g.name), { horizontal: true, currency: cur }),
		series: [{ name: 'Spent', type: 'bar', data: sorted.map((g) => g.total), itemStyle: barStyle(t.expense, t.surface, true), barMaxWidth: 18, label: { show: true, position: 'right', color: t.ink2, fontSize: 11, formatter: (p: { value: number }) => moneyCompact(p.value, cur) } }]
	});
	const qs = $derived(`from=${data.from}&to=${data.to}${data.category ? `&category=${data.category}` : ''}`);
</script>

<svelte:head><title>Expense Report · {data.business.name}</title></svelte:head>

<div class="page-head">
	<div>
		<a class="crumb no-print" href="/b/{data.business.slug}/reports"><Icon name="chevron-left" size={16} /> Reports</a>
		<h1>Expense Report</h1>
	</div>
	<div class="actions no-print">
		<a class="btn btn-ghost" href="/b/{data.business.slug}/reports/export?type=expenses&{qs}" download><Icon name="download" size={18} /> CSV</a>
		<button class="btn btn-go" onclick={() => print()}><Icon name="print" size={18} /> Print / PDF</button>
	</div>
</div>

<div class="layout">
	<div class="card card-pad doc">
		<h2 class="title">Expense Report</h2>
		<p class="muted sub">{data.business.reportName}<br />Grouped by Category ({cur})<br />For {formatDate(data.from)} – {formatDate(data.to)}</p>

		<div class="total-line"><b>Total Expenses ({cur})</b><span><b class="num">{money(data.report.total, cur)}</b><br /><span class="muted small">{cur}</span></span></div>

		{#if sorted.length}
			<div class="no-print" style="margin:1rem -1rem">
				<Chart title="Summary" subtitle="{data.report.count} expenses" {option} height={Math.max(200, sorted.length * 30)} table={{ head: ['Category', 'Total'], rows: sorted.map((g) => [g.name, money(g.total, cur)]) }} />
			</div>
		{/if}

		{#each data.report.groups as g (g.id)}
			<h3 class="group"><span style="color:{g.color}"><Icon name={g.icon} size={20} /></span> {g.name} ({g.subType})</h3>
			{#each g.subs as s (s.id)}
				<h4>{s.name}</h4>
				<div class="tw">
					<table class="data num">
						<thead><tr><th>Merchant/Source</th><th>Date/Description</th><th class="r hide-sm">Tax 1</th><th class="r hide-sm">Tax 2</th><th class="r">Amount</th></tr></thead>
						<tbody>
							{#each s.rows as r (r.id)}
								<tr>
									<td><a href="/b/{data.business.slug}/expenses/{r.id}">{r.merchant}</a><br /><span class="muted">{r.source}</span></td>
									<td>{formatDate(r.date)}{#if r.description}<br /><span class="muted">{r.description}</span>{/if}</td>
									<td class="r hide-sm">{amount(r.tax1)}</td>
									<td class="r hide-sm">{amount(r.tax2)}</td>
									<td class="r">{money(r.amountCents, cur)}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<div class="sub-total"><span><b>Total for {s.name}</b><br /><span class="muted">{g.subType}</span></span><span class="r"><b class="num">{money(s.total, cur)}</b><br /><span class="muted">{cur}</span></span></div>
			{/each}
		{:else}
			<p class="muted">No expenses in this period.</p>
		{/each}
	</div>

	<aside class="no-print">
		<h2>Settings</h2>
		<button class="setting" onclick={() => (showFilters = !showFilters)} aria-expanded={showFilters}>
			<Icon name="filter" /> <span><b>Filters</b><br /><small class="muted">{data.category ? 'Category filter applied' : 'Date range ' + formatDate(data.from) + ' – ' + formatDate(data.to)}</small></span><Icon name={showFilters ? 'chevron-down' : 'chevron-right'} />
		</button>
		{#if showFilters}
			<form method="GET" class="stack" style="padding:1rem 0">
				<label class="field">From<input type="date" name="from" value={data.from} /></label>
				<label class="field">To<input type="date" name="to" value={data.to} /></label>
				<label class="field">Category
					<select name="category"><option value="">All</option>{#each data.tree as p (p._id)}<option value={p._id} selected={p._id === data.category}>{p.name}</option>{#each p.children as c (c._id)}<option value={c._id} selected={c._id === data.category}>&nbsp;&nbsp;&nbsp;{c.name}</option>{/each}{/each}</select>
				</label>
				<button class="btn btn-primary">Apply</button>
			</form>
		{/if}
	</aside>
</div>

<style>
	.layout {
		display: grid;
		gap: 1.5rem;
	}
	.title {
		color: var(--brand);
		font-size: clamp(1.6rem, 4vw, 2.4rem);
	}
	.sub {
		margin: 0.4rem 0 1.25rem;
	}
	.total-line,
	.sub-total {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.75rem 0;
		border-top: 4px solid var(--brand);
	}
	.total-line > span,
	.sub-total .r {
		text-align: right;
	}
	.sub-total {
		border-top: 1px solid var(--line-strong);
		margin-bottom: 1rem;
	}
	.group {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		color: var(--brand);
		font-weight: 500;
		font-size: 1.1rem;
		padding: 1.5rem 0 0.6rem;
		border-bottom: 4px solid var(--brand);
	}
	h4 {
		margin: 1rem 0 0.25rem;
		color: var(--navy);
	}
	.tw {
		overflow-x: auto;
	}
	table.data td {
		border-bottom-style: dotted;
	}
	aside h2 {
		padding-bottom: 0.8rem;
		border-bottom: 1px solid var(--line);
	}
	.setting {
		display: flex;
		gap: 0.75rem;
		align-items: flex-start;
		width: 100%;
		background: none;
		border: 0;
		border-bottom: 1px solid var(--line);
		padding: 1rem 0;
		font: inherit;
		color: var(--ink);
		text-align: left;
		cursor: pointer;
	}
	.setting span {
		flex: 1;
	}
	@media (max-width: 600px) {
		.hide-sm {
			display: none;
		}
	}
	@media (min-width: 1200px) {
		.layout {
			grid-template-columns: minmax(0, 1fr) 320px;
			align-items: start;
		}
	}
</style>
