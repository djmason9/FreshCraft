<script lang="ts">
	import IncomeForm from '#lib/components/IncomeForm.svelte';
	import Icon from '#lib/components/Icon.svelte';
	let { data, form } = $props();
	const synced = $derived(data.origin === 'etsy' || data.origin === 'shopify');
</script>

<svelte:head><title>Income · {data.business.name}</title></svelte:head>
<div class="page-head">
	<div>
		<a class="crumb" href="/b/{data.business.slug}/income"><Icon name="chevron-left" size={16} /> Income</a>
		<h1>Edit Income</h1>
	</div>
	{#if !synced}
		<form method="POST" action="?/delete" class="actions">
			<button class="btn btn-danger" onclick={(e) => { if (!confirm('Delete this entry?')) e.preventDefault(); }}><Icon name="trash" size={16} /> Delete</button>
		</form>
	{/if}
</div>
{#if synced}<p class="banner info" style="margin-bottom:1rem"><Icon name="info" /> Synced from {data.origin === 'etsy' ? 'Etsy' : 'Shopify'}; read-only.</p>{/if}
<IncomeForm tree={data.tree} payers={data.payers} values={data.values} readOnly={synced} error={form?.error ?? ''} cancelHref="/b/{data.business.slug}/income" />
