import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { calculateStats } from '@/services/forces/ForceRepository.helpers';
import { resolveNodeCanonicalUnitStats } from '@/services/forces/ForceRepository.helpers.server';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  ForcePosition,
  ForceStatus,
  ForceType,
  type IAssignment,
  type IForce,
} from '@/types/force';
import { GameSide } from '@/types/gameplay';
import {
  buildForceSummaryInput,
  buildForceSummary,
} from '@/utils/gameplay/forceSummaryBuilder';

jest.mock('@/services/persistence/SQLiteService', () => ({
  getSQLiteService: () => ({
    getDatabase: () => ({ prepare: () => ({ get: () => undefined }) }),
  }),
}));

// MegaMek 48fcb2f64 BVCalculator.java:103-139 dispatches every family.
// Full pinned Java oracle: unit-loading/UL-16b/oracle/full.jsonl.
const cases = [
  ['battlearmor:achileus-light-battle-armor-wobsqd4', 150],
  ['protomechs:basilisk', 318],
  ['capital:achilles-2582', 8681],
  ['infantry:aa-jump-infantry-292nd-league-regulars', 98],
  ['vehicles:ac-2-carrier', 403],
  ['aerospace:aeshna-heavy-drone-fighter', 2032],
] as const;

function assignments(ids: readonly string[]): IAssignment[] {
  return ids.map((unitId, slot) => ({
    id: `slot-${slot}`,
    unitId,
    pilotId: null,
    position: ForcePosition.Member,
    slot,
  }));
}

function force(ids: readonly string[]): IForce {
  return {
    id: 'mixed-force',
    name: 'Mixed force',
    forceType: ForceType.Lance,
    status: ForceStatus.Active,
    childIds: [],
    assignments: assignments(ids),
    stats: {
      totalBV: 0,
      totalTonnage: 0,
      assignedPilots: 0,
      assignedUnits: ids.length,
      emptySlots: 0,
      averageSkill: null,
    },
    createdAt: '2026-11-04',
    updatedAt: '2026-11-04',
  };
}

describe('canonical force BV for every non-Mek family', () => {
  it('totals a force with BA, ProtoMechs, capital and infantry', () => {
    const stats = calculateStats(
      assignments(cases.slice(0, 4).map(([id]) => id)),
      {
        canonicalUnitStatsResolver: resolveNodeCanonicalUnitStats,
      },
    );
    expect(stats.complete).toBe(true);
    expect(stats.totalBV).toBe(9247);
    expect(stats.missingUnits).toEqual([]);
  });

  it('includes read-only designs without inventing damage, heat or tonnage', async () => {
    const ids = cases.slice(0, 4).map(([id]) => id);
    const preloadedUnits = new Map(
      ids.map((id) => [id, getNodeCanonicalUnitService().getByIdSync(id)!]),
    );
    const args = {
      side: GameSide.Player,
      force: force(ids),
      pilots: [],
      preloadedUnits,
    };
    const summary = await buildForceSummary(args);
    expect(summary).toMatchObject({
      totalBV: 9247,
      // The four-trooper squad adds no tons: its catalog `tonnage` is its size.
      totalTonnage: 4507,
      unitCount: 4,
      heatDissipation: 124,
      // Of the squad and the platoon; the other two have no battle model.
      weaponDamagePerTurnPotential: 15,
    });
    expect(summary.warnings.filter((w) => w.includes('damage'))).toHaveLength(
      1,
    );
    expect((await buildForceSummaryInput(args)).units[3].designation).toBe(
      'AA Jump Infantry 292nd League Regulars',
    );
    for (const id of [cases[1][0], cases[2][0]]) {
      expect(() => adaptUnitFromData(preloadedUnits.get(id)!)).toThrow(
        'Unsupported combat unit family',
      );
    }
  });

  it.each(cases)(
    '%s has the same Java BV in force and pre-battle totals',
    async (id, expected) => {
      const unit = getNodeCanonicalUnitService().getByIdSync(id);
      expect(unit).not.toBeNull();
      const preloadedUnits = new Map<string, IFullUnit>([[id, unit!]]);
      const args = {
        side: GameSide.Player,
        force: force([id]),
        pilots: [],
        preloadedUnits,
      };
      expect(resolveNodeCanonicalUnitStats(id)).toMatchObject({ bv: expected });
      expect((await buildForceSummaryInput(args)).units[0].battleValue).toBe(
        expected,
      );
      expect((await buildForceSummary(args)).totalBV).toBe(expected);
    },
  );
});
