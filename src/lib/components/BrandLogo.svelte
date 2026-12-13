<!--
	Etsy / Shopify marks, used only to show which service you're connecting (nominative use).
	Paths from Simple Icons (CC0). The trademarks belong to Etsy, Inc. and Shopify Inc.
-->
<script lang="ts">
	import { siEtsy, siShopify } from 'simple-icons';
	let { provider, size = 40 }: { provider: 'etsy' | 'shopify'; size?: number } = $props();
	const icon = $derived(provider === 'etsy' ? siEtsy : siShopify);
</script>

<span class="brand {provider}" style:width="{size}px" style:height="{size}px" role="img" aria-label={icon.title}>
	<svg viewBox="0 0 24 24" width={size * 0.58} height={size * 0.58} aria-hidden="true"><path d={icon.path} /></svg>
</span>

<style>
	.brand {
		display: grid;
		place-items: center;
		border-radius: 10px;
		flex-shrink: 0;
	}
	/* Like each service's own app icon. */
	.etsy {
		background: #f16521;
		fill: #fff;
	}
	.shopify {
		background: #fff;
		fill: #7ab55c;
		box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.08);
	}
</style>
