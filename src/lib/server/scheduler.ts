import cron from 'node-cron';
import { config } from './config';
import { runDueRecurring } from './recurring';
import { todayISO } from '../dates';

let started = false;

/** In-process jobs: recurring expenses (hourly) and integration sync (nightly). */
export function startScheduler() {
	if (started || !config.cronEnabled || process.env.VITEST) return;
	started = true;
	const recurring = async () => {
		try {
			const n = await runDueRecurring(todayISO());
			if (n) console.log(`[recurring] created ${n} expense(s)`);
		} catch (e) {
			console.error('[recurring] failed', e);
		}
	};
	cron.schedule('5 * * * *', recurring);
	setTimeout(recurring, 5_000);
	cron.schedule('30 3 * * *', async () => {
		try {
			const { syncAllIntegrations } = await import('./integrations/sync');
			await syncAllIntegrations();
		} catch (e) {
			console.error('[integrations] nightly sync failed', e);
		}
	});
}
