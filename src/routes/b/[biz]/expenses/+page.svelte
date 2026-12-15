<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import ExpenseRow from '#lib/components/ExpenseRow.svelte';
	import { money } from '#lib/money.ts';

	let { data, form } = $props();
	const base = $derived(`/b/${data.business.slug}`);
	let selected = $state<Record<string, boolean>>({});
	let showDupes = $state(true);
	let advanced = $state(false);
	const selectedIds = $derived(Object.keys(selected).filter((k) => selected[k]));
	const allSelected = $derived(data.list.rows.length > 0 && data.list.rows.every((r) => selected[r._id]));
	const pages = $derived(Math.ceil(data.list.total / data.list.pageSize));
	const hasFilters = $derived(!!(data.filters.from || data.filters.to || data.filters.category));

	function pageHref(p: number) {
		const u = new URL(page.url.href);
		u.searchParams.set('page', String(p));
		return u.pathname + u.search;
	}
	function toggleAll() {
		const v = !allSelected;
		selected = Object.fromEntries(data.list.rows.map((r) => [r._id, v]));
	}
	const synced = (o: string) => (o === 'etsy' ? 'Etsy sync' : o === 'shopify' ? 'Shopify sync' : '');
</script>

<svelte:head><title>Expenses · {data.business.name}</title></svelte:head>

<div class="page-head">
	<h1>Expenses</h1>
	<div class="actions">
		<a class="btn btn-ghost" href="{base}/import"><Icon name="upload" size={18} /> Import</a>
		<a class="btn btn-go" href="{base}/expenses/new">New Expense</a>
	</div>
</div>

<nav class="folder-tabs">
	<a href="{base}/expenses" aria-current="page">Expenses</a>
	<a href="{base}/expenses/recurring">Recurring Expenses</a>
</nav>

