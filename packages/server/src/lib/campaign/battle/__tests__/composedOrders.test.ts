import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';

import {
  createCampaignBattle,
  resolveCampaignAction,
  saveCampaignBattle,
} from '../campaignBattle';
import { open, opponentId, playerId } from './campaignBattleFixture';
import { recoverNewBattle } from './replayCampaignBattle';
import { holdUntil } from './systemOrders.test-helpers';

const reserve = 'other-defender';

function reach(phase: GamePhase) {
  const base = open({ sequencedTurns: true, damaged: false, mapRadius: 5 });
  const [defender] = base.deployment.opponentAdapted;
  const enemy = base.session.units.find((unit) => unit.id === opponentId)!;
  const battle = createCampaignBattle({
    sequencedTurns: true,
    matchId: base.session.id,
    startedAt: base.session.createdAt,
    config: base.session.config,
    deployment: {
      ...base.deployment,
      gameUnits: [
        ...base.session.units,
        { ...enemy, id: reserve, pilotRef: 'reserve-pilot' },
      ],
      opponentAdapted: [defender, { ...defender, id: reserve }],
    },
  });
  return holdUntil(battle, phase, playerId);
}

it('recovers one twisted volley across two targets and refuses a bad second group atomically', () => {
  const battle = reach(GamePhase.WeaponAttack);
  const [primary, secondary, , shortRange] =
    battle.deployment.playerAdapted[0].weapons;
  const order = {
    kind: 'Attack',
    attackerId: playerId,
    targetId: opponentId,
    secondaryFacing: 1,
    weaponIds: [primary.id],
    secondaryTargets: [{ targetId: reserve, weaponIds: [secondary.id] }],
  };
  const before = JSON.stringify(saveCampaignBattle(battle));
  expect(() =>
    resolveCampaignAction(
      battle,
      {
        ...order,
        secondaryTargets: [{ targetId: reserve, weaponIds: [shortRange.id] }],
      },
      GameSide.Player,
    ),
  ).toThrow();
  expect(JSON.stringify(saveCampaignBattle(battle))).toBe(before);
  const committed = resolveCampaignAction(battle, order, GameSide.Player);
  const additions = committed.session.events.slice(
    battle.session.events.length,
  );
  expect(additions.map((event) => event.type)).toEqual([
    GameEventType.FacingChanged,
    GameEventType.AttackDeclared,
    GameEventType.AttackDeclared,
    GameEventType.AttackLocked,
  ]);
  expect(additions[1].payload).toMatchObject({ targetId: opponentId });
  expect(additions[2].payload).toMatchObject({ targetId: reserve });
  expect(additions[3].actorId).toBe(playerId);
  const recovered = recoverNewBattle(committed);
  expect(recovered.session.currentState).toEqual(
    committed.session.currentState,
  );
  expect(recovered.diceState).toEqual(committed.diceState);
  expect(recovered.commands).toEqual(committed.commands);
});

it('refuses a path ending somewhere other than the requested destination', () => {
  const battle = reach(GamePhase.Movement);
  const { position, facing } = battle.session.currentState.units[playerId];
  const { q, r } = position;
  const move = {
    kind: 'Move',
    unitId: playerId,
    to: { q, r: r - 1 },
    movementType: MovementType.Walk,
    facing,
  };
  expect(() =>
    resolveCampaignAction(
      battle,
      { ...move, path: [position, { q, r: r - 2 }] },
      GameSide.Player,
    ),
  ).toThrow(/InvalidPath/);
  const after = resolveCampaignAction(
    battle,
    { ...move, path: [position, move.to] },
    GameSide.Player,
  );
  expect(campaignActivation(after.session)).not.toBe(playerId);
});
