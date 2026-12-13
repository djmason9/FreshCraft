<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	let { data } = $props();
	const base = $derived(`/b/${data.business.slug}/reports`);
	const reports = $derived([
		{ href: `${base}/profit-loss`, title: 'Profit and Loss', body: 'Income, costs and net profit, with this-year-vs-last-year and % of income views.', icon: 'chart' },
		{ href: `${base}/profit-loss/monthly`, title: 'Profit and Loss by Month', body: 'The classic month-by-month grid with every category and subcategory.', icon: 'table' },
		{ href: `${base}/expenses`, title: 'Expense Report', body: 'Every expense grouped by category, with subtotals and tax columns.', icon: 'receipt' },
		{ href: `/b/${data.business.slug}`, title: 'Dashboard', body: 'Charts of income, expenses and profit over time.', icon: 'dashboard' }
	]);
</script>

<svelte:head><title>Reports · {data.business.name}</title></svelte:head>
<div class="page-head"><h1>Reports</h1></div>
<div class="grid cards">
	{#each reports as r (r.href)}
		<a class="card card-pad rep" href={r.href}>
			<span class="ic"><Icon name={r.icon} size={24} /></span>
			<span><h2>{r.title}</h2><p class="muted">{r.body}</p></span>
			<Icon name="chevron-right" />
		</a>
	{/each}
</div>

<style>
	.cards {
		grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
	}
	.rep {
		display: flex;
		gap: 1rem;
		align-items: center;
		color: var(--ink);
		text-decoration: none !important;
	}
	.rep:hover h2 {
		color: var(--brand);
	}
	.rep p {
		margin: 0.25rem 0 0;
	}
	.ic {
		width: 48px;
		height: 48px;
		border-radius: 12px;
		background: var(--brand-wash);
		color: var(--brand);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
</style>
