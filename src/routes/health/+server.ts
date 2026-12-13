import { json } from '@sveltejs/kit';
import { getDb } from '#lib/server/db.ts';

export async function GET() {
	const db = await getDb();
	await db.command({ ping: 1 });
	return json({ ok: true });
}
