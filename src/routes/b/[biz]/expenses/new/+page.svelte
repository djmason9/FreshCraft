<script lang="ts">
	import ExpenseForm from '#lib/components/ExpenseForm.svelte';
	let { data, form } = $props();
	const title = $derived(data.duplicate ? 'Duplicate Expense' : 'New Expense');
</script>

<svelte:head><title>{title} · {data.business.name}</title></svelte:head>

<div class="page-head"><h1>{title}</h1></div>
<ExpenseForm tree={data.tree} merchants={data.merchants} values={data.values} error={form?.error ?? ''} cancelHref="/b/{data.business.slug}/expenses" />
