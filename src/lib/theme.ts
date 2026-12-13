export type ThemePref = 'system' | 'light' | 'dark';

/** Switches the page right away; the inline script in app.html resolves "system". */
export function applyTheme(pref: ThemePref) {
	document.documentElement.setAttribute('data-theme-pref', pref);
}

/** What's actually on screen now ("system" resolved). */
export const currentTheme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
