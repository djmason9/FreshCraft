import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

/**
 * In `npm run dev`, load .env into process.env (the server reads process.env directly).
 * ORIGIN and PORT describe the deployed server, so dev keeps localhost defaults.
 * Production (Docker) gets .env through compose's env_file instead.
 */
function loadDevEnv() {
	if (!existsSync('.env')) return;
	for (const [k, v] of Object.entries(parseEnv(readFileSync('.env', 'utf8')))) {
		if (k === 'ORIGIN' || k === 'PORT' || process.env[k] !== undefined) continue;
		process.env[k] = v;
	}
}

export default defineConfig(({ command, mode }) => {
	if (command === 'serve' && mode !== 'test') loadDevEnv();
	return {
		plugins: [
			sveltekit({
				adapter: adapter({ precompress: true }),
				// Only FreshCraft's own scripts can run (inline ones get a per-request nonce),
				// nothing can be framed, and forms/requests can only go back to this server.
				csp: {
					mode: 'auto',
					directives: {
						'default-src': ['self'],
						'script-src': ['self'],
						'style-src': ['self', 'unsafe-inline'], // Svelte style: directives + chart tooltips
						'img-src': ['self', 'data:', 'blob:'],
						'font-src': ['self'],
						'connect-src': ['self'],
						'worker-src': ['self'],
						'manifest-src': ['self'],
						'frame-src': ['self'], // receipt PDF preview
						'object-src': ['none'],
						'base-uri': ['self'],
						'form-action': ['self'],
						'frame-ancestors': ['none']
					}
				}
			})
		],
		test: {
			include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
			environment: 'node',
			testTimeout: 60_000,
			hookTimeout: 120_000
		}
	};
});
