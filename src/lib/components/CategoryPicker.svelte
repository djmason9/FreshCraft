<script lang="ts">
	import Icon from './Icon.svelte';

	type Cat = { _id: string; name: string; icon: string; color: string; children: { _id: string; name: string }[] };
	let {
		tree,
		value = $bindable(''),
		name = 'categoryId',
		groupLabel = 'Operating Expenses',
		placeholder = 'Add category'
	}: { tree: Cat[]; value?: string; name?: string; groupLabel?: string; placeholder?: string } = $props();

	let open = $state(false);
	let q = $state('');
	let active = $state(0);
	let input = $state<HTMLInputElement>();

	type Opt = { id: string; label: string; depth: 0 | 1; icon: string; color: string; parent: string };
	const options = $derived.by(() => {
		const out: Opt[] = [];
		for (const p of tree) {
			out.push({ id: p._id, label: p.name, depth: 0, icon: p.icon, color: p.color, parent: p.name });
			for (const c of p.children) out.push({ id: c._id, label: c.name, depth: 1, icon: p.icon, color: p.color, parent: p.name });
		}
		return out;
	});
	const filtered = $derived.by(() => {
		const n = q.trim().toLowerCase();
		if (!n) return options;
		return options.filter((o) => o.label.toLowerCase().includes(n) || o.parent.toLowerCase().includes(n));
	});
	const selected = $derived(options.find((o) => o.id === value));

	function choose(o: Opt) {
		value = o.id;
		open = false;
		q = '';
	}
	function onKey(e: KeyboardEvent) {
		if (e.key === 'ArrowDown') {
			open = true;
			active = Math.min(active + 1, filtered.length - 1);
			e.preventDefault();
		} else if (e.key === 'ArrowUp') {
			active = Math.max(active - 1, 0);
			e.preventDefault();
		} else if (e.key === 'Enter' && open && filtered[active]) {
			choose(filtered[active]);
			e.preventDefault();
		} else if (e.key === 'Escape') {
			open = false;
		}
	}
</script>

<div class="picker">
	<input type="hidden" {name} {value} />
	{#if !open && selected}
		<button type="button" class="chosen" onclick={() => { open = true; setTimeout(() => input?.focus()); }}>
			<span style="color:{selected.color}"><Icon name={selected.icon} size={18} /></span>
			<span>{selected.depth ? `${selected.parent} › ` : ''}<b>{selected.label}</b></span>
		</button>
	{:else}
		<input
			bind:this={input}
			bind:value={q}
			class="search"
			{placeholder}
			role="combobox"
			aria-expanded={open}
			aria-controls="cat-list"
			aria-autocomplete="list"
			onfocus={() => (open = true)}
			onkeydown={onKey}
			oninput={() => { open = true; active = 0; }}
			onblur={() => setTimeout(() => (open = false), 150)}
		/>
	{/if}
	{#if open}
		<ul class="list card" id="cat-list" role="listbox">
			<li class="group">{groupLabel}</li>
			{#each filtered as o, i (o.id)}
				<li
					role="option"
					aria-selected={o.id === value}
					class:sub={o.depth === 1}
					class:active={i === active}
					onmousedown={(e) => { e.preventDefault(); choose(o); }}
					onmouseenter={() => (active = i)}
				>
					{#if o.depth === 0}<span style="color:{o.color}"><Icon name={o.icon} size={20} /></span>{:else}<span class="elbow">┆⌞</span>{/if}
					<span>{o.label}</span>
				</li>
			{:else}
				<li class="empty muted">No matching category</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.picker {
		position: relative;
	}
	.chosen {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		background: none;
		border: 1px dashed transparent;
		padding: 0.4rem 0;
		font: inherit;
		color: var(--ink);
		cursor: pointer;
		text-align: left;
	}
	.chosen:hover {
		border-bottom-color: var(--line-strong);
	}
	.search {
		background: var(--brand-wash);
	}
	.list {
		position: absolute;
		z-index: 50;
		top: calc(100% + 4px);
		left: 0;
		width: min(420px, 90vw);
		max-height: 340px;
		overflow: auto;
		list-style: none;
		margin: 0;
		padding: 0;
		border: 2px solid var(--line-strong);
	}
	.list li {
		display: flex;
		align-items: center;
		gap: 0.85rem;
		padding: 0.75rem 1rem;
		border-bottom: 1px solid var(--line);
		cursor: pointer;
		color: var(--ink);
	}
	.list li.sub {
		padding-left: 1.6rem;
	}
	.list li.active {
		background: var(--brand-wash);
		color: var(--brand);
	}
	.list .group {
		background: var(--sunken);
		color: var(--ink-2);
		cursor: default;
		padding: 0.5rem 1rem;
		font-size: 0.9rem;
	}
	.elbow {
		color: var(--line-strong);
		font-size: 0.8rem;
		width: 20px;
	}
	.empty {
		cursor: default;
	}
</style>
