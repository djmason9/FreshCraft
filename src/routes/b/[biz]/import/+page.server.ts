import { fail } from '@sveltejs/kit';
import { requireBusiness } from '#lib/server/guard.ts';
import { detectKind, importExpenses, importIncome, parseExpensesCsv, parseIncomeCsv } from '#lib/server/import/freshbooks.ts';
import { audit } from '#lib/server/repos/businesses.ts';

const MAX = 5 * 1024 * 1024;

function summarize(text: string, forced?: string) {
	const kind = forced === 'expenses' || forced === 'income' ? forced : detectKind(text);
	if (kind === 'unknown') return null;
	const parsed = kind === 'expenses' ? parseExpensesCsv(text) : parseIncomeCsv(text);
	const dates = parsed.rows.map((r) => r.date).sort();
	return {
		kind,
		count: parsed.rows.length,
		errors: parsed.errors.slice(0, 10),
		errorCount: parsed.errors.length,
		from: dates[0] ?? '',
		to: dates[dates.length - 1] ?? '',
		totalCents: parsed.rows.reduce((s, r) => s + r.amountCents, 0),
		sample: parsed.rows.slice(0, 8).map((r) => ({
			date: r.date,
			who: 'merchant' in r ? r.merchant : r.payer,
			category: r.sub ? `${r.parent} › ${r.sub}` : r.parent,
			amountCents: r.amountCents
		}))
	};
}

export const actions = {
	preview: async ({ locals, params, request }) => {
		await requireBusiness(locals, params.biz);
		const f = await request.formData();
		const file = f.get('file');
		if (!(file instanceof File) || file.size === 0) return fail(400, { error: 'Choose a CSV file.' });
		if (file.size > MAX) return fail(400, { error: 'That file is larger than 5 MB.' });
		const text = await file.text();
		const summary = summarize(text, String(f.get('kind') ?? ''));
		if (!summary) return fail(400, { error: 'Could not tell whether this CSV holds expenses or income. Pick the type and try again.' });
		return { preview: summary, text, fileName: file.name };
	},
	commit: async ({ locals, params, request }) => {
		const { bid, user } = await requireBusiness(locals, params.biz);
		const f = await request.formData();
		const text = String(f.get('text') ?? '');
		const kind = String(f.get('kind') ?? '');
		if (!text || text.length > MAX) return fail(400, { error: 'Nothing to import.' });
		const result =
			kind === 'expenses' ? await importExpenses(bid, parseExpensesCsv(text).rows) : kind === 'income' ? await importIncome(bid, parseIncomeCsv(text).rows) : null;
		if (!result) return fail(400, { error: 'Unknown import type.' });
		await audit(bid, user._id, 'import', kind, null, { ...result, file: String(f.get('fileName') ?? '') });
		return { done: { ...result, kind } };
	}
};
