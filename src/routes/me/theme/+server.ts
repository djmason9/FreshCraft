import { error } from '@sveltejs/kit';
import { isTheme, setTheme } from '#lib/server/repos/profile.ts';

/** Saves the colour theme (used by the sidebar toggle; the profile page uses its form action). */
export async function POST({ locals, request }) {
	if (!locals.user) error(401, 'Sign in first');
	const theme = (await request.formData()).get('theme');
	if (!isTheme(theme)) error(400, 'Unknown theme');
	await setTheme(locals.user._id, theme);
	return new Response(null, { status: 204 });
}
