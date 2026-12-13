<script lang="ts">
	import Logo from '#lib/components/Logo.svelte';
	let { form } = $props();
</script>

<svelte:head><title>New business · FreshCraft</title></svelte:head>

<main class="wrap">
	<Logo size={40} />
	<div class="card card-pad box">
		<h1 style="font-size:1.5rem">Set up a business</h1>
		<p class="muted">Each business keeps its own books, categories and integrations.</p>
		<form method="POST" class="stack">
			<label class="field">Business name<input name="name" required placeholder="e.g. Maple Street Studio" /></label>
			<label class="field">Currency<input name="currency" value="USD" maxlength="3" /></label>
			{#if form?.error}<p class="error">{form.error}</p>{/if}
			<button class="btn btn-go">Create Business</button>
		</form>
	</div>
</main>

<style>
	.wrap {
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 1.5rem;
		padding: 1.5rem;
	}
	.box {
		max-width: 440px;
		width: 100%;
	}
	p {
		margin: 0.25rem 0 1.25rem;
	}
</style>
