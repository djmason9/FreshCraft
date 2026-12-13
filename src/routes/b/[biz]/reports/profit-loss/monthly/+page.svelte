<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import PnlTable from '#lib/components/PnlTable.svelte';
	import { amount, money } from '#lib/money.ts';
	let { data } = $props();
	const years = $derived(Array.from({ length: 8 }, (_, i) => new Date().getFullYear() - i));
	const base = $derived(`/b/${data.business.slug}/reports/profit-loss/monthly`);

	/** Link that keeps the other settings and changes one. */
	function href(change: Record<string, string | number | null>) {
		const p = new URLSearchParams();
		const cur: Record<string, string | number | null> = { year: data.year, view: data.view === 'amounts' ? null : data.view, empty: data.showEmpty ? 1 : null };
		for (const [k, v] of Object.entries({ ...cur, ...change })) if (v !== null && v !== '') p.set(k, String(v));
		return `${base}?${p}`;
	}
	const VIEWS = [
		{ id: 'amounts', label: 'Amounts', more: '' },
		{ id: 'change', label: 'Change', more: ' vs prior month' },
		{ id: 'heat', label: 'Highlight', more: '' }
	] as const;

	// ----- "What changed" -----
	const months = $derived(data.report.columns.slice(0, 12).map((c) => c.label));
	/** Latest month that is over (the in-progress month only if it's January). */
	const defaultMonth = $derived(data.lastMonth < 0 ? 11 : Math.max(1, data.lastMonth - 1));
	let picked = $state<number | null>(null);
	const chosen = $derived(picked ?? defaultMonth);

	type Mover = { name: string; parent: string; kind: 'income' | 'cost'; now: number; before: number; d: number };
	const movers = $derived.by(() => {
		const out: Mover[] = [];
		const i = chosen;
		const sections = [
			{ s: data.report.income, kind: 'income' as const },
			{ s: data.report.cogs, kind: 'cost' as const },
			{ s: data.report.expenses, kind: 'cost' as const }
		];
		for (const { s, kind } of sections) {
			let parent = '';
			s.rows.forEach((r, idx) => {
				if (r.depth === 0) parent = r.name;
				const hasKids = r.depth === 0 && s.rows[idx + 1]?.depth === 1;
				if (hasKids) return; // children carry the detail
				const d = r.values[i] - r.values[i - 1];
				if (d !== 0) out.push({ name: r.name, parent: r.depth ? parent : '', kind, now: r.values[i], before: r.values[i - 1], d });
			});
		}
		return out.sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 6);
	});
	const totals = $derived.by(() => {
		const i = chosen;
		const r = data.report;
		return [
			{ label: 'Income', now: r.income.totals[i], before: r.income.totals[i - 1], good: 1 },
			{ label: 'Expenses', now: r.expenses.totals[i] + r.cogs.totals[i], before: r.expenses.totals[i - 1] + r.cogs.totals[i - 1], good: -1 },
			{ label: 'Net profit', now: r.netProfit[i], before: r.netProfit[i - 1], good: 1 }
		];
	});
	const tone = (d: number, good: number) => (d === 0 ? 'flat' : d * good > 0 ? 'better' : 'worse');
	const signed = (d: number) => `${d > 0 ? '▲ +' : d < 0 ? '▼ −' : '±'}${amount(Math.abs(d))}`;
	const pct = (now: number, before: number) => (before ? `${now >= before ? '+' : '−'}${Math.abs(Math.round(((now - before) / Math.abs(before)) * 100))}%` : '');
</script>

<svelte:head><title>Profit and Loss by Month · {data.business.name}</title></svelte:head>

