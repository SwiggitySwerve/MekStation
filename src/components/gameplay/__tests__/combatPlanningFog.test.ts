/**
 * Planning surfaces project the selected target with the same viewer-known
 * units as the map (`viewerKnownCombatState`): the planning-panel fallback,
 * the attack composer forecast and the command-preview fallback. A grounded
 * DropShip between the attacker and its visible target blocks LOS when the
 * viewer can see it or in a full-information view, and never when it is
 * hidden, last-known or has no token. Authoritative declaration still reads
 * the full session and rejects the blocked shot.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * `TWGameManager.java:25996-26045` (a blind-game client only receives the
 * entities it can see, so no client-side forecast can trace an unseen ship),
 * `LosEffects.java:1536-1541` (only attacker and target are excluded),
 * `Dropship.java:581-589` (seven-hex footprint at altitude 0).
 */
import type { IGameSession, IUnitToken, IWeaponStatus } from '@/types/gameplay';

import { declareInteractiveSessionAttackGroup } from '@/engine/InteractiveSession.actions.attack';
import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import { forecastByWeaponId } from '@/lib/battle-session/planning/attackForecast';
import { combatProjectionForAttackTarget } from '@/lib/battle-session/planning/combatPlan';
import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { baseGameUnit } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';

import { buildLayoutPreviewInputs } from './GameplayLayout.commandPreview.test-helpers';

// Ship centred at (2,1): footprint holds (2,0) and (3,0) on the (0,0)->(4,0) line.
const POSITIONS = {
  attacker: { q: 0, r: 0 },
  ship: { q: 2, r: 1 },
  target: { q: 4, r: 0 },
} as const;

const weapon = {
  id: 'laser',
  name: 'Large Laser',
  location: 'right_arm',
  heat: 8,
  damage: 8,
  destroyed: false,
  firedThisTurn: false,
  ranges: { short: 5, medium: 10, long: 15 },
} satisfies IWeaponStatus;

function encounter(): IGameSession {
  let session = createGameSession(
    { mapRadius: 6, turnLimit: 0, optionalRules: [], victoryConditions: [] },
    [
      baseGameUnit({ id: 'attacker', unitType: UnitType.BATTLEMECH }),
      baseGameUnit({
        id: 'ship',
        side: GameSide.Opponent,
        unitType: UnitType.DROPSHIP,
      }),
      baseGameUnit({
        id: 'target',
        side: GameSide.Opponent,
        unitType: UnitType.BATTLEMECH,
      }),
    ],
  );
  session = advancePhase(rollInitiative(startGame(session, GameSide.Player)));
  for (const [unitId, to] of Object.entries(POSITIONS)) {
    session = appendEvent(
      session,
      createMovementDeclaredEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        unitId,
        from: session.currentState.units[unitId].position,
        to,
        facing: unitId === 'attacker' ? Facing.Southeast : Facing.North,
        movementType: MovementType.Stationary,
        mpUsed: 0,
        heatGenerated: 0,
        path: [to],
        options: { hexesMoved: 0 },
      }),
    );
    session = appendEvent(
      session,
      createMovementLockedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        unitId,
      ),
    );
  }
  return advancePhase(session);
}

type ShipView = 'full' | 'visible' | 'hidden' | 'lastKnown' | 'absent';

/** The viewer's map tokens: own attacker and the visible target, plus the ship as `view`. */
function viewerTokens(session: IGameSession, view: ShipView): IUnitToken[] {
  const token = (unitId: string, fogStatus?: IUnitToken['fogStatus']) => {
    const state = session.currentState.units[unitId];
    const base = unitStateToToken(unitId, state, {
      name: unitId,
      side: state.side,
    });
    return fogStatus
      ? {
          ...base,
          fogStatus,
          ...(fogStatus === 'lastKnown'
            ? { lastKnownPosition: state.position }
            : {}),
        }
      : base;
  };
  if (view === 'full') {
    return ['attacker', 'ship', 'target'].map((id) => token(id));
  }
  const tokens = [token('attacker', 'visible'), token('target', 'visible')];
  if (view !== 'absent') tokens.push(token('ship', view));
  return tokens;
}

