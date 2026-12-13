/** Convert Mongo docs (ObjectId, Date) to plain JSON-safe values for page data. */
export function plain<T>(v: T): Plain<T> {
	return JSON.parse(JSON.stringify(v, (_k, val) => (val && typeof val === 'object' && val._bsontype === 'ObjectId' ? String(val) : val)));
}

type Plain<T> = T extends { _bsontype: 'ObjectId' }
	? string
	: T extends Date
		? string
		: T extends (infer U)[]
			? Plain<U>[]
			: T extends object
				? { [K in keyof T]: Plain<T[K]> }
				: T;
