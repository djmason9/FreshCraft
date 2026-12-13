<script lang="ts">
	import { ICONS } from './icons';
	let { name, size = 20, stroke = 1.8, color = 'currentColor', label = '' }: { name: string; size?: number; stroke?: number; color?: string; label?: string } = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke={color}
	stroke-width={stroke}
	stroke-linecap="round"
	stroke-linejoin="round"
	role={label ? 'img' : undefined}
	aria-label={label || undefined}
	aria-hidden={label ? undefined : 'true'}
	style="flex-shrink:0"
>
	<path d={ICONS[name] ?? ICONS.shapes} />
</svg>
