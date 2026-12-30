/** The campaign and hosted board's two-handed (Zweihander) choice. */
import { fireEvent, render, screen } from '@testing-library/react';

import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';

import { physicalOptionsByTarget } from '@/lib/battle-session/planning/physicalAttackOptions';
import {
  opponentId,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import {
  battleOf,
  holdUntil,
} from '@/lib/campaign/battle/__tests__/systemOrders.test-helpers';
import { CampaignActionRefused } from '@/lib/campaign/battle/campaignAction';
import { resolveCampaignAction } from '@/lib/campaign/battle/campaignBattle';
import {
  FiringArc,
  GameEventType,
  GamePhase,
  MovementType,
} from '@/types/gameplay';
import { calculateFiringArc } from '@/utils/gameplay/firingArc';
import { hexDistance, hexNeighbors } from '@/utils/gameplay/hexMath';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { useServerMelee } from '../useServerMelee';

const VALIANT = 'battlemechs/5-civil-war/standard/Valiant VLN-3T';
const tonnage = new Map([[opponentId, 30]]);

/** The second Valiant steps next to the first; both reach the melee phase. */
function meleeBattle(abilities?: readonly string[]) {
  let battle = holdUntil(
    battleOf(VALIANT, VALIANT, 1, abilities),
    GamePhase.Movement,
    opponentId,
  );
  battle = approach(battle);
  return holdUntil(battle, GamePhase.PhysicalAttack, opponentId);
}

function approach(battle: ReturnType<typeof battleOf>) {
  const { units } = battle.session.currentState;
  const anchor = units[playerId];
  const mapRadius = battle.session.config.mapRadius ?? 0;
  const ahead = hexNeighbors(anchor.position).filter(
    (hex) =>
      hexDistance(hex, { q: 0, r: 0 }) <= mapRadius &&
      calculateFiringArc(hex, anchor.position, anchor.facing) ===
        FiringArc.Front,
  );
  for (const to of ahead)
    for (const movementType of [MovementType.Walk, MovementType.Run])
      for (let facing = 0; facing < 6; facing++) {
        let moved;
        try {
          moved = resolveCampaignAction(battle, {
            kind: 'Move',
            unitId: opponentId,
            to,
            facing,
            movementType,
          });
        } catch (error) {
          if (!(error instanceof CampaignActionRefused)) throw error;
          continue;
        }
        const self = moved.session.currentState.units[opponentId];
        if (
          calculateFiringArc(anchor.position, self.position, self.facing) ===
          FiringArc.Front
        )
          return moved;
      }
  throw new Error('No legal approach into the front arc');
}

function Melee({
  battle,
  send,
}: {
  readonly battle: ReturnType<typeof meleeBattle>;
  readonly send: (order: CampaignAction) => void;
}) {
  const { session } = battle;
  const melee = useServerMelee({
    key: 'activation',
    session,
    actor: opponentId,
    available: true,
    isHidden: () => false,
    tonnageByUnit: tonnage,
    weapons: undefined,
    send,
  });
  return melee!.render(
    physicalOptionsByTarget(
      session,
      tonnage,
      opponentId,
      createRecoveredGridFromSession(session),
    ),
  );
}

function declarePunch(abilities?: readonly string[]) {
  const battle = meleeBattle(abilities);
  const send = jest.fn<void, [CampaignAction]>();
  render(<Melee battle={battle} send={send} />);
  fireEvent.click(screen.getByTestId(/^physical-attack-target-player/));
  fireEvent.click(
    screen.getByTestId('physical-attack-preview-toggle-punch-rightArm'),
  );
  return { battle, send };
}

it('lets a Zweihander pilot swing with both hands', () => {
  const { battle, send } = declarePunch(['zweihander']);
  expect(send).not.toHaveBeenCalled();
  const damage = () =>
    screen.getByTestId('physical-forecast-damage').textContent;
  const oneHanded = Number(damage());

  fireEvent.click(screen.getByTestId('physical-forecast-zweihander-toggle'));
  expect(Number(damage())).toBeGreaterThan(oneHanded);
  fireEvent.click(screen.getByTestId('physical-forecast-confirm-button'));

  expect(send).toHaveBeenCalledTimes(1);
  const order = send.mock.calls[0][0];
  expect(order).toMatchObject({
    kind: 'Physical',
    limb: 'rightArm',
    twoHandedZweihander: true,
  });
  expect(
    resolveCampaignAction(battle, order).session.events.some(
      (event) => event.type === GameEventType.PhysicalAttackDeclared,
    ),
  ).toBe(true);
});

it('confirms other pilots without offering a two-handed grip', () => {
  const { send } = declarePunch();
  expect(send).not.toHaveBeenCalled();
  expect(
    screen.queryByTestId('physical-forecast-zweihander-toggle'),
  ).toBeNull();
  fireEvent.click(screen.getByTestId('physical-forecast-confirm-button'));
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0]).not.toHaveProperty('twoHandedZweihander');
});