<div class="toolbar">
	<h2>All Expenses</h2>
	<form method="GET" class="search">
		<span class="sicon"><Icon name="search" size={18} /></span>
		<input name="q" type="search" placeholder="Search" value={data.filters.q} aria-label="Search expenses" />
		{#if data.filters.from}<input type="hidden" name="from" value={data.filters.from} />{/if}
		{#if data.filters.to}<input type="hidden" name="to" value={data.filters.to} />{/if}
		{#if data.filters.category}<input type="hidden" name="category" value={data.filters.category} />{/if}
		<button type="button" class="adv" onclick={() => (advanced = !advanced)} aria-expanded={advanced || hasFilters}>
			<Icon name="filter" size={18} /><span>Advanced Search</span>
		</button>
	</form>
</div>

{#if advanced || hasFilters}
	<form method="GET" class="card card-pad filters">
		<input type="hidden" name="q" value={data.filters.q} />
		<label class="field">From<input type="date" name="from" value={data.filters.from} /></label>
		<label class="field">To<input type="date" name="to" value={data.filters.to} /></label>
		<label class="field"
			>Category
			<select name="category">
				<option value="">All categories</option>
				{#each data.categories.tree as p (p._id)}
					<option value={p._id} selected={p._id === data.filters.category}>{p.name}</option>
					{#each p.children as c (c._id)}<option value={c._id} selected={c._id === data.filters.category}>&nbsp;&nbsp;&nbsp;{c.name}</option>{/each}
				{/each}
			</select>
		</label>
		<div class="row">
			<button class="btn btn-primary">Apply</button>
			<a class="btn btn-ghost" href="{base}/expenses">Clear</a>
		</div>
	</form>
{/if}

<form method="POST" action="?/delete" use:enhance={() => async ({ update }) => { selected = {}; await update(); }}>
	<div class="card list">
		<div class="list-head">
			<label class="check"><input type="checkbox" checked={allSelected} onchange={toggleAll} aria-label="Select all" /></label>
			{#if selectedIds.length}
				<span><b>{selectedIds.length}</b> selected</span>
				<button class="btn btn-danger" style="min-height:34px" onclick={(e) => { if (!confirm(`Delete ${selectedIds.length} expense(s)? This can't be undone.`)) e.preventDefault(); }}>
					<Icon name="trash" size={16} /> Delete
				</button>
				{#if selectedIds.length === 1}
					<a class="btn btn-ghost" style="min-height:34px" href="{base}/expenses/new?from={selectedIds[0]}"><Icon name="copy" size={16} /> Duplicate</a>
				{/if}
			{:else}
				<span class="cols"><span>Merchant / Category</span><span>Date / Source</span><span>Description</span><span>Amount</span></span>
			{/if}
		</div>

		{#if data.duplicates.length && showDupes}
			<div class="banner dupes">
				<Icon name="info" size={20} />
				<span>You have {data.duplicates.length} potential duplicate expense{data.duplicates.length > 1 ? 's' : ''} in the last 90 days.
					<a href="{base}/expenses?from={data.duplicates[0][0].date}&to={data.duplicates[0][1].date}">Review</a></span>
				<button type="button" class="btn btn-ghost x" aria-label="Dismiss" onclick={() => (showDupes = false)}><Icon name="x" size={18} /></button>
			</div>
		{/if}

		<a class="new-row" href="{base}/expenses/new"><Icon name="plus" size={20} /> New Expense</a>

		{#each data.list.rows as e (e._id)}
			<ExpenseRow
				id={e._id}
				href="{base}/expenses/{e._id}"
				title={e.merchant}
				category={data.categories.lookup[e.categoryId]}
				date={e.date}
				source={e.source}
				recurring={!!e.recurringId}
				synced={synced(e.origin)}
				description={e.description || e.client}
				amountCents={e.amountCents}
				currency={e.currency}
				selectable={!synced(e.origin)}
				selected={!!selected[e._id]}
				ontoggle={(v) => (selected[e._id] = v)}
			/>
		{:else}
			<p class="empty muted">No expenses match. <a href="{base}/expenses/new">Add one</a> or <a href="{base}/import">import a CSV</a>.</p>
		{/each}

		<div class="foot">
			<span class="muted">{data.list.total.toLocaleString()} expenses</span>
			<span class="spacer"></span>
			<span>Total <b class="num">{money(data.list.totalCents, data.business.currency)}</b></span>
		</div>
	</div>
	{#if form?.deleted}<p class="muted small">Deleted {form.deleted} expense(s).</p>{/if}
</form>

{#if pages > 1}
	<nav class="pager" aria-label="Pages">
		{#if data.list.page > 1}<a class="btn btn-outline" href={pageHref(data.list.page - 1)}><Icon name="chevron-left" size={18} /> Newer</a>{/if}
		<span class="muted">Page {data.list.page} of {pages}</span>
		{#if data.list.page < pages}<a class="btn btn-outline" href={pageHref(data.list.page + 1)}>Older <Icon name="chevron-right" size={18} /></a>{/if}
	</nav>
{/if}

<style>
	.toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 1rem;
	}
	.search {
		display: flex;
		align-items: center;
		border: 2px solid var(--line-strong);
		border-radius: 999px;
		background: var(--surface);
		overflow: hidden;
		flex: 1;
		max-width: 520px;
		min-width: 260px;
	}
	.sicon {
		padding-left: 0.9rem;
		color: var(--ink-3);
		display: flex;
	}
	.search input {
		border: 0;
		min-height: 40px;
		outline: none;
	}
	.adv {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		border: 0;
		border-left: 1px solid var(--line-strong);
		background: none;
		padding: 0 1rem;
		height: 42px;
		font: inherit;
		color: var(--ink-2);
		cursor: pointer;
		white-space: nowrap;
	}
	.filters {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 0.75rem;
		align-items: end;
		margin-bottom: 1rem;
	}
	.list {
		overflow: hidden;
	}
	.list-head {
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: 0.6rem 0.9rem 0.6rem 0;
		border-bottom: 1px solid var(--line);
		font-size: 0.85rem;
		color: var(--ink-3);
		min-height: 52px;
	}
	.check {
		padding-left: 0.9rem;
		display: flex;
	}
	.cols {
		display: none;
	}
	.dupes {
		border-radius: 0;
		border-width: 0 0 1px;
		justify-content: center;
	}
	.x {
		margin-left: auto;
		min-height: 32px;
		padding: 0 0.4rem;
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
		font-size: 1.05rem;
		text-decoration: none !important;
	}
	.new-row:hover {
		border-color: var(--brand);
		color: var(--brand);
	}
	.empty {
		padding: 2rem;
		text-align: center;
	}
	.foot {
		display: flex;
		padding: 0.9rem 1rem;
		gap: 1rem;
	}
	.pager {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 1rem;
		margin-top: 1rem;
	}
	@media (min-width: 760px) {
		.cols {
			flex: 1;
			display: grid;
			grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, 1.4fr) auto;
			padding-left: 1rem;
		}
	}
</style>
