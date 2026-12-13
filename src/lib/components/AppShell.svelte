<script lang="ts">
	import { page } from '$app/state';
	import Icon from './Icon.svelte';
	import Logo from './Logo.svelte';
	import Avatar from './Avatar.svelte';
	import PullToRefresh from './PullToRefresh.svelte';
	import { applyTheme, currentTheme } from '#lib/theme.ts';
	import type { Snippet } from 'svelte';

	function confirmLogout(e: SubmitEvent) {
		if (!confirm('Log out of FreshCraft?')) e.preventDefault();
	}

	let {
		biz,
		businessName,
		businesses,
		user,
		children
	}: {
		biz: string;
		businessName: string;
		businesses: { slug: string; name: string }[];
		user: { id: string; name: string; avatarV: number | null };
		children: Snippet;
	} = $props();

	/** One-click light/dark switch; saved to the account so every device follows it. */
	let dark = $state(false);
	$effect(() => {
		dark = currentTheme() === 'dark';
		const mo = new MutationObserver(() => (dark = currentTheme() === 'dark'));
		mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
		return () => mo.disconnect();
	});
	function toggleTheme() {
		const next = dark ? 'light' : 'dark';
		applyTheme(next);
		const body = new FormData();
		body.set('theme', next);
		fetch('/me/theme', { method: 'POST', body }).catch(() => {});
	}

	const base = $derived(`/b/${biz}`);
	const nav = $derived([
		{ href: base, label: 'Dashboard', icon: 'dashboard', exact: true },
		{ href: `${base}/income`, label: 'Income', icon: 'cash' },
		{ href: `${base}/expenses`, label: 'Expenses', icon: 'receipt' },
		{ href: `${base}/reports`, label: 'Reports', icon: 'chart' },
		{ href: `${base}/import`, label: 'Import', icon: 'upload' },
		{ href: `${base}/integrations`, label: 'Integrations', icon: 'store' },
		{ href: `${base}/settings`, label: 'Settings', icon: 'gear' }
	]);
	const mobileNav = $derived([nav[0], nav[2], nav[1], nav[3]]);
	const active = (n: { href: string; exact?: boolean }) =>
		n.exact ? page.url.pathname === n.href : page.url.pathname === n.href || page.url.pathname.startsWith(n.href + '/');
	let switcherOpen = $state(false);
	let moreOpen = $state(false);
</script>

