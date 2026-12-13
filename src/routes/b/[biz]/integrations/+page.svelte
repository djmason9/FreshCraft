<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/Icon.svelte';
	import BrandLogo from '#lib/components/BrandLogo.svelte';
	import { formatDate } from '#lib/dates.ts';

	let { data, form } = $props();
	const base = $derived(`/b/${data.business.slug}`);
	const owner = $derived(data.role === 'owner');
	let busy = $state<string | null>(null);
	let etsyFrom = $state('');
	let shopifyFrom = $state('');
	let shopifyMode = $state<'client' | 'token'>('client');
	$effect.pre(() => {
		if (!etsyFrom) etsyFrom = data.suggested.etsy;
		if (!shopifyFrom) shopifyFrom = data.suggested.shopify;
	});
	const track = (key: string) => () => {
		busy = key;
		return async ({ update }: { update: () => Promise<void> }) => {
			busy = null;
			await update();
		};
	};
	const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : 'never');
</script>

<svelte:head><title>Integrations · {data.business.name}</title></svelte:head>
<div class="page-head">
	<div>
		<h1>Integrations</h1>
		<p class="muted" style="margin:.25rem 0 0">Pull sales, fees, ad spend and shipping labels straight from your shops. Synced entries roll up into one line per day per type.</p>
	</div>
</div>