function planningLosState(session: IGameSession, view: ShipView) {
  return combatProjectionForAttackTarget({
    selected: {
      id: 'attacker',
      state: session.currentState.units.attacker,
      unit: session.units[0],
    },
    targetUnitId: 'target',
    session,
    grid: createRecoveredGridFromSession(session),
    unitWeaponStatuses: [weapon],
    viewerTokens: viewerTokens(session, view),
  })?.losState;
}

function forecastToHit(session: IGameSession, view: ShipView) {
  return forecastByWeaponId(
    {
      focusedTargetId: 'target',
      composedTwist: null,
      assignments: [{ weaponId: weapon.id, targetId: 'target' }],
    },
    {
      active: true,
      unit: session.currentState.units.attacker,
      attackerId: 'attacker',
      weapons: [weapon],
      session,
      grid: createRecoveredGridFromSession(session),
      gunnery: 4,
      heatDissipation: 10,
      movementHeat: 0,
      viewerTokens: viewerTokens(session, view),
    },
  ).get(weapon.id)?.finalToHit;
}

function previewLosState(session: IGameSession, view: ShipView) {
  return buildLayoutPreviewInputs({
    currentState: session.currentState,
    events: session.events,
    selectedUnitId: 'attacker',
    activeTargetId: 'target',
    tokens: viewerTokens(session, view),
    unitBindings: session.units,
    mapRadius: 6,
    grid: createRecoveredGridFromSession(session),
    unitWeapons: { attacker: [weapon] },
    hitChance: null,
  }).combatInfo?.losState;
}

describe('planning surfaces read the viewer-known combat state', () => {
  const session = encounter();
  // Oracle: the same encounter with the ship removed from the session.
  const { ship: _ship, ...unitsWithoutShip } = session.currentState.units;
  const clearForecast = forecastToHit(
    {
      ...session,
      units: session.units.filter((unit) => unit.id !== 'ship'),
      currentState: { ...session.currentState, units: unitsWithoutShip },
    },
    'absent',
  );
  const surfaces = {
    planning: (view: ShipView) => planningLosState(session, view),
    preview: (view: ShipView) => previewLosState(session, view),
    forecast: (view: ShipView) => forecastToHit(session, view),
  };
  const blocked = {
    planning: 'blocked',
    preview: 'blocked',
    forecast: undefined,
  };
  const clear = {
    planning: 'clear',
    preview: 'clear',
    forecast: clearForecast,
  };
  const cases = (views: readonly ShipView[]) =>
    views.flatMap((view) =>
      (Object.keys(surfaces) as (keyof typeof surfaces)[]).map(
        (surface) => [surface, view] as const,
      ),
    );

  it('projects a real to-hit number once the ship is out of view', () => {
    expect(clearForecast).toEqual(expect.any(Number));
  });

  it.each(cases(['full', 'visible']))(
    'the %s projection is blocked by a %s DropShip',
    (surface, view) => {
      expect(surfaces[surface](view)).toBe(blocked[surface]);
    },
  );

  it.each(cases(['hidden', 'lastKnown', 'absent']))(
    'the %s projection is never blocked or shifted by a %s DropShip',
    (surface, view) => {
      expect(surfaces[surface](view)).toBe(clear[surface]);
    },
  );

  it('leaves the projections unfiltered without viewer tokens', () => {
    expect(
      combatProjectionForAttackTarget({
        selected: {
          id: 'attacker',
          state: session.currentState.units.attacker,
          unit: session.units[0],
        },
        targetUnitId: 'target',
        session,
        grid: createRecoveredGridFromSession(session),
        unitWeaponStatuses: [weapon],
      })?.losState,
    ).toBe('blocked');
  });

  it('still rejects the blocked shot authoritatively', () => {
    const declared = declareInteractiveSessionAttackGroup({
      session,
      attackerId: 'attacker',
      targetId: 'target',
      weaponIds: [weapon.id],
      weaponsByUnit: new Map([
        [
          'attacker',
          [
            {
              id: weapon.id,
              name: weapon.name,
              location: weapon.location,
              heat: weapon.heat,
              damage: weapon.damage,
              destroyed: false,
              shortRange: 5,
              mediumRange: 10,
              longRange: 15,
              minRange: 0,
              ammoPerTon: -1,
            },
          ],
        ],
      ]),
      grid: createRecoveredGridFromSession(session),
    });
    expect(declared.events.at(-1)).toMatchObject({
      type: GameEventType.AttackInvalid,
    });
  });
});
