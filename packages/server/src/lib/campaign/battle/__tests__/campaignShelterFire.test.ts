/**
 * The computer shoots at a building in a campaign battle to reach the infantry
 * inside, and turns its torso for that where the battle takes a twist.
 */
import { expect, it } from '@jest/globals';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { isStrikeId } from '@/utils/gameplay/buildingStrikeOrder';
import { hexesInRange } from '@/utils/gameplay/hexMath';

import platoon from '../../../../../../../public/data/units/infantry/foot-platoon-rifle.json';
import { playCampaignBattle } from '../campaignAutomation';
import { open, playerId } from './campaignBattleFixture';
import { recoverNewBattle } from './replayCampaignBattle';

/** A town with a building in every hex. */
const town = hexesInRange({ q: 0, r: 0 }, 9).map((coordinate) => ({
  coordinate,
  elevation: 0,
  features: [{ type: TerrainType.Building, level: 1, constructionFactor: 40 }],
}));

function shotsAtBuildings(sequencedTurns: boolean) {
  const end = playCampaignBattle(
    open({
      // In this battle the platoon gets beside the 'Mech.
      seed: 2,
      sequencedTurns,
      opponentDesign: platoon,
      damaged: false,
      hexTerrain: town,
    }),
  );
  return {
    end,
    shots: end.commands.flatMap(({ action }) =>
      action.kind === 'HexAttack' && action.attackerId === playerId
        ? [action]
        : [],
    ),
  };
}

it('shells buildings, with a turned torso when it helps, and kicks one next door', () => {
  const { end, shots } = shotsAtBuildings(true);
  expect(shots.length).toBeGreaterThan(0);
  expect(
    shots.some(({ secondaryFacing }) => secondaryFacing !== undefined),
  ).toBe(true);
  expect(
    shots.flatMap(({ weaponIds }) => weaponIds).filter(isStrikeId),
  ).toEqual(['strike:kick:leftLeg']);
  expect(recoverNewBattle(end).session.currentState).toEqual(
    end.session.currentState,
  );
});

it('does not turn in a battle without sequenced turns', () => {
  const { shots } = shotsAtBuildings(false);
  expect(shots.length).toBeGreaterThan(0);
  for (const shot of shots) expect(shot).not.toHaveProperty('secondaryFacing');
});
