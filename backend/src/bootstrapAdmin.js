import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { recordAudit } from './audit.js';
import { closePool, getPool, withTransaction } from './db.js';
import { hashPassword } from './security.js';

async function main() {
  const rl = readline.createInterface({ input, output });
  try {
    const rawUsername = await rl.question('Initial administrator username: ');
    const username = rawUsername.trim().toLowerCase();
    const password = await rl.question('Initial administrator password (12+ characters): ');
    const confirmation = await rl.question('Confirm password: ');

    if (!username || username.length < 2) {
      throw new Error('Username must be at least 2 characters.');
    }
    if (password.length < 12 || password !== confirmation) {
      throw new Error('Password must be at least 12 characters and both entries must match.');
    }

    await withTransaction(getPool(), async (client) => {
      const existing = await client.query('SELECT id FROM admin_accounts LIMIT 1');
      if (existing.rowCount > 0) {
        throw new Error('An administrator already exists; bootstrap is one-time.');
      }
      const id = crypto.randomUUID();
      const passwordHash = await hashPassword(password);
      await client.query(
        'INSERT INTO admin_accounts (id, username, password_hash, is_active) VALUES ($1, $2, $3, true)',
        [id, username, passwordHash],
      );
      await recordAudit(client, {
        actorType: 'admin',
        actorId: id,
        action: 'admin.bootstrap',
        resourceType: 'admin',
        resourceId: id,
      });
    });

    console.log('Initial administrator created.');
  } finally {
    rl.close();
    await closePool();
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exitCode = 1;
});
