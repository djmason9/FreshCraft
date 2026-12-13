export type MerchantOption = { name: string; categoryId: string | null; count: number; last: string | null };

/**
 * Best matches first: names that start with what you typed, then a word inside the
 * name that starts with it, then anywhere. Ties go to the merchant you use more.
 * An empty box shows your most recent merchants.
 */
export function rankMerchants(options: MerchantOption[], query: string, limit = 8): MerchantOption[] {
	const q = query.trim().toLowerCase();
	if (!q) return options.filter((o) => o.count > 0).slice(0, limit);
	const scored: { o: MerchantOption; s: number }[] = [];
	for (const o of options) {
		const n = o.name.toLowerCase();
		const at = n.indexOf(q);
		if (at < 0) continue;
		const s = at === 0 ? 0 : /[\s\-&/.(]/.test(n[at - 1]) ? 1 : 2;
		scored.push({ o, s });
	}
	scored.sort((a, b) => a.s - b.s || b.o.count - a.o.count || (b.o.last ?? '').localeCompare(a.o.last ?? '') || a.o.name.localeCompare(b.o.name));
	return scored.slice(0, limit).map((x) => x.o);
}
