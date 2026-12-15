import { addDays, addMonths, formatDate, parseISO } from './dates.ts';

export type Frequency = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';

/** Most occurrences one schedule may add in one go (over 11 years of weekly charges). Catches typos like year 0205. */
export const MAX_BACKFILL = 600;

function step(freq: Frequency, date: string, anchorDay: number, dir: 1 | -1): string {
	switch (freq) {
		case 'weekly':
			return addDays(date, 7 * dir);
		case 'biweekly':
			return addDays(date, 14 * dir);
		case 'monthly':
			return addMonths(date, dir, anchorDay);
		case 'quarterly':
			return addMonths(date, 3 * dir, anchorDay);
		case 'yearly':
			return addMonths(date, 12 * dir, anchorDay);
	}
}

/** The next occurrence after `date`. Monthly schedules stick to their anchor day (31st stays end-of-month). */
export const nextOccurrence = (freq: Frequency, date: string, anchorDay: number) => step(freq, date, anchorDay, 1);

/** Occurrences before `first`, back to and including `start`, oldest first. Stops just past MAX_BACKFILL. */
export function datesBefore(freq: Frequency, first: string, anchorDay: number, start: string): string[] {
	const out: string[] = [];
	for (let d = step(freq, first, anchorDay, -1); d >= start && out.length <= MAX_BACKFILL; d = step(freq, d, anchorDay, -1)) out.push(d);
	return out.reverse();
}

/** Occurrences after `last`, up to and including `until`. Stops just past MAX_BACKFILL. */
export function datesAfter(freq: Frequency, last: string, anchorDay: number, until: string): string[] {
	const out: string[] = [];
	for (let d = step(freq, last, anchorDay, 1); d <= until && out.length <= MAX_BACKFILL; d = step(freq, d, anchorDay, 1)) out.push(d);
	return out;
}

/** What saving will add besides the expense dated `date`, in words. `until` = '' skips dates after it. */
export function backfillText(freq: Frequency, date: string, start: string, until: string, endDate = ''): string {
	const day = parseISO(date).d;
	const all = [...datesBefore(freq, date, day, start), ...(until ? datesAfter(freq, date, day, until) : [])].filter((d) => !endDate || d <= endDate);
	if (all.length > MAX_BACKFILL) return `That would add more than ${MAX_BACKFILL} expenses. Check the start date.`;
	if (!all.length) return 'No past expenses to add. To fill in earlier ones, pick an earlier start date.';
	const range = all.length === 1 ? formatDate(all[0]) : `${formatDate(all[0])} to ${formatDate(all[all.length - 1])}`;
	return `Saving also adds ${all.length} past expense${all.length === 1 ? '' : 's'} at the same amount: ${range}. Any you already entered (same merchant and amount within 3 days) are skipped.`;
}
