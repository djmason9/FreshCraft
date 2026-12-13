<script lang="ts">
	let { data, form } = $props();
	const mfa = $derived(form?.mfa ?? data.mfa);
</script>

<svelte:head><title>Log in · FreshCraft</title></svelte:head>

{#if mfa}
	<h1 style="font-size:1.6rem;margin-bottom:.5rem">Two-step verification</h1>
	<p class="muted" style="margin:0 0 1.25rem">Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
	<form method="POST" action="?/verify" class="stack">
		<!-- svelte-ignore a11y_autofocus -->
		<label class="field">Code<input name="code" inputmode="numeric" autocomplete="one-time-code" autocapitalize="off" spellcheck="false" maxlength="20" required autofocus /></label>
		{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
		<button class="btn btn-go">Verify</button>
	</form>
	<p class="small" style="margin:1.25rem 0 0"><a href="/login">Start over</a></p>
{:else}
	<h1 style="font-size:1.6rem;margin-bottom:1.25rem">Welcome back</h1>
	<form method="POST" action="?/login" class="stack">
		<label class="field">Email<input name="email" type="email" autocomplete="username" required value={form?.email ?? ''} /></label>
		<label class="field">Password<input name="password" type="password" autocomplete="current-password" required maxlength="256" /></label>
		{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
		<button class="btn btn-go">Log In</button>
	</form>
	{#if data.allowSignup}<p class="small" style="margin:1.25rem 0 0">New here? <a href="/signup">Create an account</a></p>{/if}
{/if}