<div class="shell">
	<aside class="sidebar no-print">
		<a class="brand" href={base}><Logo size={30} /></a>
		<div class="biz">
			<button class="biz-btn" onclick={() => (switcherOpen = !switcherOpen)} aria-expanded={switcherOpen}>
				<span class="biz-name">{businessName}</span>
				<Icon name="chevron-down" size={16} />
			</button>
			{#if switcherOpen}
				<div class="menu card">
					{#each businesses as b (b.slug)}
						<a href="/b/{b.slug}" class:cur={b.slug === biz} onclick={() => (switcherOpen = false)}>{b.name}</a>
					{/each}
					<a href="/businesses/new" class="add"><Icon name="plus" size={16} /> New business</a>
				</div>
			{/if}
		</div>
		<nav>
			{#each nav as n (n.href)}
				<a href={n.href} aria-current={active(n) ? 'page' : undefined}><Icon name={n.icon} />{n.label}</a>
			{/each}
		</nav>
		<div class="spacer"></div>
		<div class="user">
			<a class="me" href="{base}/settings/profile" title="Your profile">
				<Avatar id={user.id} name={user.name} v={user.avatarV} />
				<span class="uname">{user.name}</span>
			</a>
			<button class="btn btn-ghost icon-btn" onclick={toggleTheme} title={dark ? 'Switch to light theme' : 'Switch to dark theme'} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}>
				<Icon name={dark ? 'sun' : 'moon'} size={18} />
			</button>
			<form method="POST" action="/logout" onsubmit={confirmLogout}>
				<button class="btn btn-ghost icon-btn" title="Log out" aria-label="Log out"><Icon name="logout" size={18} /></button>
			</form>
		</div>
	</aside>

	<header class="topbar no-print">
		<a href={base}><Logo size={28} wordmark={false} /></a>
		<button class="biz-btn" onclick={() => (switcherOpen = !switcherOpen)}>
			<span class="biz-name">{businessName}</span><Icon name="chevron-down" size={16} />
		</button>
		<span class="spacer"></span>
		<button class="btn btn-ghost icon-btn" aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} onclick={toggleTheme}><Icon name={dark ? 'sun' : 'moon'} /></button>
		<button class="btn btn-ghost icon-btn" aria-label="More" onclick={() => (moreOpen = !moreOpen)}><Icon name="menu" /></button>
		{#if switcherOpen}
			<div class="menu card mobile-menu">
				{#each businesses as b (b.slug)}
					<a href="/b/{b.slug}" class:cur={b.slug === biz} onclick={() => (switcherOpen = false)}>{b.name}</a>
				{/each}
				<a href="/businesses/new" class="add"><Icon name="plus" size={16} /> New business</a>
			</div>
		{/if}
		{#if moreOpen}
			<div class="menu card mobile-menu right">
				<a href="{base}/settings/profile" onclick={() => (moreOpen = false)}><Avatar id={user.id} name={user.name} v={user.avatarV} size={22} /> Your profile</a>
				{#each nav.slice(4) as n (n.href)}
					<a href={n.href} onclick={() => (moreOpen = false)}><Icon name={n.icon} size={18} /> {n.label}</a>
				{/each}
				<form method="POST" action="/logout" onsubmit={confirmLogout}><button class="linklike"><Icon name="logout" size={18} /> Log out</button></form>
			</div>
		{/if}
	</header>

	<PullToRefresh />
	<main class="content">
		{@render children()}
	</main>

	<nav class="bottom no-print" aria-label="Primary">
		{#each mobileNav.slice(0, 2) as n (n.href)}
			<a href={n.href} aria-current={active(n) ? 'page' : undefined}><Icon name={n.icon} size={22} /><span>{n.label}</span></a>
		{/each}
		<a class="fab" href="{base}/expenses/new" aria-label="New expense"><Icon name="plus" size={26} stroke={2.4} /></a>
		{#each mobileNav.slice(2) as n (n.href)}
			<a href={n.href} aria-current={active(n) ? 'page' : undefined}><Icon name={n.icon} size={22} /><span>{n.label}</span></a>
		{/each}
	</nav>
</div>

<style>
	.shell {
		min-height: 100dvh;
	}
	.sidebar {
		position: fixed;
		inset: 0 auto 0 0;
		width: var(--sidebar);
		background: var(--surface);
		border-right: 1px solid var(--line);
		display: none;
		flex-direction: column;
		padding: 1.1rem 0.8rem;
		gap: 0.75rem;
		z-index: 20;
	}
	.brand {
		padding: 0.25rem 0.5rem 0.5rem;
		text-decoration: none;
	}
	.biz {
		position: relative;
	}
	.biz-btn {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		width: 100%;
		background: var(--sunken);
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		padding: 0.5rem 0.7rem;
		font: inherit;
		font-weight: 600;
		color: var(--ink);
		cursor: pointer;
		min-height: 40px;
	}
	.biz-name {
		flex: 1;
		text-align: left;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.menu {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		right: 0;
		z-index: 40;
		padding: 0.35rem;
		display: flex;
		flex-direction: column;
	}
	.menu a,
	.linklike {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		padding: 0.6rem 0.7rem;
		border-radius: var(--radius-sm);
		color: var(--ink);
		text-decoration: none;
		font: inherit;
		background: none;
		border: 0;
		width: 100%;
		cursor: pointer;
	}
	.menu a:hover,
	.linklike:hover {
		background: var(--sunken);
	}
	.menu a.cur {
		color: var(--brand);
		font-weight: 600;
	}
	.menu .add {
		border-top: 1px solid var(--line);
		border-radius: 0;
		color: var(--brand);
	}
	nav {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.sidebar nav a {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.6rem 0.75rem;
		border-radius: var(--radius-sm);
		color: var(--ink-2);
		font-weight: 500;
		text-decoration: none;
	}
	.sidebar nav a:hover {
		background: var(--sunken);
	}
	.sidebar nav a[aria-current='page'] {
		background: var(--brand-wash);
		color: var(--brand);
		font-weight: 600;
	}
	.user {
		display: flex;
		align-items: center;
		gap: 0.1rem;
		padding: 0.5rem;
		border-top: 1px solid var(--line);
	}
	.me {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 0.6rem;
		color: var(--ink);
		text-decoration: none;
		border-radius: var(--radius-sm);
		padding: 0.2rem;
		margin: -0.2rem;
	}
	.me:hover {
		background: var(--sunken);
	}
	.uname {
		flex: 1;
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.icon-btn {
		min-height: 36px;
		padding: 0 0.45rem;
	}
	.user .icon-btn {
		padding: 0 0.35rem;
	}

	.topbar {
		position: sticky;
		top: 0;
		z-index: 30;
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: calc(env(safe-area-inset-top) + 0.5rem) 0.75rem 0.5rem;
		background: color-mix(in srgb, var(--surface) 92%, transparent);
		backdrop-filter: blur(10px);
		border-bottom: 1px solid var(--line);
	}
	.topbar .biz-btn {
		width: auto;
		max-width: 60vw;
		background: none;
		border: 0;
	}
	.mobile-menu {
		top: calc(100% + 4px);
		left: 0.75rem;
		right: auto;
		min-width: 240px;
	}
	.mobile-menu.right {
		left: auto;
		right: 0.75rem;
	}

	.content {
		padding: 1rem 1rem calc(var(--bottom-nav) + env(safe-area-inset-bottom) + 1.5rem);
		max-width: 1280px;
		margin: 0 auto;
	}

	.bottom {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 30;
		height: calc(var(--bottom-nav) + env(safe-area-inset-bottom));
		padding-bottom: env(safe-area-inset-bottom);
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		align-items: center;
		background: var(--surface);
		border-top: 1px solid var(--line);
		flex-direction: row;
	}
	.bottom a {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		font-size: 0.7rem;
		color: var(--ink-3);
		text-decoration: none;
		padding: 0.3rem 0;
	}
	.bottom a[aria-current='page'] {
		color: var(--brand);
		font-weight: 600;
	}
	.bottom .fab {
		width: 54px;
		height: 54px;
		margin: -22px auto 0;
		border-radius: 50%;
		background: var(--go);
		color: #fff;
		justify-content: center;
		box-shadow: 0 4px 14px rgba(58, 138, 46, 0.4);
	}

	@media (min-width: 900px) {
		.sidebar {
			display: flex;
		}
		.topbar,
		.bottom {
			display: none;
		}
		.content {
			margin-left: var(--sidebar);
			padding: 2rem 2.5rem 3rem;
			max-width: none;
		}
	}
	@media print {
		.content {
			margin: 0;
			padding: 0;
		}
	}
</style>
