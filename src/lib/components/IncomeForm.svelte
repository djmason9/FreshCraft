<script lang="ts">
	import { enhance } from '$app/forms';
	import CategoryPicker from './CategoryPicker.svelte';
	import { money, toCents } from '#lib/money.ts';
	type Tree = { _id: string; name: string; icon: string; color: string; children: { _id: string; name: string }[] }[];
	let {
		tree,
		payers,
		values,
		error = '',
		cancelHref,
		readOnly = false
	}: {
		tree: Tree;
		payers: string[];
		values: { date: string; payer: string; categoryId: string; description: string; amount: string; currency: string };
		error?: string;
		cancelHref: string;
		readOnly?: boolean;
	} = $props();
	const init = (() => values)();
	let categoryId = $state(init.categoryId);
	let amount = $state(init.amount);
	const total = $derived.by(() => {
		try {
			return toCents(amount || '0');
		} catch {
			return 0;
		}
	});
</script>

<form method="POST" action="?/save" use:enhance={() => async ({ update }) => update({ reset: false })} class="card card-pad form">
	<fieldset disabled={readOnly} class="stack">
		<div class="field"><span>Category</span><CategoryPicker {tree} bind:value={categoryId} groupLabel="Income" /></div>
		<div class="two">
			<label class="field">Date<input type="date" name="date" value={values.date} required /></label>
			<label class="field">Received from<input name="payer" value={values.payer} list="payers" placeholder="e.g. Etsy, Shopify, a client" required /></label>
		</div>
		<datalist id="payers">{#each payers as p (p)}<option value={p}></option>{/each}</datalist>
		<label class="field">Description<textarea name="description" rows="2" placeholder="Optional">{values.description}</textarea></label>
		<div class="two">
			<label class="field">Amount<input name="amount" bind:value={amount} inputmode="decimal" placeholder="0.00" required class="amt" /></label>
			<label class="field">Currency<input name="currency" value={values.currency} maxlength="3" /></label>
		</div>
		<p class="total">Total: <b class="num">{money(total, values.currency)}</b></p>
	</fieldset>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	<div class="row" style="justify-content:flex-end">
		<a class="btn btn-ghost" href={cancelHref}>Cancel</a>
		{#if !readOnly}<button class="btn btn-go">Save</button>{/if}
	</div>
</form>

<style>
	.form {
		max-width: 720px;
		border-top: 6px solid var(--go);
	}
	fieldset {
		border: 0;
		padding: 0;
		margin: 0 0 1rem;
	}
	.two {
		display: grid;
		gap: 1rem;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
	}
	.amt {
		font-size: 1.4rem;
	}
	.total {
		text-align: right;
		font-size: 1.1rem;
		margin: 0;
	}
	.field > span {
		font-size: 0.9rem;
		color: var(--ink-2);
	}
</style>
