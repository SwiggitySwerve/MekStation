import { EngineType } from '@/types/construction/EngineType';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameUnit,
  type IAmmoExplosionPayload,
  type IDamageAppliedPayload,
  type IPilotHitPayload,
} from '@/types/gameplay';
import { buildStructuralCriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/manifest';

import { resolveHeatPhase } from '../gameSession';
import {
  createDiceRoller,
  setupGameAtHeatPhase,
  setUnitHeat,
} from './heatSystem.test-helpers';

function seedUnitArmorStructure(
  session: ReturnType<typeof setupGameAtHeatPhase>,
  unitId: string,
  armor: Record<string, number>,
  structure: Record<string, number>,
) {
  let currentSession = session;
  const { deriveState } = require('../gameState');
  const locations = new Set([...Object.keys(armor), ...Object.keys(structure)]);

  for (const location of Array.from(locations)) {
    const event: IGameEvent = {
      id: `seed-${unitId}-${location}`,
      gameId: currentSession.id,
      sequence: currentSession.events.length,
      timestamp: new Date().toISOString(),
      type: GameEventType.DamageApplied,
      turn: currentSession.currentState.turn,
      phase: GamePhase.Heat,
      actorId: unitId,
      payload: {
        unitId,
        location,
        damage: 0,
        armorRemaining: armor[location] ?? 0,
        structureRemaining: structure[location] ?? 0,
        locationDestroyed: false,
      },
    };
    const events = [...currentSession.events, event];
    currentSession = {
      ...currentSession,
      events,
      currentState: deriveState(currentSession.id, events),
    };
  }

  return currentSession;
}

function createAmmoCookoffUnits(
  caseProtection?: Readonly<Record<string, 'case' | 'case_ii'>>,
): IGameUnit[] {
  return [
    {
      id: 'unit-1',
      name: 'Spotter',
      side: GameSide.Player,
      unitRef: 'spotter',
      pilotRef: 'pilot-1',
      gunnery: 4,
      piloting: 5,
      heatSinks: 0,
    },
    {
      id: 'unit-2',
      name: 'Ammo Subject',
      side: GameSide.Opponent,
      unitRef: 'ammo-subject',
      pilotRef: 'pilot-2',
      gunnery: 4,
      piloting: 5,
      heatSinks: 0,
      ammoConstruction: [
        {
          binId: 'rt-ac20-bin',
          weaponType: 'AC/20',
          location: 'right_torso',
          maxRounds: 5,
          damagePerRound: 20,
          isExplosive: true,
        },
      ],
      // A standard engine: the lost side torso takes no engine slot with it.
      criticalSlotManifest: buildStructuralCriticalSlotManifest({
        engineType: EngineType.STANDARD,
        engineRating: 250,
      }),
      ...(caseProtection !== undefined ? { caseProtection } : {}),
    },
  ];
}

/** Resolves heat with a failing 7 for the first roll, then 12 for every other. */
function resolveWithFailedAmmoCheck(
  session: ReturnType<typeof setupGameAtHeatPhase>,
) {
  let ammoCheckRolled = false;
  return resolveHeatPhase(session, () => {
    const total = ammoCheckRolled ? 12 : 7;
    ammoCheckRolled = true;
    return createDiceRoller(total)();
  });
}

describe('resolveHeatPhase', () => {
  describe('heat-induced ammo explosions with CASE', () => {
    // MegaMek 48fcb2f64 TWRulesHeat.java:110-150: one rack's damage decides,
    // a tie goes to the bin with the most damage left.
    it.each([
      {
        name: 'the rack that hits hardest',
        other: { damagePerRound: 2, maxRounds: 200 },
        exploded: 'rt-ac20-bin',
      },
      {
        name: 'the fuller of two equal racks',
        other: { damagePerRound: 20, maxRounds: 4 },
        exploded: 'rt-ac20-bin',
      },
    ])('explodes $name, not the first bin', ({ other, exploded }) => {
      const units = createAmmoCookoffUnits({ right_torso: 'case' }).map(
        (unit) => ({
          ...unit,
          ammoConstruction: unit.ammoConstruction?.flatMap((bin) => [
            {
              ...bin,
              binId: 'a-first-bin',
              damagePerRound: other.damagePerRound,
              maxRounds: other.maxRounds,
            },
            bin,
          ]),
        }),
      );
      let session = setupGameAtHeatPhase(units);
      session = setUnitHeat(session, 'unit-2', 30);
      session = resolveWithFailedAmmoCheck(session);

      const explosions = session.events.filter(
        (event) => event.type === GameEventType.AmmoExplosion,
      );
      expect(
        explosions.map(
          (event) => (event.payload as IAmmoExplosionPayload).binId,
        ),
      ).toEqual([exploded]);
    });

    it('routes protected cookoff damage through CASE cap without transfer or unit destruction', () => {
      let session = setupGameAtHeatPhase(
        createAmmoCookoffUnits({ right_torso: 'case' }),
      );
      session = seedUnitArmorStructure(
        session,
        'unit-2',
        {
          right_torso: 10,
          center_torso: 20,
        },
        {
          right_torso: 10,
          center_torso: 20,
        },
      );
      session = setUnitHeat(session, 'unit-2', 30);

      // MegaMek 48fcb2f64 HeatResolver.java:805-806: heat 30 still rolls
      // against 8, so the first roll (the ammo check) is a failing 7; every
      // later roll stays 12.
      session = resolveWithFailedAmmoCheck(session);

      const ammoExplosion = session.events.find(
        (event) =>
          event.type === GameEventType.AmmoExplosion &&
          event.actorId === 'unit-2',
      );
      expect(ammoExplosion?.payload as IAmmoExplosionPayload).toMatchObject({
        unitId: 'unit-2',
        location: 'right_torso',
        binId: 'rt-ac20-bin',
        caseProtection: 'case',
        source: 'HeatInduced',
      });

      const heatDamage = session.events
        .filter(
          (event) =>
            event.type === GameEventType.DamageApplied &&
            event.actorId === 'unit-2' &&
            event.phase === GamePhase.Heat,
        )
        .map((event) => event.payload as IDamageAppliedPayload)
        .filter((payload) => payload.damage > 0);
      expect(heatDamage).toEqual([
        expect.objectContaining({
          unitId: 'unit-2',
          location: 'right_torso',
          damage: 10,
          armorRemaining: 10,
          structureRemaining: 0,
          locationDestroyed: true,
        }),
      ]);

      const pilotHit = session.events.find(
        (event) =>
          event.type === GameEventType.PilotHit &&
          event.actorId === 'unit-2' &&
          event.phase === GamePhase.Heat &&
          (event.payload as IPilotHitPayload).source === 'ammo_explosion',
      );
      // MegaMek 48fcb2f64 TWGameManager.java:24662-24694: CASE contains the
      // damage, not the two pilot hits.
      expect(pilotHit?.payload as IPilotHitPayload).toMatchObject({
        wounds: 2,
        totalWounds: 2,
      });

      expect(
        session.events.some(
          (event) =>
            event.type === GameEventType.TransferDamage &&
            event.actorId === 'unit-2' &&
            event.phase === GamePhase.Heat,
        ),
      ).toBe(false);
      expect(
        session.events.some(
          (event) =>
            event.type === GameEventType.UnitDestroyed &&
            event.actorId === 'unit-2',
        ),
      ).toBe(false);
      expect(
        session.currentState.units['unit-2'].ammoState?.['rt-ac20-bin']
          .remainingRounds,
      ).toBe(0);
      expect(session.currentState.units['unit-2'].destroyed).toBe(false);
    });
  });
});
