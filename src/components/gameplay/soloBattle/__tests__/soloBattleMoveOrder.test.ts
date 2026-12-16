/**
 * The move order preview must price a whole order, final facing included,
 * exactly as the campaign command path accepts or refuses it.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md (Solo battle presentation and order preview)
 */
import {
  open,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import {
  resolveCampaignAction,
  type ICampaignBattle,
} from '@/lib/campaign/battle/campaignBattle';
import { projectSoloRoster } from '@/lib/gameplay/soloRoster';
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';

import {
  previewMoveOrder,
  reachableDestinations,
  soloBattleGrid,
  type MoveOrderPreview,
} from '../soloBattleBoard.model';

function playerMovement(): ICampaignBattle {
  let battle = open({ damaged: false, mapRadius: 9 });
  for (let step = 0; step < 80; step += 1) {
    const active = campaignActivation(battle.session);
    if (
      battle.session.currentState.phase === GamePhase.Movement &&
      active === playerId
    )
      return battle;
    battle = resolveCampaignAction(
      battle,
      active ? { kind: 'Pass', unitId: active } : { kind: 'AdvancePhase' },
    );
  }
  throw new Error('The player never reached a movement activation');
}

/** What the server does with the order. */
function serverAnswer(
  battle: ICampaignBattle,
  to: { q: number; r: number },
  facing: Facing,
  movementType: MovementType.Walk | MovementType.Run,
): MoveOrderPreview {
  let next: ICampaignBattle;
  try {
    next = resolveCampaignAction(battle, {
      kind: 'Move',
      unitId: playerId,
      to,
      facing,
      movementType,
    });
  } catch (error) {
    const cost = /"reason":"InsufficientMP".*?"mpCost":(\d+)/.exec(
      (error as Error).message,
    );
    return cost
      ? { kind: 'insufficientMp', mpCost: Number(cost[1]) }
      : { kind: 'refused' };
  }
  const declared = next.session.events
    .slice(battle.session.events.length)
    .find((event) => event.type === GameEventType.MovementDeclared);
  if (!declared) return { kind: 'refused' };
  return {
    kind: 'accepted',
    mpCost: (declared.payload as IMovementDeclaredPayload).mpUsed,
  };
}

describe('previewMoveOrder', () => {
  it('agrees with the campaign command on every offered hex and final facing', () => {
    const battle = playerMovement();
    const { movementByUnit } = projectSoloRoster(
      battle.deployment.playerAdapted,
    );
    const grid = soloBattleGrid(battle.session);
    const kinds = new Set<string>();
    for (const movementType of [MovementType.Walk, MovementType.Run] as const) {
      const offers = reachableDestinations(
        battle.session,
        movementByUnit,
        playerId,
        movementType,
        grid,
      );
      expect(offers.length).toBeGreaterThan(0);
      for (const offer of offers)
        for (const facing of [0, 1, 2, 3, 4, 5] as Facing[]) {
          const preview = previewMoveOrder(
            battle.session,
            movementByUnit,
            playerId,
            offer.hex,
            facing,
            movementType,
            grid,
          );
          kinds.add(preview.kind);
          expect({ offer: offer.hex, facing, movementType, preview }).toEqual({
            offer: offer.hex,
            facing,
            movementType,
            preview: serverAnswer(battle, offer.hex, facing, movementType),
          });
        }
    }
    // Both sides of the guard occur, so agreement is not vacuous.
    expect(kinds).toEqual(new Set(['accepted', 'insufficientMp']));
  });
});