<div class="page-head">
	<div>
		<a class="crumb no-print" href="/b/{data.business.slug}/reports/profit-loss"><Icon name="chevron-left" size={16} /> Profit and Loss</a>
		<h1>Profit and Loss</h1>
	</div>
	<div class="actions no-print">
		<form method="GET">
			{#if data.view !== 'amounts'}<input type="hidden" name="view" value={data.view} />{/if}
			{#if data.showEmpty}<input type="hidden" name="empty" value="1" />{/if}
			<select name="year" aria-label="Year" onchange={(e) => e.currentTarget.form?.requestSubmit()} style="width:auto">{#each years as y (y)}<option value={y} selected={y === data.year}>{y}</option>{/each}</select>
		</form>
		<a class="btn btn-ghost" href="/b/{data.business.slug}/reports/export?type=pnl-monthly&year={data.year}" download><Icon name="download" size={18} /> CSV</a>
		<button class="btn btn-go" onclick={() => print()}><Icon name="print" size={18} /> Print / PDF</button>
	</div>
</div>

<section class="card card-pad changed no-print" aria-labelledby="wc">
	<div class="wc-head">
		<h2 id="wc">What changed</h2>
		<label class="pick">
			<select aria-label="Month to compare" value={chosen} onchange={(e) => (picked = Number(e.currentTarget.value))}>
				{#each months as m, i (m)}{#if i > 0 && (data.lastMonth < 0 || i <= data.lastMonth)}<option value={i}>{m}{i === data.lastMonth ? ' (so far)' : ''} vs {months[i - 1]}</option>{/if}{/each}
			</select>
		</label>
	</div>
	{#if chosen >= 1}
		<div class="tiles">
			{#each totals as t (t.label)}
				{@const d = t.now - t.before}
				<div class="tile">
					<span class="muted">{t.label}</span>
					<strong>{money(t.now, data.business.currency)}</strong>
					<span class="delta {tone(d, t.good)}">{signed(d)} <span class="muted">{pct(t.now, t.before)} vs {months[chosen - 1]}</span></span>
				</div>
			{/each}
		</div>
		{#if movers.length}
			<h3 class="muted small">Biggest moves</h3>
			<ul class="movers">
				{#each movers as m (m.parent + m.name)}
					<li>
						<span class="nm">{m.name}{#if m.parent}<span class="muted">&nbsp;· {m.parent}</span>{/if}</span>
						<span class="muted was">{amount(m.before)} → {amount(m.now)}</span>
						<span class="delta {tone(m.d, m.kind === 'income' ? 1 : -1)}">{signed(m.d)}</span>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="muted">No category changed between {months[chosen - 1]} and {months[chosen]}.</p>
		{/if}
	{/if}
</section>

<div class="card card-pad">
	<div class="grid-head">
		<div>
			<h2 class="title">Profit and Loss</h2>
			<p class="muted sub">{data.business.reportName}<br />Income (USD)<br />For Jan 1, {data.year} – Dec 31, {data.year}</p>
		</div>
		<div class="controls no-print">
			<nav class="seg" aria-label="Compare months">
				{#each VIEWS as v (v.id)}
					<a href={href({ view: v.id === 'amounts' ? null : v.id })} aria-current={data.view === v.id ? 'true' : undefined} data-sveltekit-noscroll data-sveltekit-replacestate>{v.label}<span class="more">{v.more}</span></a>
				{/each}
			</nav>
			<a class="empty-toggle" href={href({ empty: data.showEmpty ? null : 1 })} data-sveltekit-noscroll data-sveltekit-replacestate>
				<Icon name={data.showEmpty ? 'check' : 'filter'} size={16} />
				{data.showEmpty ? 'Showing empty rows' : 'Show empty rows'}
			</a>
		</div>
	</div>
	{#if data.view === 'change'}
		<p class="hint muted no-print">Each month shows how much it moved from the month before (▲ up, ▼ down). Green is good for you (more income, less spending); red is the opposite. On a computer, hover a cell to see both exact amounts. Year Total stays as the full amount.</p>
	{:else if data.view === 'heat'}
		<p class="hint muted no-print">Darker cells are a row's bigger months, so spikes and dips stand out across the year.</p>
	{/if}
	<PnlTable report={data.report} currency={data.business.currency} mode="grid" view={data.view} trailingTotal hideEmpty={!data.showEmpty} lastMonth={data.lastMonth} />
	{#if data.lastMonth >= 0}<p class="muted small foot">{months[data.lastMonth]} is still in progress; later months are greyed out.</p>{/if}
</div>

<style>
	.title {
		color: var(--brand);
		font-size: clamp(1.6rem, 4vw, 2.4rem);
	}
	.sub {
		margin: 0.4rem 0 1.25rem;
	}
	.grid-head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 1rem;
		align-items: flex-start;
	}
	.controls {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.6rem;
	}
	.seg {
		display: inline-flex;
		border: 1px solid var(--line-strong);
		border-radius: 10px;
		padding: 3px;
		gap: 2px;
		flex-wrap: wrap;
	}
	.seg a {
		padding: 0.45rem 0.8rem;
		border-radius: 7px;
		color: var(--ink);
		text-decoration: none;
		font-size: 0.92rem;
		white-space: nowrap;
	}
	.seg a[aria-current='true'] {
		background: var(--brand-soft, color-mix(in srgb, var(--brand) 14%, transparent));
		color: var(--brand);
		font-weight: 600;
	}
	.empty-toggle {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		font-size: 0.88rem;
		color: var(--ink-2);
		text-decoration: none;
	}
	.hint {
		margin: 0 0 0.75rem;
		font-size: 0.9rem;
	}
	.foot {
		margin: 0.75rem 0 0;
	}
	.small {
		font-size: 0.85rem;
	}
	.changed {
		margin-bottom: 1rem;
	}
	.wc-head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		margin-bottom: 0.9rem;
	}
	.wc-head h2 {
		margin: 0;
		font-size: 1.2rem;
	}
	.pick select {
		width: auto;
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 0.75rem;
	}
	.tile {
		background: var(--sunken);
		border-radius: 10px;
		padding: 0.75rem 0.9rem;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}
	.tile strong {
		font-size: 1.25rem;
	}
	h3.small {
		margin: 1.1rem 0 0.4rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		font-size: 0.75rem;
	}
	.movers {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.movers li {
		display: grid;
		grid-template-columns: 1fr auto auto;
		gap: 0.25rem 1rem;
		padding: 0.45rem 0;
		border-bottom: 1px dashed var(--line);
		align-items: baseline;
		font-variant-numeric: tabular-nums;
	}
	.movers li:last-child {
		border-bottom: 0;
	}
	.delta {
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.delta .muted {
		font-weight: 400;
	}
	.better {
		color: var(--positive);
	}
	.worse {
		color: var(--negative);
	}
	.flat {
		color: var(--ink-3);
	}
	@media (max-width: 600px) {
		.controls {
			align-items: stretch;
			width: 100%;
		}
		.movers li {
			grid-template-columns: 1fr auto;
		}
		.seg {
			flex-wrap: nowrap;
		}
		.seg a {
			flex: 1;
			text-align: center;
		}
		.more {
			display: none;
		}
		.movers .was {
			grid-row: 2;
			font-size: 0.85rem;
		}
	}
	@media print {
		@page {
			size: landscape;
		}
	}
</style>
