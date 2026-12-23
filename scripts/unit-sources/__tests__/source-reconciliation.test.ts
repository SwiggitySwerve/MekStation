/**
 * Exact source/load accounting; collisions never remove source rows. Port of
 * test_source_reconciliation.py.
 */
import type { JsonValue } from '../../unit-conversion/json';

import exclusionTable from '../../megameklab-conversion/source-load-exclusions.json';
import { reconcileInventory } from '../source-reconciliation';

const ENTRY = {
  path: 'data/mekfiles/meks/A.mtf',
  sha256: 'a'.repeat(64),
  kind: 'source',
  format: 'mtf',
};
const LOAD = {
  path: 'meks/A.mtf',
  sha256: 'a'.repeat(64),
  status: 'loaded',
  entityClass: 'megamek.BipedMek',
  chassis: 'Atlas',
  model: '',
};

function report(
  loads: readonly JsonValue[] = [LOAD],
  exclusions: JsonValue = [],
  entries = [ENTRY],
) {
  return reconcileInventory({ entries }, loads, exclusions);
}

describe('source reconciliation', () => {
  it('keeps the loaded identity and counts', () => {
    const result = report();
    expect(result.rows[0]?.designIdentity).toEqual([
      'megamek.BipedMek',
      'Atlas',
      '',
    ]);
    expect(result.byFamily.get('meks')?.loaded).toBe(1);
    expect(result.byClass.get('megamek.BipedMek')?.uniqueDesigns).toBe(1);
    expect(result.totals.archiveMembers).toBe(0);
    const stageFailure = { stage: 'construction', message: 'later failure' };
    const row = report([{ ...LOAD, stageFailure }]).rows[0];
    expect(row?.status).toBe('loaded');
    expect(row?.stageFailure).toEqual(stageFailure);
  });

  it.each<[string, JsonValue[]]>([
    ['Missing load', []],
    ['Extra load', [LOAD, { ...LOAD, path: 'meks/B.mtf' }]],
    ['Hash mismatch', [{ ...LOAD, sha256: 'b'.repeat(64) }]],
  ])('fails closed: %s', (message, loads) => {
    expect(() => report(loads)).toThrow(message);
  });

  it('names an excluded folder and a pending BFS file', () => {
    const entries = [
      ENTRY,
      { ...ENTRY, path: 'data/mekfiles/ge/A.blk', format: 'blk' },
      { ...ENTRY, path: 'data/mekfiles/vehicles/A.bfs', format: 'bfs' },
    ];
    const result = report(
      [LOAD],
      [
        {
          prefix: 'ge/',
          reason: 'Owner exclusion',
          status: 'excluded',
          entityClass: 'GunEmplacement',
        },
        {
          path: 'vehicles/A.bfs',
          reason: 'Owner scope unresolved',
          status: 'pending',
        },
      ],
      entries,
    );
    expect(result.totals.excluded).toBe(1);
    expect(result.totals.pending).toBe(1);
    expect(result.byFamily.get('battlefield-support-pending')?.pending).toBe(1);
  });

  it('excludes all six pinned battlefield support files (owner ruling 2026-11-02 item 4)', () => {
    const bfs = [
      'battlearmor/3058Uu/Elemental Battle Armor [MG] (Sqd5).bfs',
      'battlefieldsupport/Heavy Emplacement.bfs',
      'infantry/TW/IS Platoons/Foot Platoon (Rifle).bfs',
      'vehicles/3039u/Maxim Heavy Hover Transport.bfs',
      'vehicles/3039u/Mobile Long Tom LT-MOB-25.bfs',
      'vehicles/Rec Guides ilClan/Vol 29/Browning Mobile HQ.bfs',
    ];
    const folders = ['ge/A.blk', 'advancedbuildings/A.blk', 'handheld/A.blk'];
    const entries = [
      ENTRY,
      ...[...bfs, ...folders].map((name) => ({
        ...ENTRY,
        path: `data/mekfiles/${name}`,
        format: name.split('.').at(-1) ?? '',
      })),
    ];
    const result = report([LOAD], exclusionTable, entries);
    expect(result.totals.pending).toBe(0);
    expect(result.totals.excluded).toBe(9);
    expect(result.byFamily.has('battlefield-support-pending')).toBe(false);
    for (const name of bfs) {
      const row = result.rows.find((r) => r.path === `data/mekfiles/${name}`);
      expect(row?.status).toBe('excluded');
      expect(row?.family).toBe(name.split('/')[0]);
      expect(row?.reason).toContain('2026-11-02');
    }
    expect(
      result.rows
        .filter((r) => String(r.path).endsWith('A.mtf'))
        .map((r) => r.status),
    ).toEqual(['loaded']);
  });

  it('collapses only exact loaded identities', () => {
    const entries = [ENTRY, { ...ENTRY, path: 'data/mekfiles/meks/B.mtf' }];
    const second = { ...LOAD, path: 'data/mekfiles/meks/B.mtf' };
    const result = report([LOAD, second], [], entries);
    expect(result.totals.loaded).toBe(2);
    expect(result.totals.uniqueDesigns).toBe(1);
    expect(result.duplicateDesigns[0]?.sourceRows).toHaveLength(2);
    expect(
      report([LOAD, { ...second, model: 'Prime' }], [], entries).totals
        .uniqueDesigns,
    ).toBe(2);
  });

  it('requires and keeps the reason of a failed load', () => {
    const failed = { ...LOAD, status: 'failed' };
    const result = report([{ ...failed, failure: { message: 'bad source' } }]);
    expect(result.totals.failed).toBe(1);
    expect(result.totals.uniqueDesigns).toBe(0);
    expect(result.rows[0]?.reason).toEqual({ message: 'bad source' });
    expect(() => report([failed])).toThrow('reason');
  });

  it.each<JsonValue>([
    { ...LOAD, status: 'unknown' },
    { ...LOAD, chassis: null },
    { ...LOAD, sha256: null },
    { ...LOAD, path: '../meks/A.mtf' },
  ])('rejects the load row %j', (row) => {
    expect(() => report([row])).toThrow(Error);
  });

  it('does not let duplicate rows or exclusions hide coverage', () => {
    expect(() => report([LOAD, LOAD])).toThrow('Duplicate load');
    expect(() =>
      report(
        [LOAD],
        [{ prefix: 'typo/', reason: 'mistake', status: 'excluded' }],
      ),
    ).toThrow('Unused exclusion');
    expect(() =>
      report(
        [{ ...LOAD, sha256: 'b'.repeat(64) }],
        [{ prefix: 'meks/', reason: 'scope', status: 'excluded' }],
      ),
    ).toThrow('Hash mismatch');
  });

  it('keeps the origin of an explicitly exempted extra row', () => {
    const result = report(
      [LOAD, { ...LOAD, path: 'other/B.mtf' }],
      [{ path: 'other/B.mtf', status: 'excluded', reason: 'Recorded extra' }],
    );
    expect(result.totals.excluded).toBe(1);
    expect(result.rows[1]?.inventoryPresent).toBe(false);
  });
});
