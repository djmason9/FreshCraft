<script lang="ts">
	import { enhance } from '$app/forms';
	import Avatar from '#lib/components/Avatar.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { squarePhoto } from '#lib/image.ts';
	import { applyTheme, type ThemePref } from '#lib/theme.ts';
	let { data, form } = $props();
	const msg = (s: string) => (form?.section === s ? form : null);

	// ----- photo -----
	let photo = $state<Blob | null>(null);
	let preview = $state<string | null>(null);
	let photoError = $state('');
	let busy = $state(false);
	let fileInput: HTMLInputElement;
	let uploadForm: HTMLFormElement;
	/** Picking a photo saves it straight away; it shows at once while it uploads. */
	async function pick(e: Event) {
		const f = (e.currentTarget as HTMLInputElement).files?.[0];
		photoError = '';
		if (!f) return;
		busy = true;
		try {
			photo = await squarePhoto(f);
		} catch (err) {
			busy = false;
			clearPick();
			photoError = (err as Error).message;
			return;
		}
		if (preview) URL.revokeObjectURL(preview);
		preview = URL.createObjectURL(photo);
		uploadForm.requestSubmit();
	}
	function clearPick() {
		if (preview) URL.revokeObjectURL(preview);
		preview = null;
		photo = null;
		if (fileInput) fileInput.value = '';
	}

	// ----- theme -----
	const THEMES: { id: ThemePref; label: string; icon: string; note: string }[] = [
		{ id: 'light', label: 'Light', icon: 'sun', note: 'Always light' },
		{ id: 'dark', label: 'Dark', icon: 'moon', note: 'Always dark' },
		{ id: 'system', label: 'System', icon: 'monitor', note: 'Match this device' }
	];
	let picked = $state<ThemePref | null>(null);
	const theme = $derived(picked ?? data.me.theme);
</script>

<svelte:head><title>Your profile · {data.business.name}</title></svelte:head>

<div class="page-head">
	<div>
		<a class="crumb" href="/b/{data.business.slug}/settings"><Icon name="chevron-left" size={16} /> Settings</a>
		<h1>Your profile</h1>
	</div>
</div>

