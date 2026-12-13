/**
 * Runtime configuration, read from process.env.
 * Shared by the SvelteKit server and the CLI scripts (seed, backup status), so it
 * deliberately does not depend on SvelteKit's env modules.
 */
function str(name: string, fallback?: string): string {
	const v = process.env[name];
	if (v === undefined || v === '') {
		if (fallback !== undefined) return fallback;
		throw new Error(`Missing required environment variable ${name}`);
	}
	return v;
}

const isProd = () => process.env.NODE_ENV === 'production';

export const config = {
	get mongoUrl() {
		return str('MONGO_URL', isProd() ? undefined : 'mongodb://127.0.0.1:27017/freshcraft?replicaSet=rs0&directConnection=true');
	},
	/** 32+ char secret used to encrypt integration tokens and 2FA secrets (AES-256-GCM). */
	get encryptionKey() {
		return str('ENCRYPTION_KEY', isProd() ? undefined : 'dev-only-insecure-key-change-me-0000');
	},
	/** Public URL of this install, used for OAuth redirects. */
	get publicUrl() {
		return str('ORIGIN', 'http://localhost:5173');
	},
	/**
	 * Sign-ups: by default only the very first account can sign up (the owner).
	 * Set ALLOW_SIGNUP=true to let anyone with the URL create an account.
	 * Add people to a business from Settings → People instead.
	 */
	get openSignup() {
		return process.env.ALLOW_SIGNUP === 'true';
	},
	get etsyClientId() {
		return process.env.ETSY_API_KEY ?? '';
	},
	get etsySharedSecret() {
		return process.env.ETSY_SHARED_SECRET ?? '';
	},
	get cronEnabled() {
		return (process.env.CRON_ENABLED ?? 'true') !== 'false';
	}
};

/** Refuse to start a production server with weak or missing security settings. */
export function assertProductionConfig() {
	if (!isProd() || process.env.FRESHCRAFT_SKIP_CONFIG_CHECK === 'true') return;
	const problems: string[] = [];
	const key = process.env.ENCRYPTION_KEY ?? '';
	if (key.length < 32 || /change-me|example/i.test(key)) problems.push('ENCRYPTION_KEY must be a random string of at least 32 characters (openssl rand -base64 48).');
	const origin = process.env.ORIGIN ?? '';
	if (!/^https:\/\//.test(origin) && process.env.ALLOW_INSECURE_HTTP !== 'true')
		problems.push('ORIGIN must be an https:// URL (put FreshCraft behind HTTPS, e.g. Caddy).');
	if (/example\.com/.test(origin)) problems.push('ORIGIN is still the example value.');
	const mongo = process.env.MONGO_URL ?? '';
	if (!/^mongodb(\+srv)?:\/\/[^/@]+:[^/@]+@/.test(mongo)) problems.push('MONGO_URL must include a username and password (MongoDB auth must be on).');
	if (problems.length) {
		throw new Error('FreshCraft will not start with an insecure configuration:\n  - ' + problems.join('\n  - '));
	}
}
