<script lang="ts">
	import ExpenseForm from '#lib/components/ExpenseForm.svelte';
	let { data, form } = $props();
</script>

<svelte:head><title>New Expense · {data.business.name}</title></svelte:head>

<div class="page-head"><h1>New Expense</h1></div>
<ExpenseForm tree={data.tree} merchants={data.merchants} values={data.values} error={form?.error ?? ''} cancelHref="/b/{data.business.slug}/expenses" />
