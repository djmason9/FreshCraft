import type { Business, User } from '#lib/server/db.ts';

declare global {
	namespace App {
		interface Locals {
			user: Omit<User, 'passwordHash'> | null;
			sessionToken: string | null;
		}
		interface Error {
			message: string;
		}
	}
}

export {};
