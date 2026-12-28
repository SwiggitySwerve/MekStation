/**
 * An illegal physical attack can emit a resolution diagnostic without a
 * declaration. A refusal leaves the activation and dice intact so automation
 * can submit one legal Pass through the same decision path.
 */

import {
  campaignActivation,
  type CampaignAction,
} from '@/lib/campaign/battle/campaignAction';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import {
  FiringArc,
  GameEventType,
  GamePhase,
  type IGameEvent,
} from '@/types/gameplay';
import { MovementType } from '@/types/gameplay/HexGridInterfaces';
import { calculateFiringArc } from '@/utils/gameplay/firingArc';
import { createPhysicalAttackResolvedEvent } from '@/utils/gameplay/gameEvents/statusPhysical';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { hexDistance, hexNeighbors } from '@/utils/gameplay/hexMath';

import {
  chooseCampaignAction,
  stepCampaignAutomation,
} from '../campaignAutomation';
import {
  CampaignActionRefused,
  resolveCampaignAction,
  saveCampaignBattle,
  type ICampaignBattle,
} from '../campaignBattle';
import {
  open as openBattle,
  playerId,
  opponentId,
} from './campaignBattleFixture';
import { recoverNewBattle } from './replayCampaignBattle';
const advance = { kind: 'AdvancePhase' } as const;
const jsonCopy = <T>(input: T): T => JSON.parse(JSON.stringify(input));

function open(mapRadius: number) {
  return openBattle({
    mapRadius,
    damaged: false,
    matchId: 'campaign-physical-' + mapRadius,
  });
}

type Mover = (
  battle: ICampaignBattle,
  unitId: string,
) => ICampaignBattle | undefined;

/** Drives turn 1 to the first pending physical activation with accepted
 * player commands only: the optional mover, otherwise Pass or AdvancePhase. */
function reachPhysical(battle: ICampaignBattle, mover?: Mover) {
  for (let step = 0; step < 40; step++) {
    const { session } = battle;
    const active = campaignActivation(session);
    if (session.currentState.phase === GamePhase.PhysicalAttack && active) {
      expect(session.currentState.turn).toBe(1);
      return battle;
    }
    if (session.currentState.turn > 1) break;
    const moved =
      active && session.currentState.phase === GamePhase.Movement
        ? mover?.(battle, active)
        : undefined;
    battle =
      moved ??
      resolveCampaignAction(
        battle,
        active ? { kind: 'Pass', unitId: active } : advance,
      );
  }
  throw new Error('Turn 1 did not reach a pending physical activation');
}

function newEvents(
  before: ICampaignBattle,
  after: ICampaignBattle,
): readonly IGameEvent[] {
  return after.session.events.slice(before.session.events.length);
}

it('refuses a player physical attack that the rules cannot declare without changing state, rolls or commands', () => {
  const battle = reachPhysical(open(9));
  const attackerId = campaignActivation(battle.session)!;
  const targetId = attackerId === playerId ? opponentId : playerId;
  const { units } = battle.session.currentState;
  // Deployment rows are far apart and nobody moved, so no melee attack is legal.
  expect(
    hexDistance(units[attackerId].position, units[targetId].position),
  ).toBeGreaterThan(1);
  const saved = jsonCopy(saveCampaignBattle(battle));
  const diceState = battle.diceState;
  for (const attackType of ['punch', 'kick'] as const) {
    const action = {
      kind: 'Physical',
      attackerId,
      targetId,
      attackType,
      ...(attackType === 'punch' ? { limb: 'rightArm' } : {}),
    };
    expect(() =>
      resolveCampaignAction(battle, action, units[attackerId].side),
    ).toThrow(CampaignActionRefused);
    expect(() => resolveCampaignAction(battle, action)).toThrow(
      CampaignActionRefused,
    );
  }
  expect(saveCampaignBattle(battle)).toEqual(saved);
  expect(battle.diceState).toBe(diceState);
  expect(campaignActivation(battle.session)).toBe(attackerId);
  // The next accepted command continues exactly as if nothing was attempted.
  const pass = { kind: 'Pass', unitId: attackerId };
  expect(resolveCampaignAction(battle, pass)).toEqual(
    resolveCampaignAction(reachPhysical(open(9)), pass),
  );
});

it.each(['unknown-unit', ''])(
  'refuses an invalid proposed target %j before dispatch and lets automation pass once',
  (targetId) => {
    const battle = reachPhysical(open(9));
    const attackerId = campaignActivation(battle.session)!;
    const planner = jest
      .spyOn(BotPlayer.prototype, 'playPhysicalAttackPhase')
      .mockReturnValue({
        type: GameEventType.PhysicalAttackDeclared,
        payload: { attackerId, targetId, attackType: 'punch' },
      });
    try {
      const proposal = chooseCampaignAction(battle);
      expect(() => resolveCampaignAction(battle, proposal)).toThrow(
        CampaignActionRefused,
      );
      expect(stepCampaignAutomation(battle)).toEqual(
        resolveCampaignAction(battle, { kind: 'Pass', unitId: attackerId }),
      );
    } finally {
      planner.mockRestore();
    }
  },
);

