<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import ExpenseRow from '#lib/components/ExpenseRow.svelte';
	import { money } from '#lib/money.ts';

	let { data, form } = $props();
	const base = $derived(`/b/${data.business.slug}`);
	let selected = $state<Record<string, boolean>>({});
	const selectedIds = $derived(Object.keys(selected).filter((k) => selected[k]));
	const pages = $derived(Math.ceil(data.list.total / data.list.pageSize));
	const synced = (o: string) => (o === 'etsy' ? 'Etsy sync' : o === 'shopify' ? 'Shopify sync' : '');
	function pageHref(p: number) {
		const u = new URL(page.url.href);
		u.searchParams.set('page', String(p));
		return u.pathname + u.search;
	}
</script>

<svelte:head><title>Income · {data.business.name}</title></svelte:head>

<div class="page-head">
	<h1>Income</h1>
	<div class="actions">
		<a class="btn btn-ghost" href="{base}/import"><Icon name="upload" size={18} /> Import</a>
		<a class="btn btn-go" href="{base}/income/new">New Income</a>
	</div>
</div>

<form method="GET" class="filters card card-pad">
	<label class="field">Search<input name="q" type="search" value={data.filters.q} placeholder="Source or description" /></label>
	<label class="field">From<input type="date" name="from" value={data.filters.from} /></label>
	<label class="field">To<input type="date" name="to" value={data.filters.to} /></label>
	<div class="row"><button class="btn btn-primary">Filter</button><a class="btn btn-ghost" href="{base}/income">Clear</a></div>
</form>

<form method="POST" action="?/delete" use:enhance={() => async ({ update }) => { selected = {}; await update(); }}>
	<div class="card" style="overflow:hidden">
		{#if selectedIds.length}
			<div class="sel">
				<b>{selectedIds.length}</b> selected
				<button class="btn btn-danger" style="min-height:34px" onclick={(e) => { if (!confirm(`Delete ${selectedIds.length} entr${selectedIds.length > 1 ? 'ies' : 'y'}?`)) e.preventDefault(); }}><Icon name="trash" size={16} /> Delete</button>
			</div>
		{/if}
		<a class="new-row" href="{base}/income/new"><Icon name="plus" size={20} /> New Income</a>
		{#each data.list.rows as r (r._id)}
			<ExpenseRow
				id={r._id}
				href="{base}/income/{r._id}"
				title={r.payer}
				category={data.lookup[r.categoryId]}
				date={r.date}
				source=""
				synced={synced(r.origin)}
				description={r.description}
				amountCents={r.amountCents}
				currency={r.currency}
				selectable={!synced(r.origin)}
				selected={!!selected[r._id]}
				ontoggle={(v) => (selected[r._id] = v)}
			/>
		{:else}
			<p class="muted" style="padding:2rem;text-align:center">No income yet. <a href="{base}/income/new">Record a payment</a>, <a href="{base}/import">import a CSV</a> or <a href="{base}/integrations">connect a shop</a>.</p>
		{/each}
		<div class="foot"><span class="muted">{data.list.total.toLocaleString()} entries</span><span class="spacer"></span><span>Total <b class="num">{money(data.list.totalCents, data.business.currency)}</b></span></div>
	</div>
	{#if form?.deleted}<p class="muted small">Deleted {form.deleted} entr{form.deleted > 1 ? 'ies' : 'y'}.</p>{/if}
</form>

{#if pages > 1}
	<nav class="pager">
		{#if data.list.page > 1}<a class="btn btn-outline" href={pageHref(data.list.page - 1)}>Newer</a>{/if}
		<span class="muted">Page {data.list.page} of {pages}</span>
		{#if data.list.page < pages}<a class="btn btn-outline" href={pageHref(data.list.page + 1)}>Older</a>{/if}
	</nav>
{/if}

<style>
	.filters {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
		gap: 0.75rem;
		align-items: end;
		margin-bottom: 1rem;
	}
	.sel {
		display: flex;
		gap: 1rem;
		align-items: center;
		padding: 0.6rem 1rem;
		border-bottom: 1px solid var(--line);
	}
	.new-row {
		display: flex;
		justify-content: center;
		align-items: center;
		gap: 0.4rem;
		margin: 0.75rem;
		padding: 0.75rem;
		border: 2px dashed var(--line-strong);
		border-radius: var(--radius-sm);
		color: var(--ink);
		font-weight: 600;
		text-decoration: none !important;
	}
	.foot {
		display: flex;
		padding: 0.9rem 1rem;
	}
	.pager {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 1rem;
		margin-top: 1rem;
	}
</style>
