/**
 * Canonical BattleMech armor/structure pip projection, rear armor, location
 * variants (Biped, Quad, Tripod), optional roster, multi-turn cursor rewind,
 * and non-inventing frame-0 deployment tests for `useHexMapStateFromEvents`.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` parity citations:
 * - `megamek/src/megamek/common/units/Mek.java:161-170` (LOC_* constants incl. LOC_CENTER_LEG)
 * - `megamek/src/megamek/common/units/Mek.java:2547-2591` (torso rear armor only)
 * - `megamek/src/megamek/common/units/Mek.java:3153-3185` (transfer & dependent locations)
 * - `megamek/src/megamek/common/units/BipedMek.java:55-58` (biped abbreviations)
 * - `megamek/src/megamek/common/units/QuadMek.java:66-70,88-96` (quad legs in arm/leg slots)
 * - `megamek/src/megamek/common/units/TripodMek.java:63-66` (tripod CL / Center Leg)
 * - `megamek/src/megamek/common/units/Entity.java:4658-4674` (shared torso internal structure)
 */

import type {
  ArmorPipState,
  IDamageAppliedPayload,
  IGameCreatedPayload,
  IGameEvent,
  ILocationDestroyedPayload,
  IMovementDeclaredPayload,
  ITransferDamagePayload,
} from '@/types/gameplay';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';

import { deriveHexMapStateFromEvents } from '../useHexMapStateFromEvents';
import {
  makeEvent,
  makeStandardGameCreatedEvent,
  makeUnit,
  requireHumanoidArmorPipState,
  requireMechToken,
} from './useHexMapStateFromEvents.test-helpers';

function requireQuadArmorPipState(
  state: ArmorPipState | undefined,
): Extract<ArmorPipState, { readonly archetype: 'quad' }> {
  expect(state?.archetype).toBe('quad');
  if (state?.archetype !== 'quad') {
    throw new Error('Expected quad armor pip state');
  }
  return state;
}

function makeCustomGameCreatedEvent(
  units: IGameCreatedPayload['units'],
  mapRadius = 17,
): IGameEvent {
  const payload: IGameCreatedPayload = {
    config: {
      mapRadius,
      turnLimit: 0,
      victoryConditions: ['destruction'],
      optionalRules: [],
    },
    units,
  };
  return makeEvent({
    sequence: 0,
    turn: 0,
    phase: GamePhase.Initiative,
    type: GameEventType.GameCreated,
    payload,
  });
}

