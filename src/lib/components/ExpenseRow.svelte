<script lang="ts">
	import Icon from './Icon.svelte';
	import { money } from '#lib/money.ts';
	import { formatDateShort } from '#lib/dates.ts';

	let {
		href,
		title,
		category,
		date,
		source,
		recurring = false,
		description,
		amountCents,
		currency,
		synced = '',
		selectable = true,
		selected = false,
		ontoggle = () => {},
		id
	}: {
		href: string;
		title: string;
		category: { name: string; icon: string; color: string } | undefined;
		date: string;
		source: string;
		recurring?: boolean;
		description: string;
		amountCents: number;
		currency: string;
		synced?: string;
		selectable?: boolean;
		selected?: boolean;
		ontoggle?: (v: boolean) => void;
		id: string;
	} = $props();
</script>

<div class="row-item" class:sel={selected}>
	{#if selectable}
		<label class="check"><input type="checkbox" name="id" value={id} checked={selected} onchange={(e) => ontoggle(e.currentTarget.checked)} aria-label="Select {title}" /></label>
	{:else}
		<!-- Synced rows can't be selected; keep the space so columns line up with the rest. -->
		<span class="check" aria-hidden="true"><span class="check-space"></span></span>
	{/if}
	<a class="main" {href} style="--cat:{category?.color ?? 'var(--line-strong)'}">
		<span class="who">
			<span class="title">{title}</span>
			<span class="cat"><span style="color:{category?.color}"><Icon name={category?.icon ?? 'shapes'} size={16} /></span>{category?.name ?? 'Uncategorized'}</span>
		</span>
		<span class="when">
			<span class="num">{formatDateShort(date)}</span>
			{#if recurring}<span class="link">Recurring</span>{:else if synced}<span class="link">{synced}</span>{:else}<span class="muted">{source}</span>{/if}
		</span>
		<span class="desc muted">{description}</span>
		<span class="amt num">{money(amountCents, currency)} <small class="muted">{currency}</small></span>
	</a>
</div>

<style>
	.row-item {
		display: flex;
		align-items: stretch;
		border-bottom: 1px solid var(--line);
		background: var(--surface);
	}
	.row-item.sel {
		background: var(--brand-wash);
	}
	.check {
		display: flex;
		align-items: center;
		padding: 0 0.75rem 0 0.9rem;
	}
	/* Browsers add a few px of margin around checkboxes; zero it so the spacer on synced rows matches exactly. */
	.check input {
		margin: 0;
	}
	.check-space {
		display: inline-block;
		width: 20px;
	}
	.main {
		flex: 1;
		min-width: 0;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas: 'who amt' 'when when';
		gap: 0.15rem 0.75rem;
		padding: 0.85rem 0.9rem 0.85rem 0.85rem;
		border-left: 3px solid var(--cat);
		margin: 0.4rem 0;
		color: var(--ink);
		text-decoration: none !important;
	}
	.main:hover .title {
		color: var(--brand);
	}
	.who {
		grid-area: who;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.title {
		font-size: 1.05rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.cat {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		color: var(--ink-2);
		font-size: 0.92rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.when {
		grid-area: when;
		display: flex;
		gap: 0.6rem;
		font-size: 0.85rem;
	}
	.link {
		color: var(--brand);
	}
	.desc {
		display: none;
	}
	.amt {
		grid-area: amt;
		text-align: right;
		font-size: 1.05rem;
		white-space: nowrap;
	}
	@media (min-width: 760px) {
		.main {
			grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, 1.4fr) minmax(9.5rem, max-content); /* fixed-ish amount column so dates line up */
			grid-template-areas: 'who when desc amt';
			align-items: center;
		}
		.when {
			flex-direction: column;
			gap: 0;
			font-size: 1rem;
		}
		.desc {
			display: block;
			grid-area: desc;
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}
	}
</style>
