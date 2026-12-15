<script lang="ts">
	import { enhance } from '$app/forms';
	import CategoryPicker from './CategoryPicker.svelte';
	import Icon from './Icon.svelte';
	import MerchantInput from './MerchantInput.svelte';
	import type { MerchantOption } from '#lib/merchants.ts';
	import { money, toCents } from '#lib/money.ts';
	import { todayISO } from '#lib/dates.ts';
	import { backfillText, type Frequency } from '#lib/recurrence.ts';

	type Tree = { _id: string; name: string; icon: string; color: string; children: { _id: string; name: string }[] }[];
	type Values = {
		date: string;
		merchant: string;
		categoryId: string;
		description: string;
		client: string;
		amount: string;
		taxes: { name: string; amount: string }[];
		currency: string;
	};
	let {
		tree,
		merchants,
		values,
		receiptUrl = null,
		receiptIsPdf = false,
		recurringLabel = null,
		recurringHref = '',
		error = '',
		cancelHref,
		readOnly = false,
		showRecurring = true
	}: {
		tree: Tree;
		merchants: MerchantOption[];
		values: Values;
		receiptUrl?: string | null;
		receiptIsPdf?: boolean;
		recurringLabel?: string | null;
		recurringHref?: string;
		error?: string;
		cancelHref: string;
		readOnly?: boolean;
		showRecurring?: boolean;
	} = $props();

	// Form state is seeded once from the initial values; later prop changes don't reset typing.
	const init = (() => values)();
	let categoryId = $state(init.categoryId);
	let merchant = $state(init.merchant);
	let amount = $state(init.amount);
	let taxes = $state(init.taxes.map((t) => ({ ...t })));
	let client = $state(init.client);
	let currency = $state(init.currency);
	let recurring = $state(false);
	let frequency = $state<Frequency>('monthly');
	let date = $state(init.date);
	let startDate = $state('');
	let endDate = $state('');
	let panel = $state<'' | 'client' | 'recurring' | 'currency'>('');
	let preview = $state<string | null>(null);
	let previewPdf = $state((() => receiptIsPdf)());
	let removeReceipt = $state(false);
	let dragging = $state(false);
	let fileInput: HTMLInputElement;
	let saving = $state(false);

	const total = $derived.by(() => {
		try {
			return toCents(amount || '0');
		} catch {
			return 0;
		}
	});

	/** "Parent › Child" for the suggestion list. */
	const categoryNames = $derived.by(() => {
		const m = new Map<string, string>();
		for (const p of tree) {
			m.set(p._id, p.name);
			for (const c of p.children) m.set(c._id, `${p.name} › ${c.name}`);
		}
		return m;
	});
	// A merchant's usual category fills in the picker, unless you've chosen one yourself.
	let autoCategory = $state<string | null>(null);
	function useMerchantCategory(id: string | null) {
		if (!id || !categoryNames.has(id)) return;
		if (!categoryId || categoryId === autoCategory) {
			categoryId = id;
			autoCategory = id;
		}
	}
	function onMerchant() {
		const m = merchants.find((x) => x.name.toLowerCase() === merchant.trim().toLowerCase());
		if (m) useMerchantCategory(m.categoryId);
	}
	function setFile(f: File | undefined) {
		if (!f) return;
		previewPdf = f.type === 'application/pdf';
		preview = previewPdf ? null : URL.createObjectURL(f);
		removeReceipt = false;
	}
	function onDrop(e: DragEvent) {
		e.preventDefault();
		dragging = false;
		const f = e.dataTransfer?.files?.[0];
		if (f && fileInput) {
			const dt = new DataTransfer();
			dt.items.add(f);
			fileInput.files = dt.files;
			setFile(f);
		}
	}
	const shownReceipt = $derived(removeReceipt ? null : (preview ?? receiptUrl));
</script>

<form
	method="POST"
	action="?/save"
	enctype="multipart/form-data"
	class="layout"
	use:enhance={() => {
		saving = true;
		return async ({ update }) => {
			saving = false;
			await update({ reset: false });
		};
	}}
