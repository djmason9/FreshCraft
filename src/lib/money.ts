/** All money is stored as integer cents. These helpers convert for display and input. */

export function toCents(input: string | number): number {
	if (typeof input === 'number') return Math.round(input * 100);
	const cleaned = input.replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
	if (cleaned === '' || cleaned === '-') return 0;
	const n = Number(cleaned);
	if (!Number.isFinite(n)) throw new Error(`Not a valid amount: ${input}`);
	return Math.round(n * 100);
}

const fmtCache = new Map<string, Intl.NumberFormat>();
function fmt(currency: string, compact: boolean) {
	const key = `${currency}:${compact}`;
	let f = fmtCache.get(key);
	if (!f) {
		f = new Intl.NumberFormat('en-US', {
			style: 'currency',
			currency,
			...(compact ? { notation: 'compact', maximumFractionDigits: 1 } : {})
		});
		fmtCache.set(key, f);
	}
	return f;
}

/** $1,234.56 */
export function money(cents: number, currency = 'USD'): string {
	return fmt(currency, false).format(cents / 100);
}

/** $1.2K, for chart axes and tight tiles */
export function moneyCompact(cents: number, currency = 'USD'): string {
	return fmt(currency, true).format(cents / 100);
}

/** 1,234.56 (no symbol), like the P&L grid */
export function amount(cents: number): string {
	return (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function percent(ratio: number, digits = 2): string {
	if (!Number.isFinite(ratio)) return '0%';
	return `${(ratio * 100).toFixed(digits)}%`;
}