it('turns an automated physical proposal that cannot be declared into one accepted Pass and keeps the turn moving', () => {
  // The planner is only an action producer. It proposes a punch at any
  // living enemy, which the physical rule owner must reject at this range.
  const planner = jest
    .spyOn(BotPlayer.prototype, 'playPhysicalAttackPhase')
    .mockImplementation((attacker, targets) => {
      const target = targets.find(
        (candidate) =>
          !candidate.destroyed && candidate.unitId !== attacker.unitId,
      );
      return target
        ? {
            type: GameEventType.PhysicalAttackDeclared,
            payload: {
              attackerId: attacker.unitId,
              targetId: target.unitId,
              attackType: 'punch',
            },
          }
        : null;
    });
  try {
    const battle = reachPhysical(open(9));
    const active = campaignActivation(battle.session)!;
    expect(chooseCampaignAction(battle)).toMatchObject({
      kind: 'Physical',
      attackerId: active,
      attackType: 'punch',
    });
    const pass = { kind: 'Pass', unitId: active } as const;
    const stepped = stepCampaignAutomation(battle);
    expect(
      stepped.commands
        .slice(battle.commands.length)
        .map((command) => command.action),
    ).toEqual([pass]);
    expect(stepped).toEqual(resolveCampaignAction(battle, pass));
    expect(newEvents(battle, stepped).map((event) => event.type)).not.toContain(
      GameEventType.PhysicalAttackResolved,
    );
    expect(campaignActivation(stepped.session)).not.toBe(active);
    let live = stepped;
    for (
      let step = 0;
      step < 12 && live.session.currentState.turn === 1;
      step++
    )
      live = stepCampaignAutomation(live);
    expect(live.session.currentState.turn).toBe(2);
    const turnOne = live.commands
      .slice(battle.commands.length)
      .map((command) => command.action.kind);
    expect(turnOne).not.toContain('Physical');
    expect(turnOne.filter((kind) => kind === 'Pass')).toHaveLength(2);
    expect(recoverNewBattle(live)).toEqual(live);
  } finally {
    planner.mockRestore();
  }
});

/** Moves the Locust into a hex adjacent to the Awesome and inside its front
 * arc, taking the first destination the movement rules accept. */
const closeIn: Mover = (battle, unitId) => {
  if (unitId !== opponentId) return undefined;
  const { units } = battle.session.currentState;
  const mapRadius = battle.session.config.mapRadius ?? 0;
  const anchor = units[playerId];
  const destinations = hexNeighbors(anchor.position).filter(
    (hex) =>
      hexDistance(hex, { q: 0, r: 0 }) <= mapRadius &&
      calculateFiringArc(hex, anchor.position, anchor.facing) ===
        FiringArc.Front,
  );
  for (const to of destinations)
    for (const movementType of [MovementType.Walk, MovementType.Run]) {
      try {
        return resolveCampaignAction(battle, {
          kind: 'Move',
          unitId,
          to,
          facing: units[unitId].facing,
          movementType,
        });
      } catch (error) {
        if (!(error instanceof CampaignActionRefused)) throw error;
      }
    }
  throw new Error('No legal approach into the Awesome front arc');
};

it('still accepts and rolls a legal physical attack, whether it hits or misses', () => {
  let battle = reachPhysical(open(3), closeIn);
  const { units } = battle.session.currentState;
  expect(
    hexDistance(units[playerId].position, units[opponentId].position),
  ).toBe(1);
  const punch: CampaignAction = {
    kind: 'Physical',
    attackerId: playerId,
    targetId: opponentId,
    attackType: 'punch',
    limb: 'rightArm',
  };
  let declared: ICampaignBattle | undefined;
  for (
    let step = 0;
    step < 6 && battle.session.currentState.phase === GamePhase.PhysicalAttack;
    step++
  ) {
    const active = campaignActivation(battle.session);
    if (!active) break;
    const next = resolveCampaignAction(
      battle,
      active === playerId && !declared
        ? punch
        : { kind: 'Pass', unitId: active },
    );
    if (active === playerId && !declared) {
      declared = next;
      expect(next.commands.at(-1)?.action).toEqual(punch);
      expect(newEvents(battle, next).map((event) => event.type)).toContain(
        GameEventType.PhysicalAttackDeclared,
      );
    }
    battle = next;
  }
  expect(declared).toBeDefined();
  // Declarations resolve together once the phase closes.
  if (battle.session.currentState.phase === GamePhase.PhysicalAttack)
    battle = resolveCampaignAction(battle, advance);
  expect(battle.session.currentState.phase).not.toBe(GamePhase.PhysicalAttack);
  const resolved = battle.session.events
    .filter((event) => event.type === GameEventType.PhysicalAttackResolved)
    .map(
      (event) =>
        event.payload as {
          attackerId: string;
          roll: number;
          toHitNumber: number;
          hit: boolean;
        },
    );
  expect(resolved).toHaveLength(1);
  expect(resolved[0].attackerId).toBe(playerId);
  expect(Number.isFinite(resolved[0].toHitNumber)).toBe(true);
  expect(resolved[0].roll).toBeGreaterThanOrEqual(2);
  expect(resolved[0].roll).toBeLessThanOrEqual(12);
  expect(recoverNewBattle(battle)).toEqual(battle);
});

it('has a withdrawing computer unit break a grapple nobody attacked it in', () => {
  const reached = reachPhysical(
    openBattle({
      damaged: false,
      matchId: 'campaign-physical-grapple',
      optionalRules: ['terrain:clear', 'tacops_grappling'],
    }),
  );
  const unitId = campaignActivation(reached.session)!;
  const holderId = unitId === playerId ? opponentId : playerId;
  const { session } = resolveCampaignAction(reached, {
    kind: 'Withdraw',
    unitId,
    edge: 'north',
  });
  const grappled = appendEvent(
    session,
    createPhysicalAttackResolvedEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      holderId,
      unitId,
      'grapple',
      12,
      2,
      true,
      0,
    ),
  );

  expect(chooseCampaignAction({ ...reached, session: grappled })).toMatchObject(
    {
      kind: 'Physical',
      attackerId: unitId,
      targetId: holderId,
      attackType: 'break-grapple',
    },
  );
});
