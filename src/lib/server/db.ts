import { MongoClient, ObjectId, type Binary, type Collection, type Db } from 'mongodb';
import { config } from './config';

export { ObjectId };

export type AccountType = 'income' | 'cogs' | 'expense';
export type Origin = 'manual' | 'import' | 'recurring' | 'seed' | 'etsy' | 'shopify';

export interface User {
	_id: ObjectId;
	email: string;
	name: string;
	passwordHash: string;
	createdAt: Date;
	/** Two-factor (TOTP). `secret` is AES-GCM encrypted; recovery codes are sha256-hashed, one-time. */
	totp?: { secret: string; enabled: boolean; lastStep?: number; recoveryCodes: string[]; enabledAt?: Date };
	passwordChangedAt?: Date;
	/** Colour theme: follow the device, or always light/dark. */
	theme?: Theme;
	/** Version stamp of the profile photo (ms); absent = no photo. The image lives in `avatars`. */
	avatarV?: number;
}

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

/** A user's profile photo, already cropped/resized (≤ 512 KB). `_id` is the user's id. */
export interface Avatar {
	_id: ObjectId;
	data: Binary;
	type: 'image/jpeg' | 'image/png' | 'image/webp';
	updatedAt: Date;
}

export interface Session {
	_id: string; // sha256(token)
	userId: ObjectId;
	createdAt?: Date;
	lastSeenAt?: Date;
	ip?: string;
	userAgent?: string;
	expiresAt: Date;
}

export interface Business {
	_id: ObjectId;
	name: string;
	slug: string;
	currency: string;
	/** Name shown on reports (e.g. "Jane Smith"); defaults to the owner's name. */
	reportName: string;
	createdAt: Date;
}

export interface Membership {
	_id: ObjectId;
	businessId: ObjectId;
	userId: ObjectId;
	role: 'owner' | 'member';
}

export interface Category {
	_id: ObjectId;
	businessId: ObjectId;
	accountType: AccountType;
	/** e.g. "Operating Expense", "Income" */
	subType: string;
	name: string;
	parentId: ObjectId | null;
	icon: string;
	color: string;
	sort: number;
}

export interface Merchant {
	_id: ObjectId;
	businessId: ObjectId;
	name: string;
	key: string;
	defaultCategoryId: ObjectId | null;
}

export interface Tax {
	name: string;
	amountCents: number;
}

export interface Expense {
	_id: ObjectId;
	businessId: ObjectId;
	date: string; // YYYY-MM-DD
	merchant: string;
	categoryId: ObjectId;
	description: string;
	source: string;
	client: string;
	taxes: Tax[];
	/** Grand total including taxes. */
	amountCents: number;
	currency: string;
	receiptFileId: ObjectId | null;
	recurringId: ObjectId | null;
	origin: Origin;
	integrationId: ObjectId | null;
	importHash: string | null;
	archived: boolean;
	createdAt: Date;
	updatedAt: Date;
}

export interface Income {
	_id: ObjectId;
	businessId: ObjectId;
	date: string;
	categoryId: ObjectId;
	/** Who paid / which channel: "Etsy", "Shopify", a client name… */
	payer: string;
	description: string;
	amountCents: number;
	currency: string;
	origin: Origin;
	integrationId: ObjectId | null;
	importHash: string | null;
	archived: boolean;
	createdAt: Date;
	updatedAt: Date;
}

export type Frequency = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';

export interface Recurring {
	_id: ObjectId;
	businessId: ObjectId;
	merchant: string;
	categoryId: ObjectId;
	description: string;
	source: string;
	amountCents: number;
	currency: string;
	frequency: Frequency;
	startDate: string;
	/** null = infinite */
	endDate: string | null;
	nextRunDate: string;
	/** Day of month to anchor monthly schedules to (keeps the 31st sticky). */
	anchorDay: number;
	active: boolean;
	createdAt: Date;
}

export type Provider = 'etsy' | 'shopify';

export interface Integration {
	_id: ObjectId;
	businessId: ObjectId;
	provider: Provider;
	shopId: string;
	shopName: string;
	/** AES-256-GCM encrypted JSON credentials. */
	credentials: string;
	syncFrom: string;
	lastSyncAt: Date | null;
	lastSyncStatus: 'never' | 'ok' | 'error' | 'running';
	lastSyncError: string | null;
	/** Maps transaction kind (sales, fees, ads, shipping_labels, …) → category id. */
	mapping: Record<string, string>;
	createdAt: Date;
}

export interface ExternalTransaction {
	_id: ObjectId;
	businessId: ObjectId;
	integrationId: ObjectId;
	provider: Provider;
	externalId: string;
	/** sales | refund | fees | ads | shipping_labels | processing_fees | tax_collected | payout | other */
	kind: string;
	date: string;
	amountCents: number;
	currency: string;
	label: string;
	raw: unknown;
	/** Set when this charge is already in the books as a manual/recurring expense, so it isn't counted again. */
	matchedExpenseId?: ObjectId | null;
}

