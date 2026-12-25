import type { IQuickGameUnitRequest } from '@/types/quickgame';

import { loadFactionForces } from '@/constants/scenario/rats/factionForces';
import {
  applyQuickGameUnitSkills,
  createQuickGameUnitRecord,
} from '@/lib/battle-session/quickGameBV';
import { useQuickGameStore } from '@/stores/useQuickGameStore';
import { createQuickGameUnit } from '@/types/quickgame';
import { calculateAdjustedBV } from '@/utils/construction/battleValuePilot';

const atlasRequest: IQuickGameUnitRequest = {
  sourceUnitId: 'atlas-as7-d',
  name: 'Atlas AS7-D',
  chassis: 'Atlas',
  variant: 'AS7-D',
  bv: 1897,
  tonnage: 100,
  gunnery: 4,
  piloting: 5,
  maxArmor: { head: 9, ct: 47 },
  maxStructure: { head: 3, ct: 31 },
};

const locustRequest: IQuickGameUnitRequest = {
  sourceUnitId: 'locust-lct-1v',
  name: 'Locust LCT-1V',
  chassis: 'Locust',
  variant: 'LCT-1V',
  bv: 432,
  tonnage: 20,
  gunnery: 4,
  piloting: 5,
  maxArmor: { head: 8, ct: 10 },
  maxStructure: { head: 3, ct: 6 },
};

const zeroBvRequest: IQuickGameUnitRequest = {
  sourceUnitId: 'unarmed-carrier-0',
  name: 'Unarmed Carrier',
  chassis: 'Unarmed Carrier',
  variant: '0',
  bv: 0,
  tonnage: 20,
  gunnery: 4,
  piloting: 5,
  maxArmor: { head: 0 },
  maxStructure: { head: 3 },
};

beforeAll(loadFactionForces);