describe('deriveHexMapStateFromEvents canonical BattleMech pips and deployment fidelity', () => {
  describe('canonical snake_case damage, critical, and destruction locations', () => {
    it.each([
      ['head', 'head'],
      ['center_torso', 'centerTorso'],
      ['left_torso', 'leftTorso'],
      ['right_torso', 'rightTorso'],
      ['left_arm', 'leftArm'],
      ['right_arm', 'rightArm'],
      ['left_leg', 'leftLeg'],
      ['right_leg', 'rightLeg'],
    ] as const)(
      'maps canonical ComponentDestroyed %s to humanoid pip %s',
      (location, pipKey) => {
        const events: IGameEvent[] = [
          makeStandardGameCreatedEvent(),
          makeEvent({
            sequence: 1,
            type: GameEventType.ComponentDestroyed,
            payload: {
              unitId: 'player-1',
              location,
              componentType: 'weapon',
              slotIndex: 0,
            },
          }),
        ];

        const state = deriveHexMapStateFromEvents(events, 1);
        const mech = requireMechToken(
          state.tokens.find((t) => t.unitId === 'player-1'),
          'player-1',
        );
        const pipState = requireHumanoidArmorPipState(mech.armorPipState);
        expect(pipState.locations[pipKey]).toBe('structure');
      },
    );

    it('projects DamageApplied partial armor, exposed structure, and destroyed states', () => {
      const partialHit: IDamageAppliedPayload = {
        unitId: 'player-1',
        location: 'center_torso',
        damage: 6,
        armorRemaining: 41,
        structureRemaining: 31,
        locationDestroyed: false,
      };
      const structureHit: IDamageAppliedPayload = {
        unitId: 'player-1',
        location: 'left_torso',
        damage: 15,
        armorRemaining: 0,
        structureRemaining: 18,
        locationDestroyed: false,
      };
      const destroyedHit: IDamageAppliedPayload = {
        unitId: 'player-1',
        location: 'right_arm',
        damage: 25,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      };
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        makeEvent({
          sequence: 1,
          type: GameEventType.DamageApplied,
          payload: partialHit,
        }),
        makeEvent({
          sequence: 2,
          type: GameEventType.DamageApplied,
          payload: structureHit,
        }),
        makeEvent({
          sequence: 3,
          type: GameEventType.DamageApplied,
          payload: destroyedHit,
        }),
      ];

      const state = deriveHexMapStateFromEvents(events, 3);
      const mech = requireMechToken(
        state.tokens.find((t) => t.unitId === 'player-1'),
        'player-1',
      );
      const pipState = requireHumanoidArmorPipState(mech.armorPipState);

      expect(pipState.locations.centerTorso).toBe('partial');
      expect(pipState.locations.leftTorso).toBe('structure');
      expect(pipState.locations.rightArm).toBe('destroyed');
      expect(pipState.locations.head).toBe('full');
      expect(mech.isDestroyed).toBe(false);
    });

    it('ignores zero-damage non-destroyed DamageApplied without allocating pips', () => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        makeEvent({
          sequence: 1,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'player-1',
            location: 'center_torso',
            damage: 0,
            armorRemaining: 47,
            structureRemaining: 31,
            locationDestroyed: false,
          } satisfies IDamageAppliedPayload,
        }),
      ];

      const state = deriveHexMapStateFromEvents(events, 1);
      const mech = requireMechToken(
        state.tokens.find((t) => t.unitId === 'player-1'),
        'player-1',
      );
      expect(mech.armorPipState).toBeUndefined();
    });

    it('flips isDestroyed and centerTorso pip on canonical LocationDestroyed center_torso', () => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        makeEvent({
          sequence: 1,
          type: GameEventType.LocationDestroyed,
          payload: {
            unitId: 'player-1',
            location: 'center_torso',
            viaTransfer: true,
          } satisfies ILocationDestroyedPayload,
        }),
      ];

      const state = deriveHexMapStateFromEvents(events, 1);
      const mech = requireMechToken(
        state.tokens.find((t) => t.unitId === 'player-1'),
        'player-1',
      );
      const pipState = requireHumanoidArmorPipState(mech.armorPipState);

      expect(mech.isDestroyed).toBe(true);
      expect(pipState.locations.centerTorso).toBe('destroyed');
    });

    it('marks cascadedTo location destroyed when recorded on LocationDestroyed', () => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        makeEvent({
          sequence: 1,
          type: GameEventType.LocationDestroyed,
          payload: {
            unitId: 'player-1',
            location: 'left_torso',
            cascadedTo: 'left_arm',
            viaTransfer: false,
          } satisfies ILocationDestroyedPayload,
        }),
      ];

      const state = deriveHexMapStateFromEvents(events, 1);
      const mech = requireMechToken(
        state.tokens.find((t) => t.unitId === 'player-1'),
        'player-1',
      );
      const pipState = requireHumanoidArmorPipState(mech.armorPipState);

      expect(pipState.locations.leftTorso).toBe('destroyed');
      expect(pipState.locations.leftArm).toBe('destroyed');
      expect(mech.isDestroyed).toBe(false);
    });

    it('marks head pip destroyed on LocationDestroyed head without forcing isDestroyed before UnitDestroyed', () => {
      // MegaMek 48fcb2f64 Mek.java:3168-3173: torso-mounted cockpits survive head loss.
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        makeEvent({
          sequence: 1,
          type: GameEventType.LocationDestroyed,
          payload: {
            unitId: 'player-1',
            location: 'head',
            viaTransfer: false,
          } satisfies ILocationDestroyedPayload,
        }),
      ];

      const state = deriveHexMapStateFromEvents(events, 1);
      const mech = requireMechToken(
        state.tokens.find((t) => t.unitId === 'player-1'),
        'player-1',
      );
      const pipState = requireHumanoidArmorPipState(mech.armorPipState);

      expect(pipState.locations.head).toBe('destroyed');
      expect(mech.isDestroyed).toBe(false);
    });

    it('matches LocationDestroyed canonical location with subsequent legacy short-code ComponentDestroyed', () => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        makeEvent({
          sequence: 1,
          type: GameEventType.LocationDestroyed,
          payload: {
            unitId: 'player-1',
            location: 'left_leg',
          } satisfies ILocationDestroyedPayload,
        }),
        makeEvent({
          sequence: 2,
          type: GameEventType.ComponentDestroyed,
          payload: {
            unitId: 'player-1',
            location: 'LL',
            componentType: 'actuator',
            slotIndex: 0,
          },
        }),
      ];

      const state = deriveHexMapStateFromEvents(events, 2);
      const mech = requireMechToken(
        state.tokens.find((t) => t.unitId === 'player-1'),
        'player-1',
      );
      const pipState = requireHumanoidArmorPipState(mech.armorPipState);
      expect(pipState.locations.leftLeg).toBe('destroyed');
    });

    it('marks TransferDamage fromLocation destroyed in armorPipState', () => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        makeEvent({
          sequence: 1,
          type: GameEventType.TransferDamage,
          payload: {
            unitId: 'player-1',
            fromLocation: 'left_torso',
            toLocation: 'center_torso',
            damage: 12,
          } satisfies ITransferDamagePayload,
        }),
      ];

      const state = deriveHexMapStateFromEvents(events, 1);
      const mech = requireMechToken(
        state.tokens.find((t) => t.unitId === 'player-1'),
        'player-1',
      );
      const pipState = requireHumanoidArmorPipState(mech.armorPipState);
      expect(pipState.locations.leftTorso).toBe('destroyed');
      expect(pipState.locations.centerTorso).toBe('full');
    });
  });

  describe('rear armor and monotonic severity', () => {
    it('projects rear torso damage, crits, and rear CT destruction onto the owning torso pip', () => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        makeEvent({
          sequence: 1,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'player-1',
            location: 'left_torso_rear',
            damage: 4,
            armorRemaining: 6,
            structureRemaining: 21,
            locationDestroyed: false,
          } satisfies IDamageAppliedPayload,
        }),
        makeEvent({
          sequence: 2,
          type: GameEventType.CriticalHitResolved,
          payload: {
            unitId: 'player-1',
            location: 'right_torso_rear',
            slotIndex: 0,
            componentType: 'weapon',
            componentName: 'Autocannon/20',
            effect: 'Weapon destroyed: Autocannon/20',
            destroyed: true,
          },
        }),
        makeEvent({
          sequence: 3,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'player-1',
            location: 'CTR',
            damage: 45,
            armorRemaining: 0,
            structureRemaining: 0,
            locationDestroyed: true,
          } satisfies IDamageAppliedPayload,
        }),
      ];

      const state = deriveHexMapStateFromEvents(events, 3);
      const mech = requireMechToken(
        state.tokens.find((t) => t.unitId === 'player-1'),
        'player-1',
      );
      const pipState = requireHumanoidArmorPipState(mech.armorPipState);

      expect(pipState.locations.leftTorso).toBe('partial');
      expect(pipState.locations.rightTorso).toBe('structure');
      expect(pipState.locations.centerTorso).toBe('destroyed');
      expect(mech.isDestroyed).toBe(true);
    });

    it('never regresses centerTorso from structure to partial when front armor is hit after a rear breach', () => {
      // MegaMek 48fcb2f64 Mek.java:2547-2591 & Entity.java:4658-4674:
      // front and rear armor are separate pools over shared torso internal structure.
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        makeEvent({
          sequence: 1,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'player-1',
            location: 'center_torso_rear',
            damage: 20,
            armorRemaining: 0,
            structureRemaining: 25,
            locationDestroyed: false,
          } satisfies IDamageAppliedPayload,
        }),
        makeEvent({
          sequence: 2,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'player-1',
            location: 'center_torso',
            damage: 5,
            armorRemaining: 42,
            structureRemaining: 25,
            locationDestroyed: false,
          } satisfies IDamageAppliedPayload,
        }),
      ];

      const state = deriveHexMapStateFromEvents(events, 2);
      const mech = requireMechToken(
        state.tokens.find((t) => t.unitId === 'player-1'),
        'player-1',
      );
      const pipState = requireHumanoidArmorPipState(mech.armorPipState);
      expect(pipState.locations.centerTorso).toBe('structure');
    });

    it('detects structure exposure from optional roster structureByLocation even when front armor remains', () => {
      const events: IGameEvent[] = [
        makeCustomGameCreatedEvent([
          makeUnit({
            id: 'player-1',
            name: 'Atlas AS7-D',
            side: GameSide.Player,
            structureByLocation: { center_torso: 31 },
          }),
        ]),
        makeEvent({
          sequence: 1,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'player-1',
            location: 'center_torso',
            damage: 5,
            armorRemaining: 42,
            structureRemaining: 25,
            locationDestroyed: false,
          } satisfies IDamageAppliedPayload,
        }),
      ];

      const state = deriveHexMapStateFromEvents(events, 1);
      const mech = requireMechToken(
        state.tokens.find((t) => t.unitId === 'player-1'),
        'player-1',
      );
      const pipState = requireHumanoidArmorPipState(mech.armorPipState);
      expect(pipState.locations.centerTorso).toBe('structure');
    });
  });

  describe('location variants: Quad and Tripod', () => {
    it('seeds Quad archetype and maps both explicit quad leg codes and MegaMek arm/leg slots', () => {
      // MegaMek 48fcb2f64 QuadMek.java:66-70,88-96: FLL=LA, FRL=RA, RLL=LL, RRL=RL.
      const events: IGameEvent[] = [
        makeCustomGameCreatedEvent([
          makeUnit({
            id: 'quad-1',
            name: 'Goliath GOL-1H',
            side: GameSide.Player,
            isQuad: true,
          }),
        ]),
        makeEvent({
          sequence: 1,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'quad-1',
            location: 'front_left_leg',
            damage: 6,
            armorRemaining: 14,
            structureRemaining: 17,
            locationDestroyed: false,
          } satisfies IDamageAppliedPayload,
        }),
        makeEvent({
          sequence: 2,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'quad-1',
            location: 'right_arm',
            damage: 20,
            armorRemaining: 0,
            structureRemaining: 12,
            locationDestroyed: false,
          } satisfies IDamageAppliedPayload,
        }),
        makeEvent({
          sequence: 3,
          type: GameEventType.LocationDestroyed,
          payload: {
            unitId: 'quad-1',
            location: 'RRL',
          } satisfies ILocationDestroyedPayload,
        }),
        makeEvent({
          sequence: 4,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'quad-1',
            location: 'left_torso',
            damage: 8,
            armorRemaining: 16,
            structureRemaining: 17,
            locationDestroyed: false,
          } satisfies IDamageAppliedPayload,
        }),
      ];

      const state = deriveHexMapStateFromEvents(events, 4);
      const mech = requireMechToken(
        state.tokens.find((t) => t.unitId === 'quad-1'),
        'quad-1',
      );
      const pipState = requireQuadArmorPipState(mech.armorPipState);

      expect(mech.isQuad).toBe(true);
      expect(pipState.locations.frontLeftLeg).toBe('partial');
      expect(pipState.locations.frontRightLeg).toBe('structure');
      expect(pipState.locations.rearRightLeg).toBe('destroyed');
      expect(pipState.locations.rearLeftLeg).toBe('full');
      expect(pipState.locations.head).toBe('full');
      expect(pipState.locations.centerTorso).toBe('full');
      expect(Object.keys(pipState.locations).sort()).toEqual([
        'centerTorso',
        'frontLeftLeg',
        'frontRightLeg',
        'head',
        'rearLeftLeg',
        'rearRightLeg',
      ]);
    });

    it('handles Tripod center_leg / CL without corrupting other pips or destroying the unit', () => {
      // MegaMek 48fcb2f64 TripodMek.java:63-66, Mek.java:170,3155.
      const events: IGameEvent[] = [
        makeCustomGameCreatedEvent([
          makeUnit({
            id: 'tripod-1',
            name: 'Ares ARS-V1',
            side: GameSide.Player,
            isTripod: true,
          }),
        ]),
        makeEvent({
          sequence: 1,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'tripod-1',
            location: 'center_leg',
            damage: 25,
            armorRemaining: 0,
            structureRemaining: 0,
            locationDestroyed: true,
          } satisfies IDamageAppliedPayload,
        }),
        makeEvent({
          sequence: 2,
          type: GameEventType.LocationDestroyed,
          payload: {
            unitId: 'tripod-1',
            location: 'CL',
          } satisfies ILocationDestroyedPayload,
        }),
        makeEvent({
          sequence: 3,
          type: GameEventType.TransferDamage,
          payload: {
            unitId: 'tripod-1',
            fromLocation: 'Center Leg',
            toLocation: 'center_torso',
            damage: 10,
          } satisfies ITransferDamagePayload,
        }),
        makeEvent({
          sequence: 4,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'tripod-1',
            location: 'left_arm',
            damage: 5,
            armorRemaining: 20,
            structureRemaining: 17,
            locationDestroyed: false,
          } satisfies IDamageAppliedPayload,
        }),
      ];

      const stateAt3 = deriveHexMapStateFromEvents(events, 3);
      const tripodAt3 = requireMechToken(
        stateAt3.tokens.find((t) => t.unitId === 'tripod-1'),
        'tripod-1',
      );
      expect(tripodAt3.isDestroyed).toBe(false);
      expect(tripodAt3.armorPipState).toBeUndefined();

      const stateAt4 = deriveHexMapStateFromEvents(events, 4);
      const tripodAt4 = requireMechToken(
        stateAt4.tokens.find((t) => t.unitId === 'tripod-1'),
        'tripod-1',
      );
      const pipState = requireHumanoidArmorPipState(tripodAt4.armorPipState);
      expect(pipState.locations.leftArm).toBe('partial');
      expect(pipState.locations.centerTorso).toBe('full');
      expect(pipState.locations.leftLeg).toBe('full');
      expect(pipState.locations.rightLeg).toBe('full');
      expect(tripodAt4.isDestroyed).toBe(false);
    });
  });

  describe('unknowns, non-Mechs, multi-turn rewind, and optional roster', () => {
    it('ignores unknown locations and non-Mech DamageApplied without allocating armorPipState', () => {
      const events: IGameEvent[] = [
        makeCustomGameCreatedEvent([
          makeUnit({
            id: 'player-1',
            name: 'Atlas AS7-D',
            side: GameSide.Player,
          }),
          makeUnit({
            id: 'tank-1',
            name: 'Demolisher',
            side: GameSide.Opponent,
            unitType: UnitType.VEHICLE,
          }),
        ]),
        makeEvent({
          sequence: 1,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'player-1',
            location: 'UNKNOWN_LOC',
            damage: 10,
            armorRemaining: 0,
            structureRemaining: 0,
            locationDestroyed: true,
          } satisfies IDamageAppliedPayload,
        }),
        makeEvent({
          sequence: 2,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'tank-1',
            location: 'front',
            damage: 15,
            armorRemaining: 5,
            structureRemaining: 10,
            locationDestroyed: false,
          } satisfies IDamageAppliedPayload,
        }),
        makeEvent({
          sequence: 3,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'ghost-unit',
            location: 'center_torso',
            damage: 10,
            armorRemaining: 0,
            structureRemaining: 0,
            locationDestroyed: true,
          } satisfies IDamageAppliedPayload,
        }),
      ];

      const state = deriveHexMapStateFromEvents(events, 3);
      const mech = requireMechToken(
        state.tokens.find((t) => t.unitId === 'player-1'),
        'player-1',
      );
      const tank = state.tokens.find((t) => t.unitId === 'tank-1');

      expect(mech.armorPipState).toBeUndefined();
      expect(mech.isDestroyed).toBe(false);
      expect(tank && 'armorPipState' in tank).toBe(false);
    });

    it('rewinds multi-turn pip progression cleanly across cursors', () => {
      const events: IGameEvent[] = [
        makeStandardGameCreatedEvent(),
        makeEvent({
          sequence: 1,
          turn: 1,
          phase: GamePhase.WeaponAttack,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'player-1',
            location: 'left_torso',
            damage: 10,
            armorRemaining: 22,
            structureRemaining: 21,
            locationDestroyed: false,
          } satisfies IDamageAppliedPayload,
        }),
        makeEvent({
          sequence: 2,
          turn: 2,
          phase: GamePhase.WeaponAttack,
          type: GameEventType.DamageApplied,
          payload: {
            unitId: 'player-1',
            location: 'left_torso_rear',
            damage: 15,
            armorRemaining: 0,
            structureRemaining: 16,
            locationDestroyed: false,
          } satisfies IDamageAppliedPayload,
        }),
        makeEvent({
          sequence: 3,
          turn: 3,
          phase: GamePhase.WeaponAttack,
          type: GameEventType.LocationDestroyed,
          payload: {
            unitId: 'player-1',
            location: 'left_torso',
          } satisfies ILocationDestroyedPayload,
        }),
        makeEvent({
          sequence: 4,
          turn: 3,
          phase: GamePhase.WeaponAttack,
          type: GameEventType.LocationDestroyed,
          payload: {
            unitId: 'player-1',
            location: 'center_torso',
            viaTransfer: true,
          } satisfies ILocationDestroyedPayload,
        }),
      ];

      const at4 = requireMechToken(
        deriveHexMapStateFromEvents(events, 4).tokens.find(
          (t) => t.unitId === 'player-1',
        ),
        'player-1',
      );
      expect(
        requireHumanoidArmorPipState(at4.armorPipState).locations.leftTorso,
      ).toBe('destroyed');
      expect(
        requireHumanoidArmorPipState(at4.armorPipState).locations.centerTorso,
      ).toBe('destroyed');
      expect(at4.isDestroyed).toBe(true);

      const at2 = requireMechToken(
        deriveHexMapStateFromEvents(events, 2).tokens.find(
          (t) => t.unitId === 'player-1',
        ),
        'player-1',
      );
      expect(
        requireHumanoidArmorPipState(at2.armorPipState).locations.leftTorso,
      ).toBe('structure');
      expect(
        requireHumanoidArmorPipState(at2.armorPipState).locations.centerTorso,
      ).toBe('full');
      expect(at2.isDestroyed).toBe(false);

      const at1 = requireMechToken(
        deriveHexMapStateFromEvents(events, 1).tokens.find(
          (t) => t.unitId === 'player-1',
        ),
        'player-1',
      );
      expect(
        requireHumanoidArmorPipState(at1.armorPipState).locations.leftTorso,
      ).toBe('partial');

      const at0 = requireMechToken(
        deriveHexMapStateFromEvents(events, 0).tokens.find(
          (t) => t.unitId === 'player-1',
        ),
        'player-1',
      );
      expect(at0.armorPipState).toBeUndefined();
      expect(at0.isDestroyed).toBe(false);
    });

    it('projects canonical pips on legacy logs with no GameCreated roster', () => {
      const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
      try {
        const events: IGameEvent[] = [
          makeEvent({
            sequence: 0,
            type: GameEventType.DamageApplied,
            actorId: 'opponent-1',
            payload: {
              unitId: 'player-1',
              location: 'left_arm',
              damage: 12,
              armorRemaining: 22,
              structureRemaining: 17,
              locationDestroyed: false,
            } satisfies IDamageAppliedPayload,
          }),
          makeEvent({
            sequence: 1,
            type: GameEventType.ComponentDestroyed,
            payload: {
              unitId: 'player-1',
              location: 'center_torso_rear',
              componentType: 'engine',
              slotIndex: 1,
            },
          }),
        ];

        const state = deriveHexMapStateFromEvents(events, 1);
        const mech = requireMechToken(
          state.tokens.find((t) => t.unitId === 'player-1'),
          'player-1',
        );
        const pipState = requireHumanoidArmorPipState(mech.armorPipState);
        expect(pipState.locations.leftArm).toBe('partial');
        expect(pipState.locations.centerTorso).toBe('structure');
      } finally {
        warnSpy.mockRestore();
      }
    });
  });

  describe('frame-0 deployment causality without inventing unobservable positions', () => {
    it('stays prefix-invariant at sequence 0 and applies explicit turn-0 deployment events when reached', () => {
      const gameCreated = makeCustomGameCreatedEvent(
        [
          makeUnit({
            id: 'player-1',
            name: 'Atlas AS7-D',
            side: GameSide.Player,
          }),
          makeUnit({
            id: 'opponent-1',
            name: 'Atlas AS7-D',
            side: GameSide.Opponent,
          }),
        ],
        4,
      );
      const explicitTurn0Deploy: IGameEvent = makeEvent({
        sequence: 1,
        turn: 0,
        phase: GamePhase.Movement,
        actorId: 'player-1',
        type: GameEventType.MovementDeclared,
        payload: {
          unitId: 'player-1',
          from: { q: -1, r: -3 },
          to: { q: -1, r: -3 },
          facing: Facing.South,
          movementType: MovementType.Stationary,
          mpUsed: 0,
          heatGenerated: 0,
        } satisfies IMovementDeclaredPayload,
      });
      const turn1Move: IGameEvent = makeEvent({
        sequence: 2,
        turn: 1,
        phase: GamePhase.Movement,
        actorId: 'opponent-1',
        type: GameEventType.MovementDeclared,
        payload: {
          unitId: 'opponent-1',
          from: { q: -1, r: 3 },
          to: { q: -2, r: 2 },
          facing: Facing.North,
          movementType: MovementType.Walk,
          mpUsed: 2,
          heatGenerated: 1,
        } satisfies IMovementDeclaredPayload,
      });

      const fullLog = [gameCreated, explicitTurn0Deploy, turn1Move];

      // At cursor 0, future events past currentSequence MUST NOT rewrite frame-0 deployment.
      expect(deriveHexMapStateFromEvents(fullLog, 0)).toEqual(
        deriveHexMapStateFromEvents([gameCreated], 0),
      );

      // Once cursor reaches the explicit turn-0 deployment event, that recorded placement applies.
      const at1 = deriveHexMapStateFromEvents(fullLog, 1);
      expect(at1.tokens.find((t) => t.unitId === 'player-1')?.position).toEqual(
        { q: -1, r: -3 },
      );
      expect(at1.tokens.find((t) => t.unitId === 'player-1')?.facing).toBe(
        Facing.South,
      );
      // Opponent has no turn-0 deployment event yet; Turn 1 future move is not peeked.
      expect(
        at1.tokens.find((t) => t.unitId === 'opponent-1')?.position,
      ).toEqual({ q: -2, r: -5 });
    });
  });
});
