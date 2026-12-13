<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/Icon.svelte';
	import Avatar from '#lib/components/Avatar.svelte';
	let { data, form } = $props();
	const base = $derived(`/b/${data.business.slug}`);
	const owner = $derived(data.role === 'owner');
	const msg = (s: string) => (form?.section === s ? form : null);
	const ago = (iso: string) => {
		const h = (Date.now() - Date.parse(iso)) / 3_600_000;
		return h < 1 ? 'less than an hour ago' : h < 48 ? `${Math.round(h)} hours ago` : `${Math.round(h / 24)} days ago`;
	};
	const stale = $derived(!data.backup?.lastSuccessAt || Date.now() - Date.parse(data.backup.lastSuccessAt) > 36 * 3_600_000);
</script>

<svelte:head><title>Settings · {data.business.name}</title></svelte:head>
<div class="page-head"><h1>Settings</h1></div>

<div class="cols">
	<section class="card card-pad stack">
		<h2>Business</h2>
		<form method="POST" action="?/profile" use:enhance class="stack">
			<fieldset disabled={!owner} class="stack">
				<label class="field">Business name<input name="name" value={data.business.name} required /></label>
				<label class="field">Name on reports<input name="reportName" value={data.business.reportName} /></label>
				<label class="field">Currency<input name="currency" value={data.business.currency} maxlength="3" /></label>
			</fieldset>
			{#if owner}<button class="btn btn-go">Save</button>{/if}
			{#if msg('profile')?.error}<p class="error">{msg('profile')?.error}</p>{:else if msg('profile')?.ok}<p class="pos">Saved.</p>{/if}
		</form>
	</section>

	<section class="card card-pad stack">
		<h2>Backups</h2>
		{#if data.backup?.lastSuccessAt}
			<p class="row" style="margin:0"><span class:pos={!stale} class:neg={stale}><Icon name={stale ? 'info' : 'check'} /></span>
				Last backup {ago(data.backup.lastSuccessAt)} ({new Date(data.backup.lastSuccessAt).toLocaleString()})</p>
			{#if data.backup.sizeBytes}<p class="muted small" style="margin:0">{(data.backup.sizeBytes / 1024 / 1024).toFixed(2)} MB → {data.backup.location}</p>{/if}
		{:else}
			<p class="row" style="margin:0"><span class="neg"><Icon name="info" /></span> No backup has run yet.</p>
		{/if}
		{#if data.backup?.lastError}<p class="error">Last attempt failed: {data.backup.lastError}</p>{/if}
		<p class="muted small" style="margin:0">Backups are made by the <code>backup</code> service in docker-compose (MongoDB dump → Backblaze B2 once a week). See the README to set it up.</p>
	</section>

	<section class="card card-pad stack">
		<h2>Categories</h2>
		<p class="muted" style="margin:0">Add, rename and remove expense and income categories.</p>
		<a class="btn btn-outline" href="{base}/settings/categories">Manage categories <Icon name="chevron-right" size={16} /></a>
		<h2 style="margin-top:.5rem">Integrations</h2>
		<a class="btn btn-outline" href="{base}/integrations">Etsy & Shopify <Icon name="chevron-right" size={16} /></a>
	</section>

	<section class="card card-pad stack">
		<h2>People</h2>
		<ul class="people">
			{#each data.members as m (m.id)}
				<li>
					<Avatar id={m.id} name={m.name} v={m.avatarV} size={34} />
					<span class="who"><b>{m.name}</b><span class="muted small">{m.email} · {m.role}</span></span>
					{#if owner && m.role !== 'owner'}
						<form method="POST" action="?/removeMember" use:enhance><input type="hidden" name="id" value={m.id} /><button class="btn btn-ghost" aria-label="Remove {m.name}"><Icon name="x" size={16} /></button></form>
					{/if}
				</li>
			{/each}
		</ul>
		{#if owner}
			<form method="POST" action="?/addMember" use:enhance class="row">
				<input name="email" type="email" placeholder="Their FreshCraft email" required />
				<button class="btn btn-primary">Add</button>
			</form>
			{#if msg('members')?.error}<p class="error">{msg('members')?.error}</p>{/if}
		{/if}
	</section>

	<section class="card card-pad stack">
		<h2>Your profile</h2>
		<p class="muted" style="margin:0">Your photo, your name, and light or dark theme.</p>
		<a class="btn btn-outline" href="{base}/settings/profile">Profile & appearance <Icon name="chevron-right" size={16} /></a>
	</section>

	<section class="card card-pad stack">
		<h2>Security</h2>
		<p class="muted" style="margin:0">Two-step verification, your password, and the devices signed in to your account.</p>
		<a class="btn btn-outline" href="{base}/settings/security">Security settings <Icon name="chevron-right" size={16} /></a>
	</section>
</div>

<style>
	.cols {
		display: grid;
		gap: 1rem;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr));
		align-items: start;
	}
	fieldset {
		border: 0;
		padding: 0;
		margin: 0;
	}
	.people {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.people li {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.5rem 0;
		border-bottom: 1px solid var(--line);
	}
	.who {
		flex: 1;
		display: flex;
		flex-direction: column;
	}
	.btn-outline {
		justify-content: space-between;
	}
</style>
