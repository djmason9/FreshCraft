/**
 * Shopify Admin GraphQL API.
 * Connect with either:
 *  - a Dev Dashboard app owned by the store's organization (client ID + secret → client-credentials grant,
 *    tokens last ~24h and are re-requested automatically), or
 *  - an existing Admin API access token (shpat_…) from a legacy custom app.
 * Scopes: read_orders (+ read_all_orders for history older than 60 days), read_shopify_payments_payouts.
 */
import { fetchJson } from './http';
import { shopifyMoney } from './money';
import type { ExternalTx, ProviderClient } from './types';

export const SHOPIFY_API_VERSION = '2026-07';

export type ShopifyCredentials =
	| { mode: 'token'; shop: string; accessToken: string }
	| { mode: 'client'; shop: string; clientId: string; clientSecret: string; accessToken?: string; expiresAt?: number };

export function normalizeShop(input: string) {
	const s = input.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
	const host = s.includes('.') ? s : `${s}.myshopify.com`;
	if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(host)) throw new Error('Enter your store as yourstore.myshopify.com');
	return host;
}

type Money = { shopMoney: { amount: string; currencyCode: string } };
export type ShopifyOrder = {
	id: string;
	name: string;
	createdAt: string;
	cancelledAt: string | null;
	test: boolean;
	subtotalPriceSet: Money;
	totalShippingPriceSet: Money;
	refunds: { id: string; createdAt: string; totalRefundedSet: Money }[];
};
export type ShopifyBalanceTx = {
	id: string;
	test: boolean;
	type: string;
	transactionDate: string;
	fee: { amount: string; currencyCode: string };
};

/** Local calendar day of an ISO timestamp. */
const day = (iso: string, tz?: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

export function mapOrder(o: ShopifyOrder, tz?: string): ExternalTx[] {
	if (o.test || o.cancelledAt) return [];
	const currency = o.subtotalPriceSet.shopMoney.currencyCode;
	const out: ExternalTx[] = [
		{
			externalId: `order:${o.id}`,
			kind: 'sales',
			date: day(o.createdAt, tz),
			amountCents: shopifyMoney(o.subtotalPriceSet.shopMoney) + shopifyMoney(o.totalShippingPriceSet.shopMoney),
			currency,
			label: `Order ${o.name}`,
			raw: { id: o.id, name: o.name }
		}
	];
	for (const r of o.refunds ?? []) {
		const cents = shopifyMoney(r.totalRefundedSet.shopMoney);
		if (cents) out.push({ externalId: `refund:${r.id}`, kind: 'refund', date: day(r.createdAt, tz), amountCents: -cents, currency, label: `Refund on ${o.name}`, raw: r });
	}
	return out;
}

export function mapBalanceTx(t: ShopifyBalanceTx, tz?: string): ExternalTx | null {
	if (t.test) return null;
	const fee = shopifyMoney(t.fee);
	if (!fee) return null;
	return { externalId: `btx:${t.id}`, kind: 'processing_fees', date: day(t.transactionDate, tz), amountCents: fee, currency: t.fee.currencyCode, label: `Shopify Payments fee (${t.type.toLowerCase()})`, raw: t };
}

export class ShopifyClient implements ProviderClient {
	constructor(
		private creds: ShopifyCredentials,
		private onCredentials: (c: ShopifyCredentials) => Promise<void> = async () => {}
	) {}

	private async token() {
		const c = this.creds;
		if (c.mode === 'token') return c.accessToken;
		if (c.accessToken && c.expiresAt && Date.now() < c.expiresAt) return c.accessToken;
		const t = await fetchJson<{ access_token: string; expires_in?: number }>(`https://${c.shop}/admin/oauth/access_token`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({ grant_type: 'client_credentials', client_id: c.clientId, client_secret: c.clientSecret })
		});
		this.creds = { ...c, accessToken: t.access_token, expiresAt: Date.now() + ((t.expires_in ?? 86_400) - 300) * 1000 };
		await this.onCredentials(this.creds);
		return t.access_token;
	}

	async gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
		const r = await fetchJson<{ data?: T; errors?: { message: string }[] }>(`https://${this.creds.shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': await this.token() },
			body: JSON.stringify({ query, variables })
		});
		if (r.errors?.length) throw new Error(`Shopify: ${r.errors.map((e) => e.message).join('; ')}`);
		return r.data as T;
	}

	async shopInfo() {
		const d = await this.gql<{ shop: { name: string; myshopifyDomain: string; currencyCode: string; ianaTimezone: string } }>(
			`{ shop { name myshopifyDomain currencyCode ianaTimezone } }`
		);
		return d.shop;
	}

	async fetchTransactions(from: string, to: string): Promise<ExternalTx[]> {
		const shop = await this.shopInfo();
		const tz = shop.ianaTimezone;
		const out: ExternalTx[] = [];
		const money = '{ shopMoney { amount currencyCode } }';
		let after: string | null = null;
		do {
			const d: { orders: { nodes: ShopifyOrder[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } = await this.gql(
				`query($q: String!, $after: String) {
					orders(first: 100, after: $after, query: $q, sortKey: CREATED_AT) {
						nodes { id name createdAt cancelledAt test subtotalPriceSet ${money} totalShippingPriceSet ${money}
							refunds { id createdAt totalRefundedSet ${money} } }
						pageInfo { hasNextPage endCursor }
					}
				}`,
				{ q: `created_at:>=${from} created_at:<=${to}T23:59:59`, after }
			);
			for (const o of d.orders.nodes) out.push(...mapOrder(o, tz));
			after = d.orders.pageInfo.hasNextPage ? d.orders.pageInfo.endCursor : null;
		} while (after);

		// Shopify Payments fees (skipped quietly when the store doesn't use Shopify Payments).
		try {
			after = null;
			do {
				const d: { shopifyPaymentsAccount: null | { balanceTransactions: { nodes: ShopifyBalanceTx[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } } = await this.gql(
					`query($q: String!, $after: String) {
						shopifyPaymentsAccount { balanceTransactions(first: 100, after: $after, query: $q) {
							nodes { id test type transactionDate fee { amount currencyCode } }
							pageInfo { hasNextPage endCursor } } }
					}`,
					{ q: `processed_at:>=${from} processed_at:<=${to}`, after }
				);
				if (!d.shopifyPaymentsAccount) break;
				for (const t of d.shopifyPaymentsAccount.balanceTransactions.nodes) {
					const tx = mapBalanceTx(t, tz);
					if (tx) out.push(tx);
				}
				after = d.shopifyPaymentsAccount.balanceTransactions.pageInfo.hasNextPage ? d.shopifyPaymentsAccount.balanceTransactions.pageInfo.endCursor : null;
			} while (after);
		} catch (e) {
			if (!/access|scope|denied|not.*approved/i.test((e as Error).message)) throw e;
		}
		return out.filter((t) => t.date >= from && t.date <= to);
	}
}
