// MongoDB healthcheck + first-boot setup (run by mongosh inside the mongo container).
// Exits 0 only when the replica set has a primary and auth is fully set up.
//
// First boot: no users exist, so MongoDB's localhost exception lets this script
// initiate the replica set and create the admin user; it then logs in as admin and
// creates the app and backup users. After that, unauthenticated access is refused.
const env = process.env;
const USERS = {
	admin: { user: 'freshcraft_admin', pwd: env.MONGO_ADMIN_PASSWORD, roles: ['root'] },
	app: { user: 'freshcraft_app', pwd: env.MONGO_APP_PASSWORD, roles: [{ role: 'readWrite', db: 'freshcraft' }] },
	backup: { user: 'freshcraft_backup', pwd: env.MONGO_BACKUP_PASSWORD, roles: ['backup', 'clusterMonitor', { role: 'readWrite', db: 'freshcraft' }] }
};
for (const [k, u] of Object.entries(USERS)) {
	if (!u.pwd || u.pwd.length < 24) {
		print(`MONGO_${k.toUpperCase()}_PASSWORD must be set to a long random value (openssl rand -hex 32)`);
		quit(1);
	}
}
const admin = db.getSiblingDB('admin');
const login = () => {
	try {
		return admin.auth(USERS.admin.user, USERS.admin.pwd).ok === 1;
	} catch (e) {
		return false;
	}
};
const ensure = (u) => {
	if (!admin.getUser(u.user)) admin.createUser({ user: u.user, pwd: u.pwd, roles: u.roles });
};

if (!login()) {
	try {
		rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: env.MONGO_RS_HOST || 'mongo:27017' }] });
	} catch (e) {
		if (!/already initialized|AlreadyInitialized/i.test(String(e.message) + e.codeName)) {
			print('rs.initiate: ' + e.message);
		}
	}
	for (let i = 0; i < 30 && !db.hello().isWritablePrimary; i++) sleep(1000);
	try {
		admin.createUser({ user: USERS.admin.user, pwd: USERS.admin.pwd, roles: USERS.admin.roles });
	} catch (e) {
		print('Cannot log in as freshcraft_admin and cannot create it: MONGO_ADMIN_PASSWORD does not match the existing database. ' + e.message);
		quit(1);
	}
	if (!login()) quit(1);
}
ensure(USERS.app);
ensure(USERS.backup);
quit(db.hello().isWritablePrimary ? 0 : 1);
