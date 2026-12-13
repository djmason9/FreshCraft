/** Etsy money: { amount: 1234, divisor: 100, currency_code } → cents */
export function etsyMoney(m: { amount: number; divisor: number; currency_code?: string } | null | undefined): number {
	if (!m) return 0;
	return Math.round((m.amount / (m.divisor || 100)) * 100);
}

/** Shopify MoneyV2 amount string "12.34" → cents */
export function shopifyMoney(m: { amount: string } | null | undefined): number {
	if (!m) return 0;
	return Math.round(Number(m.amount) * 100);
}

/** Unix seconds → YYYY-MM-DD in the given IANA timezone (shop's local day). */
export function dayIn(unixSeconds: number, timeZone?: string): string {
	const d = new Date(unixSeconds * 1000);
	const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
	const get = (t: string) => parts.find((p) => p.type === t)!.value;
	return `${get('year')}-${get('month')}-${get('day')}`;
}
