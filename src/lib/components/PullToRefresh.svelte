<script lang="ts">
	/**
	 * Pull down at the top of the page to reload. Only in the installed app (home-screen
	 * PWA): iOS gives standalone apps no pull-to-refresh of their own, while Safari and
	 * other browsers already have one, so we stay out of their way there.
	 */
	import { invalidateAll } from '$app/navigation';
	import Icon from './Icon.svelte';

	const TRIGGER = 72; // px of (damped) pull needed to reload
	const MAX = 110;

	let pull = $state(0);
	let refreshing = $state(false);
	let enabled = $state(false);

	$effect(() => {
		const standalone =
			matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
		if (!standalone || !('ontouchstart' in window)) return;
		enabled = true;

		let startY = 0;
		let startX = 0;
		let tracking = false; // finger went down at the very top of the page
		let pulling = false; // the gesture turned into a downward pull

		/** Don't hijack drags that belong to something else. */
		function ignore(t: EventTarget | null) {
			const el = t instanceof Element ? t : null;
			if (!el) return true;
			if (el.closest('input, textarea, select, [contenteditable], [role=listbox], .menu, dialog, .no-ptr')) return true;
			// Inside a box that scrolls on its own (e.g. a long dropdown) and isn't at its top.
			for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
				const s = getComputedStyle(n);
				if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && n.scrollHeight > n.clientHeight && n.scrollTop > 0) return true;
			}
			return false;
		}

		function start(e: TouchEvent) {
			if (refreshing || e.touches.length !== 1 || window.scrollY > 0 || ignore(e.target)) return;
			tracking = true;
			pulling = false;
			startY = e.touches[0].clientY;
			startX = e.touches[0].clientX;
		}
		function move(e: TouchEvent) {
			if (!tracking) return;
			const dy = e.touches[0].clientY - startY;
			const dx = e.touches[0].clientX - startX;
			if (!pulling) {
				// Decide once: a mostly-downward drag from the top is a pull; anything else is left alone.
				if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
				if (dy <= 0 || Math.abs(dx) > dy || window.scrollY > 0) {
					tracking = false;
					return;
				}
				pulling = true;
			}
			e.preventDefault(); // stop the page bouncing while we show the pull
			pull = Math.min(MAX, dy * 0.5); // resistance: the indicator moves half as far as the finger
		}
		async function end() {
			if (!tracking) return;
			tracking = false;
			if (!pulling) return;
			pulling = false;
			if (pull >= TRIGGER) {
				refreshing = true;
				pull = TRIGGER;
				navigator.vibrate?.(10);
				try {
					await invalidateAll(); // re-runs every load for this page: fresh numbers, no white flash
				} catch {
					location.reload();
				} finally {
					refreshing = false;
					pull = 0;
				}
			} else {
				pull = 0;
			}
		}

		const opts = { passive: false } as const;
		document.addEventListener('touchstart', start, { passive: true });
		document.addEventListener('touchmove', move, opts);
		document.addEventListener('touchend', end);
		document.addEventListener('touchcancel', end);
		return () => {
			document.removeEventListener('touchstart', start);
			document.removeEventListener('touchmove', move);
			document.removeEventListener('touchend', end);
			document.removeEventListener('touchcancel', end);
		};
	});

	const ready = $derived(pull >= TRIGGER);
</script>

{#if enabled}
	<div
		class="ptr"
		class:show={pull > 0 || refreshing}
		class:settle={!refreshing && pull === 0}
		style="--y:{pull}px; --turn:{Math.round((pull / TRIGGER) * 270)}deg"
		role="status"
		aria-live="polite"
	>
		<span class="dot" class:ready class:spin={refreshing}><Icon name="refresh" size={20} stroke={2.2} /></span>
		<span class="sr-only">{refreshing ? 'Refreshing…' : ready ? 'Release to refresh' : ''}</span>
	</div>
{/if}

<style>
	.ptr {
		position: fixed;
		left: 50%;
		top: calc(env(safe-area-inset-top) + 4px);
		z-index: 60;
		transform: translate(-50%, calc(var(--y) - 48px));
		opacity: 0;
		pointer-events: none;
	}
	.ptr.show {
		opacity: 1;
	}
	.ptr.settle {
		transition:
			transform 0.2s ease,
			opacity 0.2s ease;
	}
	.dot {
		width: 40px;
		height: 40px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--surface);
		color: var(--ink-3);
		border: 1px solid var(--line);
		box-shadow: 0 4px 14px rgba(13, 33, 73, 0.18);
		transform: rotate(var(--turn));
	}
	.dot.ready {
		color: var(--brand);
	}
	.dot.spin {
		color: var(--brand);
		animation: spin 0.8s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.dot.spin {
			animation: none;
		}
	}
</style>
