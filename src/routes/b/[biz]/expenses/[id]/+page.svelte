<script lang="ts">
	import ExpenseForm from '#lib/components/ExpenseForm.svelte';
	import Icon from '#lib/components/Icon.svelte';
	let { data, form } = $props();
	const synced = $derived(data.origin === 'etsy' || data.origin === 'shopify');
</script>

<svelte:head><title>{data.values.merchant} · Expense</title></svelte:head>

<div class="page-head">
	<div>
		<a class="crumb" href="/b/{data.business.slug}/expenses"><Icon name="chevron-left" size={16} /> Expenses</a>
		<h1>Edit Expense</h1>
	</div>
	{#if !synced}
		<form method="POST" action="?/delete" class="actions">
			<button class="btn btn-danger" onclick={(e) => { if (!confirm('Delete this expense?')) e.preventDefault(); }}><Icon name="trash" size={16} /> Delete</button>
		</form>
	{/if}
</div>
{#if synced}
	<p class="banner info" style="margin-bottom:1rem"><Icon name="info" /> This entry was synced from {data.origin === 'etsy' ? 'Etsy' : 'Shopify'} and is read-only. Re-sync the integration to update it.</p>
{/if}
<ExpenseForm
	tree={data.tree}
	merchants={data.merchants}
	values={data.values}
	receiptUrl={data.receiptUrl}
	receiptIsPdf={data.receiptIsPdf}
	recurringLabel={data.recurringLabel}
	showRecurring={!!data.recurringLabel}
	readOnly={synced}
	error={form?.error ?? ''}
	cancelHref="/b/{data.business.slug}/expenses"
/>
