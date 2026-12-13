// @ts-nocheck
// Usage: node scripts/screenshots.mjs <email> <password> <outdir> <path...>
// Logs in and saves desktop + mobile screenshots of each path.
import { chromium } from 'playwright';
const [email, password, out, ...paths] = process.argv.slice(2);
const base = process.env.BASE_URL ?? 'http://localhost:5173';
const browser = await chromium.launch();
for (const [name, vp, mobile] of [['desktop', { width: 1440, height: 1000 }, false], ['mobile', { width: 390, height: 844 }, true]]) {
	const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
	const page = await ctx.newPage();
	const errors = [];
	page.on('pageerror', (e) => errors.push(e.message));
	page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
	await page.goto(base + '/login', { waitUntil: 'networkidle' });
	await page.waitForTimeout(500);
	await page.fill('input[name=email]', email);
	await page.fill('input[name=password]', password);
	await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button')]);
	for (const p of paths) {
		await page.goto(base + p, { waitUntil: 'networkidle' });
		await page.waitForTimeout(700);
		const file = `${out}/${name}${p.replace(/[\/?=&]+/g, '_')}.png`;
		await page.screenshot({ path: file, fullPage: true });
		console.log(file);
	}
	if (errors.length) console.log(`[${name}] browser errors:\n  ` + [...new Set(errors)].join('\n  '));
	await ctx.close();
}
await browser.close();
