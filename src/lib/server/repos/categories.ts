import { collections, ObjectId, tenant, type AccountType, type Category } from '../db';

type Seed = { name: string; icon: string; color: string; subs?: string[] };

/** A standard small-business chart of expense categories (similar to what most bookkeeping tools ship). */
export const DEFAULT_EXPENSE_CATEGORIES: Seed[] = [
	{ name: 'Advertising', icon: 'megaphone', color: '#E5506A' },
	{ name: 'Car & Truck Expenses', icon: 'truck', color: '#C2577F', subs: ['Gas', 'Mileage', 'Repairs', 'Vehicle Insurance', 'Vehicle Licensing'] },
	{ name: 'Contractors', icon: 'people', color: '#9B59B6' },
	{ name: 'Education and Training', icon: 'cap', color: '#5B6CCF' },
	{ name: 'Employee Benefits', icon: 'heart', color: '#D9534F', subs: ['Accident Insurance', 'Health Insurance', 'Life Insurance'] },
	{ name: 'Meals & Entertainment', icon: 'cup', color: '#E67E22', subs: ['Entertainment', 'Restaurants/Dining'] },
	{ name: 'Office Expenses & Postage', icon: 'printer', color: '#2F80ED', subs: ['Hardware', 'Office Supplies', 'Packaging', 'Postage', 'Printing', 'Shipping & Couriers', 'Software'] },
	{ name: 'Other Expenses', icon: 'shapes', color: '#E9A64B', subs: ['Bank Fees', 'Business Insurance', 'Commissions', 'Depreciation', 'Interest - Mortgage', 'Interest - Other', 'Online Services', 'Reference Materials', 'Repairs & Maintenance', 'Subscriptions/Dues/Memberships', 'Taxes & Licenses', 'Wages'] },
	{ name: 'Personal', icon: 'user', color: '#7F8C8D' },
	{ name: 'Professional Services', icon: 'briefcase', color: '#16A085', subs: ['Accounting', 'Legal Fees'] },
	{ name: 'Rent or Lease', icon: 'building', color: '#8E6E53', subs: ['Equipment', 'Machinery', 'Office Space', 'Vehicles'] },
	{ name: 'Supplies', icon: 'box', color: '#27AE60' },
	{ name: 'Travel', icon: 'plane', color: '#2D9CDB', subs: ['Airfare', 'Hotel/Lodging/Accommodation', 'Taxi & Parking'] },
	{ name: 'Utilities', icon: 'bolt', color: '#F2C94C', subs: ['Gas & Electrical', 'Phone'] }
];

export const DEFAULT_INCOME_CATEGORIES: Seed[] = [{ name: 'Sales', icon: 'cash', color: '#3A8A2E', subs: ['Other Income'] }];
export const DEFAULT_COGS_CATEGORIES: Seed[] = [{ name: 'Cost of Goods Sold', icon: 'tag', color: '#6C7A89' }];

const SUBTYPE: Record<AccountType, string> = {
	income: 'Income',
	cogs: 'Cost of Goods Sold',
	expense: 'Operating Expense'
};

export async function seedDefaultCategories(businessId: ObjectId) {
	const { categories } = await collections();
	const bid = tenant(businessId);
	if (await categories.countDocuments({ businessId: bid }, { limit: 1 })) return;
	const docs: Category[] = [];
	const add = (type: AccountType, seeds: Seed[]) =>
		seeds.forEach((s, i) => {
			const parent: Category = {
				_id: new ObjectId(),
				businessId: bid,
				accountType: type,
				subType: SUBTYPE[type],
				name: s.name,
				parentId: null,
				icon: s.icon,
				color: s.color,
				sort: i
			};
			docs.push(parent);
			(s.subs ?? []).forEach((sub, j) =>
				docs.push({ ...parent, _id: new ObjectId(), name: sub, parentId: parent._id, sort: j })
			);
		});
	add('income', DEFAULT_INCOME_CATEGORIES);
	add('cogs', DEFAULT_COGS_CATEGORIES);
	add('expense', DEFAULT_EXPENSE_CATEGORIES);
	await categories.insertMany(docs);
}

export async function listCategories(businessId: ObjectId, accountType?: AccountType) {
	const { categories } = await collections();
	const q: Record<string, unknown> = { businessId: tenant(businessId) };
	if (accountType) q.accountType = accountType;
	return categories.find(q).sort({ sort: 1, name: 1 }).toArray();
}

export type CategoryNode = Category & { children: Category[] };