export interface AuditEntry {
	_id: ObjectId;
	businessId: ObjectId;
	userId: ObjectId | null;
	action: string;
	entity: string;
	entityId: ObjectId | null;
	at: Date;
	detail?: unknown;
}

export interface SystemStatus {
	_id: string; // e.g. "backup"
	lastSuccessAt?: Date;
	lastAttemptAt?: Date;
	lastError?: string | null;
	sizeBytes?: number;
	location?: string;
}

type G = typeof globalThis & { __fcMongo?: { client: MongoClient; db: Db; ready: Promise<void> } };
const g = globalThis as G;

export function setMongoUrlForTests(url: string) {
	process.env.MONGO_URL = url;
}

export async function getDb(): Promise<Db> {
	if (!g.__fcMongo) {
		const client = new MongoClient(config.mongoUrl);
		const db = client.db();
		const ready = client.connect().then(() => ensureIndexes(db));
		g.__fcMongo = { client, db, ready };
	}
	await g.__fcMongo.ready;
	return g.__fcMongo.db;
}

export async function closeDb() {
	if (g.__fcMongo) {
		await g.__fcMongo.client.close();
		g.__fcMongo = undefined;
	}
}

export async function getClient(): Promise<MongoClient> {
	await getDb();
	return g.__fcMongo!.client;
}

/** Failed-attempt counters for login throttling. */
export interface Throttle {
	_id: string; // e.g. "ip:1.2.3.4", "email:a@b.c", "mfa:<userId>"
	failures: number;
	lockedUntil?: Date;
	expireAt: Date;
}

/** Short-lived ticket between a correct password and a correct 2FA code. */
export interface MfaTicket {
	_id: string; // sha256(token)
	userId: ObjectId;
	next: string;
	attempts: number;
	expireAt: Date;
}

export async function collections() {
	const db = await getDb();
	return {
		db,
		users: db.collection<User>('users'),
		sessions: db.collection<Session>('sessions'),
		businesses: db.collection<Business>('businesses'),
		memberships: db.collection<Membership>('memberships'),
		categories: db.collection<Category>('categories'),
		merchants: db.collection<Merchant>('merchants'),
		expenses: db.collection<Expense>('expenses'),
		income: db.collection<Income>('income'),
		recurring: db.collection<Recurring>('recurring'),
		integrations: db.collection<Integration>('integrations'),
		externalTx: db.collection<ExternalTransaction>('external_transactions'),
		audit: db.collection<AuditEntry>('audit_log'),
		system: db.collection<SystemStatus>('system_status'),
		throttle: db.collection<Throttle>('login_throttle'),
		mfaTickets: db.collection<MfaTicket>('mfa_tickets'),
		avatars: db.collection<Avatar>('avatars')
	};
}

export type Collections = Awaited<ReturnType<typeof collections>>;

async function ensureIndexes(db: Db) {
	const ix = (name: string) => db.collection(name);
	await Promise.all([
		ix('users').createIndex({ email: 1 }, { unique: true }),
		ix('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
		ix('sessions').createIndex({ userId: 1 }),
		ix('login_throttle').createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }),
		ix('mfa_tickets').createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }),
		ix('businesses').createIndex({ slug: 1 }, { unique: true }),
		ix('memberships').createIndex({ businessId: 1, userId: 1 }, { unique: true }),
		ix('memberships').createIndex({ userId: 1 }),
		ix('categories').createIndex({ businessId: 1, accountType: 1, parentId: 1, name: 1 }),
		ix('merchants').createIndex({ businessId: 1, key: 1 }, { unique: true }),
		ix('expenses').createIndex({ businessId: 1, date: -1 }),
		ix('expenses').createIndex({ businessId: 1, categoryId: 1, date: -1 }),
		ix('expenses').createIndex(
			{ businessId: 1, importHash: 1 },
			{ unique: true, partialFilterExpression: { importHash: { $type: 'string' } } }
		),
		ix('income').createIndex({ businessId: 1, date: -1 }),
		ix('income').createIndex(
			{ businessId: 1, importHash: 1 },
			{ unique: true, partialFilterExpression: { importHash: { $type: 'string' } } }
		),
		ix('recurring').createIndex({ active: 1, nextRunDate: 1 }),
		ix('integrations').createIndex({ businessId: 1, provider: 1, shopId: 1 }, { unique: true }),
		ix('external_transactions').createIndex({ businessId: 1, provider: 1, externalId: 1 }, { unique: true }),
		ix('external_transactions').createIndex({ integrationId: 1, date: 1 }),
		ix('audit_log').createIndex({ businessId: 1, at: -1 })
	]);
}

/**
 * Tenancy guard: every business-owned query goes through this, so a missing
 * businessId is a loud error instead of a silent cross-business leak.
 */
export function tenant(businessId: ObjectId | null | undefined): ObjectId {
	if (!(businessId instanceof ObjectId)) {
		throw new Error('Tenancy violation: businessId is required for this query');
	}
	return businessId;
}

export function oid(id: string | ObjectId): ObjectId {
	if (id instanceof ObjectId) return id;
	if (!ObjectId.isValid(id)) throw new Error(`Invalid id: ${id}`);
	return new ObjectId(id);
}
