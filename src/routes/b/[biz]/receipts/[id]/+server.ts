import { error } from '@sveltejs/kit';
import { Readable } from 'node:stream';
import { requireBusiness } from '#lib/server/guard.ts';
import { openReceipt, RECEIPT_TYPES } from '#lib/server/repos/expenses.ts';
import { ObjectId } from '#lib/server/db.ts';

export async function GET({ locals, params }) {
	const { bid } = await requireBusiness(locals, params.biz);
	if (!ObjectId.isValid(params.id)) error(404, 'Not found');
	const r = await openReceipt(bid, new ObjectId(params.id));
	if (!r) error(404, 'Not found');
	const stored = (r.file.metadata?.contentType as string) ?? '';
	const type = RECEIPT_TYPES.includes(stored) ? stored : 'application/octet-stream';
	const filename = r.file.filename.replace(/[^\w.\- ]+/g, '_');
	return new Response(Readable.toWeb(r.stream) as ReadableStream, {
		headers: {
			'Content-Type': type,
			'Content-Length': String(r.file.length),
			'Cache-Control': 'private, no-store',
			// Even if a file were malicious it can't run scripts or reach the app. (PDFs are left to the
			// browser's built-in viewer, which a CSP sandbox would block; they're content-checked on upload.)
			...(type === 'application/pdf' ? {} : { 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" }),
			'Content-Disposition': `${type === 'application/octet-stream' ? 'attachment' : 'inline'}; filename="${filename}"`
		}
	});
}
