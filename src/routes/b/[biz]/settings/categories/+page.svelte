<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/Icon.svelte';
	let { data, form } = $props();
	let editing = $state<string | null>(null);
	const groups = $derived([
		{ type: 'expense', label: 'Expense categories', tree: data.expense },
		{ type: 'income', label: 'Income categories', tree: data.income }
	]);
</script>

<svelte:head><title>Categories · {data.business.name}</title></svelte:head>
<div class="page-head">
	<div>
		<a class="crumb" href="/b/{data.business.slug}/settings"><Icon name="chevron-left" size={16} /> Settings</a>
		<h1>Categories</h1>
	</div>
</div>
{#if form?.error}<p class="banner" style="margin-bottom:1rem"><Icon name="info" /> {form.error}</p>{/if}

{#snippet item(c: { _id: string; name: string }, sub: boolean, icon?: string, color?: string)}
	<li class:sub>
		{#if editing === c._id}
			<form method="POST" action="?/rename" use:enhance={() => async ({ update }) => { await update(); editing = null; }} class="row grow">
				<input type="hidden" name="id" value={c._id} />
				<input name="name" value={c.name} required />
				<button class="btn btn-go">Save</button>
				<button type="button" class="btn btn-ghost" onclick={() => (editing = null)}>Cancel</button>
			</form>
		{:else}
			{#if icon}<span style="color:{color}"><Icon name={icon} size={18} /></span>{:else}<span class="elbow">┆⌞</span>{/if}
			<span class="grow">{c.name}</span>
			<button class="btn btn-ghost sm" onclick={() => (editing = c._id)}>Rename</button>
			<form method="POST" action="?/delete" use:enhance>
				<input type="hidden" name="id" value={c._id} />
				<button class="btn btn-ghost sm" aria-label="Delete {c.name}" onclick={(e) => { if (!confirm(`Delete “${c.name}”${sub ? '' : ' and its subcategories'}?`)) e.preventDefault(); }}><Icon name="trash" size={16} /></button>
			</form>
		{/if}
	</li>
{/snippet}

<div class="cols">
	{#each groups as g (g.type)}
		<section class="card card-pad">
			<h2>{g.label}</h2>
			<ul>
				{#each g.tree as p (p._id)}
					{@render item(p, false, p.icon, p.color)}
					{#each p.children as c (c._id)}{@render item(c, true)}{/each}
				{/each}
			</ul>
			<form method="POST" action="?/add" use:enhance class="add">
				<input type="hidden" name="type" value={g.type} />
				<input name="name" placeholder="New category name" required />
				<select name="parentId">
					<option value="">As a top-level category</option>
					{#each g.tree as p (p._id)}<option value={p._id}>Under {p.name}</option>{/each}
				</select>
				<button class="btn btn-go">Add</button>
			</form>
		</section>
	{/each}
</div>

<style>
	.cols {
		display: grid;
		gap: 1rem;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 460px), 1fr));
		align-items: start;
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 1rem 0;
	}
	li {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.35rem 0;
		border-bottom: 1px solid var(--line);
	}
	li.sub {
		padding-left: 1.5rem;
		color: var(--ink-2);
	}
	.grow {
		flex: 1;
	}
	.sm {
		min-height: 32px;
		padding: 0 0.5rem;
		font-size: 0.85rem;
	}
	.elbow {
		color: var(--line-strong);
		font-size: 0.8rem;
	}
	.add {
		display: grid;
		gap: 0.5rem;
		grid-template-columns: 1fr;
	}
	@media (min-width: 600px) {
		.add {
			grid-template-columns: 1fr 1fr auto;
		}
	}
</style>
