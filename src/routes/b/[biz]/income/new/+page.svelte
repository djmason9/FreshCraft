<script lang="ts">
	import IncomeForm from '#lib/components/IncomeForm.svelte';
	let { data, form } = $props();
</script>

<svelte:head><title>New Income · {data.business.name}</title></svelte:head>
<div class="page-head"><h1>New Income</h1></div>
<IncomeForm tree={data.tree} payers={data.payers} values={data.values} error={form?.error ?? ''} cancelHref="/b/{data.business.slug}/income" />
