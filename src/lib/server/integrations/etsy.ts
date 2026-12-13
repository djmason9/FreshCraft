/**
 * Etsy Open API v3.
 * - OAuth 2.0 authorization code + PKCE, scopes `transactions_r shops_r`.
 * - Every request sends `x-api-key: <keystring>:<shared secret>` (required by Etsy since Feb 2026).
 * - Sales come from shop receipts; fees, ads, shipping labels and refunds from the payment-account ledger.
 */
import { createHash, randomBytes } from 'node:crypto';
import { config } from '../config';
import { fetchJson } from './http';
import { dayIn, etsyMoney } from './money';
import type { ExternalTx, ProviderClient, TxKind } from './types';

const API = 'https://api.etsy.com/v3';
export const ETSY_SCOPES = 'transactions_r shops_r';

export type EtsyCredentials = { accessToken: string; refreshToken: string; expiresAt: number; userId: string };

export function etsyConfigured() {
	return !!(config.etsyClientId && config.etsySharedSecret);
}
const apiKey = () => `${config.etsyClientId}:${config.etsySharedSecret}`;
export const etsyRedirectUri = () => `${config.publicUrl.replace(/\/$/, '')}/integrations/etsy/callback`;

export function pkce() {
	const verifier = randomBytes(32).toString('base64url');
	const challenge = createHash('sha256').update(verifier).digest('base64url');
	return { verifier, challenge, state: randomBytes(16).toString('base64url') };
}

export function etsyAuthorizeUrl(state: string, challenge: string) {
	const u = new URL('https://www.etsy.com/oauth/connect');
	u.search = new URLSearchParams({
		response_type: 'code',
		client_id: config.etsyClientId,
		redirect_uri: etsyRedirectUri(),
		scope: ETSY_SCOPES,
		state,
		code_challenge: challenge,
		code_challenge_method: 'S256'
	}).toString();
	return u.toString();
}

type TokenResponse = { access_token: string; refresh_token: string; expires_in: number; token_type: string };

function toCreds(t: TokenResponse): EtsyCredentials {
	return { accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + (t.expires_in - 60) * 1000, userId: t.access_token.split('.')[0] };
}

export async function exchangeCode(code: string, verifier: string): Promise<EtsyCredentials> {
	const t = await fetchJson<TokenResponse>(`${API}/public/oauth/token`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-api-key': apiKey() },
		body: new URLSearchParams({ grant_type: 'authorization_code', client_id: config.etsyClientId, redirect_uri: etsyRedirectUri(), code, code_verifier: verifier })
	});
	return toCreds(t);
}

async function refresh(c: EtsyCredentials): Promise<EtsyCredentials> {
	const t = await fetchJson<TokenResponse>(`${API}/public/oauth/token`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-api-key': apiKey() },
		body: new URLSearchParams({ grant_type: 'refresh_token', client_id: config.etsyClientId, refresh_token: c.refreshToken })
	});
	return toCreds(t);
}

/* ---------- Pure mapping (unit-tested with fixtures) ---------- */

export type EtsyMoney = { amount: number; divisor: number; currency_code: string };
export type EtsyReceipt = {
	receipt_id: number;
	created_timestamp: number;
	is_paid?: boolean;
	status?: string;
	subtotal: EtsyMoney; // items after discounts
	total_shipping_cost: EtsyMoney;
	total_tax_cost?: EtsyMoney;
	discount_amt?: EtsyMoney;
};
export type EtsyLedgerEntry = {
	entry_id: number;
	amount: number; // in currency subunits, signed
	currency: string;
	description: string;
	ledger_type: string;
	reference_type: string;
	created_timestamp: number;
};

export function mapReceipt(r: EtsyReceipt, tz?: string): ExternalTx | null {
	if (r.is_paid === false) return null;
	if (r.status && /cancel/i.test(r.status)) return null;
	const cents = etsyMoney(r.subtotal) + etsyMoney(r.total_shipping_cost);
	return {
		externalId: `receipt:${r.receipt_id}`,
		kind: 'sales',
		date: dayIn(r.created_timestamp, tz),
		amountCents: cents,
		currency: r.subtotal.currency_code,
		label: `Order ${r.receipt_id}`,
		raw: r
	};
}

