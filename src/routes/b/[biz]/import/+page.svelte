<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/Icon.svelte';
	import { money } from '#lib/money.ts';
	import { formatDate } from '#lib/dates.ts';
	let { data, form } = $props();
	const base = $derived(`/b/${data.business.slug}`);
	let busy = $state(false);
	const submit = () => {
		busy = true;
		return async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => {
			busy = false;
			await update({ reset: false });
		};
	};
</script>

<svelte:head><title>Import · {data.business.name}</title></svelte:head>
<div class="page-head"><h1>Import</h1></div>

<div class="layout">
	<section class="card card-pad stack">
		<h2>Upload a CSV</h2>
		<p class="muted" style="margin:0">
			Works with FreshBooks exports (<b>Expenses</b> and <b>Payments Collected</b> / Other Income) and similar CSVs with Date and Amount columns. Rows you
			have already imported are skipped automatically, so it's safe to upload the same file twice.
		</p>
		<form method="POST" action="?/preview" enctype="multipart/form-data" class="stack" use:enhance={submit}>
			<label class="drop">
				<Icon name="upload" size={28} />
				<span>Choose a .csv file</span>
				<input type="file" name="file" accept=".csv,text/csv" required />
			</label>
			<label class="field" style="max-width:260px">Type
				<select name="kind"><option value="">Detect automatically</option><option value="expenses">Expenses</option><option value="income">Income / payments</option></select>
			</label>
			<button class="btn btn-primary" disabled={busy}>{busy ? 'Reading…' : 'Preview'}</button>
		</form>
		{#if form?.error}<p class="error">{form.error}</p>{/if}
	</section>

	{#if form?.preview}
		{@const p = form.preview}
		<section class="card card-pad stack">
			<h2>Preview: {form.fileName}</h2>
			<div class="facts">
				<div><span class="muted small">Type</span><b>{p.kind === 'expenses' ? 'Expenses' : 'Income'}</b></div>
				<div><span class="muted small">Rows</span><b>{p.count}</b></div>
				<div><span class="muted small">Dates</span><b>{p.from ? `${formatDate(p.from)} – ${formatDate(p.to)}` : '—'}</b></div>
				<div><span class="muted small">Total</span><b>{money(p.totalCents, data.business.currency)}</b></div>
			</div>
			{#if p.errorCount}
				<div class="banner"><Icon name="info" /> {p.errorCount} row(s) can't be read and will be skipped:
					{#each p.errors as e (e.line)}<span class="small">line {e.line}: {e.message}; </span>{/each}
				</div>
			{/if}
			<div style="overflow-x:auto">
				<table class="data num">
					<thead><tr><th>Date</th><th>{p.kind === 'expenses' ? 'Merchant' : 'From'}</th><th>Category</th><th class="r">Amount</th></tr></thead>
					<tbody>
						{#each p.sample as r, i (i)}<tr><td>{r.date}</td><td>{r.who}</td><td>{r.category}</td><td class="r">{money(r.amountCents, data.business.currency)}</td></tr>{/each}
					</tbody>
				</table>
			</div>
			<form method="POST" action="?/commit" use:enhance={submit}>
				<input type="hidden" name="kind" value={p.kind} />
				<input type="hidden" name="fileName" value={form.fileName} />
				<textarea name="text" hidden>{form.text}</textarea>
				<button class="btn btn-go" disabled={busy}>{busy ? 'Importing…' : `Import ${p.count} rows`}</button>
			</form>
		</section>
	{/if}

	{#if form?.done}
		<section class="card card-pad banner info">
			<Icon name="check" />
			<span>Imported <b>{form.done.inserted}</b> {form.done.kind === 'expenses' ? 'expenses' : 'income entries'}; skipped {form.done.skipped} already in your books{#if form.done.skippedSynced}, and {form.done.skippedSynced} that your Etsy/Shopify sync already brings in{/if}.
				<a href="{base}/{form.done.kind === 'expenses' ? 'expenses' : 'income'}">View them</a></span>
		</section>
	{/if}
</div>

<style>
	.layout {
		display: grid;
		gap: 1rem;
		max-width: 900px;
	}
	.drop {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
		padding: 1.5rem;
		border: 2px dashed var(--line-strong);
		border-radius: var(--radius);
		color: var(--ink-2);
		cursor: pointer;
	}
	.drop input {
		max-width: 320px;
		border: 0;
	}
	.facts {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		gap: 0.75rem;
	}
	.facts div {
		display: flex;
		flex-direction: column;
		background: var(--sunken);
		border-radius: var(--radius-sm);
		padding: 0.7rem;
	}
</style>
