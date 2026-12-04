import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from './schema.js';

const databaseUrl = process.env.DATABASE_URL || 'file:./legacy.db';

// Create SQLite connection via libsql
const client = createClient({
  url: databaseUrl,
});

// Create Drizzle ORM instance
export const db = drizzle(client, { schema });

// Raw client (used by the test setup to apply migrations on the same
// connection the app uses)
export { client };

export default db;
