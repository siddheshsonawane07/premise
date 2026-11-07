import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import type { Db } from '../src/db/client.ts';
import { PropagationQueue } from '../src/propagate/queue.ts';
import { createApp } from '../src/server.ts';
import { dropTeam, testDb } from './helpers/db.ts';
import { makeWorld, type World } from './helpers/world.ts';

// Issue #1: an agent sends an absolute path to an MCP tool, and the repo is checked out under a
// folder named like a top-level one (docs/). The root the hooks reported is stripped, not guessed.

const ROOT = '/Users/me/docs/payments';

let db: Db;
let w: World;
let server: Server;
let base = '';

async function mcp(key: string, name: string, args: Record<string, unknown>): Promise<string> {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  return res.text();
}

async function hook(key: string, route: string, body: unknown): Promise<void> {
  await fetch(`${base}${route}`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body),
  });
}

beforeAll(async () => {
  db = await testDb();
  w = await makeWorld(db);
  const app = createApp(db, loadConfig({ PREMISE_WEB_MEMBER: undefined } as NodeJS.ProcessEnv), new PropagationQueue(db));
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server?.close();
  await dropTeam(db, w.teamId);
  await db.close();
});

describe('absolute paths in MCP tools (issue #1)', () => {
  it('without a reported root, the folder-name guess keeps docs/payments/', async () => {
    const out = await mcp(w.keys.asha, 'rule_lookup', { rule: 'in-cash-load', path: `${ROOT}/src/wallet/limits.ts` });
    expect(out).toContain('docs/payments/src/wallet/limits.ts relies on this');
  });

  it('after a hook reports the cwd, the root is stripped', async () => {
    await hook(w.keys.ben, '/hooks/stop', { session_id: 'ben-1', cwd: ROOT, files: [] });
    const out = await mcp(w.keys.ben, 'rule_lookup', { rule: 'in-cash-load', path: `${ROOT}/src/wallet/limits.ts` });
    expect(out).toContain('Recorded: src/wallet/limits.ts relies on this');
  });
});
