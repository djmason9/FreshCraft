import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { closeDb } from '../src/lib/server/db';

let rs: MongoMemoryReplSet | undefined;

export async function startDb() {
	rs = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
	process.env.MONGO_URL = rs.getUri(`fc_test_${Date.now()}`);
}

export async function stopDb() {
	await closeDb();
	await rs?.stop();
}
