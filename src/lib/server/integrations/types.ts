import type { Provider } from '../db';

/** A normalized money movement pulled from a platform. amountCents is signed from the business's point of view. */
export type ExternalTx = {
	externalId: string;
	kind: TxKind;
	date: string; // YYYY-MM-DD (shop local date)
	amountCents: number;
	currency: string;
	label: string;
	raw: unknown;
};

/**
 * sales / refund        → income (refund is negative)
 * fees, ads, shipping_labels, processing_fees, subscription → expenses (positive = money spent)
 * payout, tax, ignored  → not P&L (transfers to your bank, tax collected on the buyer's behalf)
 */
export type TxKind = 'sales' | 'refund' | 'fees' | 'ads' | 'shipping_labels' | 'processing_fees' | 'subscription' | 'payout' | 'tax' | 'ignored';

export const INCOME_KINDS: TxKind[] = ['sales', 'refund'];
export const EXPENSE_KINDS: TxKind[] = ['fees', 'ads', 'shipping_labels', 'processing_fees', 'subscription'];

export const KIND_LABELS: Record<string, string> = {
	sales: 'Sales',
	refund: 'Refunds',
	fees: 'Platform fees',
	ads: 'Advertising',
	shipping_labels: 'Shipping labels',
	processing_fees: 'Payment processing fees',
	subscription: 'Plan subscription'
};

/** Default category for each kind: [accountType, parent, sub]. Matches FreshBooks' default category names, so imported books line up. */
export const DEFAULT_MAPPING: Record<Provider, Record<string, [string, string]>> = {
	etsy: {
		sales: ['Sales', 'Etsy Sales'],
		refund: ['Sales', 'Etsy Sales'],
		fees: ['Professional Services', 'Etsy Fees'],
		ads: ['Professional Services', 'Etsy Marketing'],
		shipping_labels: ['Supplies', 'Etsy Shipping Labels'],
		processing_fees: ['Professional Services', 'Etsy Fees'],
		subscription: ['Other Expenses', 'Subscriptions/Dues/Memberships']
	},
	shopify: {
		sales: ['Sales', 'Shopify Sales'],
		refund: ['Sales', 'Shopify Sales'],
		fees: ['Professional Services', 'Shopify Fees'],
		ads: ['Advertising', ''],
		shipping_labels: ['Supplies', 'Shopify Shipping Labels'],
		processing_fees: ['Professional Services', 'Shopify Fees'],
		subscription: ['Other Expenses', 'Subscriptions/Dues/Memberships']
	}
};

export interface ProviderClient {
	fetchTransactions(from: string, to: string): Promise<ExternalTx[]>;
}
