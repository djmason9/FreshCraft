<script lang="ts">
	/** Profile photo, or the first letter of the name when there isn't one. */
	let { id, name, v = null, size = 32 }: { id: string; name: string; v?: number | null; size?: number } = $props();
	let broken = $state(false);
	$effect(() => {
		v; // a new photo gets a fresh chance to load
		broken = false;
	});
</script>

{#if v && !broken}
	<img class="avatar" src="/avatar/{id}?v={v}" alt="" width={size} height={size} style="width:{size}px;height:{size}px" onerror={() => (broken = true)} />
{:else}
	<span class="avatar letter" aria-hidden="true" style="width:{size}px;height:{size}px;font-size:{Math.round(size * 0.44)}px">{name.slice(0, 1).toUpperCase()}</span>
{/if}

<style>
	.avatar {
		border-radius: 50%;
		flex-shrink: 0;
		object-fit: cover;
		display: block;
	}
	.letter {
		background: var(--navy);
		color: var(--surface);
		display: grid;
		place-items: center;
		font-weight: 700;
	}
</style>
