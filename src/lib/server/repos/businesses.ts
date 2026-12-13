import { collections, ObjectId, tenant, type Business } from '../db';
import { seedDefaultCategories } from './categories';

export function slugify(name: string) {
	return (
		name
			.toLowerCase()
			.normalize('NFKD')
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 40) || 'business'
	);
}

export async function createBusiness(
	ownerId: ObjectId,
	input: { name: string; currency?: string; reportName?: string }
): Promise<Business> {
	const { businesses, memberships } = await collections();
	const base = slugify(input.name);
	let slug = base;
	for (let i = 2; await businesses.findOne({ slug }); i++) slug = `${base}-${i}`;
	const business: Business = {
		_id: new ObjectId(),
		name: input.name.trim(),
		slug,
		currency: input.currency ?? 'USD',
		reportName: input.reportName?.trim() || input.name.trim(),
		createdAt: new Date()
	};
	await businesses.insertOne(business);
	await memberships.insertOne({ _id: new ObjectId(), businessId: business._id, userId: ownerId, role: 'owner' });
	await seedDefaultCategories(business._id);
	return business;
}

export async function businessesForUser(userId: ObjectId) {
	const { memberships, businesses } = await collections();
	const ms = await memberships.find({ userId }).toArray();
	const list = await businesses.find({ _id: { $in: ms.map((m) => m.businessId) } }).sort({ name: 1 }).toArray();
	return list.map((b) => ({ ...b, role: ms.find((m) => m.businessId.equals(b._id))!.role }));
}

/** Returns the business only if the user is a member — the single gate for all /b/[slug] routes. */
export async function businessForMember(slug: string, userId: ObjectId) {
	const { businesses, memberships } = await collections();
	const business = await businesses.findOne({ slug });
	if (!business) return null;
	const m = await memberships.findOne({ businessId: business._id, userId });
	if (!m) return null;
	return { business, role: m.role };
}

export async function updateBusiness(businessId: ObjectId, patch: Partial<Pick<Business, 'name' | 'currency' | 'reportName'>>) {
	const { businesses } = await collections();
	await businesses.updateOne({ _id: tenant(businessId) }, { $set: patch });
}

export async function listMembers(businessId: ObjectId) {
	const { memberships, users } = await collections();
	const ms = await memberships.find({ businessId: tenant(businessId) }).toArray();
	const us = await users
		.find({ _id: { $in: ms.map((m) => m.userId) } }, { projection: { passwordHash: 0 } })
		.toArray();
	return ms.map((m) => ({ ...m, user: us.find((u) => u._id.equals(m.userId))! }));
}

export async function addMemberByEmail(businessId: ObjectId, email: string) {
	const { users, memberships } = await collections();
	const user = await users.findOne({ email: email.trim().toLowerCase() });
	if (!user) throw new Error('No FreshCraft account uses that email yet. Ask them to sign up first.');
	await memberships.updateOne(
		{ businessId: tenant(businessId), userId: user._id },
		{ $setOnInsert: { _id: new ObjectId(), role: 'member' } },
		{ upsert: true }
	);
}

export async function removeMember(businessId: ObjectId, userId: ObjectId) {
	const { memberships } = await collections();
	const bid = tenant(businessId);
	const m = await memberships.findOne({ businessId: bid, userId });
	if (m?.role === 'owner') throw new Error('The owner cannot be removed.');
	await memberships.deleteOne({ businessId: bid, userId });
}

export async function audit(
	businessId: ObjectId,
	userId: ObjectId | null,
	action: string,
	entity: string,
	entityId: ObjectId | null,
	detail?: unknown
) {
	const { audit } = await collections();
	await audit.insertOne({ _id: new ObjectId(), businessId: tenant(businessId), userId, action, entity, entityId, at: new Date(), detail });
}
