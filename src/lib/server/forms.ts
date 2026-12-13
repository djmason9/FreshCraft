import { toCents } from '../money';
import { expenseInput } from './repos/expenses';
import { incomeInput } from './repos/income';

const s = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

function cents(v: string) {
	try {
		return toCents(v);
	} catch {
		return NaN;
	}
}

export function parseExpenseForm(f: FormData, currency: string) {
	const taxes = [1, 2]
		.map((n) => ({ name: s(f, `tax${n}Name`), amountCents: cents(s(f, `tax${n}Amount`) || '0') }))
		.filter((t) => t.name || t.amountCents);
	const values = {
		date: s(f, 'date'),
		merchant: s(f, 'merchant'),
		categoryId: s(f, 'categoryId'),
		description: s(f, 'description'),
		client: s(f, 'client'),
		amountCents: cents(s(f, 'amount')),
		taxes,
		currency: s(f, 'currency') || currency
	};
	const r = expenseInput.safeParse(values);
	if (!r.success || Number.isNaN(values.amountCents) || taxes.some((t) => Number.isNaN(t.amountCents))) {
		const msg = r.success ? 'Enter a valid amount' : r.error.issues[0].message;
		return { ok: false as const, error: msg, values };
	}
	return { ok: true as const, data: r.data, values };
}

export function parseIncomeForm(f: FormData, currency: string) {
	const values = {
		date: s(f, 'date'),
		payer: s(f, 'payer'),
		categoryId: s(f, 'categoryId'),
		description: s(f, 'description'),
		amountCents: cents(s(f, 'amount')),
		currency: s(f, 'currency') || currency
	};
	const r = incomeInput.safeParse(values);
	if (!r.success || Number.isNaN(values.amountCents)) {
		return { ok: false as const, error: r.success ? 'Enter a valid amount' : r.error.issues[0].message, values };
	}
	return { ok: true as const, data: r.data, values };
}
