import { IDBFactory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { test } from 'node:test';

import {
  BrowserRefusalCode,
  captureBrowserStores,
  parseBrowserSnapshot,
  serializeBrowserSnapshot,
  type IBrowserStoreSnapshot,
} from '@/services/persistence/cutover/browser';
/**
 * Focused offline check for the Phase 5 browser-copy adapter. Not a Jest
 * suite (root Jest excludes browser runs); run it alone, one browser at a time:
 *
 *   node --import tsx --test scripts/phase5/browser/verifyBrowserCopy.browsercheck.ts
 *
 * The snapshot is generated here from genuine records: the real IndexedDB
 * owner writes into a fake-indexeddb factory, an in-memory Storage holds real
 * persist envelopes, and the existing capture owner reads both.
 *
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { memoryStorage } from '@/services/persistence/cutover/browser/__tests__/memoryStorage';
import {
  getIndexedDBService,
  resetIndexedDBService,
  STORES,
} from '@/services/persistence/IndexedDBService';

import { BrowserCopyPhase, verifyBrowserCopy } from './index';

const envelope = (state: unknown, version?: number): string =>
  JSON.stringify(version === undefined ? { state } : { state, version });

async function generateSnapshot(): Promise<IBrowserStoreSnapshot> {
  const factory = new IDBFactory();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', {
    value: factory,
    configurable: true,
    writable: true,
  });
  try {
    resetIndexedDBService();
    const service = getIndexedDBService();
    await service.initialize();
    await service.put(STORES.CUSTOM_UNITS, 'custom-locust', {
      id: 'custom-locust',
      version: 2,
      savedAt: new Date(Date.UTC(2026, 0, 2)),
      armor: { CT: -0, LT: NaN },
      note: undefined,
    });
    await service.put(STORES.UNIT_METADATA, 'custom-locust', {
      tags: ['scout', 'café', 'café', '\u{1F916}'],
    });
    await service.put(STORES.PILOTS, 'p1', { id: 'p1', awards: ['award-1'] });
    await service.put(STORES.CAMPAIGN_UNIT_INSTANCES, 'inst-1', {
      id: 'inst-1',
      designVersion: 2,
      armor: { CT: 9 },
    });
    service.close();
    resetIndexedDBService();
  } finally {
    if (previous) Object.defineProperty(globalThis, 'indexedDB', previous);
    else delete (globalThis as { indexedDB?: unknown }).indexedDB;
  }
  const storage = memoryStorage({
    'campaign-store': envelope({ cachedCampaignKey: null }, 0),
    'campaign-c1': envelope({ id: 'c1', schemaVersion: 1, name: 'Kïtt' }),
    'campaign-roster-store': envelope({ pilots: [{ id: 'p1' }] }, 1),
    'megamek-unit-draft-7': envelope({ id: 'draft-7', isModified: true }, 0),
    'mekstation-appearance': 'line one\r\nline two\u0000\t \u{1F916} ',
  });
  const result = await captureBrowserStores(
    { localStorage: storage, indexedDB: factory },
    { now: () => '2026-12-14T12:00:00.000Z' },
  );
  if (!result.ok) throw new Error('Snapshot generation was refused');
  return result.snapshot;
}

/** An independently read copy, as the controller reads each backup. */
function readCopy(snapshot: IBrowserStoreSnapshot): IBrowserStoreSnapshot {
  const parsed = parseBrowserSnapshot(serializeBrowserSnapshot(snapshot));
  if (!parsed.ok) throw new Error('Backup copy did not parse');
  return parsed.snapshot;
}

function recordCount(snapshot: IBrowserStoreSnapshot): number {
  return (
    snapshot.localStorage.entries.length +
    snapshot.databases.reduce(
      (sum, db) =>
        sum + db.stores.reduce((s, store) => s + store.records.length, 0),
      0,
    )
  );
}

function profileDirectories(): string[] {
  return readdirSync(tmpdir()).filter((name) =>
    name.startsWith('mekstation-phase5-copy-'),
  );
}

test('restores two independent copies byte-exact after a real re-open', async () => {
  const snapshot = await generateSnapshot();
  assert.ok(recordCount(snapshot) >= 9, 'generated snapshot holds records');
  assert.ok(snapshot.databases.some((db) => db.present));
  const values = [
    ...snapshot.localStorage.entries.map((entry) => entry.value),
    ...snapshot.databases.flatMap((db) =>
      db.stores.flatMap((store) => store.records.map((r) => r.value)),
    ),
  ].join('\n');
  for (const hard of [
    '\r\n',
    '\u0000',
    'e\u0301',
    '\u{1F916}',
    '"-0"',
    '"NaN"',
  ]) {
    assert.ok(
      values.includes(hard),
      `snapshot carries ${JSON.stringify(hard)}`,
    );
  }
  const directoriesBefore = profileDirectories();

  for (const copy of [readCopy(snapshot), readCopy(snapshot)]) {
    const phases: BrowserCopyPhase[] = [];
    const report = await verifyBrowserCopy(copy, {
      onPhase: (phase) => phases.push(phase),
    });
    assert.deepEqual(report.refusals, []);
    assert.deepEqual(report.differences, []);
    assert.equal(report.expectedProof, snapshot.proof);
    assert.equal(report.actualProof, snapshot.proof);
    assert.deepEqual(report.actualCounts, report.expectedCounts);
    assert.equal(report.exact, true);
    assert.deepEqual(phases, [
      BrowserCopyPhase.Validated,
      BrowserCopyPhase.Launched,
      BrowserCopyPhase.Staged,
      BrowserCopyPhase.Closed,
      BrowserCopyPhase.Reopened,
      BrowserCopyPhase.Reconciled,
    ]);
  }
  assert.deepEqual(profileDirectories(), directoriesBefore);
});

test('refuses malformed and tampered snapshots before any browser launch', async () => {
  const snapshot = await generateSnapshot();
  const firstEntry = snapshot.localStorage.entries[0];
  const tamperedValue = {
    ...snapshot,
    localStorage: {
      ...snapshot.localStorage,
      entries: [
        { ...firstEntry, value: `${firstEntry.value} ` },
        ...snapshot.localStorage.entries.slice(1),
      ],
    },
  };
  const tamperedProof = { ...snapshot, proof: '0'.repeat(64) };
  const wrongFormat = { ...snapshot, formatVersion: 2 };
  const brokenShape = { ...snapshot, databases: 'not-an-array' };

  const cases: [string, unknown, BrowserRefusalCode][] = [
    ['null', null, BrowserRefusalCode.InvalidSnapshot],
    ['empty object', {}, BrowserRefusalCode.InvalidSnapshot],
    ['wrong format version', wrongFormat, BrowserRefusalCode.InvalidSnapshot],
    ['broken shape', brokenShape, BrowserRefusalCode.InvalidSnapshot],
    ['tampered value', tamperedValue, BrowserRefusalCode.ProofMismatch],
    ['tampered proof', tamperedProof, BrowserRefusalCode.ProofMismatch],
  ];
  for (const [label, input, code] of cases) {
    const phases: BrowserCopyPhase[] = [];
    const report = await verifyBrowserCopy(input as IBrowserStoreSnapshot, {
      onPhase: (phase) => phases.push(phase),
    });
    assert.equal(report.exact, false, label);
    assert.equal(report.actualProof, null, label);
    assert.ok(report.refusals.length > 0, label);
    assert.ok(
      report.refusals.every((refusal) => refusal.code === code),
      `${label}: ${report.refusals.map((r) => r.code).join(',')}`,
    );
    assert.deepEqual(phases, [], `${label} must not launch a browser`);
  }
});