describe('Quick Game BV skill adjustment and invariants', () => {
  beforeEach(() => {
    useQuickGameStore.getState().clearGame();
    useQuickGameStore.getState().startNewGame();
  });

  afterEach(() => {
    useQuickGameStore.getState().clearGame();
    jest.useRealTimers();
  });

  // Pinned MegaMek 48fcb2f64a BVCalculator.java:161-167,1252-1295,1409-1411:
  // adjustBV starts from rounded baseBV and multiplies by bvSkillMultiplier(g, p)
  // without mutating baseBV or compounding across skill changes.
  it('recalculates unit BV and force totalBV on skill changes without compounding', () => {
    const store = useQuickGameStore.getState();
    store.addUnit(atlasRequest);
    store.addUnit(locustRequest);

    const atlasId =
      useQuickGameStore.getState().game!.playerForce.units[0].instanceId;

    // 4/5 -> 3/4 (1.32x: round(1897 * 1.32) = 2504)
    useQuickGameStore.getState().updateUnitSkills(atlasId, 3, 4);
    let force = useQuickGameStore.getState().game!.playerForce;
    expect(force.units[0].bv).toBe(calculateAdjustedBV(1897, 3, 4));
    expect(force.units[0].bv).toBe(2504);
    expect(force.totalBV).toBe(2504 + 432);

    // 3/4 -> 5/6 (0.86x of base 1897 = 1631, NOT 0.86x of 2504 = 2153)
    useQuickGameStore.getState().updateUnitSkills(atlasId, 5, 6);
    force = useQuickGameStore.getState().game!.playerForce;
    expect(force.units[0].bv).toBe(calculateAdjustedBV(1897, 5, 6));
    expect(force.units[0].bv).toBe(1631);
    expect(force.totalBV).toBe(1631 + 432);

    // 5/6 -> 4/5 (1.00x of base 1897 = exact 1897 round-trip)
    useQuickGameStore.getState().updateUnitSkills(atlasId, 4, 5);
    force = useQuickGameStore.getState().game!.playerForce;
    expect(force.units[0].bv).toBe(1897);
    expect(force.totalBV).toBe(1897 + 432);

    // 4/5 -> 3/4 again (idempotent)
    useQuickGameStore.getState().updateUnitSkills(atlasId, 3, 4);
    force = useQuickGameStore.getState().game!.playerForce;
    expect(force.units[0].bv).toBe(2504);
    expect(force.totalBV).toBe(2504 + 432);
  });

  it('adjusts BV when adding a unit with non-4/5 skills and preserves baseBV independently', () => {
    useQuickGameStore.getState().addUnit({
      ...atlasRequest,
      gunnery: 3,
      piloting: 4,
    });

    const initialForce = useQuickGameStore.getState().game!.playerForce;
    expect(initialForce.units[0].bv).toBe(2504);
    expect(initialForce.totalBV).toBe(2504);

    // Changing back to 4/5 recovers the exact original baseBV (1897)
    useQuickGameStore
      .getState()
      .updateUnitSkills(initialForce.units[0].instanceId, 4, 5);
    const regularForce = useQuickGameStore.getState().game!.playerForce;
    expect(regularForce.units[0].bv).toBe(1897);
    expect(regularForce.totalBV).toBe(1897);
  });

  it('recovers baseBV on legacy units lacking baseBV without compounding later updates', () => {
    const legacyUnit = createQuickGameUnit(atlasRequest);
    const game = useQuickGameStore.getState().game!;
    useQuickGameStore.setState({
      game: {
        ...game,
        playerForce: {
          ...game.playerForce,
          units: [legacyUnit],
          totalBV: legacyUnit.bv,
          totalTonnage: legacyUnit.tonnage,
        },
      },
    });

    useQuickGameStore.getState().updateUnitSkills(legacyUnit.instanceId, 3, 4);
    expect(useQuickGameStore.getState().game!.playerForce.units[0].bv).toBe(
      2504,
    );
    expect(useQuickGameStore.getState().game!.playerForce.totalBV).toBe(2504);

    useQuickGameStore.getState().updateUnitSkills(legacyUnit.instanceId, 5, 6);
    expect(useQuickGameStore.getState().game!.playerForce.units[0].bv).toBe(
      1631,
    );
    expect(useQuickGameStore.getState().game!.playerForce.totalBV).toBe(1631);
  });

  it('preserves units with legitimate 0 BV across add, skill changes, and playAgain', () => {
    useQuickGameStore.getState().addUnit(zeroBvRequest);
    const added = useQuickGameStore.getState().game!.playerForce;
    expect(added.units).toHaveLength(1);
    expect(added.units[0].bv).toBe(0);
    expect(added.totalBV).toBe(0);
    expect(useQuickGameStore.getState().error).toBeNull();

    useQuickGameStore
      .getState()
      .updateUnitSkills(added.units[0].instanceId, 3, 4);
    const updated = useQuickGameStore.getState().game!.playerForce;
    expect(updated.units[0].bv).toBe(0);
    expect(updated.totalBV).toBe(0);

    useQuickGameStore.getState().playAgain(false);
    const replayed = useQuickGameStore.getState().game!.playerForce;
    expect(replayed.units).toHaveLength(1);
    expect(replayed.units[0].bv).toBe(0);
    expect(replayed.totalBV).toBe(0);
  });

  it.each([
    ['undefined', undefined],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['negative', -10],
  ])(
    'refuses %s BV rather than coercing missing BV to free (0)',
    (_label, invalidBv) => {
      const badRequest = {
        ...atlasRequest,
        bv: invalidBv as unknown as number,
      };

      expect(() => createQuickGameUnitRecord(badRequest)).toThrow(
        /Battle Value/i,
      );

      useQuickGameStore.getState().addUnit(badRequest);
      const state = useQuickGameStore.getState();
      expect(state.game!.playerForce.units).toHaveLength(0);
      expect(state.game!.playerForce.totalBV).toBe(0);
      expect(state.error).toMatch(/Battle Value/i);
    },
  );

  it('refuses missing/invalid BV in applyQuickGameUnitSkills rather than coercing to 0', () => {
    const corrupted = {
      ...createQuickGameUnit(atlasRequest),
      bv: Number.NaN,
    };
    expect(() => applyQuickGameUnitSkills(corrupted, 3, 4)).toThrow(
      /Battle Value/i,
    );
  });

  it('adjusts generated opponent unit BVs by pilot skill and sums opponentForce.totalBV consistently', async () => {
    jest.useFakeTimers().setSystemTime(54321);
    const store = useQuickGameStore.getState();
    store.addUnit(atlasRequest);
    store.setScenarioConfig({
      difficulty: 1.5,
      aiTier: 'Veteran',
      modifierCount: 0,
    });

    useQuickGameStore.getState().generateScenario();
    await jest.runOnlyPendingTimersAsync();

    const { game, error } = useQuickGameStore.getState();
    expect(error).toBeNull();
    expect(game?.scenario).not.toBeNull();
    expect(game?.opponentForce).not.toBeNull();

    const scenarioUnits = game!.scenario!.opFor.units;
    const opponentUnits = game!.opponentForce!.units;
    expect(opponentUnits.length).toBe(scenarioUnits.length);
    expect(opponentUnits.length).toBeGreaterThan(0);

    let expectedTotal = 0;
    for (let i = 0; i < scenarioUnits.length; i++) {
      const raw = scenarioUnits[i];
      const expectedAdjusted = calculateAdjustedBV(
        raw.bv,
        raw.pilot.gunnery,
        raw.pilot.piloting,
      );
      expect(opponentUnits[i].bv).toBe(expectedAdjusted);
      expect(opponentUnits[i].bv).not.toBe(raw.bv);
      expectedTotal += expectedAdjusted;
    }
    expect(game!.opponentForce!.totalBV).toBe(expectedTotal);
  });
});
