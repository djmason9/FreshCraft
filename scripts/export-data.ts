/**
 * Export everything in your local FreshCraft database (users, businesses, categories, expenses,
 * income, recurring, receipts, …) to one file, to move it to your server:
 *
 *   npm run export-data                  → freshcraft-export.tgz in the project folder
 *   scp freshcraft-export.tgz root@SERVER:/opt/freshcraft/
 *   ssh root@SERVER 'cd /opt/freshcraft && scripts/import-data.sh freshcraft-export.tgz'
 *
 * Left out on purpose: sign-in sessions, login throttling and backup status (server-specific),
 * Etsy/Shopify connections and 2FA (they're encrypted with this machine's ENCRYPTION_KEY, so
 * connect them again on the server).
 * The file contains your financial data and password hash: delete it once imported.
 */
import { BSON, MongoClient } from 'mongodb';
const { EJSON } = BSON;
import { existsSync, mkdtempSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

if (existsSync('.env') && !process.env.MONGO_URL) process.loadEnvFile('.env');
const url = process.env.MONGO_URL ?? 'mongodb://127.0.0.1:27017/freshcraft?replicaSet=rs0&directConnection=true';
const SKIP = new Set(['sessions', 'login_throttle', 'mfa_tickets', 'system_status', 'integrations', 'external_transactions']);
const out = process.argv[2] ?? 'freshcraft-export.tgz';

const client = new MongoClient(url);
await client.connect();
const db = client.db();
const dir = mkdtempSync(join(tmpdir(), 'freshcraft-export-'));
const summary: string[] = [];
try {
	for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
		if (SKIP.has(name) || name.startsWith('system.')) continue;
		const lines: string[] = [];
		for await (const doc of db.collection(name).find()) {
			if (name === 'users') delete doc.totp; // 2FA: turn it on again on the server
			if (name === 'expenses' || name === 'income') {
				if (doc.origin === 'etsy' || doc.origin === 'shopify') continue; // re-synced on the server
			}
			lines.push(EJSON.stringify(doc, { relaxed: false }));
		}
		writeFileSync(join(dir, `${name}.json`), lines.join('\n') + (lines.length ? '\n' : ''), { mode: 0o600 });
		summary.push(`${name.padEnd(18)} ${lines.length}`);
	}
	execFileSync('tar', ['-czf', out, '-C', dir, '.']);
	chmodSync(out, 0o600);
	console.log(summary.join('\n'));
	console.log(`\nWrote ${out} (readable only by you). Delete it after importing on the server.`);
} finally {
	rmSync(dir, { recursive: true, force: true });
	await client.close();
}
