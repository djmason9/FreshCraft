<script lang="ts">
	import Icon from './Icon.svelte';
	import { amount, money, percent } from '#lib/money.ts';

	type Row = { id: string; name: string; icon: string; color: string; depth: 0 | 1; values: number[]; total: number };
	type Section = { rows: Row[]; totals: number[]; total: number };
	type Report = { columns: { label: string }[]; income: Section; cogs: Section; expenses: Section; grossProfit: number[]; netProfit: number[] };

	let {
		report,
		currency = 'USD',
		mode = 'collapsible',
		percentOfIncome = false,
		changeColumn = false,
		view = 'amounts',
		trailingTotal = false,
		hideEmpty = false,
		lastMonth = -1
	}: {
		report: Report;
		currency?: string;
		mode?: 'collapsible' | 'grid';
		percentOfIncome?: boolean;
		/** Adds a "Change" column comparing the first two columns. */
		changeColumn?: boolean;
		/** Grid only: plain amounts, change vs the previous column, or row-relative shading. */
		view?: 'amounts' | 'change' | 'heat';
		/** The last column is a total (e.g. Year Total) and is never compared or shaded. */
		trailingTotal?: boolean;
		/** Drop category rows that are zero in every column. */
		hideEmpty?: boolean;
		/** Columns after this index haven't happened yet (current year); -1 = all have. */
		lastMonth?: number;
	} = $props();

	let open = $state<Record<string, boolean>>({});
	let allOpen = $state(false);
	const cols = $derived(report.columns);
	const income = $derived(report.income.totals);
	const isOpen = (k: string) => (mode === 'grid' ? true : (open[k] ?? allOpen));
	const fmt = (c: number, strong = false) => (strong ? money(c, currency) : amount(c));
	const pctOf = (c: number, i: number) => (income[i] ? percent(c / income[i], 1) : '—');
	const margin = (c: number, i: number) => (income[i] ? percent(c / income[i], mode === 'grid' ? 0 : 2) : '0%');
	const change = (v: number[]) => (v[1] ? (v[0] - v[1]) / Math.abs(v[1]) : null);

	const isTotalCol = (i: number) => trailingTotal && i === cols.length - 1;
	const isFuture = (i: number) => lastMonth >= 0 && i > lastMonth && !isTotalCol(i);
	const sign = (d: number) => (d > 0 ? '+' : d < 0 ? '−' : '±');
	/**
	 * Cell for the grid's compare views. `good` says which direction is good news
	 * for this row: 1 for income/profit, -1 for costs, 0 for neutral.
	 */
	function compareCell(values: number[], i: number, o: { pct?: boolean; strong?: boolean; good?: 1 | -1 | 0 }) {
		const plain = o.pct ? margin(values[i], i) : fmt(values[i], o.strong);
		if (view !== 'change' || i === 0 || isTotalCol(i) || isFuture(i)) return { text: plain, cls: '', title: '' };
		let d: number, text: string;
		if (o.pct) {
			const a = income[i] ? values[i] / income[i] : 0;
			const b = income[i - 1] ? values[i - 1] / income[i - 1] : 0;
			d = Math.round((a - b) * 100);
			text = d === 0 ? '±0 pts' : `${d > 0 ? '▲' : '▼'} ${sign(d)}${Math.abs(d)} pts`;
		} else {
			d = values[i] - values[i - 1];
			// Whole dollars keep all 13 columns on screen; the tooltip has the exact amounts.
			const whole = Math.round(Math.abs(d) / 100).toLocaleString('en-US');
			text = d === 0 ? '—' : whole === '0' ? `${d > 0 ? '▲' : '▼'} <$1` : `${d > 0 ? '▲' : '▼'} ${sign(d)}${whole}`;
		}
		const good = o.good ?? 0;
		const cls = d === 0 || good === 0 ? 'flat' : d * good > 0 ? 'better' : 'worse';
		const was = o.pct ? margin(values[i - 1], i - 1) : amount(values[i - 1]);
		const exact = o.pct ? '' : `, ${sign(d)}${amount(Math.abs(d))}`;
		return { text, cls, title: `${cols[i].label}: ${plain} (${cols[i - 1].label}: ${was}${exact})` };
	}
	/** Shading strength 0–1 for the heat view: where this month sits between the row's low and high. */
	function heat(values: number[], i: number) {
		if (view !== 'heat' || isTotalCol(i) || isFuture(i)) return 0;
		const months = trailingTotal ? values.slice(0, -1) : values;
		// Finished months set the scale; the in-progress month would drag the low to ~0.
		const seen = lastMonth > 0 ? months.slice(0, lastMonth) : lastMonth === 0 ? months.slice(0, 1) : months;
		const lo = Math.min(...seen), hi = Math.max(...seen);
		// Flat rows (same every month) get no shading, so only real spikes stand out.
		return hi - lo > 0 ? Math.min(1, Math.max(0, (values[i] - lo) / (hi - lo))) : 0;
	}
	const heatStyle = (h: number) => (h ? `--h:${Math.round(h * 34)}%` : '');
	const shown = (r: Row) => !hideEmpty || r.total !== 0 || r.values.some((v) => v !== 0);

	function toggleAll() {
		allOpen = !allOpen;
		open = {};
	}
	const sections = $derived([
		{ key: 'income', label: mode === 'grid' ? 'Income' : 'Income', s: report.income },
		{ key: 'cogs', label: 'Cost of Goods Sold', s: report.cogs }
	]);
	/** Rows to render: parent rows always, children when the parent is open. */
	function visibleRows(s: Section) {
		const out: Row[] = [];
		let parentOpen = false;
		for (const r of s.rows) {
			if (!shown(r)) continue;
			if (r.depth === 0) {
				parentOpen = isOpen(r.id);
				out.push(r);
			} else if (parentOpen) out.push(r);
		}
		return out;
	}
	const hasKids = (s: Section, id: string) => {
		const i = s.rows.findIndex((r) => r.id === id);
		return s.rows[i + 1]?.depth === 1;
	};
