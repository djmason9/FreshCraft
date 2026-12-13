<script lang="ts">
	let {
		label,
		value,
		delta = null,
		deltaLabel = '',
		goodWhenUp = true,
		sub = ''
	}: { label: string; value: string; delta?: number | null; deltaLabel?: string; goodWhenUp?: boolean; sub?: string } = $props();
	const good = $derived(delta === null ? null : goodWhenUp ? delta >= 0 : delta <= 0);
</script>

<div class="card tile">
	<div class="label">{label}</div>
	<div class="value">{value}</div>
	{#if delta !== null && Number.isFinite(delta)}
		<div class="delta" class:good class:bad={good === false}>
			<span aria-hidden="true">{delta >= 0 ? '▲' : '▼'}</span>
			{Math.abs(delta * 100).toFixed(1)}% <span class="muted">{deltaLabel}</span>
		</div>
	{:else if sub}
		<div class="delta muted">{sub}</div>
	{/if}
</div>

<style>
	.tile {
		padding: 1rem 1.1rem;
		min-width: 0;
	}
	.label {
		font-size: 0.82rem;
		color: var(--ink-3);
		font-weight: 500;
	}
	.value {
		font-size: clamp(1.35rem, 3.2vw, 1.75rem);
		font-weight: 700;
		color: var(--navy);
		margin: 0.15rem 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.delta {
		font-size: 0.8rem;
		font-weight: 600;
	}
	.good {
		color: var(--positive);
	}
	.bad {
		color: var(--negative);
	}
</style>
