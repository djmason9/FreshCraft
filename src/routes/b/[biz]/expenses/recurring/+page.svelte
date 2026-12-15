<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/Icon.svelte';
	import { amount, money } from '#lib/money.ts';
	import { formatDate } from '#lib/dates.ts';
	import { backfillText, type Frequency } from '#lib/recurrence.ts';
	let { data, form } = $props();
	const base = $derived(`/b/${data.business.slug}`);
	let editing = $state<string | null>(null);
	let start = $state('');
	let freq = $state<Frequency>('monthly');
	function edit(r: (typeof data.rows)[number]) {
		editing = editing === r._id ? null : r._id;
		start = r.startDate;
		freq = r.frequency;
	}
	const freqLabel = (f: string) => data.frequencies.find((x) => x.value === f)?.label ?? f;
</script>

<svelte:head><title>Recurring Expenses · {data.business.name}</title></svelte:head>

<div class="page-head">
	<h1>Expenses</h1>
	<div class="actions"><a class="btn btn-go" href="{base}/expenses/new">New Expense</a></div>
</div>
<nav class="folder-tabs">
	<a href="{base}/expenses">Expenses</a>
	<a href="{base}/expenses/recurring" aria-current="page">Recurring Expenses</a>
</nav>
<h2 style="margin-bottom:1rem">All Recurring Expenses</h2>

<div class="card">
	<div class="head">
		<span>Merchant / Category</span><span>Next / Amount</span><span>Frequency / Duration</span><span></span>
	</div>
	{#each data.rows as r (r._id)}
		{@const c = data.lookup[r.categoryId]}
		<div class="item" class:off={!r.active}>
			<div class="who" style="--cat:{c?.color}">
				<span class="title">{r.merchant}</span>
				<span class="cat"><span style="color:{c?.color}"><Icon name={c?.icon ?? 'shapes'} size={16} /></span>{c?.name ?? '—'}</span>
			</div>
			<div class="mid">
				<span class="num">{money(r.amountCents, r.currency)}</span>
				<span class="muted small">{r.active ? `Next ${formatDate(r.nextRunDate)}` : 'Stopped'}</span>
			</div>
			<div class="freq">
				<span>{freqLabel(r.frequency)}</span>
				<span class="muted small">{r.endDate ? `Until ${formatDate(r.endDate)}` : 'Infinite'}</span>
			</div>
			<div class="acts">
				<button class="btn btn-ghost" onclick={() => edit(r)}>Edit</button>
				<form method="POST" action="?/toggle" use:enhance>
					<input type="hidden" name="id" value={r._id} /><input type="hidden" name="active" value={r.active ? '' : '1'} />
					<button class="btn btn-ghost">{r.active ? 'Stop' : 'Resume'}</button>
				</form>
			</div>
			{#if editing === r._id}
				<form method="POST" action="?/update" class="edit" use:enhance={() => async ({ update, result }) => { await update({ reset: false }); if (result.type === 'success') editing = null; }}>
					<input type="hidden" name="id" value={r._id} />
					<label class="field">Amount<input name="amount" inputmode="decimal" value={amount(r.amountCents).replace(/,/g, '')} /></label>
					<label class="field">Frequency
						<select name="frequency" bind:value={freq}>{#each data.frequencies as f (f.value)}<option value={f.value}>{f.label}</option>{/each}</select>
					</label>
					<label class="field">Start date<input type="date" name="startDate" bind:value={start} max={r.startDate} /></label>
					<label class="field">End date<input type="date" name="endDate" value={r.endDate ?? ''} /></label>
					<p class="small muted note" aria-live="polite">{backfillText(freq, r.startDate, start || r.startDate, '', r.endDate ?? '')}</p>
					<div class="row">
						<button class="btn btn-go">Save</button>
						<button class="btn btn-danger" formaction="?/delete" onclick={(e) => { if (!confirm('Delete this schedule? Past expenses are kept.')) e.preventDefault(); }}>Delete schedule</button>
					</div>
				</form>
			{/if}
		</div>
	{:else}
		<p class="empty muted">No recurring expenses yet. Open <a href="{base}/expenses/new">New Expense</a> and choose “Make Recurring”.</p>
	{/each}
</div>
{#if form && 'error' in form && form.error}<p class="error" role="alert">{form.error}</p>{/if}
{#if form && 'added' in form && (form.added || form.skipped)}
	<p class="muted" role="status">Added {form.added} past expense{form.added === 1 ? '' : 's'}.{#if form.skipped} Skipped {form.skipped} you already had.{/if}</p>
{/if}

<style>
	.head,
	.item {
		display: grid;
		grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) auto;
		gap: 0.5rem 1rem;
		padding: 0.9rem 1rem;
		border-bottom: 1px solid var(--line);
		align-items: center;
	}
	.head {
		color: var(--ink-3);
		font-size: 0.85rem;
	}
	.head span:nth-child(3),
	.head span:nth-child(4),
	.freq {
		display: none;
	}
	.item.off {
		opacity: 0.6;
	}
	.who {
		border-left: 3px solid var(--cat);
		padding-left: 0.8rem;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.title {
		font-size: 1.05rem;
	}
	.cat {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		color: var(--ink-2);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.mid,
	.freq {
		display: flex;
		flex-direction: column;
	}
	.acts {
		grid-column: 1 / -1;
		display: flex;
		gap: 0.25rem;
		justify-content: flex-end;
	}
	.acts .btn {
		min-height: 34px;
	}
	.edit {
		grid-column: 1 / -1;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
		gap: 0.75rem;
		align-items: end;
		padding-top: 0.5rem;
	}
	.note {
		grid-column: 1 / -1;
		margin: 0;
	}
	.empty {
		padding: 2rem;
		text-align: center;
	}
	@media (min-width: 760px) {
		.head,
		.item {
			grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr) auto;
		}
		.head span:nth-child(3),
		.head span:nth-child(4),
		.freq {
			display: flex;
		}
		.acts {
			grid-column: auto;
		}
	}
</style>
