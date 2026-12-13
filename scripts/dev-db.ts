/**
 * Local development database: a single-node MongoDB replica set on 127.0.0.1:27017,
 * data in ./.dev-db, with authentication ON (keyfile + users), like production.
 *
 * Uses the mongod binary that mongodb-memory-server downloads, so no system install is needed.
 * On first start it creates three users with long random passwords and writes their
 * connection strings to .env (git-ignored):
 *   MONGO_URL         app user     – readWrite on the freshcraft database only
 *   MONGO_BACKUP_URL  backup user  – backup role + readWrite (for the backup status doc)
 *   MONGO_ADMIN_URL   admin user   – root; for you (Compass, restores), never the app
 * Production uses the mongo container in docker-compose.yml with the same users.
 */
import { MongoBinary } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const root = new URL('..', import.meta.url).pathname;
const dbPath = `${root}.dev-db`;
const keyFile = `${root}.dev-db-keyfile`;
const envFile = `${root}.env`;
const PORT = 27017;
const HOST = `127.0.0.1:${PORT}`;
const DB = 'freshcraft';

mkdirSync(dbPath, { recursive: true });
if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(756).toString('base64'));
chmodSync(keyFile, 0o400);

// ── credentials: reuse the ones in .env, or generate new ones ──────────────
const env = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
const pw = () => randomBytes(32).toString('base64url'); // 43 URL-safe chars, 256 bits
const fromUrl = (url: string | undefined) => {
	const m = url?.match(/^mongodb:\/\/([^:]+):([^@]+)@/);
	return m ? { user: decodeURIComponent(m[1]), pass: decodeURIComponent(m[2]) } : undefined;
};
const users = {
	app: fromUrl(env.MONGO_URL) ?? { user: 'freshcraft_app', pass: pw() },
	backup: fromUrl(env.MONGO_BACKUP_URL) ?? { user: 'freshcraft_backup', pass: pw() },
	admin: fromUrl(env.MONGO_ADMIN_URL) ?? { user: 'freshcraft_admin', pass: pw() }
};
const url = (u: { user: string; pass: string }, db = DB) =>
	`mongodb://${encodeURIComponent(u.user)}:${encodeURIComponent(u.pass)}@${HOST}/${db}?replicaSet=rs0&directConnection=true&authSource=admin`;

function saveEnv() {
	let text = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
	const set = (k: string, v: string) => {
		const re = new RegExp(`^${k}=.*$`, 'm');
		text = re.test(text) ? text.replace(re, `${k}=${v}`) : text.replace(/\n*$/, '\n') + `${k}=${v}\n`;
	};
	if (!/^# ── MongoDB/m.test(text))
		text = text.replace(/\n*$/, '\n') + '\n# ── MongoDB (dev: written by `npm run dev:db`; docker-compose builds its own) ──\n';
	set('MONGO_URL', url(users.app));
	set('MONGO_BACKUP_URL', url(users.backup));
	set('MONGO_ADMIN_URL', url(users.admin, 'admin'));
	writeFileSync(envFile, text, { mode: 0o600 });
	chmodSync(envFile, 0o600);
}

// ── start mongod ───────────────────────────────────────────────────────────
const bin = await MongoBinary.getPath();
const mongod = spawn(
	bin,
	['--dbpath', dbPath, '--port', String(PORT), '--bind_ip', '127.0.0.1', '--replSet', 'rs0', '--keyFile', keyFile, '--quiet', '--logpath', `${dbPath}/mongod.log`, '--logappend'],
	{ stdio: 'inherit' }
);
mongod.on('exit', (code) => {
	console.log(`mongod exited (${code})`);
	process.exit(code ?? 1);
});
const stop = () => mongod.kill('SIGINT');
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

// ── wait for it, then initiate the replica set and create users if needed ─
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function connect(uri: string) {
	for (let i = 0; i < 60; i++) {
		try {
			const c = new MongoClient(uri, { serverSelectionTimeoutMS: 1000 });
			await c.connect();
			return c;
		} catch {
			await sleep(500);
		}
	}
	throw new Error('mongod did not start; see .dev-db/mongod.log');
}

// Log in as admin if that account exists. Otherwise use MongoDB's localhost exception
// (allowed only while no users exist) to initiate the replica set and create the users.
async function tryLogin() {
	const c = new MongoClient(url(users.admin, 'admin'), { serverSelectionTimeoutMS: 1500 });
	try {
		await c.connect();
		await c.db('admin').command({ ping: 1 });
		return c;
	} catch {
		await c.close().catch(() => {});
		return null;
	}
}
await connect(`mongodb://${HOST}/?directConnection=true`).then((c) => c.close()); // wait for mongod
let admin = await tryLogin();
if (!admin) {
	const local = await connect(`mongodb://${HOST}/?directConnection=true`);
	const adminDb = local.db('admin');
	try {
		await adminDb.command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: HOST }] } });
	} catch (e) {
		if (!['AlreadyInitialized', 'Unauthorized'].includes((e as { codeName?: string }).codeName ?? '')) throw e;
	}
	for (let i = 0; !(await adminDb.command({ hello: 1 })).isWritablePrimary; i++) {
		if (i > 60) throw new Error('replica set never elected a primary');
		await sleep(500);
	}
	try {
		// The first user closes the localhost exception, so create admin first, then log in as it.
		await adminDb.command({ createUser: users.admin.user, pwd: users.admin.pass, roles: ['root'] });
	} catch (e) {
		mongod.kill('SIGINT');
		throw new Error(
			`MongoDB already has users, but the admin password in .env doesn't work (${(e as Error).message}). ` +
				'Restore .env from a backup, or move .dev-db aside to start fresh.'
		);
	}
	await local.close();
	admin = await connect(url(users.admin, 'admin'));
	await admin.db('admin').command({ createUser: users.app.user, pwd: users.app.pass, roles: [{ role: 'readWrite', db: DB }] });
	await admin.db('admin').command({
		createUser: users.backup.user,
		pwd: users.backup.pass,
		roles: ['backup', 'clusterMonitor', { role: 'readWrite', db: DB }]
	});
	saveEnv();
	console.log('Created MongoDB users and wrote their connection strings to .env');
}
await admin.close();

console.log(`MongoDB dev replica set ready on ${HOST} (auth on). Connection strings are in .env. Ctrl+C to stop.`);