>
	<div class="receipt card">
		<fieldset disabled={readOnly}>
			<div class="top">
				<div class="fields">
					<CategoryPicker {tree} bind:value={categoryId} />
					<input class="date" type="date" name="date" bind:value={date} required aria-label="Date" />
					<div class="merchant-wrap" onfocusout={onMerchant}>
						<MerchantInput
							class="merchant"
							bind:value={merchant}
							options={merchants}
							categoryLabel={(id) => (id ? (categoryNames.get(id) ?? '') : '')}
							onpick={(o) => useMerchantCategory(o.categoryId)}
							required
						/>
					</div>
				</div>

				<div
					class="drop"
					class:dragging
					class:has={!!shownReceipt || previewPdf}
					role="button"
					tabindex="0"
					aria-label="Attach receipt"
					ondragover={(e) => { e.preventDefault(); dragging = true; }}
					ondragleave={() => (dragging = false)}
					ondrop={onDrop}
					onclick={() => fileInput.click()}
					onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && fileInput.click()}
				>
					<span class="clip" aria-hidden="true"><Icon name="clip" size={34} stroke={1.4} /></span>
					{#if shownReceipt && !previewPdf}
						<img src={shownReceipt} alt="Receipt" />
					{:else if previewPdf && !removeReceipt && (preview !== null || receiptUrl)}
						<span class="pdf"><Icon name="receipt" size={32} /> PDF receipt</span>
					{:else}
						<span class="hint">
							<span class="desk">Drag receipt image here or <span class="link">select a file</span></span>
							<span class="mob"><Icon name="camera" size={26} /><br />Snap or attach a receipt</span>
						</span>
					{/if}
				</div>
				<input bind:this={fileInput} type="file" name="receipt" accept="image/*,application/pdf" hidden onchange={(e) => setFile(e.currentTarget.files?.[0])} />
				<input type="hidden" name="removeReceipt" value={removeReceipt ? '1' : ''} />
			</div>
			{#if shownReceipt || (receiptUrl && !removeReceipt)}
				<div class="receipt-actions">
					{#if receiptUrl && !preview}<a href={receiptUrl} target="_blank" rel="noopener">Open receipt</a>{/if}
					<button type="button" class="linkbtn" onclick={() => { removeReceipt = true; preview = null; previewPdf = false; if (fileInput) fileInput.value = ''; }}>Remove receipt</button>
				</div>
			{/if}

			<textarea name="description" rows="3" placeholder="Add description (optional)" class="desc">{values.description}</textarea>

			<div class="taxes">
				{#each taxes as t, i (i)}
					<div class="tax">
						<input name="tax{i + 1}Name" placeholder="Tax name" bind:value={t.name} aria-label="Tax name" />
						<input name="tax{i + 1}Amount" placeholder="0.00" inputmode="decimal" bind:value={t.amount} aria-label="Tax amount" />
						<button type="button" class="btn btn-ghost" aria-label="Remove tax" onclick={() => taxes.splice(i, 1)}><Icon name="x" size={16} /></button>
					</div>
				{/each}
				{#if taxes.length < 2 && !readOnly}
					<button type="button" class="linkbtn" onclick={() => taxes.push({ name: '', amount: '' })}>Add Taxes</button>
				{/if}
			</div>

			<div class="total">
				<label for="amount">Grand Total ({currency}):</label>
				<input id="amount" name="amount" inputmode="decimal" placeholder="0.00" bind:value={amount} required autocomplete="off" />
			</div>
			<p class="total-echo muted num" aria-live="polite">{money(total, currency)}</p>
		</fieldset>
		<div class="zigzag" aria-hidden="true"></div>
	</div>

	<aside class="settings">
		<h2>Expense Settings</h2>
		<div class="setting">
			<button type="button" onclick={() => (panel = panel === 'client' ? '' : 'client')} aria-expanded={panel === 'client'}>
				<Icon name="people" size={22} />
				<span><b>Assign to Client/Project</b><small>{client || 'Mark expense as billable or non-billable'}</small></span>
				<Icon name={panel === 'client' ? 'chevron-down' : 'chevron-right'} />
			</button>
			<div class="panel" class:open={panel === 'client'}><input name="client" bind:value={client} placeholder="Client or project" disabled={readOnly} /></div>
		</div>
		{#if showRecurring}
			<div class="setting">
				<button type="button" onclick={() => (panel = panel === 'recurring' ? '' : 'recurring')} aria-expanded={panel === 'recurring'}>
					<Icon name="repeat" size={22} />
					<span><b>Make Recurring</b><small>{recurringLabel ?? (recurring ? `Repeats ${frequency}` : 'Repeat this expense automatically')}</small></span>
					<Icon name={panel === 'recurring' ? 'chevron-down' : 'chevron-right'} />
				</button>
				<div class="panel stack" class:open={panel === 'recurring'}>
					{#if recurringLabel}
						<p class="small muted" style="margin:0">This expense belongs to a recurring schedule. {#if recurringHref}<a href={recurringHref}>Change its start date, amount or frequency</a>.{:else}Manage it under Recurring Expenses.{/if}</p>
					{:else}
						<label class="row"><input type="checkbox" name="recurring" value="1" bind:checked={recurring} /> Repeat this expense</label>
						<label class="field"
							>How often
							<select name="frequency" bind:value={frequency}>
								<option value="weekly">Every week</option>
								<option value="biweekly">Every 2 weeks</option>
								<option value="monthly">Every month</option>
								<option value="quarterly">Every 3 months</option>
								<option value="yearly">Every year</option>
							</select>
						</label>
						<label class="field">Start date (optional)<input type="date" name="startDate" bind:value={startDate} max={date} /></label>
						<label class="field">Stop after (optional)<input type="date" name="endDate" bind:value={endDate} /></label>
						{#if recurring && date}
							<p class="small muted" style="margin:0" aria-live="polite">{backfillText(frequency, date, startDate || date, todayISO(), endDate)}</p>
						{/if}
					{/if}
				</div>
			</div>
		{/if}
		<div class="setting">
			<button type="button" onclick={() => (panel = panel === 'currency' ? '' : 'currency')} aria-expanded={panel === 'currency'}>
				<Icon name="cash" size={22} />
				<span><b>Currency</b><small>{currency}</small></span>
				<Icon name={panel === 'currency' ? 'chevron-down' : 'chevron-right'} />
			</button>
			<div class="panel" class:open={panel === 'currency'}>
				<input name="currency" bind:value={currency} maxlength="3" disabled={readOnly} oninput={() => (currency = currency.toUpperCase())} />
			</div>
		</div>
		{#if error}<p class="error" role="alert">{error}</p>{/if}
	</aside>

	<div class="bar">
		<a class="btn btn-ghost" href={cancelHref}>Cancel</a>
		{#if !readOnly}<button class="btn btn-go" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>{/if}
	</div>
</form>

<style>
	.layout {
		display: grid;
		gap: 1.5rem;
		grid-template-columns: minmax(0, 1fr);
		padding-bottom: 4.5rem;
	}
	fieldset {
		border: 0;
		margin: 0;
		padding: 0;
		min-width: 0;
	}
	.receipt {
		position: relative;
		border-top: 6px solid #e8697c;
		border-radius: 4px 4px 0 0;
		padding: 1.5rem 1.25rem 2.5rem;
		border-bottom: 0;
		box-shadow: var(--shadow);
	}
	.zigzag {
		position: absolute;
		left: -1px;
		right: -1px;
		bottom: -12px;
		height: 14px;
		background:
			linear-gradient(-45deg, transparent 9px, var(--surface) 0) 0 0 / 18px 14px repeat-x,
			linear-gradient(45deg, transparent 9px, var(--surface) 0) 0 0 / 18px 14px repeat-x;
		filter: drop-shadow(0 1px 0 var(--line));
	}
	.top {
		display: flex;
		flex-direction: column-reverse;
		gap: 1rem;
	}
	.fields {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}
	.fields input,
	.merchant-wrap :global(input),
	.desc,
	.total input {
		border-color: transparent;
		background: transparent;
		padding-left: 0;
	}
	.fields input:hover,
	.merchant-wrap :global(input:hover),
	.desc:hover,
	.total input:hover {
		border-bottom-color: var(--line-strong);
	}
	.date {
		max-width: 200px;
	}
	.merchant-wrap :global(.merchant) {
		font-size: clamp(1.6rem, 5vw, 2.3rem);
		font-weight: 400;
		color: var(--ink);
	}
	.merchant-wrap :global(.merchant::placeholder) {
		color: var(--ink-2);
	}
	.drop {
		position: relative;
		width: 100%;
		min-height: 120px;
		border: 2px dashed var(--line-strong);
		border-radius: 6px;
		background: var(--surface);
		display: grid;
		place-items: center;
		text-align: center;
		color: var(--ink-3);
		cursor: pointer;
		padding: 1rem;
		box-shadow: 4px 4px 0 var(--sunken);
	}
	.drop.dragging {
		border-color: var(--brand);
		background: var(--brand-wash);
	}
	.drop.has {
		padding: 0.4rem;
	}
	.drop img {
		max-width: 100%;
		max-height: 260px;
		border-radius: 4px;
	}
	.clip {
		position: absolute;
		top: -22px;
		left: 55%;
		color: var(--ink-3);
	}
	.link,
	.linkbtn {
		color: var(--brand);
	}
	.linkbtn {
		background: none;
		border: 0;
		font: inherit;
		cursor: pointer;
		padding: 0;
	}
	.desk {
		display: none;
	}
	.pdf {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		color: var(--ink);
	}
	.receipt-actions {
		display: flex;
		gap: 1rem;
		justify-content: flex-end;
		font-size: 0.9rem;
		margin-top: 0.5rem;
	}
	.desc {
		margin-top: 1.25rem;
		resize: vertical;
	}
	.taxes {
		margin: 1.5rem 0 0.5rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		align-items: flex-start;
	}
	.tax {
		display: grid;
		grid-template-columns: 1fr 120px auto;
		gap: 0.5rem;
		width: 100%;
	}
	.total {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		border-top: 1px solid var(--line-strong);
		padding-top: 1rem;
	}
	.total label {
		white-space: nowrap;
	}
	.total input {
		text-align: right;
		font-size: clamp(1.8rem, 5vw, 2.6rem);
		max-width: 260px;
		font-variant-numeric: tabular-nums;
	}
	.total-echo {
		text-align: right;
		margin: 0;
		font-size: 0.85rem;
	}
	.settings h2 {
		font-size: 1.35rem;
		padding-bottom: 0.9rem;
		border-bottom: 1px solid var(--line);
	}
	.setting {
		border-bottom: 1px solid var(--line);
	}
	.setting > button {
		display: flex;
		align-items: flex-start;
		gap: 0.9rem;
		width: 100%;
		background: none;
		border: 0;
		padding: 1.1rem 0.25rem;
		font: inherit;
		color: var(--ink);
		cursor: pointer;
		text-align: left;
	}
	.setting > button span {
		flex: 1;
		display: flex;
		flex-direction: column;
	}
	.setting b {
		font-weight: 500;
		font-size: 1.05rem;
	}
	.setting small {
		color: var(--ink-2);
		font-size: 0.92rem;
	}
	.panel {
		padding: 0 0.25rem 1rem 2.6rem;
	}
	.panel:not(.open) {
		display: none;
	}
	.bar {
		position: fixed;
		left: 0;
		right: 0;
		bottom: calc(var(--bottom-nav) + env(safe-area-inset-bottom));
		display: flex;
		justify-content: flex-end;
		gap: 0.75rem;
		padding: 0.6rem 1rem;
		background: color-mix(in srgb, var(--surface) 94%, transparent);
		border-top: 1px solid var(--line);
		z-index: 25;
	}
	.bar .btn {
		min-width: 110px;
		font-size: 1.05rem;
	}
	@media (min-width: 760px) {
		.top {
			flex-direction: row;
			align-items: flex-start;
		}
		.drop {
			width: 330px;
			min-height: 190px;
			transform: rotate(2deg);
			flex-shrink: 0;
		}
		.desk {
			display: inline;
			font-size: 1.1rem;
		}
		.mob {
			display: none;
		}
		.receipt {
			padding: 2rem 2.5rem 3rem;
		}
	}
	@media (min-width: 900px) {
		.bar {
			left: var(--sidebar);
			bottom: 0;
		}
	}
	@media (min-width: 1200px) {
		.layout {
			grid-template-columns: minmax(0, 1fr) 360px;
			align-items: start;
		}
	}
</style>