{#if form?.ok}<p class="banner info msg"><Icon name="check" /> {form.ok}</p>{/if}
{#if form?.error}<p class="banner msg"><Icon name="info" /> {form.error}</p>{/if}
{#if data.etsyError}<p class="banner msg"><Icon name="info" /> Etsy: {data.etsyError}</p>{/if}

{#if data.items.length}
	<section class="stack" style="margin-bottom:1.5rem">
		{#each data.items as i (i.id)}
			<article class="card card-pad stack conn">
				<header class="row">
					<BrandLogo provider={i.provider} />
					<div class="spacer">
						<h2>{i.shopName}</h2>
						<span class="muted small">{i.provider === 'etsy' ? 'Etsy' : 'Shopify'} · syncing from {formatDate(i.syncFrom)} · last sync {when(i.lastSyncAt)}</span>
					</div>
					<span class="pill {i.status}">{i.status === 'ok' ? 'Connected' : i.status === 'error' ? 'Error' : i.status === 'running' ? 'Syncing…' : 'Not synced yet'}</span>
				</header>
				{#if i.error}<p class="error" style="margin:0">{i.error}</p>{/if}
				{#if i.overlap.expenses || i.overlap.income}
					<div class="banner">
						<Icon name="info" />
						<span class="spacer">
							{i.overlap.expenses} manual expense{i.overlap.expenses === 1 ? '' : 's'} and {i.overlap.income} income entr{i.overlap.income === 1 ? 'y' : 'ies'} on or after {formatDate(i.syncFrom)} may duplicate what this shop syncs.
						</span>
						{#if owner}
							<form method="POST" action="?/archiveOverlap" use:enhance={track('arch' + i.id)}>
								<input type="hidden" name="id" value={i.id} />
								<button class="btn btn-outline" style="min-height:34px" disabled={busy !== null}>Archive them</button>
							</form>
						{/if}
					</div>
				{/if}
				<details>
					<summary>Where synced money goes</summary>
					<table class="data small">
						<tbody>{#each i.mapping as m (m.kind)}<tr><td>{m.kind}</td><td>{m.category}</td></tr>{/each}</tbody>
					</table>
				</details>
				<div class="row wrap">
					<form method="POST" action="?/sync" use:enhance={track('sync' + i.id)}>
						<input type="hidden" name="id" value={i.id} />
						<button class="btn btn-primary" disabled={busy !== null}><Icon name="refresh" size={18} /> {busy === 'sync' + i.id ? 'Syncing…' : 'Sync now'}</button>
					</form>
					{#if owner}
						<form method="POST" action="?/syncFrom" use:enhance={track('from' + i.id)} class="row">
							<input type="hidden" name="id" value={i.id} />
							<input type="date" name="syncFrom" value={i.syncFrom} aria-label="Sync from" style="width:auto" />
							<button class="btn btn-outline" disabled={busy !== null}>Change start date</button>
						</form>
						<span class="spacer"></span>
						<form method="POST" action="?/disconnect" use:enhance={track('dis' + i.id)}>
							<input type="hidden" name="id" value={i.id} />
							<button class="btn btn-danger" disabled={busy !== null} onclick={(e) => { if (!confirm(`Disconnect ${i.shopName}? Its synced entries will be removed from your books.`)) e.preventDefault(); }}>Disconnect</button>
						</form>
					{/if}
				</div>
			</article>
		{/each}
	</section>
{/if}

{#if owner}
	<div class="cols">
		<section class="card card-pad stack">
			<header class="row"><BrandLogo provider="etsy" /><h2>Connect Etsy</h2></header>
			<p class="muted" style="margin:0">Imports each order as sales, plus Etsy fees, Etsy Ads / Offsite Ads, shipping labels and refunds from your payment account.</p>
			{#if data.etsyConfigured}
				<label class="field">Start syncing from
					<input type="date" bind:value={etsyFrom} min={data.suggested.etsy} />
					<small class="muted">Suggested: the day after your books’ last Etsy sales and fee totals. Earlier dates are refused, and charges you already track separately (like your Etsy subscription) are matched and skipped, so nothing is counted twice.</small>
				</label>
				<a class="btn btn-go" href="{base}/integrations/etsy/connect?syncFrom={etsyFrom}">Connect with Etsy</a>
			{:else}
				<div class="banner info small">
					<Icon name="info" />
					<span>
						The server admin needs an Etsy app: create one at <a href="https://www.etsy.com/developers/your-apps" target="_blank" rel="noopener">etsy.com/developers</a>, set its callback URL to
						<code>{data.etsyRedirect}</code>, then set <code>ETSY_API_KEY</code> (keystring) and <code>ETSY_SHARED_SECRET</code> and restart.
					</span>
				</div>
			{/if}
		</section>

		<section class="card card-pad stack">
			<header class="row"><BrandLogo provider="shopify" /><h2>Connect Shopify</h2></header>
			<p class="muted" style="margin:0">Imports orders as sales (after discounts, excluding tax), refunds, and Shopify Payments processing fees.</p>
			<form method="POST" action="?/shopify" use:enhance={track('shopify')} class="stack">
				<label class="field">Store<input name="shop" placeholder="yourstore.myshopify.com" required /></label>
				<div class="tabs" role="group" aria-label="How to connect">
					<button type="button" aria-pressed={shopifyMode === 'client'} onclick={() => (shopifyMode = 'client')}>Dev Dashboard app</button>
					<button type="button" aria-pressed={shopifyMode === 'token'} onclick={() => (shopifyMode = 'token')}>Access token</button>
				</div>
				{#if shopifyMode === 'client'}
					<p class="small muted" style="margin:0">
						In Shopify's <a href="https://dev.shopify.com/dashboard" target="_blank" rel="noopener">Dev Dashboard</a>, create an app in the same organization as your store with scopes
						<code>read_orders</code>, <code>read_all_orders</code> and <code>read_shopify_payments_payouts</code>, install it on your store, and paste its client ID and secret.
					</p>
					<label class="field">Client ID<input name="clientId" autocomplete="off" /></label>
					<label class="field">Client secret<input name="clientSecret" type="password" autocomplete="off" /></label>
				{:else}
					<p class="small muted" style="margin:0">Already have an Admin API access token (<code>shpat_…</code>) from a custom app? Paste it here.</p>
					<label class="field">Admin API access token<input name="accessToken" type="password" autocomplete="off" /></label>
				{/if}
				<label class="field">Start syncing from<input type="date" name="syncFrom" bind:value={shopifyFrom} min={data.suggested.shopify} required /></label>
				<button class="btn btn-go" disabled={busy !== null}>{busy === 'shopify' ? 'Connecting…' : 'Connect Shopify'}</button>
				{#if form?.shopifyError}<p class="error">{form.shopifyError}</p>{/if}
			</form>
			<p class="small muted" style="margin:0">Your Shopify plan's monthly bill isn't available through the API; keep it as a <a href="{base}/expenses/recurring">recurring expense</a>.</p>
		</section>
	</div>

<p class="small muted legal">
	The term “Etsy” is a trademark of Etsy, Inc. This application uses the Etsy API but is not endorsed or certified by Etsy, Inc.
	Shopify is a trademark of Shopify Inc. FreshCraft is not affiliated with Etsy or Shopify.
</p>
{/if}

<style>
	.msg {
		margin-bottom: 1rem;
	}
	.cols {
		display: grid;
		gap: 1rem;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 420px), 1fr));
		align-items: start;
	}
	.legal {
		margin: 2rem 0 0;
		max-width: 70ch;
	}
	.pill {
		font-size: 0.8rem;
		font-weight: 600;
		padding: 0.2rem 0.6rem;
		border-radius: 999px;
		background: var(--sunken);
		color: var(--ink-2);
	}
	.pill.ok {
		background: color-mix(in srgb, var(--positive) 15%, transparent);
		color: var(--positive);
	}
	.pill.error {
		background: color-mix(in srgb, var(--negative) 15%, transparent);
		color: var(--negative);
	}
	.wrap {
		flex-wrap: wrap;
	}
	summary {
		cursor: pointer;
		color: var(--brand);
	}
	code {
		font-size: 0.85em;
		background: var(--sunken);
		padding: 0.05rem 0.3rem;
		border-radius: 4px;
		word-break: break-all;
	}
</style>
