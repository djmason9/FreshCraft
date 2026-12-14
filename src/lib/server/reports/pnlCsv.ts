import type { PnlReport, PnlSection } from './pnl';

const d = (c: number) => (c / 100).toFixed(2);

/** A column that covers exactly one calendar month is headed by its first day (2026-01-01), as FreshBooks does. */
function heading(c: PnlReport['columns'][number], isTotal: boolean) {
	if (isTotal) return 'Total';
	const oneMonth = c.from.slice(0, 7) === c.to.slice(0, 7) && c.from.endsWith('-01');
	return oneMonth ? c.from : c.label;
}

/**
 * Pure: the P&L as CSV rows in FreshBooks' export layout. Each row names its
 * parent account and subcategory in two columns, with no parent subtotal rows.
 */
export function pnlCsvRows(r: PnlReport, owner: string, currency: string): string[][] {
	const out: string[][] = [[owner, '', ...r.columns.map((c, i) => heading(c, i === r.totalIndex))]];
	const lines = (s: PnlSection) => {
		for (let i = 0; i < s.rows.length; i++) {
			const row = s.rows[i];
			const hasKids = s.rows[i + 1]?.depth === 1;
			if (row.depth === 0 && hasKids) continue; // its children carry the amounts
			const parent = row.depth === 0 ? row.name : (s.rows.slice(0, i).findLast((x) => x.depth === 0)?.name ?? '');
			const sub = row.depth === 0 ? `${row.name} (general)` : row.name;
			out.push([parent, sub, ...row.values.map(d)]);
		}
	};
	const margin = r.columns.map((_, i) => (r.income.totals[i] ? ((r.grossProfit[i] / r.income.totals[i]) * 100).toFixed(2) : '0.00'));

	out.push([`Income (${currency})`]);
	lines(r.income);
	if (r.cogs.rows.length) {
		out.push(['Total Income', '', ...r.income.totals.map(d)]);
		out.push(['Less Cost of Goods Sold']);
		lines(r.cogs);
		out.push(['Total Cost of Goods Sold', '', ...r.cogs.totals.map(d)]);
	}
	out.push(['Gross Profit', '', ...r.grossProfit.map(d)]);
	out.push(['Gross Margin', '', ...margin]);
	out.push(['Less Expenses']);
	lines(r.expenses);
	out.push(['Total Expenses', '', ...r.expenses.totals.map(d)]);
	out.push([`Net Profit (${currency})`, '', ...r.netProfit.map(d)]);
	return out;
}
