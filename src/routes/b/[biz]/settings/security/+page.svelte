<script lang="ts">
	import { enhance } from '$app/forms';
	let { data, form } = $props();
	const msg = (s: string) => (form?.section === s ? form : null);
	const codes = $derived((form as { recoveryCodes?: string[] } | null)?.recoveryCodes ?? null);
	const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
	const device = (ua: string) => {
		const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Unknown device';
		const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
		return br ? `${br} on ${os}` : os;
	};
	function downloadCodes() {
		const blob = new Blob([`FreshCraft recovery codes for ${data.email}\nEach code works once.\n\n${codes!.join('\n')}\n`], { type: 'text/plain' });
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = 'freshcraft-recovery-codes.txt';
		a.click();
		URL.revokeObjectURL(a.href);
	}
</script>

<svelte:head><title>Security · FreshCraft</title></svelte:head>
<div class="page-head"><h1>Security</h1></div>

<div class="cols">
	<section class="card card-pad stack">
		<h2>Two-step verification</h2>
		{#if codes}
			<div class="notice">
				<strong>Save these recovery codes now.</strong> Each one gets you in once if you lose your phone. They won’t be shown again.
			</div>
			<ul class="codes">{#each codes as c (c)}<li><code>{c}</code></li>{/each}</ul>
			<button type="button" class="btn" onclick={downloadCodes}>Download codes</button>
		{/if}
		{#if data.totpEnabled}
			<p class="pos" style="margin:0">On: signing in needs your password and a code from your authenticator app.</p>
			<p class="small muted" style="margin:0">{data.recoveryLeft} recovery code{data.recoveryLeft === 1 ? '' : 's'} left.</p>
			<details>
				<summary>Make new recovery codes</summary>
				<form method="POST" action="?/newRecoveryCodes" use:enhance class="stack" style="margin-top:.75rem">
					<label class="field">Password<input name="password" type="password" autocomplete="current-password" required /></label>
					<button class="btn">Make new codes</button>
				</form>
			</details>
			<details>
				<summary>Turn off two-step verification</summary>
				<form method="POST" action="?/disableTotp" use:enhance class="stack" style="margin-top:.75rem">
					<label class="field">Password<input name="password" type="password" autocomplete="current-password" required /></label>
					<label class="field">Authenticator code<input name="code" inputmode="numeric" autocomplete="one-time-code" required /></label>
					<button class="btn btn-danger">Turn off</button>
				</form>
			</details>
		{:else if data.setup}
			<ol class="stack steps">
				<li class="stack">
					<span>Open an authenticator app (1Password, Google Authenticator, Authy, Microsoft Authenticator…) and scan this code.</span>
					<img src={data.setup.qr} width="220" height="220" alt="QR code for your authenticator app" class="qr" />
					<span class="small muted">Can’t scan? Enter this key: <code>{data.setup.secret}</code></span>
				</li>
				<li>Enter the 6-digit code the app shows.</li>
			</ol>
			<form method="POST" action="?/confirmTotp" use:enhance class="stack">
				<label class="field">Code<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required /></label>
				<div class="row"><button class="btn btn-go">Turn on</button></div>
			</form>
			<form method="POST" action="?/cancelTotp" use:enhance><button class="btn btn-ghost">Cancel</button></form>
		{:else}
			<p style="margin:0">Off. <strong>Turn this on:</strong> then a stolen password alone can’t get into your books.</p>
			<form method="POST" action="?/startTotp" use:enhance class="stack">
				<label class="field">Confirm your password<input name="password" type="password" autocomplete="current-password" required /></label>
				<button class="btn btn-go">Set up two-step verification</button>
			</form>
		{/if}
		{#if msg('totp')?.error}<p class="error" role="alert">{msg('totp')?.error}</p>{:else if msg('totp')?.ok}<p class="pos">{msg('totp')?.ok}</p>{/if}
	</section>

	<section class="card card-pad stack">
		<h2>Password</h2>
		<p class="small muted" style="margin:0">Last changed {when(data.passwordChangedAt)}. Changing it signs out your other devices.</p>
		<form method="POST" action="?/password" use:enhance class="stack">
			<input type="email" autocomplete="username" value={data.email} hidden readonly />
			<label class="field">Current password<input name="current" type="password" autocomplete="current-password" required /></label>
			<label class="field">New password<input name="next" type="password" autocomplete="new-password" minlength="12" maxlength="256" required /></label>
			<p class="small muted" style="margin:0">At least 12 characters. A password manager or a few random words works well.</p>
			<button class="btn btn-go">Change password</button>
			{#if msg('password')?.error}<p class="error" role="alert">{msg('password')?.error}</p>{:else if msg('password')?.ok}<p class="pos">{msg('password')?.ok}</p>{/if}
		</form>
	</section>

	<section class="card card-pad stack">
		<h2>Signed-in devices</h2>
		<ul class="sessions">
			{#each data.sessions as s, i (i)}
				<li>
					<div><strong>{device(s.userAgent)}</strong>{#if s.current} <span class="tag">This device</span>{/if}</div>
					<div class="small muted">{s.ip || 'unknown address'} · signed in {when(s.createdAt)} · last active {when(s.lastSeenAt)}</div>
				</li>
			{/each}
		</ul>
		<form method="POST" action="?/signOutOthers" use:enhance><button class="btn">Sign out all other devices</button></form>
		{#if msg('sessions')?.ok}<p class="pos">{msg('sessions')?.ok}</p>{/if}
	</section>
</div>

<style>
	.codes {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.4rem 1rem;
		padding: 0;
		margin: 0;
		list-style: none;
		font-size: 1.05rem;
	}
	.notice {
		background: var(--warn-bg, #fff6e5);
		border: 1px solid var(--warn-border, #f0c36d);
		border-radius: 8px;
		padding: 0.75rem 1rem;
	}
	.qr {
		border: 1px solid var(--line, #dde3ea);
		border-radius: 8px;
		background: #fff;
		image-rendering: pixelated;
	}
	.steps {
		margin: 0;
		padding-left: 1.2rem;
	}
	.sessions {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.75rem;
	}
	.sessions li {
		border-bottom: 1px solid var(--line, #dde3ea);
		padding-bottom: 0.6rem;
	}
	.tag {
		font-size: 0.75rem;
		background: var(--brand-50, #e8f1fd);
		color: var(--brand, #0b6fde);
		border-radius: 999px;
		padding: 0.1rem 0.5rem;
	}
	summary {
		cursor: pointer;
		color: var(--brand, #0b6fde);
	}
</style>
