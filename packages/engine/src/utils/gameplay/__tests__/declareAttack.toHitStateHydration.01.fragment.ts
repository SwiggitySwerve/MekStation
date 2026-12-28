import { withUnitState } from '@/__tests__/helpers/sessionState';
import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import {
  GameSide,
  type IAttackDeclaredPayload,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IUnitGameState,
  RangeBracket,
} from '@/types/gameplay';

import {
  addC3Network,
  createC3MasterSlaveNetwork,
  createC3Unit,
  createEmptyC3State,
} from '../c3Network';
import { buildDefaultComponentDamageState } from '../componentDamage';
import {
  advancePhase,
  createGameSession,
  declareAttack,
  rollInitiative,
  startGame,
} from '../gameSessionCore';
import {
  buildConfig,
  buildMediumLaserAttack,
  buildUnits,
  firstAttackDeclaredPayload,
  setupWeaponAttackSession,
} from './declareAttack.test-helpers';

/**
 * A medium laser declared at five hexes with a C3 slave three hexes nearer the
 * target. `masterAt` and `slaveAt` are the positions the network records.
 */
function declareWithC3Spotter(
  masterAt: IHexCoordinate,
  slaveAt: IHexCoordinate,
  spotterState: Partial<IUnitGameState>,
): IAttackDeclaredPayload {
  const c3Network = createC3MasterSlaveNetwork('session-c3', [
    createC3Unit({
      entityId: 'attacker',
      teamId: GameSide.Player,
      role: 'master',
      position: masterAt,
    }),
    createC3Unit({
      entityId: 'spotter',
      teamId: GameSide.Player,
      role: 'slave',
      position: slaveAt,
    }),
  ]);

  expect(c3Network).not.toBeNull();

  let session = createGameSession(
    buildConfig(),
    [
      ...buildUnits(),
      {
        id: 'spotter',
        name: 'C3 Spotter',
        side: GameSide.Player,
        unitRef: 'c3-spotter',
        pilotRef: 'pilot-spotter',
        gunnery: 4,
        piloting: 5,
      } as IGameUnit,
    ],
    {
      c3Network: addC3Network(createEmptyC3State(), c3Network!),
    },
  );

  expect(session.currentState.c3Network?.networks).toHaveLength(1);
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session);
  session = advancePhase(session);
  session = advancePhase(session);

  const positionedSession: IGameSession = {
    ...session,
    currentState: {
      ...session.currentState,
      units: {
        ...session.currentState.units,
        attacker: {
          ...session.currentState.units.attacker,
          position: { q: 5, r: 0 },
        },
        spotter: {
          ...session.currentState.units.spotter,
          position: { q: 2, r: 0 },
          ...spotterState,
        },
        target: {
          ...session.currentState.units.target,
          position: { q: 0, r: 0 },
        },
      },
    },
  };

  const result = declareAttack(
    positionedSession,
    'attacker',
    'target',
    [buildMediumLaserAttack()],
    5,
    RangeBracket.Medium,
  );
  return firstAttackDeclaredPayload(result);
}

describe('declareAttack to-hit state hydration', () => {
  it('threads session-authored C3 network formation into declared direct-fire to-hit', () => {
    // The network records stale positions; the units' own must be used.
    const payload = declareWithC3Spotter(
      { q: 99, r: 99 },
      { q: 99, r: 99 },
      {},
    );
    expect(payload.toHitNumber).toBe(4);
    expect(payload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Range (short)',
          value: 0,
          source: 'range',
        }),
        expect.objectContaining({
          name: 'C3 Network',
          value: 0,
          source: 'equipment',
        }),
      ]),
    );
    expect(payload.modifiers).not.toContainEqual(
      expect.objectContaining({ name: 'Range (medium)' }),
    );
  });

  it('refreshes session-authored C3 lifecycle state before declared to-hit', () => {
    const payload = declareWithC3Spotter(
      { q: 5, r: 0 },
      { q: 2, r: 0 },
      { destroyed: true },
    );
    expect(payload.toHitNumber).toBe(6);
    expect(payload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Range (medium)',
          value: 2,
          source: 'range',
        }),
      ]),
    );
    expect(payload.modifiers).not.toContainEqual(
      expect.objectContaining({ name: 'C3 Network' }),
    );
  });

  it('threads pilot wounds, sensor hits, actuator damage, and attacker prone state', () => {
    const session = setupWeaponAttackSession();
    const componentDamage = buildDefaultComponentDamageState();
    const hydratedSession = withUnitState(session, 'attacker', {
      ...session.currentState.units.attacker,
      pilotWounds: 1,
      prone: true,
      weaponLocationById: { 'medium-laser-1': 'RIGHT_ARM' },
      componentDamage: {
        ...componentDamage,
        sensorHits: 1,
        actuatorsByLocation: {
          right_arm: { [ActuatorType.UPPER_ARM]: true },
        },
      },
    });

    const result = declareAttack(
      hydratedSession,
      'attacker',
      'target',
      [buildMediumLaserAttack()],
      3,
      RangeBracket.Short,
    );

    const payload = firstAttackDeclaredPayload(result);
    expect(payload.toHitNumber).toBe(10);
    expect(payload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Pilot Wounds',
          value: 1,
          source: 'other',
        }),
        expect.objectContaining({
          name: 'Sensor Damage',
          value: 2,
          source: 'damage',
        }),
        expect.objectContaining({
          name: 'Actuator Damage',
          value: 1,
          source: 'damage',
        }),
        expect.objectContaining({
          name: 'Attacker Prone',
          value: 2,
          source: 'other',
        }),
      ]),
    );
  });
});