</script>

<div class="wrap" class:grid-mode={mode === 'grid'}>
	<table class="pnl num">
		<thead>
			<tr>
				<th class="acct">
					{#if mode === 'collapsible'}
						<button class="tog" onclick={toggleAll} aria-label={allOpen ? 'Collapse all' : 'Expand all'}><Icon name="chevron-down" size={18} /></button>
					{/if}
					Account
				</th>
				{#each cols as c, i (c.label)}<th class="v" class:future={isFuture(i)}>{c.label}{#if lastMonth >= 0 && i === lastMonth && !isTotalCol(i)}<span class="todate">to date</span>{/if}</th>{/each}
				{#if percentOfIncome}<th class="v">% of Income</th>{/if}
				{#if changeColumn}<th class="v">Change</th>{/if}
			</tr>
		</thead>

		{#snippet line(label: string, values: number[], cls: string, opts: { pct?: boolean; strong?: boolean; good?: 1 | -1 | 0 } = {})}
			<tr class={cls}>
				<td class="acct">{label}</td>
				{#each values as v, i (i)}
					{@const c = compareCell(values, i, opts)}
					<td class="v {c.cls}" class:neg={v < 0 && !c.cls} class:tot={isTotalCol(i)} class:future={isFuture(i)} title={c.title || undefined}>{c.text}</td>
				{/each}
				{#if percentOfIncome}<td class="v">{opts.pct ? '' : pctOf(values[values.length - 1], values.length - 1)}</td>{/if}
				{#if changeColumn}
					{@const ch = change(values)}
					<td class="v" class:pos={ch !== null && ch >= 0} class:neg={ch !== null && ch < 0}>{ch === null || opts.pct ? '—' : `${ch >= 0 ? '+' : ''}${(ch * 100).toFixed(1)}%`}</td>
				{/if}
			</tr>
		{/snippet}

		{#snippet section(key: string, label: string, s: Section, emptyOk = true)}
			<tbody>
				<tr class="sec">
					<td class="acct">
						{#if mode === 'collapsible'}
							<button class="tog" onclick={() => (open[key] = !isOpen(key))} aria-expanded={isOpen(key)}><Icon name={isOpen(key) ? 'chevron-down' : 'chevron-right'} size={18} /></button>
						{/if}
						{label}
					</td>
					{#each s.totals as v, i (i)}<td class="v">{mode === 'collapsible' ? money(v, currency) : ''}</td>{/each}
					{#if percentOfIncome}<td class="v">{mode === 'collapsible' ? pctOf(s.totals[s.totals.length - 1], s.totals.length - 1) : ''}</td>{/if}
					{#if changeColumn}{@const ch = change(s.totals)}<td class="v">{ch === null ? '—' : `${ch >= 0 ? '+' : ''}${(ch * 100).toFixed(1)}%`}</td>{/if}
				</tr>
				{#if isOpen(key)}
					{#each visibleRows(s) as r (r.id)}
						<tr class="r d{r.depth}">
							<td class="acct">
								{#if r.depth === 0}
									{#if mode === 'collapsible' && hasKids(s, r.id)}
										<button class="tog" onclick={() => (open[r.id] = !isOpen(r.id))} aria-expanded={isOpen(r.id)}><Icon name={isOpen(r.id) ? 'chevron-down' : 'chevron-right'} size={16} /></button>
									{:else}<span class="tog-space"></span>{/if}
									<span class="ic" style="color:{r.color}"><Icon name={r.icon} size={18} /></span>
								{:else}<span class="elbow">┆⌞</span>{/if}
								<span class="nm">{r.name}</span>
							</td>
							{#each r.values as v, i (i)}
								{@const c = compareCell(r.values, i, { good: key === 'income' ? 1 : -1 })}
								{@const h = heat(r.values, i)}
								<td class="v {c.cls}" class:link={(r.depth === 1 || mode === 'grid') && !c.cls} class:hot={h > 0} class:tot={isTotalCol(i)} class:future={isFuture(i)} style={heatStyle(h)} title={c.title || undefined}>{c.text}</td>
							{/each}
							{#if percentOfIncome}<td class="v">{pctOf(r.values[r.values.length - 1], r.values.length - 1)}</td>{/if}
							{#if changeColumn}{@const ch = change(r.values)}<td class="v" class:pos={ch !== null && ch >= 0 && key === 'income'} class:neg={ch !== null && ch < 0 && key === 'income'}>{ch === null ? '—' : `${ch >= 0 ? '+' : ''}${(ch * 100).toFixed(1)}%`}</td>{/if}
						</tr>
					{/each}
					{#if !s.rows.length && emptyOk}
						<tr class="r"><td class="acct muted" style="padding-left:2.5rem">Nothing recorded</td>{#each s.totals as _, i (i)}<td class="v">0.00</td>{/each}{#if percentOfIncome}<td></td>{/if}{#if changeColumn}<td></td>{/if}</tr>
					{/if}
				{/if}
			</tbody>
		{/snippet}

		{#each sections as sec (sec.key)}
			{@render section(sec.key, sec.label, sec.s)}
		{/each}
		<tbody class="totals">
			{@render line('Gross Profit', report.grossProfit, 'em', { strong: true, good: 1 })}
			{@render line('Gross Profit Margin', report.grossProfit, 'em pct', { pct: true, good: 1 })}
		</tbody>
		{@render section('expenses', mode === 'grid' ? 'Less Expenses' : 'Expenses', report.expenses)}
		<tbody class="totals">
			{#if mode === 'grid'}
				{#if report.income.rows.filter((r) => r.depth === 0).length > 1}{@render line('Total Income', report.income.totals, 'sum', { strong: true, good: 1 })}{/if}
				{@render line('Total Expenses', report.expenses.totals, 'sum', { strong: true, good: -1 })}
			{/if}
			{@render line('Net Profit', report.netProfit, 'em big', { strong: true, good: 1 })}
			{@render line('Net Profit Margin', report.netProfit, 'em pct', { pct: true, good: 1 })}
		</tbody>
	</table>
</div>

<style>
	.wrap {
		overflow-x: auto;
		-webkit-overflow-scrolling: touch;
	}
	.pnl {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.95rem;
	}
	th {
		font-weight: 600;
		color: var(--ink);
		text-align: left;
		padding: 0.8rem 0.75rem;
		border-bottom: 3px solid var(--line-strong);
		white-space: nowrap;
	}
	.grid-mode th {
		color: var(--brand);
		font-weight: 500;
		border-bottom-color: var(--brand);
	}
	th.v,
	td.v {
		text-align: right;
		white-space: nowrap;
	}
	td {
		padding: 0.7rem 0.75rem;
		border-bottom: 1px solid var(--line);
	}
	.grid-mode td {
		border-bottom-style: dashed;
		padding: 0.5rem 0.45rem;
	}
	.grid-mode {
		font-size: 0.86rem;
	}
	.grid-mode th {
		padding: 0.7rem 0.45rem;
	}
	.grid-mode .acct {
		min-width: 170px;
	}
	.acct {
		position: sticky;
		left: 0;
		background: var(--surface);
		min-width: 190px;
		white-space: nowrap;
	}
	.sec td {
		background: var(--sunken);
		font-weight: 600;
		font-size: 1.02rem;
		padding-top: 1rem;
		padding-bottom: 1rem;
	}
	.grid-mode .sec td {
		background: var(--surface);
		padding-top: 1.6rem;
		border-bottom: 1px solid var(--line-strong);
	}
	.r.d0 td.acct {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}
	.r.d1 td {
		color: var(--ink-2);
	}
	.r.d1 td.acct {
		padding-left: 2.4rem;
	}
	.link {
		color: var(--brand);
	}
	.r.d0 .link {
		color: inherit;
	}
	.grid-mode .r.d1 .link {
		color: var(--brand);
	}
	.elbow {
		color: var(--line-strong);
		margin-right: 0.5rem;
		font-size: 0.8rem;
	}
	.tog {
		background: none;
		border: 0;
		padding: 0.15rem;
		margin-right: 0.35rem;
		color: var(--ink-2);
		cursor: pointer;
		display: inline-flex;
		vertical-align: middle;
	}
	.tog-space {
		display: inline-block;
		width: 22px;
	}
	.ic {
		display: inline-flex;
	}
	.em td {
		font-style: italic;
		font-weight: 600;
		border-bottom: 0;
	}
	.grid-mode .em td {
		font-style: normal;
	}
	.em td.v {
		color: var(--positive);
	}
	.em td.v.neg {
		color: var(--negative);
	}
	.em.big td {
		padding-top: 1.1rem;
	}
	.sum td {
		font-weight: 600;
		border-top: 1px solid var(--line-strong);
	}
	.pos {
		color: var(--positive);
	}
	/* Compare views. Arrows + signs carry the meaning; colour only reinforces it. */
	.pnl td.v.better {
		color: var(--positive);
	}
	.pnl td.v.worse {
		color: var(--negative);
	}
	.pnl td.v.flat {
		color: var(--ink-3, var(--ink-2));
	}
	td.hot {
		background: color-mix(in srgb, var(--brand) var(--h), transparent);
	}
	td.tot {
		font-weight: 600;
	}
	.grid-mode td.tot {
		border-left: 1px solid var(--line);
	}
	.future {
		opacity: 0.45;
	}
	.todate {
		display: block;
		font-size: 0.68rem;
		color: var(--ink-2);
		font-weight: 400;
	}
	.neg {
		color: var(--negative);
	}
	@media (max-width: 600px) {
		.grid-mode .acct {
			min-width: 0;
			width: 112px;
			max-width: 112px;
			white-space: normal;
			font-size: 0.8rem;
			line-height: 1.25;
			box-shadow: 1px 0 0 var(--line);
		}
		.grid-mode .r.d1 td.acct {
			padding-left: 0.9rem;
		}
		.grid-mode .ic,
		.grid-mode .elbow,
		.grid-mode .tog-space {
			display: none;
		}
	}
	@media print {
		.wrap {
			overflow: visible;
		}
		.tog {
			display: none;
		}
	}
</style>
