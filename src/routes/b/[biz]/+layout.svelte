<script lang="ts">
	import AppShell from '#lib/components/AppShell.svelte';
	let { data, children } = $props();
</script>

<AppShell biz={data.business.slug} businessName={data.business.name} businesses={data.businesses} user={data.user}>
	{@render children()}
</AppShell>
