/** fetch with retry on 429/5xx (honours Retry-After) and a readable error. */
export async function fetchJson<T>(url: string, init: RequestInit = {}, tries = 4): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
		if (res.ok) return (await res.json()) as T;
		if ((res.status === 429 || res.status >= 500) && attempt < tries) {
			const wait = Number(res.headers.get('retry-after')) * 1000 || 500 * 2 ** attempt;
			await new Promise((r) => setTimeout(r, Math.min(wait, 15_000)));
			continue;
		}
		const body = await res.text().catch(() => '');
		throw new Error(`${new URL(url).host} returned ${res.status}: ${body.slice(0, 300)}`);
	}
}
