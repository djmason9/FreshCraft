import { ObjectId } from './db';
import { buildTree, listCategories } from './repos/categories';
import type { AccountType } from './db';

/** Category tree + flat lookup, serialized for pages. */
export async function categoryCatalog(bid: ObjectId, type: AccountType) {
	const cats = await listCategories(bid, type);
	const tree = buildTree(cats).map((p) => ({
		_id: p._id.toHexString(),
		name: p.name,
		icon: p.icon,
		color: p.color,
		children: p.children.map((c) => ({ _id: c._id.toHexString(), name: c.name }))
	}));
	const lookup: Record<string, { name: string; parent: string | null; icon: string; color: string }> = {};
	for (const p of tree) {
		lookup[p._id] = { name: p.name, parent: null, icon: p.icon, color: p.color };
		for (const c of p.children) lookup[c._id] = { name: c.name, parent: p.name, icon: p.icon, color: p.color };
	}
	return { tree, lookup };
}

/** A parent id expands to itself plus all its subcategories. */
export function expandCategory(tree: { _id: string; children: { _id: string }[] }[], id: string | null): ObjectId[] | undefined {
	if (!id || !ObjectId.isValid(id)) return undefined;
	const p = tree.find((t) => t._id === id);
	return [id, ...(p?.children.map((c) => c._id) ?? [])].map((x) => new ObjectId(x));
}
