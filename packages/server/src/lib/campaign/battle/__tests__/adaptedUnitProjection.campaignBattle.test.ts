/**
 * Movement capability and represented tonnage have one owner. These cases read
 * it with units from a campaign battle.
 */
import { buildInteractiveSessionUnitMaps } from '@/engine/InteractiveSession.setup';
import { open } from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import {
  projectAdaptedUnits,
  toMovementCapability,
} from '@/utils/gameplay/adaptedUnitProjection';

describe('toMovementCapability', () => {
  it('copies none of an adapted unit’s other facts', () => {
    const [awesome] = open({ damaged: false }).deployment.playerAdapted;
    expect(toMovementCapability(awesome)).toStrictEqual({
      walkMP: 3,
      runMP: 5,
      jumpMP: 0,
      movementHeatProfile: 'mek',
      unitHeight: 1,
    });
  });
});

describe('projectAdaptedUnits', () => {
  it('is what the engine starts a session with', () => {
    const { deployment, session } = open({ damaged: false });
    const { playerAdapted, opponentAdapted } = deployment;
    const engine = buildInteractiveSessionUnitMaps(
      playerAdapted,
      opponentAdapted,
      session.units,
    );
    const owned = projectAdaptedUnits([...playerAdapted, ...opponentAdapted]);
    expect([...engine.movementByUnit]).toEqual([...owned.movementByUnit]);
    expect([...engine.tonnageByUnit]).toEqual([...owned.tonnageByUnit]);
    // Catalog tonnage, not the stand-in: Awesome AWS-8Q and Locust LCT-1V.
    expect([...engine.tonnageByUnit.values()]).toEqual([80, 20]);
  });
});
