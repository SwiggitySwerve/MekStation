/**
 * A swarm attack in a hosted match: the orders go through the server's intent
 * handling, and both players' mirrors follow the squad or platoon onto the
 * 'Mech, its damage and its letting go.
 */
import { adapted, pilot } from '@/engine/__tests__/catalogBattle';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { physicalOptionsByTarget } from '@/lib/battle-session/planning/physicalAttackOptions';
import {
  declareMovementIntent,
  declarePhysicalIntent,
  endPhaseIntent,
  passActivationIntent,
} from '@/lib/multiplayer/gameIntentMap';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
} from '@/types/gameplay';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSession';

import { GUEST, HOST, openHostedBattle } from './hostedBattle.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const ELEMENTALS = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';

it.each([
  ['squad', ELEMENTALS, ATLAS],
  ['platoon', 'infantry/clan-foot-point-anti-mech-flamer', ATLAS],
  // The same orders against a tank, which then shakes the squad off instead.
  ['squad', ELEMENTALS, 'vehicles/Manticore Heavy Tank'],
  // The Atlas leaves the map with the squad on it, and the battle can end.
  ['squad', ELEMENTALS, ATLAS, true],
])(
  "carries a %s's swarm from %s onto %s to both players",
  async (kind, source, hostSource, leaves = false) => {
    const vehicle = hostSource !== ATLAS;
    const { host, session, phase, send, advanceTo, mirrors } =
      await openHostedBattle({
        playerUnits: [adapted(source, GameSide.Player, 'squad')],
        opponentUnits: [adapted(hostSource, GameSide.Opponent, 'atlas')],
        // A piloting skill of 0 needs a 2, so the squad cannot miss.
        gameUnits: [
          { ...pilot('squad', GameSide.Player), piloting: 0 },
          pilot('atlas', GameSide.Opponent),
        ],
      });
    const order = async (attackType: 'swarm' | 'stop-swarm'): Promise<void> => {
      // The Atlas passes if the turns give it the first order.
      if (getActivePhaseUnitId(session()) === 'atlas') {
        await send(GUEST, passActivationIntent(GUEST, 'atlas'));
      }
      await send(
        HOST,
        declarePhysicalIntent(HOST, {
          attackerId: 'squad',
          targetId: 'atlas',
          attackType,
        }),
      );
    };
    /** The squad and the Atlas close on the named rows, or stand still. */
    const move = async (squadR: number, atlasR: number): Promise<void> => {
      await advanceTo(GamePhase.Movement);
      const orders = {
        atlas: [GUEST, atlasR, Facing.South, 'walk'],
        squad: [HOST, squadR, Facing.North, 'jump'],
      } as const;
      for (let step = 0; phase() === GamePhase.Movement; step += 1) {
        const unitId = getActivePhaseUnitId(session());
        if (step > 1 || (unitId !== 'atlas' && unitId !== 'squad')) break;
        const [playerId, r, facing, movementType] = orders[unitId];
        const { position } = session().currentState.units[unitId];
        await send(
          playerId,
          declareMovementIntent(playerId, {
            unitId,
            to: { q: position.q, r },
            facing,
            // One hex is a walk; a jump would open the early melee window.
            movementType:
              position.r === r
                ? 'stationary'
                : Math.abs(position.r - r) === 1
                  ? 'walk'
                  : movementType,
          }),
        );
      }
      await advanceTo(GamePhase.WeaponAttack);
    };
    const expectLink = (squad?: string, hostId?: string): void => {
      for (const mirror of mirrors()) {
        const { units } = mirror.currentState;
        expect(units.atlas.swarmedByUnitId).toBe(squad);
        const combat = units.squad.combatState;
        expect(combat?.kind).toBe(kind);
        expect(swarmHostId(units.squad)).toBe(hostId);
        expect(units.atlas.armor).toEqual(
          session().currentState.units.atlas.armor,
        );
      }
    };

    // They deploy ten hexes apart and close until both stand in one hex. The
    // platoon is too slow for that, so the Atlas walks to it.
    if (kind === 'squad') {
      await move(2, -2);
      await move(-1, -2);
      await move(-2, -2);
    } else {
      for (let turn = 0; turn < 10; turn += 1) {
        const { squad, atlas } = session().currentState.units;
        const gap = squad.position.r - atlas.position.r;
        if (gap === 0) break;
        // Next to each other, the platoon steps into the Atlas's hex.
        if (gap === 1) await move(atlas.position.r, atlas.position.r);
        else {
          const step = Math.min(2, gap - 1);
          await move(squad.position.r, atlas.position.r + step);
        }
      }
    }
    await advanceTo(GamePhase.WeaponAttack);
    expect(session().currentState.units.squad.position).toEqual(
      session().currentState.units.atlas.position,
    );
    // The hosted screen offers what this returns for its mirror.
    const [screen] = mirrors();
    expect(
      physicalOptionsByTarget(
        screen,
        new Map(),
        'squad',
        createMinimalGrid(8),
      ).atlas.find(({ attackType }) => attackType === 'swarm')?.toHit.allowed,
    ).toBe(true);
    /** The tank's driver orders the shake-off where it stands. */
    const shakeOff = async (): Promise<void> => {
      await advanceTo(GamePhase.Movement);
      const active = getActivePhaseUnitId(session());
      if (active !== 'atlas') {
        // The squad, if it still moves on its own, stands still first.
        const { position } = session().currentState.units.squad;
        await send(
          HOST,
          declareMovementIntent(HOST, {
            unitId: 'squad',
            to: position,
            facing: Facing.North,
            movementType: 'stationary',
          }),
        );
      }
      expect(getActivePhaseUnitId(session())).toBe('atlas');
      const { position, facing } = session().currentState.units.atlas;
      await send(
        GUEST,
        declareMovementIntent(GUEST, {
          unitId: 'atlas',
          to: position,
          facing,
          movementType: 'run',
          shakeOffSwarm: true,
        }),
      );
    };
    const declaredShakeOffs = () =>
      session().events.filter(
        ({ type, payload }) =>
          type === GameEventType.MovementDeclared && 'shakeOffSwarm' in payload,
      );
    if (vehicle) {
      // Nothing is on the tank yet, so the order is refused.
      await shakeOff();
      expect(declaredShakeOffs()).toHaveLength(0);
      expect(
        session().events.some(
          ({ type }) => type === GameEventType.MovementInvalid,
        ),
      ).toBe(true);
      await advanceTo(GamePhase.WeaponAttack);
    }
    await order('swarm');
    await advanceTo(GamePhase.Heat);
    expectLink('squad', 'atlas');

    await advanceTo(GamePhase.PhysicalAttack);
    expect(
      session().events.some(({ type }) => type === GameEventType.SwarmDamage),
    ).toBe(true);
    expectLink('squad', 'atlas');
    if (vehicle) {
      // A swarm hit that stuns the crew keeps them from flanking for a turn.
      // The driver tries until the squad is off.
      const held = () => session().currentState.units.atlas.swarmedByUnitId;
      for (let turn = 0; turn < 8 && held(); turn += 1) {
        if (turn > 0) await advanceTo(GamePhase.WeaponAttack);
        await shakeOff();
      }
      expect(declaredShakeOffs().length).toBeGreaterThan(0);
      const rolled = session().events.find(
        ({ type, actorId }) =>
          type === GameEventType.PSRResolved && actorId === 'atlas',
      );
      expect(rolled).toBeDefined();
      // The squad thrown off has no turn in this phase, for either player.
      expect(
        session().currentState.units.atlas.swarmedByUnitId,
      ).toBeUndefined();
      expect(phase()).toBe(GamePhase.Movement);
      expect(getActivePhaseUnitId(session())).toBeNull();
      expect(mirrors().map(getActivePhaseUnitId)).toEqual([null, null]);
      for (const mirror of mirrors()) {
        expect(mirror.currentState.units.atlas.swarmedByUnitId).toBe(
          session().currentState.units.atlas.swarmedByUnitId,
        );
      }
      await host.closeMatch();
      return;
    }
    if (leaves) {
      await send(GUEST, {
        type: 'withdraw',
        payload: { unitId: 'atlas', edge: 'south' },
        authorPeerId: GUEST,
      });
      const atlas = () => session().currentState.units.atlas;
      while (atlas().position.r < 8) {
        await advanceTo(GamePhase.WeaponAttack);
        await advanceTo(GamePhase.Movement);
        expectLink('squad', 'atlas');
        const { q, r } = atlas().position;
        await send(
          GUEST,
          declareMovementIntent(GUEST, {
            unitId: 'atlas',
            to: { q, r: Math.min(8, r + 5) },
            facing: Facing.South,
            movementType: 'run',
          }),
        );
        expect(atlas().position.r).toBeGreaterThan(r);
      }
      expectLink('squad', 'atlas');
      await send(HOST, endPhaseIntent(HOST));
      expect(atlas().hasRetreated).toBe(true);
      expectLink();
      expect(session().currentState.status).toBe(GameStatus.Completed);
      await host.closeMatch();
      return;
    }
    await advanceTo(GamePhase.WeaponAttack);
    await order('stop-swarm');
    await advanceTo(GamePhase.Heat);
    for (const { currentState } of mirrors()) {
      expect(currentState.units.atlas.swarmedByUnitId).toBeUndefined();
      expect(currentState.units.squad.combatState).not.toHaveProperty(
        'state.swarmingUnitId',
      );
    }

    await host.closeMatch();
  },
);
