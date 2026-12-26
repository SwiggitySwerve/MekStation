/**
 * C2: which exited units become salvage, solo and co-op. An ejection leaves a
 * salvageable wreck and a retreat is never enemy salvage.
 */
import { describe, expect, it } from '@jest/globals';

import {
  ENEMY,
  STAYER,
  eject,
  retreat,
  outcomeAfter,
  outcomeWonBy,
} from '@/lib/battle-session/outcome/__tests__/combatOutcomeExits.test-helpers';
import { deriveCoopBattleConsequences } from '@/lib/campaign/coop/reconcileCoopBattle';
import { aggregateSalvageCandidates } from '@/lib/campaign/salvage/salvageEngine';
import {
  UnitFinalStatus,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

describe('salvage eligibility follows the exit', () => {
  /** Mark a delta damaged. */
  const damaged = (
    outcome: ICombatOutcome,
    unitId: string,
  ): ICombatOutcome => ({
    ...outcome,
    unitDeltas: outcome.unitDeltas.map((d) =>
      d.unitId === unitId ? { ...d, finalStatus: UnitFinalStatus.Damaged } : d,
    ),
  });
  const candidateIds = (outcome: ICombatOutcome) =>
    aggregateSalvageCandidates(outcome)
      .candidates.filter((c) => c.source === 'unit')
      .map((c) => [c.unitId, c.finalStatus]);

  it('a damaged enemy that retreated is not salvage; a damaged stayer is', () => {
    const outcome = damaged(
      damaged(outcomeAfter(retreat(ENEMY)), ENEMY),
      STAYER,
    );
    expect(candidateIds(outcome)).toEqual([[STAYER, 'damaged']]);
  });

  it('an untouched enemy still on the field is salvage for the winner', () => {
    expect(candidateIds(outcomeAfter(retreat(ENEMY)))).toEqual([
      [STAYER, 'intact'],
    ]);
  });

  it.each([GameSide.Opponent, 'draw'] as const)(
    'nothing is salvage when the field is not ours (%s)',
    (winner) => {
      const outcome = damaged(outcomeWonBy(winner, eject(ENEMY)), STAYER);
      expect(candidateIds(outcome)).toEqual([]);
      expect(
        deriveCoopBattleConsequences({
          outcome,
          campaign: { id: 'c' },
          playerSide: GameSide.Player,
          missionPayout: 0,
          designations: {},
        }).salvageValue,
      ).toBe(0);
    },
  );

  it('a platoon with losses is not salvage until it is wiped out', () => {
    const base = outcomeAfter(retreat(ENEMY));
    const platoon = (troopers: number): ICombatOutcome => ({
      ...base,
      unitDeltas: base.unitDeltas
        .filter((d) => d.unitId === STAYER)
        .map((d) => ({
          ...d,
          destroyed: troopers === 0,
          finalStatus:
            troopers === 0
              ? UnitFinalStatus.Destroyed
              : UnitFinalStatus.Damaged,
          armorRemaining: { platoon: 0 },
          internalsRemaining: { platoon: troopers },
        })),
    });
    expect(candidateIds(platoon(9))).toEqual([]);
    expect(candidateIds(platoon(0))).toEqual([[STAYER, 'destroyed']]);
  });

  it('an undamaged enemy whose pilot ejected is salvage', () => {
    expect(candidateIds(outcomeAfter(eject(ENEMY)))).toContainEqual([
      ENEMY,
      'ejected',
    ]);
  });

  it('an older outcome without the field is read through report.log', () => {
    const outcome = damaged(outcomeAfter(retreat(ENEMY)), ENEMY);
    const legacy = {
      ...outcome,
      unitDeltas: outcome.unitDeltas.map(
        ({ exitReason: _drop, ...rest }) => rest,
      ),
    };
    expect(candidateIds(legacy)).toEqual([[STAYER, 'intact']]);
  });

  it('co-op salvage credits enemies on the field and not a retreated one', () => {
    const consequences = (outcome: ICombatOutcome) =>
      deriveCoopBattleConsequences({
        outcome,
        campaign: { id: 'c' },
        playerSide: GameSide.Player,
        missionPayout: 0,
        designations: {},
      }).salvageValue;
    expect(consequences(outcomeAfter(eject(ENEMY)))).toBe(100_000);
    expect(consequences(outcomeAfter(retreat(ENEMY)))).toBe(50_000);
    expect(consequences(outcomeAfter(retreat(ENEMY), retreat(STAYER)))).toBe(0);
  });
});
