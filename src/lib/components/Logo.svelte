<script lang="ts">
	let { size = 32, wordmark = true }: { size?: number; wordmark?: boolean } = $props();
	// Unique per instance: a gradient referenced from a hidden copy (display:none) would not paint.
	const uid = $props.id();
	const gid = `fc-logo-${uid}`;
</script>

<span class="logo">
	<svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
		<defs>
			<linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
				<stop offset="0" stop-color="#2F8BF0" />
				<stop offset="1" stop-color="#0B6FDE" />
			</linearGradient>
		</defs>
		<rect width="64" height="64" rx="15" fill="url(#{gid})" />
		<path d="M42.5 15.6 A19.5 19.5 0 1 0 42.5 48.4" fill="none" stroke="#fff" stroke-width="6.5" stroke-linecap="round" />
		<path d="M27.5 42 V24.5 H39.5" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" />
		<path d="M27.5 33 H37" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round" />
	</svg>
	{#if wordmark}<span class="word" style="font-size:{size * 0.62}px"><b>Fresh</b>Craft</span>{/if}
</span>

<style>
	.logo {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
	}
	.word {
		color: var(--brand);
		letter-spacing: -0.02em;
		font-weight: 500;
	}
	.word b {
		font-weight: 700;
		color: var(--navy);
	}
</style>