<div class="cols">
	<section class="card card-pad stack">
		<h2>Photo</h2>
		<div class="photo-row">
			<div class="pic" class:busy aria-busy={busy}>
				{#if preview}
					<img class="big" src={preview} alt="" width="96" height="96" />
				{:else}
					<Avatar id={data.me.id} name={data.me.name} v={data.me.avatarV} size={96} />
				{/if}
			</div>
			<div class="stack tight">
				<input bind:this={fileInput} id="photo" type="file" accept="image/*" class="sr-only" onchange={pick} disabled={busy} />
				<label for="photo" class="btn btn-outline" class:disabled={busy}>
					<Icon name="camera" size={18} />
					{busy ? 'Saving…' : data.me.avatarV ? 'Change photo' : 'Upload photo'}
				</label>
				{#if data.me.avatarV && !busy}
					<form method="POST" action="?/removeAvatar" use:enhance>
						<button class="btn btn-ghost danger-text"><Icon name="trash" size={16} /> Remove photo</button>
					</form>
				{/if}
				<p class="sr-only" role="status">{busy ? 'Saving your photo…' : msg('avatar')?.ok ? 'Photo saved.' : ''}</p>
			</div>
			<!-- Sent automatically as soon as a photo is picked. -->
			<form
				bind:this={uploadForm}
				method="POST"
				action="?/avatar"
				enctype="multipart/form-data"
				hidden
				use:enhance={({ formData, cancel }) => {
					if (!photo) {
						busy = false;
						return cancel();
					}
					formData.set('avatar', photo, photo.type === 'image/webp' ? 'avatar.webp' : 'avatar.jpg');
					return async ({ update }) => {
						await update(); // reloads page data, so the sidebar shows the new photo too
						busy = false;
						clearPick(); // success: the saved photo takes over; failure: the old one returns with the error
					};
				}}
			></form>
		</div>
		<p class="muted small" style="margin:0">It's cropped to a square and shrunk on your device before upload. Location and camera details in the photo are removed.</p>
		{#if photoError}<p class="error">{photoError}</p>{/if}
		{#if msg('avatar')?.error}<p class="error">{msg('avatar')?.error}</p>{/if}
	</section>

	<section class="card card-pad stack">
		<h2>Appearance</h2>
		<form
			method="POST"
			action="?/theme"
			use:enhance={() =>
				async ({ update }) => {
					await update({ reset: false });
				}}
		>
			<fieldset class="themes">
				<legend class="sr-only">Theme</legend>
				{#each THEMES as t (t.id)}
					<label class="theme" class:on={theme === t.id}>
						<input
							type="radio"
							name="theme"
							value={t.id}
							checked={theme === t.id}
							onchange={(e) => {
								picked = t.id;
								applyTheme(t.id);
								e.currentTarget.form?.requestSubmit();
							}}
						/>
						<span class="swatch {t.id}" aria-hidden="true"><Icon name={t.icon} size={20} /></span>
						<b>{t.label}</b>
						<span class="muted small">{t.note}</span>
					</label>
				{/each}
			</fieldset>
			<noscript><button class="btn btn-go">Save</button></noscript>
		</form>
		{#if msg('theme')?.error}<p class="error">{msg('theme')?.error}</p>{:else if msg('theme')?.ok}<p class="pos small" style="margin:0">Saved. This applies everywhere you sign in.</p>{/if}
	</section>

	<section class="card card-pad stack">
		<h2>Name</h2>
		<form method="POST" action="?/name" use:enhance={() => async ({ update }) => update({ reset: false })} class="stack">
			<label class="field">Your name<input name="name" value={data.me.name} maxlength="80" required autocomplete="name" /></label>
			<p class="muted small" style="margin:0">Signed in as {data.me.email}</p>
			<button class="btn btn-go">Save</button>
			{#if msg('name')?.error}<p class="error">{msg('name')?.error}</p>{:else if msg('name')?.ok}<p class="pos small" style="margin:0">Saved.</p>{/if}
		</form>
	</section>
</div>

<style>
	.cols {
		display: grid;
		gap: 1rem;
		grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
		align-items: start;
	}
	.photo-row {
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 1.25rem;
		flex-wrap: wrap;
	}
	.pic {
		position: relative;
		border-radius: 50%;
	}
	.pic.busy::after {
		content: '';
		position: absolute;
		inset: -4px;
		border-radius: 50%;
		border: 3px solid var(--brand-wash);
		border-top-color: var(--brand);
		animation: spin 0.8s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	label.btn.disabled {
		opacity: 0.6;
		pointer-events: none;
	}
	.big {
		width: 96px;
		height: 96px;
		border-radius: 50%;
		object-fit: cover;
	}
	.tight {
		gap: 0.4rem;
	}
	label.btn {
		cursor: pointer;
	}
	#photo:focus-visible + label {
		outline: 2px solid var(--brand);
		outline-offset: 2px;
	}
	.danger-text {
		color: var(--danger);
	}
	.themes {
		border: 0;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.6rem;
	}
	.theme {
		position: relative; /* keeps the hidden radio inside its card (it was escaping and widening the page) */
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.3rem;
		padding: 0.9rem 0.5rem;
		border: 1.5px solid var(--line);
		border-radius: var(--radius);
		cursor: pointer;
		text-align: center;
	}
	.theme:has(input:focus-visible) {
		outline: 2px solid var(--brand);
		outline-offset: 2px;
	}
	.theme.on {
		border-color: var(--brand);
		background: var(--brand-wash);
	}
	.theme input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		pointer-events: none;
	}
	.swatch {
		width: 44px;
		height: 44px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		border: 1px solid var(--line-strong);
	}
	.swatch.light {
		background: #ffffff;
		color: #0d2149;
	}
	.swatch.dark {
		background: #191c22;
		color: #e9eef7;
	}
	.swatch.system {
		background: linear-gradient(135deg, #ffffff 50%, #191c22 50%);
		color: #0b6fde;
	}
</style>