/** Classify a ledger line. Sales are counted from receipts, so sale credits here are ignored. */
export function classifyLedger(e: EtsyLedgerEntry): TxKind {
	const t = `${e.ledger_type} ${e.reference_type} ${e.description}`.toLowerCase();
	if (/disburse|deposit|payout|transfer to bank/.test(t)) return 'payout';
	if (/tax/.test(t) && !/fee/.test(t)) return 'tax';
	if (/refund/.test(t)) return e.amount < 0 ? 'refund' : 'ignored';
	if (e.amount > 0) return 'ignored'; // sale credits, fee credits, reserves released
	if (/offsite|etsy ads|prolist|promoted|marketing|advertis/.test(t)) return 'ads';
	if (/shipping_label|shipping label|postage|usps|label/.test(t)) return 'shipping_labels';
	if (/processing|payment fee/.test(t)) return 'processing_fees';
	if (/subscription|etsy plus|pattern by etsy|plan fee/.test(t)) return 'subscription';
	if (/reserve/.test(t)) return 'ignored';
	return 'fees'; // transaction, listing, renew, regulatory, subscription, currency conversion…
}

export function mapLedger(e: EtsyLedgerEntry, tz?: string): ExternalTx {
	const kind = classifyLedger(e);
	// Expenses are stored positive; refunds reduce income (negative).
	const amountCents = kind === 'refund' ? e.amount : -e.amount;
	return {
		externalId: `ledger:${e.entry_id}`,
		kind,
		date: dayIn(e.created_timestamp, tz),
		amountCents,
		currency: e.currency,
		label: e.description || e.ledger_type,
		raw: e
	};
}

/* ---------- Live client ---------- */

export class EtsyClient implements ProviderClient {
	constructor(
		private creds: EtsyCredentials,
		private shopId: string,
		private onCredentials: (c: EtsyCredentials) => Promise<void>
	) {}

	private async token() {
		if (Date.now() > this.creds.expiresAt) {
			this.creds = await refresh(this.creds);
			await this.onCredentials(this.creds);
		}
		return this.creds.accessToken;
	}

	async get<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
		const u = new URL(API + path);
		for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
		return fetchJson<T>(u.toString(), { headers: { 'x-api-key': apiKey(), Authorization: `Bearer ${await this.token()}` } });
	}

	async fetchTransactions(from: string, to: string): Promise<ExternalTx[]> {
		const out: ExternalTx[] = [];
		const start = Math.floor(Date.parse(from + 'T00:00:00Z') / 1000) - 86_400; // pad a day for timezones
		const end = Math.floor(Date.parse(to + 'T23:59:59Z') / 1000) + 86_400;
		// Receipts
		for (let offset = 0; ; offset += 100) {
			const page = await this.get<{ count: number; results: EtsyReceipt[] }>(`/application/shops/${this.shopId}/receipts`, {
				min_created: start,
				max_created: end,
				limit: 100,
				offset
			});
			for (const r of page.results) {
				const tx = mapReceipt(r);
				if (tx) out.push(tx);
			}
			if (page.results.length < 100) break;
		}
		// Ledger, in 30-day windows
		for (let w = start; w < end; w += 30 * 86_400) {
			const wEnd = Math.min(w + 30 * 86_400, end);
			for (let offset = 0; ; offset += 100) {
				const page = await this.get<{ count: number; results: EtsyLedgerEntry[] }>(`/application/shops/${this.shopId}/payment-account/ledger-entries`, {
					min_created: w,
					max_created: wEnd,
					limit: 100,
					offset
				});
				for (const e of page.results) out.push(mapLedger(e));
				if (page.results.length < 100) break;
			}
		}
		return out.filter((t) => t.date >= from && t.date <= to);
	}
}

export async function etsyWhoAmI(creds: EtsyCredentials) {
	const c = new EtsyClient(creds, '', async () => {});
	const me = await c.get<{ user_id: number; shop_id: number }>('/application/users/me');
	if (!me.shop_id) throw new Error('This Etsy account has no shop.');
	const shop = await c.get<{ shop_id: number; shop_name: string; currency_code: string }>(`/application/shops/${me.shop_id}`);
	return { shopId: String(shop.shop_id), shopName: shop.shop_name, currency: shop.currency_code };
}
