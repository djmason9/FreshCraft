<script lang="ts">
	import { rankMerchants, type MerchantOption } from '#lib/merchants.ts';
	let {
		value = $bindable(''),
		options,
		categoryLabel = () => '',
		onpick = () => {},
		name = 'merchant',
		placeholder = 'Add merchant',
		class: cls = '',
		required = false
	}: {
		value?: string;
		options: MerchantOption[];
		categoryLabel?: (id: string | null) => string;
		onpick?: (o: MerchantOption) => void;
		name?: string;
		placeholder?: string;
		class?: string;
		required?: boolean;
	} = $props();

	const uid = $props.id();
	let open = $state(false);
	let active = $state(-1);
	let root: HTMLDivElement;
	/** A finger or mouse button is down on the list. Phones can blur the input before the tap's click arrives. */
	let pressing = false;
	const matches = $derived(rankMerchants(options, value));
	const exact = $derived(options.some((o) => o.name.toLowerCase() === value.trim().toLowerCase()));
	// Hide the list once what's typed is exactly the only suggestion.
	const show = $derived(open && matches.length > 0 && !(matches.length === 1 && exact));

	function close() {
		open = false;
		active = -1;
	}
	function pick(o: MerchantOption) {
		value = o.name;
		pressing = false;
		close();
		onpick(o);
	}
	function onkeydown(e: KeyboardEvent) {
		pressing = false;
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			if (!open) open = true;
			const n = matches.length;
			if (!n) return;
			active = e.key === 'ArrowDown' ? (active + 1) % n : (active - 1 + n) % n;
		} else if (e.key === 'Enter' && show && active >= 0) {
			e.preventDefault(); // pick the suggestion instead of submitting the form
			pick(matches[active]);
		} else if (e.key === 'Escape' && show) {
			e.preventDefault();
			close();
		}
	}
	function parts(text: string) {
		const q = value.trim();
		const at = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
		return at < 0 ? [text, '', ''] : [text.slice(0, at), text.slice(at, at + q.length), text.slice(at + q.length)];
	}
	const when = (d: string | null) => (d ? `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}` : '');
</script>

<svelte:window
	onpointerdown={(e) => {
		pressing = false;
		// After a press on the list the input may no longer have focus, so blur can't be relied on to close it.
		if (open && !root.contains(e.target as Node)) close();
	}}
/>

<div class="combo" bind:this={root}>
	<input
		class={cls}
		{name}
		{placeholder}
		{required}
		bind:value
		role="combobox"
		aria-label="Merchant"
		aria-autocomplete="list"
		aria-expanded={show}
		aria-controls="{uid}-list"
		aria-activedescendant={show && active >= 0 ? `${uid}-opt-${active}` : undefined}
		autocomplete="off"
		autocapitalize="words"
		spellcheck="false"
		oninput={() => {
			open = true;
			active = -1;
		}}
		onfocus={() => (open = true)}
		onblur={() => {
			if (!pressing) close();
		}}
		{onkeydown}
	/>
	{#if show}
		<!-- mousedown (not pointerdown) is the event whose default moves focus, for taps as well as clicks. -->
		<ul
			class="list card"
			id="{uid}-list"
			role="listbox"
			tabindex="-1"
			aria-label="Merchant suggestions"
			onpointerdowncapture={(e) => {
				e.stopPropagation(); // keep the window handler from clearing `pressing`
				pressing = true;
			}}
			onmousedown={(e) => e.preventDefault()}
		>
			{#if !value.trim()}<li class="head" role="presentation">Recent</li>{/if}
			{#each matches as o, i (o.name)}
				{@const [a, b, c] = parts(o.name)}
				<!-- Keyboard is handled on the input (combobox pattern: arrows + Enter), so options only need pointer events. -->
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<li
					id="{uid}-opt-{i}"
					role="option"
					aria-selected={i === active}
					class:active={i === active}
					onclick={() => pick(o)}
					onpointermove={(e) => {
						if (e.pointerType === 'mouse') active = i;
					}}
				>
					<span class="nm">{a}<mark>{b}</mark>{c}</span>
					<span class="meta">
						{#if categoryLabel(o.categoryId)}<span>{categoryLabel(o.categoryId)}</span>{/if}
						{#if o.count}<span>{o.count}× · last {when(o.last)}</span>{/if}
					</span>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.combo {
		position: relative;
		width: 100%;
	}
	.combo input {
		width: 100%;
	}
	.list {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		right: 0;
		z-index: 50;
		margin: 0;
		padding: 0.3rem;
		list-style: none;
		max-height: min(360px, 55vh);
		overflow-y: auto;
		box-shadow: 0 8px 24px rgba(13, 33, 73, 0.16);
		font-size: 1rem;
		font-weight: 400;
	}
	.head {
		padding: 0.35rem 0.65rem 0.2rem;
		font-size: 0.72rem;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--ink-3);
	}
	li[role='option'] {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 0.75rem;
		padding: 0.55rem 0.65rem;
		border-radius: var(--radius-sm);
		cursor: pointer;
		color: var(--ink);
	}
	li.active {
		background: var(--brand-wash);
	}
	.nm {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	mark {
		background: none;
		color: inherit;
		font-weight: 700;
	}
	.meta {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		font-size: 0.78rem;
		color: var(--ink-3);
		white-space: nowrap;
		text-align: right;
	}
	@media (max-width: 560px) {
		li[role='option'] {
			flex-direction: column;
			align-items: flex-start;
			gap: 0.1rem;
		}
		.meta {
			flex-direction: row;
			gap: 0.5rem;
			align-items: flex-start;
		}
	}
</style>
