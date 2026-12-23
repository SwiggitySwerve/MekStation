/**
 * Server reads of one pinned custom-design revision.
 *
 * A campaign unit assigned version N must launch from version N even after
 * the library saves later versions. A missing, mismatched or unreadable
 * revision reads as null so the caller can refuse before writing.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  readServerCustomCombatDefinition,
  readServerCustomCombatDefinitionVersion,
} from '@/services/units/serverCustomCombatDefinition';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import {
  getVersionRepository,
  resetVersionRepository,
} from '@/services/units/VersionRepository';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

function payload(leftArm: number): Record<string, unknown> {
  return {
    ...atlas,
    id: 'forged-inner-id',
    armor: {
      ...atlas.armor,
      allocation: { ...atlas.armor.allocation, LEFT_ARM: leftArm },
    },
  };
}

function leftArm(snapshot: unknown): unknown {
  if (
    snapshot === null ||
    typeof snapshot !== 'object' ||
    !('armor' in snapshot)
  ) {
    return undefined;
  }
  const armor = (snapshot as { armor: { allocation: Record<string, unknown> } })
    .armor;
  return armor.allocation.LEFT_ARM;
}

describe('readServerCustomCombatDefinitionVersion', () => {
  let dir: string;
  let unitRef: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'custom-revision-'));
    resetSQLiteService();
    resetUnitRepository();
    resetVersionRepository();
    getSQLiteService({ path: path.join(dir, 'units.db') }).initialize();
    const created = getUnitRepository().create({
      chassis: 'Atlas',
      variant: 'AS7-REVISION',
      data: payload(30),
    });
    if (!created.success || !created.data) throw new Error('create failed');
    unitRef = created.data.id;
    for (const armor of [10, 20]) {
      expect(
        getUnitRepository().update(unitRef, { data: payload(armor) }).success,
      ).toBe(true);
    }
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    resetVersionRepository();
    resetUnitRepository();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  it('reads each pinned revision, not the latest save', () => {
    expect(leftArm(readServerCustomCombatDefinition(unitRef))).toBe(20);
    const first = readServerCustomCombatDefinitionVersion(unitRef, 1);
    const second = readServerCustomCombatDefinitionVersion(unitRef, 2);
    expect(leftArm(first)).toBe(30);
    expect(leftArm(second)).toBe(10);
    expect(first?.id).toBe(unitRef);
    expect(second?.id).toBe(unitRef);
  });

  it.each([4, 0, -1, 1.5, Number.NaN])(
    'reads no definition for unavailable or malformed version %p',
    (version) => {
      expect(readServerCustomCombatDefinitionVersion(unitRef, version)).toBe(
        null,
      );
    },
  );

  it('reads no definition when the stored revision is not valid JSON', () => {
    getSQLiteService()
      .getDatabase()
      .prepare(
        'UPDATE unit_versions SET data = ? WHERE unit_id = ? AND version = 1',
      )
      .run('{"armor":', unitRef);
    expect(readServerCustomCombatDefinitionVersion(unitRef, 1)).toBeNull();
    expect(leftArm(readServerCustomCombatDefinitionVersion(unitRef, 2))).toBe(
      10,
    );
  });

  it('reads no definition when the repository answers another revision', () => {
    const third = getVersionRepository().getVersion(unitRef, 3);
    expect(third).not.toBeNull();
    jest.spyOn(getVersionRepository(), 'getVersion').mockReturnValue(third);
    expect(readServerCustomCombatDefinitionVersion(unitRef, 1)).toBeNull();
  });

  it('reads no definition for a deleted design or a canonical reference', () => {
    expect(
      readServerCustomCombatDefinitionVersion('atlas-as7-d', 1),
    ).toBeNull();
    expect(getUnitRepository().delete(unitRef).success).toBe(true);
    expect(readServerCustomCombatDefinitionVersion(unitRef, 1)).toBeNull();
  });
});
