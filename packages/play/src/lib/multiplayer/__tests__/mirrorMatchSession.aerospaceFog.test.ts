import { filterEventForPlayer } from '@/lib/multiplayer/server/fogOfWar';
/**
 * Exercise the projection beneath fog admission and feed its actual JSON
 * frames through the client and replay gate. Private fog reads stay closed.
 * @spec openspec/specs/fog-of-war/spec.md
 */
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay';
import { AerospaceArc } from '@/types/unit/AerospaceArcTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';
import { emitAerospaceDamage } from '@/utils/gameplay/gameSessionAerospaceAttackResolution';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';
import { applyEvent } from '@/utils/gameplay/gameState';
import {
  baseGameUnit,
  SAMPLE_AERO_INIT,
  SAMPLE_GROUNDED_DROPSHIP,
} from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { buildNativeDamageBatch } from '@/utils/gameplay/nativeAttackHitEvents';

import { buildMirrorSessionGated } from '../mirrorMatchSession';
import { projectEventForViewerClass } from '../server/projection/ViewerFrameProjector';
import { openReadyClient } from './clientDeliveryFixture';

const shooter = 'player-1';
const target = 'opponent-1';

describe.each([
  { unitType: UnitType.AEROSPACE, aerospaceInit: SAMPLE_AERO_INIT },
  SAMPLE_GROUNDED_DROPSHIP,
])('fogged $unitType damage at the client', (details) => {
  function createSession() {
    return createGameSession(
      {
        mapRadius: 8,
        turnLimit: 10,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [
        baseGameUnit({ id: shooter }),
        baseGameUnit({ id: target, side: GameSide.Opponent, ...details }),
      ],
      { id: 'm1' },
    );
  }

  function stream() {
    const session = createSession();
    const { sockets, errors, applied } = openReadyClient();
    let state = session.currentState;
    const history = [...session.events];
    function send(event: IGameEvent, visible: boolean) {
      const filtered = filterEventForPlayer(event, GameSide.Player, state, {
        fogOfWar: true,
        canSeeUnit: (_player, unit) => unit === shooter || visible,
      });
      if (!filtered) throw new Error('No feedback for the shooter');
      const frame = projectEventForViewerClass(
        prepareEventForSerialization(filtered, 'match-broadcast'),
        'player',
      );
      if (frame.kind !== 'project') throw frame.error;
      expect(frame.event).not.toHaveProperty('sequence');
      const deliverySequence = applied.length;
      sockets.last().inject({
        kind: 'Event',
        matchId: session.id,
        ts: event.timestamp,
        deliverySequence,
        event: frame.event,
      });
      expect(errors).toEqual([]);
      expect(applied).toHaveLength(deliverySequence + 1);
      const mirror = buildMirrorSessionGated(applied);
      if (mirror.kind !== 'session') throw new Error(JSON.stringify(mirror));
      return mirror.session.currentState.units[target];
    }
    send(history[0], true);
    function hit(damage: number, visible: boolean) {
      const combat = state.units[target].combatState;
      if (combat?.kind !== 'aero')
        throw new Error('Missing native aerospace state');
      const events = buildNativeDamageBatch(
        {
          gameId: session.id,
          history,
          turn: 1,
          phase: GamePhase.WeaponAttack,
          targetId: target,
          attackerId: shooter,
        },
        (output) =>
          emitAerospaceDamage(
            {
              state: combat.state,
              unitId: target,
              sourceUnitId: shooter,
              damage,
              arc: AerospaceArc.NOSE,
              groundedDropShip: details.unitType === UnitType.DROPSHIP,
              diceRoller: () => 4,
            },
            output,
          ),
      );
      return events.map((event) => {
        state = applyEvent(state, event);
        history.push(event);
        const unit = send(event, visible);
        return {
          type: event.type,
          unit,
          authority: state.units[target],
          delivered: applied[applied.length - 1],
        };
      });
    }
    return hit;
  }

  it.each([
    { sourceUnitId: undefined, location: AerospaceArc.NOSE },
    { sourceUnitId: shooter, location: 'center_torso' },
  ])(
    'preserves the historical location fold for $location with source $sourceUnitId',
    ({ location, sourceUnitId }) => {
      const session = createSession();
      const event = createDamageAppliedEvent({
        gameId: session.id,
        sequence: 1,
        turn: 1,
        unitId: target,
        sourceUnitId,
        location,
        damage: 3,
        armorRemaining: 17,
        structureRemaining: 8,
        locationDestroyed: false,
      });
      const { units } = applyEvent(session.currentState, event);
      expect(units[target].armor[location]).toBe(17);
      expect(units[target].structure[location]).toBe(8);
    },
  );

  it('keeps the last visible hull during a hidden hit, then accepts the next full update', () => {
    const hit = stream();
    const [known] = hit(3, true);
    expect(known.unit.armor.nose).toBe(17);
    const [hidden] = hit(4, false);
    expect(hidden.authority.armor.nose).toBe(13);
    expect(hidden.delivered).not.toHaveProperty('payload.aerospaceState');
    expect(hidden.delivered).not.toHaveProperty('payload.aerospaceEvents');
    expect(hidden.unit).toEqual({ ...known.unit, damageThisPhase: 7 });
    const [visible] = hit(2, true);
    expect(visible.unit).toEqual(visible.authority);
    expect(visible.unit.armor.nose).toBe(11);
  });

  it('waits for the id-only destruction without manufacturing a destroyed arc', () => {
    const hit = stream();
    const [known] = hit(1, true);
    const [damage, destroyed] = hit(120, false);
    expect(damage.type).toBe(GameEventType.DamageApplied);
    expect(damage.delivered).toMatchObject({
      payload: { location: 'Nose', locationDestroyed: true },
    });
    expect(damage.unit).toEqual({ ...known.unit, damageThisPhase: 121 });
    expect(destroyed.type).toBe(GameEventType.UnitDestroyed);
    expect(destroyed.delivered).toHaveProperty('payload', { unitId: target });
    expect(destroyed.unit.destroyed).toBe(true);
    expect(destroyed.unit.destroyedLocations).toEqual([]);
  });
});
