import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import * as adapterFields from '@/engine/adapters/CompendiumAdapter.fields';
import * as adapterUnitIdentity from '@/engine/adapters/CompendiumAdapter.unitIdentity';
import { isBattleMechLikeUnitType } from '@/utils/gameplay/movement/terrainPsrTriggers';
import {
  isLamUnitType,
  isMekFamilyUnitTypeKey,
  isMekUnitType,
  isQuadMekStandUpUnitType,
  isQuadVeeUnitType,
  isTripodMekUnitType,
  normalizedKey,
} from '@/utils/unit/mekUnitTypeTokens';

describe('mekUnitTypeTokens (shared pure token normalization and Mek identity owner)', () => {
  it('normalizes string tokens and returns empty string for non-strings', () => {
    expect(normalizedKey('BattleMech')).toBe('battlemech');
    expect(normalizedKey('Land-Air Mech')).toBe('landairmech');
    expect(normalizedKey('Tripod_Mek')).toBe('tripodmek');
    expect(normalizedKey('Quad-Omni-Mek')).toBe('quadomnimek');
    expect(normalizedKey('')).toBe('');
    expect(normalizedKey(undefined)).toBe('');
    expect(normalizedKey(null)).toBe('');
    expect(normalizedKey(42)).toBe('');
    expect(normalizedKey({})).toBe('');
  });

  it('classifies each Mek-family token group and their combined union', () => {
    const groups = {
      mek: [
        'battlemech',
        'battlemek',
        'mech',
        'mek',
        'omnimech',
        'omnimek',
        'industrialmech',
        'industrialmek',
      ],
      lam: ['lam', 'landairmek', 'landairmech'],
      quadvee: ['quadvee'],
      quad: ['quad', 'quadmech', 'quadmek', 'quadomnimech', 'quadomnimek'],
      tripod: [
        'tripod',
        'tripodmech',
        'tripodmek',
        'tripodomnimech',
        'tripodomnimek',
      ],
    } as const;

    for (const key of groups.mek) {
      expect(isMekUnitType(key)).toBe(true);
      expect(isMekFamilyUnitTypeKey(key)).toBe(true);
    }
    for (const key of groups.lam) {
      expect(isLamUnitType(key)).toBe(true);
      expect(isMekFamilyUnitTypeKey(key)).toBe(true);
    }
    for (const key of groups.quadvee) {
      expect(isQuadVeeUnitType(key)).toBe(true);
      expect(isMekFamilyUnitTypeKey(key)).toBe(true);
    }
    for (const key of groups.quad) {
      expect(isQuadMekStandUpUnitType(key)).toBe(true);
      expect(isMekFamilyUnitTypeKey(key)).toBe(true);
    }
    for (const key of groups.tripod) {
      expect(isTripodMekUnitType(key)).toBe(true);
      expect(isMekFamilyUnitTypeKey(key)).toBe(true);
    }

    for (const nonMek of [
      '',
      'vehicle',
      'tank',
      'vtol',
      'protomech',
      'quadprotomech',
      'battlearmor',
      'quadbattlearmor',
      'infantry',
      'aero',
      'smallcraft',
      'dropship',
    ]) {
      expect(isMekFamilyUnitTypeKey(nonMek)).toBe(false);
    }
  });

  it('preserves exact exports through CompendiumAdapter facades', () => {
    expect(adapterFields.normalizedKey).toBe(normalizedKey);
    expect(adapterUnitIdentity.isMekUnitType).toBe(isMekUnitType);
    expect(adapterUnitIdentity.isLamUnitType).toBe(isLamUnitType);
    expect(adapterUnitIdentity.isQuadVeeUnitType).toBe(isQuadVeeUnitType);
    expect(adapterUnitIdentity.isQuadMekStandUpUnitType).toBe(
      isQuadMekStandUpUnitType,
    );
    expect(adapterUnitIdentity.isTripodMekUnitType).toBe(isTripodMekUnitType);
  });

  it('preserves legacy omitted unitType semantics in isBattleMechLikeUnitType', () => {
    expect(isBattleMechLikeUnitType(undefined)).toBe(true);
    expect(isBattleMechLikeUnitType('')).toBe(false);

    for (const sample of [
      'BattleMech',
      'Quad-Mech',
      'QuadVee',
      'Tripod_Mek',
      'Land-Air Mech',
      'Vehicle',
      'QuadProtoMech',
      'QuadBattleArmor',
    ]) {
      expect(isBattleMechLikeUnitType(sample)).toBe(
        isMekFamilyUnitTypeKey(normalizedKey(sample)),
      );
    }
  });

  it('keeps pure owner and movement PSR modules free of engine imports', () => {
    const repoRoot = process.cwd();
    const files = [
      'packages/engine/src/utils/unit/mekUnitTypeTokens.ts',
      'packages/engine/src/utils/gameplay/movement/terrainPsrTriggers.ts',
      'packages/engine/src/utils/gameplay/movement/runningDamagePsr.ts',
    ];
    for (const relativePath of files) {
      const source = readFileSync(path.join(repoRoot, relativePath), 'utf8');
      expect(source).not.toMatch(/from\s+['"]@\/engine\//);
      expect(source).not.toMatch(/from\s+['"][^'"]*\/engine\//);
    }
  });
});