export function buildTree(cats: Category[]): CategoryNode[] {
	const parents = cats
		.filter((c) => !c.parentId)
		.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
		.map((p) => ({ ...p, children: [] as Category[] }));
	const byId = new Map(parents.map((p) => [p._id.toHexString(), p]));
	for (const c of cats) {
		if (c.parentId) byId.get(c.parentId.toHexString())?.children.push(c);
	}
	for (const p of parents) p.children.sort((a, b) => a.name.localeCompare(b.name));
	return parents;
}

const norm = (s: string) => s.trim().toLowerCase();

/** "Advertising (general)" or "" means the parent category itself. */
export function isGeneralSub(parent: string, sub: string) {
	const s = norm(sub);
	return s === '' || s === norm(parent) || s === `${norm(parent)} (general)`;
}

const PARENT_STYLE = new Map(
	[...DEFAULT_EXPENSE_CATEGORIES, ...DEFAULT_INCOME_CATEGORIES, ...DEFAULT_COGS_CATEGORIES].map((s) => [norm(s.name), s])
);

/**
 * Find (or create) the category for a parent/sub pair. Used by CSV import and integrations,
 * so new subcategories show up automatically. Takes an optional cache for bulk use.
 */
export async function resolveCategory(
	businessId: ObjectId,
	accountType: AccountType,
	parentName: string,
	subName = '',
	cache?: Map<string, ObjectId>
): Promise<ObjectId> {
	const bid = tenant(businessId);
	const key = `${accountType}|${norm(parentName)}|${isGeneralSub(parentName, subName) ? '' : norm(subName)}`;
	const hit = cache?.get(key);
	if (hit) return hit;

	const { categories } = await collections();
	const all = await categories.find({ businessId: bid, accountType }).toArray();
	let parent = all.find((c) => !c.parentId && norm(c.name) === norm(parentName));
	if (!parent) {
		const style = PARENT_STYLE.get(norm(parentName));
		parent = {
			_id: new ObjectId(),
			businessId: bid,
			accountType,
			subType: SUBTYPE[accountType],
			name: parentName.trim(),
			parentId: null,
			icon: style?.icon ?? 'shapes',
			color: style?.color ?? '#7F8C8D',
			sort: style ? [...PARENT_STYLE.keys()].indexOf(norm(parentName)) : 999
		};
		await categories.insertOne(parent);
	}
	let id = parent._id;
	if (!isGeneralSub(parentName, subName)) {
		let sub = all.find((c) => c.parentId?.equals(parent!._id) && norm(c.name) === norm(subName));
		if (!sub) {
			sub = { ...parent, _id: new ObjectId(), name: subName.trim(), parentId: parent._id, sort: 0 };
			await categories.insertOne(sub);
		}
		id = sub._id;
	}
	cache?.set(key, id);
	return id;
}

export async function createCategory(
	businessId: ObjectId,
	input: { name: string; accountType: AccountType; parentId: ObjectId | null }
) {
	const { categories } = await collections();
	const bid = tenant(businessId);
	let icon = 'shapes';
	let color = '#7F8C8D';
	if (input.parentId) {
		const p = await categories.findOne({ _id: input.parentId, businessId: bid });
		if (!p) throw new Error('Parent category not found');
		icon = p.icon;
		color = p.color;
	}
	const doc: Category = {
		_id: new ObjectId(),
		businessId: bid,
		accountType: input.accountType,
		subType: SUBTYPE[input.accountType],
		name: input.name.trim(),
		parentId: input.parentId,
		icon,
		color,
		sort: 999
	};
	await categories.insertOne(doc);
	return doc;
}

export async function renameCategory(businessId: ObjectId, id: ObjectId, name: string) {
	const { categories } = await collections();
	await categories.updateOne({ _id: id, businessId: tenant(businessId) }, { $set: { name: name.trim() } });
}

/** Delete only when unused; otherwise refuse so books never lose their category. */
export async function deleteCategory(businessId: ObjectId, id: ObjectId) {
	const { categories, expenses, income, recurring } = await collections();
	const bid = tenant(businessId);
	const ids = [id, ...(await categories.find({ businessId: bid, parentId: id }).map((c) => c._id).toArray())];
	const used =
		(await expenses.countDocuments({ businessId: bid, categoryId: { $in: ids } }, { limit: 1 })) +
		(await income.countDocuments({ businessId: bid, categoryId: { $in: ids } }, { limit: 1 })) +
		(await recurring.countDocuments({ businessId: bid, categoryId: { $in: ids } }, { limit: 1 }));
	if (used) throw new Error('This category is in use. Move its entries to another category first.');
	await categories.deleteMany({ businessId: bid, _id: { $in: ids } });
}
