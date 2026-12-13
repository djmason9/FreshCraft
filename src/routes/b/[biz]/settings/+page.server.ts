import { fail } from '@sveltejs/kit';
import { requireBusiness, requireOwner } from '#lib/server/guard.ts';
import { addMemberByEmail, listMembers, removeMember, updateBusiness } from '#lib/server/repos/businesses.ts';
import { collections, ObjectId } from '#lib/server/db.ts';

export async function load({ locals, params }) {
	const { bid } = await requireBusiness(locals, params.biz);
	const { system } = await collections();
	const [members, backup] = await Promise.all([listMembers(bid), system.findOne({ _id: 'backup' })]);
	return {
		members: members.map((m) => ({ id: m.userId.toHexString(), name: m.user?.name ?? '?', email: m.user?.email ?? '', role: m.role, avatarV: m.user?.avatarV ?? null })),
		backup: backup
			? { lastSuccessAt: backup.lastSuccessAt?.toISOString() ?? null, lastAttemptAt: backup.lastAttemptAt?.toISOString() ?? null, lastError: backup.lastError ?? null, sizeBytes: backup.sizeBytes ?? null, location: backup.location ?? null }
			: null
	};
}

export const actions = {
	profile: async ({ locals, params, request }) => {
		const { bid, role } = await requireBusiness(locals, params.biz);
		requireOwner(role);
		const f = await request.formData();
		const name = String(f.get('name') ?? '').trim();
		const reportName = String(f.get('reportName') ?? '').trim();
		const currency = String(f.get('currency') ?? '').trim().toUpperCase();
		if (!name || !/^[A-Z]{3}$/.test(currency)) return fail(400, { section: 'profile', error: 'Enter a name and a 3-letter currency code.' });
		await updateBusiness(bid, { name, reportName: reportName || name, currency });
		return { section: 'profile', ok: true };
	},
	addMember: async ({ locals, params, request }) => {
		const { bid, role } = await requireBusiness(locals, params.biz);
		requireOwner(role);
		try {
			await addMemberByEmail(bid, String((await request.formData()).get('email') ?? ''));
		} catch (e) {
			return fail(400, { section: 'members', error: (e as Error).message });
		}
		return { section: 'members', ok: true };
	},
	removeMember: async ({ locals, params, request }) => {
		const { bid, role } = await requireBusiness(locals, params.biz);
		requireOwner(role);
		const id = String((await request.formData()).get('id') ?? '');
		try {
			if (ObjectId.isValid(id)) await removeMember(bid, new ObjectId(id));
		} catch (e) {
			return fail(400, { section: 'members', error: (e as Error).message });
		}
	}
};
