<script lang="ts">
	let { form } = $props();
</script>

<svelte:head><title>Sign up · FreshCraft</title></svelte:head>

<h1 style="font-size:1.6rem;margin-bottom:1.25rem">Create your account</h1>
<form method="POST" class="stack">
	<label class="field">Your name<input name="name" autocomplete="name" required value={form?.name ?? ''} /></label>
	<label class="field">Email<input name="email" type="email" autocomplete="email" required value={form?.email ?? ''} /></label>
	<label class="field">Password<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="256" required /></label>
	{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
	<button class="btn btn-go">Create Account</button>
</form>
<p class="small" style="margin:1.25rem 0 0">Already have one? <a href="/login">Log in</a></p>
