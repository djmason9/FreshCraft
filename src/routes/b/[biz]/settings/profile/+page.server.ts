import { fail } from '@sveltejs/kit';
import { requireBusiness } from '#lib/server/guard.ts';
import { collections } from '#lib/server/db.ts';
import { isTheme, removeAvatar, saveAvatar, setTheme } from '#lib/server/repos/profile.ts';

export async function load({ locals, params }) {
	const { user } = await requireBusiness(locals, params.biz);
	return { me: { id: user._id.toHexString(), name: user.name, email: user.email, theme: user.theme ?? 'system', avatarV: user.avatarV ?? null } };
}

export const actions = {
	theme: async ({ locals, params, request }) => {
		const { user } = await requireBusiness(locals, params.biz);
		const theme = (await request.formData()).get('theme');
		if (!isTheme(theme)) return fail(400, { section: 'theme', error: 'Pick System, Light or Dark.' });
		await setTheme(user._id, theme);
		return { section: 'theme', ok: true, theme };
	},
	avatar: async ({ locals, params, request }) => {
		const { user } = await requireBusiness(locals, params.biz);
		const file = (await request.formData()).get('avatar');
		if (!(file instanceof File)) return fail(400, { section: 'avatar', error: 'Choose a photo first.' });
		try {
			const v = await saveAvatar(user._id, file);
			return { section: 'avatar', ok: true, avatarV: v };
		} catch (e) {
			return fail(400, { section: 'avatar', error: (e as Error).message });
		}
	},
	removeAvatar: async ({ locals, params }) => {
		const { user } = await requireBusiness(locals, params.biz);
		await removeAvatar(user._id);
		return { section: 'avatar', ok: true, avatarV: null };
	},
	name: async ({ locals, params, request }) => {
		const { user } = await requireBusiness(locals, params.biz);
		const name = String((await request.formData()).get('name') ?? '').trim().replace(/\s+/g, ' ');
		if (!name || name.length > 80) return fail(400, { section: 'name', error: 'Enter a name (up to 80 characters).' });
		const { users } = await collections();
		await users.updateOne({ _id: user._id }, { $set: { name } });
		return { section: 'name', ok: true };
	}
};
