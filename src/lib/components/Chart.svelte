<script lang="ts">
	import { onMount } from 'svelte';
	import { readTheme, type ChartTheme } from '#lib/charts.ts';
	import Icon from './Icon.svelte';

	type LegendItem = { name: string; color: string; dashed?: boolean };
	let {
		title = '',
		subtitle = '',
		option,
		height = 280,
		legend = [],
		table
	}: {
		title?: string;
		subtitle?: string;
		option: (t: ChartTheme) => Record<string, unknown>;
		height?: number;
		legend?: LegendItem[];
		table?: { head: string[]; rows: (string | number)[][] };
	} = $props();

	let el: HTMLDivElement;
	let showTable = $state(false);
	let chart: import('echarts/core').EChartsType | undefined;

	async function render() {
		if (!el) return;
		const echarts = await import('./echarts');
		if (!chart) chart = echarts.init(el, null, { renderer: 'svg' });
		chart.setOption(option(readTheme(el)), true);
	}

	onMount(() => {
		render();
		const ro = new ResizeObserver(() => chart?.resize());
		ro.observe(el);
		// Redraw when the theme changes (toggle, or the device switching while on "system").
		const mo = new MutationObserver(() => render());
		mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
		return () => {
			ro.disconnect();
			mo.disconnect();
			chart?.dispose();
		};
	});

	$effect(() => {
		option;
		if (chart) render();
	});
</script>

<figure class="card chart">
	{#if title || table}
		<figcaption>
			<div>
				{#if title}<h3>{title}</h3>{/if}
				{#if subtitle}<p class="muted small">{subtitle}</p>{/if}
			</div>
			{#if table}
				<button class="toggle no-print" aria-pressed={showTable} onclick={() => (showTable = !showTable)} title="Show as table">
					<Icon name={showTable ? 'chart' : 'table'} size={16} />
					<span>{showTable ? 'Chart' : 'Table'}</span>
				</button>
			{/if}
		</figcaption>
	{/if}
	{#if legend.length > 1}
		<ul class="legend">
			{#each legend as l (l.name)}
				<li><span class="swatch" class:dashed={l.dashed} style="--c:{l.color}"></span>{l.name}</li>
			{/each}
		</ul>
	{/if}
	<div class="plot" bind:this={el} style="height:{height}px" class:hidden={showTable} role="img" aria-label={title}></div>
	{#if showTable && table}
		<div class="tbl" style="max-height:{height}px">
			<table class="data">
				<thead><tr>{#each table.head as h, i}<th class:r={i > 0}>{h}</th>{/each}</tr></thead>
				<tbody>
					{#each table.rows as r}
						<tr>{#each r as c, i}<td class:r={i > 0} class="num">{c}</td>{/each}</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</figure>

<style>
	.chart {
		margin: 0;
		padding: 1rem 1rem 0.75rem;
		min-width: 0;
	}
	figcaption {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 0.5rem;
		margin-bottom: 0.5rem;
	}
	figcaption p {
		margin: 0.1rem 0 0;
	}
	.toggle {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		border: 1px solid var(--line);
		background: var(--surface);
		color: var(--ink-2);
		border-radius: 999px;
		padding: 0.25rem 0.6rem;
		font: inherit;
		font-size: 0.8rem;
		cursor: pointer;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem 1rem;
		list-style: none;
		padding: 0;
		margin: 0 0 0.25rem;
		font-size: 0.8rem;
		color: var(--ink-2);
	}
	.legend li {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
	}
	.swatch {
		width: 12px;
		height: 12px;
		border-radius: 3px;
		background: var(--c);
	}
	.swatch.dashed {
		height: 0;
		border-top: 2px dashed var(--c);
		background: none;
		border-radius: 0;
	}
	.plot {
		width: 100%;
	}
	.hidden {
		display: none;
	}
	.tbl {
		overflow: auto;
	}
</style>
