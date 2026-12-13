/** Dates are stored as ISO day strings (YYYY-MM-DD) so month/year grouping never shifts by timezone. */

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function todayISO(now = new Date()): string {
	const y = now.getFullYear();
	const m = String(now.getMonth() + 1).padStart(2, '0');
	const d = String(now.getDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

export function isISODate(s: string): boolean {
	return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
}

export function parseISO(s: string): { y: number; m: number; d: number } {
	const [y, m, d] = s.split('-').map(Number);
	return { y, m, d };
}

export function fromParts(y: number, m: number, d: number): string {
	return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function daysInMonth(y: number, m: number): number {
	return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function endOfMonth(y: number, m: number): string {
	return fromParts(y, m, daysInMonth(y, m));
}

/** Add months, clamping the day (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(iso: string, n: number, anchorDay?: number): string {
	const { y, m, d } = parseISO(iso);
	const total = y * 12 + (m - 1) + n;
	const ny = Math.floor(total / 12);
	const nm = (total % 12) + 1;
	const day = Math.min(anchorDay ?? d, daysInMonth(ny, nm));
	return fromParts(ny, nm, day);
}

export function addDays(iso: string, n: number): string {
	const t = Date.parse(iso + 'T00:00:00Z') + n * 86_400_000;
	return new Date(t).toISOString().slice(0, 10);
}

export function formatDate(iso: string): string {
	const { y, m, d } = parseISO(iso);
	return `${MONTHS[m - 1]} ${d}, ${y}`;
}

export function formatDateShort(iso: string): string {
	const { y, m, d } = parseISO(iso);
	return `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}/${y}`;
}

export type Period = { from: string; to: string; label: string };

export function yearPeriod(y: number): Period {
	return { from: `${y}-01-01`, to: `${y}-12-31`, label: String(y) };
}

export function quarterOf(iso: string): number {
	return Math.floor((parseISO(iso).m - 1) / 3) + 1;
}

export function quarterPeriod(y: number, q: number): Period {
	const startM = (q - 1) * 3 + 1;
	return { from: fromParts(y, startM, 1), to: endOfMonth(y, startM + 2), label: `Q${q} ${y}` };
}

export function lastQuarter(today: string): Period {
	const { y } = parseISO(today);
	const q = quarterOf(today);
	return q === 1 ? quarterPeriod(y - 1, 4) : quarterPeriod(y, q - 1);
}
