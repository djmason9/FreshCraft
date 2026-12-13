/**
 * Create a business + owner and import every CSV in data/import/.
 *
 *   npm run seed -- --business "My Shop" --email me@example.com --name "My Name" --password secret [--report-name "My Name"]
 *
 * Safe to re-run: rows already imported are skipped. If no income CSVs are present, pass
 * --sales-json path/to/monthly-sales.json ({"2026-01": 1234.56, ...}) to seed month-end sales entries.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { closeDb, collections } from '../src/lib/server/db';
import { createUser } from '../src/lib/server/auth';
import { createBusiness } from '../src/lib/server/repos/businesses';
import { detectKind, importExpenses, importIncome, parseExpensesCsv, parseIncomeCsv } from '../src/lib/server/import/freshbooks';
import { endOfMonth } from '../src/lib/dates';

// Credentials (MONGO_URL etc.) come from .env, written by `npm run dev:db`.
if (existsSync('.env') && !process.env.MONGO_URL) process.loadEnvFile('.env');
import { toCents } from '../src/lib/money';

const { values: a } = parseArgs({
	options: {
		business: { type: 'string' },
		email: { type: 'string' },
		name: { type: 'string', default: '' },
		password: { type: 'string' },
		'report-name': { type: 'string' },
		dir: { type: 'string', default: 'data/import' },
		'sales-json': { type: 'string' }
	}
});
if (!a.business || !a.email) {
	console.error('Usage: npm run seed -- --business "Name" --email you@example.com --password ... [--name "Your Name"]');
	process.exit(1);
}

const c = await collections();
let user = await c.users.findOne({ email: a.email.toLowerCase() });
if (!user) {
	if (!a.password || a.password.length < 12) throw new Error('--password (12+ chars) is required to create the owner account');
	user = await createUser(a.email, a.name || a.email.split('@')[0], a.password);
	console.log(`Created user ${user.email}`);
}
let business = await c.businesses.findOne({ name: a.business });
if (!business) {
	business = await createBusiness(user._id, { name: a.business, reportName: a['report-name'] || a.name || a.business });
	console.log(`Created business "${business.name}" (/b/${business.slug})`);
}

const files = existsSync(a.dir) ? readdirSync(a.dir).filter((f) => f.toLowerCase().endsWith('.csv')).sort() : [];
for (const f of files) {
	const text = readFileSync(join(a.dir, f), 'utf8');
	const kind = detectKind(text);
	if (kind === 'expenses') {
		const { rows, errors } = parseExpensesCsv(text);
		const r = await importExpenses(business._id, rows, 'seed');
		console.log(`${f}: ${r.inserted} expenses imported, ${r.skipped} already present${errors.length ? `, ${errors.length} errors` : ''}`);
		errors.slice(0, 5).forEach((e) => console.log(`   line ${e.line}: ${e.message}`));
	} else if (kind === 'income') {
		const { rows, errors } = parseIncomeCsv(text);
		const r = await importIncome(business._id, rows, 'seed');
		console.log(`${f}: ${r.inserted} income entries imported, ${r.skipped} already present${errors.length ? `, ${errors.length} errors` : ''}`);
	} else {
		console.log(`${f}: skipped (could not tell if it is expenses or income)`);
	}
}

if (a['sales-json']) {
	const monthly = JSON.parse(readFileSync(a['sales-json'], 'utf8')) as Record<string, number | string>;
	const rows = Object.entries(monthly).map(([ym, amt]) => {
		const [y, m] = ym.split('-').map(Number);
		return {
			date: endOfMonth(y, m),
			parent: 'Sales',
			sub: 'Other Income',
			payer: 'Sales',
			description: 'Monthly sales total (seeded)',
			amountCents: toCents(amt),
			currency: 'USD'
		};
	});
	const r = await importIncome(business._id, rows, 'seed');
	console.log(`${a['sales-json']}: ${r.inserted} monthly sales entries, ${r.skipped} already present`);
}

await closeDb();
