<script lang="ts">
	import Logo from '#lib/components/Logo.svelte';
	let { children } = $props();
</script>

<main class="auth">
	<div class="brand"><Logo size={44} /></div>
	<div class="card card-pad box">{@render children()}</div>
	<p class="muted small foot">Open-source bookkeeping · MIT / Apache-2.0</p>
</main>

<style>
	.auth {
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 1.5rem;
		background: linear-gradient(180deg, var(--brand-wash), var(--page) 60%);
	}
	.brand {
		margin-bottom: 1.5rem;
	}
	.box {
		width: 100%;
		max-width: 400px;
		padding: 1.75rem;
	}
	.foot {
		margin-top: 1.5rem;
	}
</style>
