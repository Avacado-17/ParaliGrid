import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApiApp, getGeminiClients } from './app';
import { SEED_FARMS } from '../shared/seedData';
import type { SystemState } from '../shared/types';

async function withTestServer(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

test('backend is 100% stateless across requests and computes from waitingFarms payload', async () => {
  await withTestServer(async (baseUrl) => {
    // 1. Initial /api/state has 3 seeded farms = 20.8t
    const stateResp1 = await fetch(`${baseUrl}/api/state`);
    assert.equal(stateResp1.status, 200);
    const initial = (await stateResp1.json()) as SystemState;
    assert.equal(initial.farms.length, 3);
    assert.equal(initial.activeCluster.totalTonnes, 20.8);
    assert.equal(initial.activeCluster.unlocked, false);

    // 2. Submit preset with 3 waitingFarms -> unlocks 27.2t (4 farms)
    const unlockResp = await fetch(`${baseUrl}/api/intake-and-dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        presetKey: 'muridke4',
        waitingFarms: SEED_FARMS,
        safeOfflineFallback: true,
      }),
    });
    assert.equal(unlockResp.status, 200);
    const unlockedState = (await unlockResp.json()) as SystemState;
    assert.equal(unlockedState.farms.length, 4);
    assert.equal(unlockedState.activeCluster.totalTonnes, 27.2);
    assert.equal(unlockedState.activeCluster.unlocked, true);

    // 3. Subsequent /api/state MUST remain unchanged (no sticky global memory!)
    const stateResp2 = await fetch(`${baseUrl}/api/state`);
    const fresh = (await stateResp2.json()) as SystemState;
    assert.equal(fresh.farms.length, 3);
    assert.equal(fresh.activeCluster.totalTonnes, 20.8);

    // 4. Passing only 1 farm in waitingFarms stays below 25t threshold (14.4t)
    const singleFarmResp = await fetch(`${baseUrl}/api/intake-and-dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        presetKey: 'muridke4',
        waitingFarms: [SEED_FARMS[0]],
        safeOfflineFallback: true,
      }),
    });
    assert.equal(singleFarmResp.status, 200);
    const singleState = (await singleFarmResp.json()) as SystemState;
    assert.equal(singleState.farms.length, 2);
    assert.equal(singleState.activeCluster.totalTonnes, 14.4);
    assert.equal(singleState.activeCluster.unlocked, false);
  });
});

test('POST /api/intake-and-dispatch parses multipart audio upload + JSON stringified waitingFarms', async () => {
  await withTestServer(async (baseUrl) => {
    const form = new FormData();
    form.append('audio', new Blob([new Uint8Array(1024)], { type: 'audio/webm' }), 'voice.webm');
    form.append('waitingFarms', JSON.stringify(SEED_FARMS));
    form.append('textHint', 'Muridke 4 acre parali, 2 din mein bijai');
    form.append('safeOfflineFallback', 'true');

    const resp = await fetch(`${baseUrl}/api/intake-and-dispatch`, {
      method: 'POST',
      body: form,
    });
    assert.equal(resp.status, 200);
    const nextState = (await resp.json()) as SystemState;
    assert.equal(nextState.farms.length, 4);
    assert.equal(nextState.activeCluster.unlocked, true);
    assert.equal(nextState.activeCluster.totalTonnes, 27.2);
  });
});

test('rejects oversized audio (>3.8 MB) and malformed waitingFarms cleanly', async () => {
  await withTestServer(async (baseUrl) => {
    // 1. Oversized multipart audio > 3.8 MB -> 413
    const form = new FormData();
    form.append(
      'audio',
      new Blob([new Uint8Array(4 * 1024 * 1024)], { type: 'audio/webm' }),
      'too-big.webm'
    );
    form.append('waitingFarms', JSON.stringify(SEED_FARMS));

    const oversizedResp = await fetch(`${baseUrl}/api/intake-and-dispatch`, {
      method: 'POST',
      body: form,
    });
    assert.equal(oversizedResp.status, 413);

    // 2. Malformed waitingFarms -> 400
    const badFarmsResp = await fetch(`${baseUrl}/api/intake-and-dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        presetKey: 'muridke4',
        waitingFarms: 'not-an-array',
        safeOfflineFallback: true,
      }),
    });
    assert.equal(badFarmsResp.status, 400);
  });
});

test('getGeminiClients reads primary GEMINI_API_KEY and optional GEMINI_BACKUP_API_KEY safely', () => {
  const prevPrimary = process.env.GEMINI_API_KEY;
  const prevBackup = process.env.GEMINI_BACKUP_API_KEY;
  try {
    process.env.GEMINI_API_KEY = 'MY_GEMINI_API_KEY';
    process.env.GEMINI_BACKUP_API_KEY = '';
    assert.equal(getGeminiClients().length, 0);

    process.env.GEMINI_API_KEY = 'test-primary-key';
    process.env.GEMINI_BACKUP_API_KEY = 'test-backup-key';
    const both = getGeminiClients();
    assert.equal(both.length, 2);
    assert.equal(both[0].source, 'primary');
    assert.equal(both[1].source, 'backup');
  } finally {
    if (prevPrimary === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevPrimary;
    if (prevBackup === undefined) delete process.env.GEMINI_BACKUP_API_KEY;
    else process.env.GEMINI_BACKUP_API_KEY = prevBackup;
  }
});
