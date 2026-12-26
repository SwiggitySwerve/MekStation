/**
 * Targeted behavior tests for AttackAI shot-planning parity (Phase 2 Seam 3).
 *
 * Verifies per-mount arc resolution, prone twist lock, vehicle/non-Mech
 * primary-facing and chassis/turret arcs, absent arc-metadata preservation,
 * hull-down leg and vehicle-front restrictions, and underwater/torpedo checks
 * delegated to their shared single owners (`weaponMountFiringArc.ts`,
 * `vehicleFiringArc.ts`, `hullDownRestrictions.ts`, `underwaterAttacks.ts`).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `ComputeArc.java:75,162-164,182-186`, `TurretFacing.java:62-64`
 * - `Mek.java:2499-2504,2513-2516,2533-2535,2657-2667,2695-2700`
 * - `Tank.java:1306-1308`
 * - `ComputeToHitIsImpossible.java:598-610,694-708,1975-1980`
 * - `ComputeToHit.java:332-339`
 */

import { describe, expect, it } from '@jest/globals';

import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  FiringArc,
  MovementType,
  type IHex,
  type IHexGrid,
} from '@/types/gameplay';
import { resolveAttackerTorsoFacing } from '@/utils/gameplay/weaponMountFiringArc';

import type { IAIUnitState, IWeapon } from '../ai/types';

import { AttackAI } from '../ai/AttackAI';
import { attackerArcContextFromAIUnit } from '../ai/AttackAIWeaponSelection';

function makeWeapon(overrides: Partial<IWeapon> & { id: string }): IWeapon {
  return {
    name: overrides.id,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
    ...overrides,
  };
}

function makeUnit(
  overrides: Partial<IAIUnitState> & { unitId: string },
): IAIUnitState {
  return {
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    weapons: [],
    ammo: {},
    destroyed: false,
    gunnery: 4,
    movementType: MovementType.Stationary,
    hexesMoved: 0,
    ...overrides,
  };
}

function makeWaterGrid(
  radius: number,
  waterDepthByKey: Readonly<Record<string, number>> = {},
): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -radius; q <= radius; q++) {
    for (let r = -radius; r <= radius; r++) {
      if (Math.abs(q + r) > radius) continue;
      const key = `${q},${r}`;
      const depth = waterDepthByKey[key] ?? 0;
      hexes.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain: depth > 0 ? `water:${depth}` : 'clear',
        elevation: 0,
      });
    }
  }
  return { config: { radius }, hexes };
}

describe('AttackAI shot-planning parity (Phase 2 Seam 3)', () => {
  const ai = new AttackAI();

  describe('per-mount torso vs leg firing arcs under torso twist', () => {
    it('evaluates torso/arm mounts on twisted facing while keeping leg mounts on primary facing', () => {
      const weapons: IWeapon[] = [
        makeWeapon({
          id: 'ct-front',
          location: 'CT',
          mountingArc: FiringArc.Front,
        }),
        makeWeapon({
          id: 'ct-rear',
          location: 'CT',
          mountingArc: FiringArc.Rear,
        }),
        makeWeapon({
          id: 'ra-arm',
          location: 'RA',
          mountingArcs: [FiringArc.Front, FiringArc.Right],
        }),
        makeWeapon({
          id: 'la-arm',
          location: 'LA',
          mountingArcs: [FiringArc.Front, FiringArc.Left],
        }),
        makeWeapon({
          id: 'll-front',
          location: 'LL',
          mountingArc: FiringArc.Front,
        }),
        makeWeapon({
          id: 'rl-rear',
          location: 'RL',
          mountingArc: FiringArc.Rear,
        }),
        makeWeapon({
          id: 'cl-front',
          location: 'CL',
          mountingArc: FiringArc.Front,
        }),
        makeWeapon({
          id: 'fll-front',
          location: 'FLL',
          mountingArc: FiringArc.Front,
        }),
      ];
      // Facing North, torso twisted left -> secondary facing Northeast.
      const attacker = makeUnit({
        unitId: 'mech-1',
        unitType: 'BattleMech',
        position: { q: 0, r: 0 },
        facing: Facing.North,
        torsoTwist: 'left',
        weapons,
      });

      // (2,-1) = 90°: Front of Northeast torso, Right of North legs.
      const eastTarget = makeUnit({
        unitId: 't-east',
        position: { q: 2, r: -1 },
      });
      expect(ai.selectWeapons(attacker, eastTarget).map((w) => w.id)).toEqual([
        'ct-front',
        'ra-arm',
        'la-arm',
      ]);

      // (-2,0) = 300°: Left of Northeast torso, Front of North legs.
      const nwTarget = makeUnit({
        unitId: 't-nw',
        position: { q: -2, r: 0 },
      });
      expect(ai.selectWeapons(attacker, nwTarget).map((w) => w.id)).toEqual([
        'la-arm',
        'll-front',
        'cl-front',
        'fll-front',
      ]);

      // (-2,2) = 240°: Rear of Northeast torso, Left of North legs.
      const swTarget = makeUnit({
        unitId: 't-sw',
        position: { q: -2, r: 2 },
      });
      expect(ai.selectWeapons(attacker, swTarget).map((w) => w.id)).toEqual([
        'ct-rear',
      ]);

      // (0,2) = 180°: Right of Northeast torso, Rear of North legs.
      const southTarget = makeUnit({
        unitId: 't-south',
        position: { q: 0, r: 2 },
      });
      expect(ai.selectWeapons(attacker, southTarget).map((w) => w.id)).toEqual([
        'ra-arm',
        'rl-rear',
      ]);
    });

    it('honors secondaryFacing (including 2-hexside twist) without double-stacking torsoTwist', () => {
      const ctFront = makeWeapon({
        id: 'ct-front',
        location: 'CT',
        mountingArc: FiringArc.Front,
      });
      const llFront = makeWeapon({
        id: 'll-front',
        location: 'LL',
        mountingArc: FiringArc.Front,
      });

      // Both secondaryFacing=Northeast and torsoTwist='left' must NOT twist twice to Southeast.
      const bothSet = makeUnit({
        unitId: 'mech-both',
        unitType: 'BattleMech',
        facing: Facing.North,
        secondaryFacing: Facing.Northeast,
        torsoTwist: 'left',
        weapons: [ctFront],
      });
      // (1,1) = 150°: Right of Northeast (would falsely be Front if twisted twice to Southeast).
      expect(
        ai.selectWeapons(
          bothSet,
          makeUnit({ unitId: 't-se', position: { q: 1, r: 1 } }),
        ),
      ).toEqual([]);
      // (0,-2) = 0°: Front of Northeast.
      expect(
        ai
          .selectWeapons(
            bothSet,
            makeUnit({ unitId: 't-n', position: { q: 0, r: -2 } }),
          )
          .map((w) => w.id),
      ).toEqual(['ct-front']);

      // Extended 2-hexside torso twist: North -> Southeast reaches (1,1), while leg weapon stays North.
      const extended = makeUnit({
        unitId: 'mech-ext',
        unitType: 'BattleMech',
        facing: Facing.North,
        secondaryFacing: Facing.Southeast,
        weapons: [ctFront, llFront],
      });
      expect(
        ai
          .selectWeapons(
            extended,
            makeUnit({ unitId: 't-se', position: { q: 1, r: 1 } }),
          )
          .map((w) => w.id),
      ).toEqual(['ct-front']);
    });
  });

  describe('prone Mech locks torso twist to primary facing', () => {
    it('ignores torsoTwist and secondaryFacing when attacker is prone', () => {
      const ctFront = makeWeapon({
        id: 'ct-front',
        location: 'CT',
        mountingArc: FiringArc.Front,
      });
      const proneMech = makeUnit({
        unitId: 'prone-mech',
        unitType: 'BattleMech',
        facing: Facing.North,
        torsoTwist: 'left',
        secondaryFacing: Facing.Northeast,
        prone: true,
        weapons: [ctFront],
      });

      const eastTarget = makeUnit({
        unitId: 't-east',
        position: { q: 2, r: -1 },
      });
      const northTarget = makeUnit({
        unitId: 't-north',
        position: { q: 0, r: -2 },
      });

      expect(
        resolveAttackerTorsoFacing(attackerArcContextFromAIUnit(proneMech)),
      ).toBe(Facing.North);
      expect(ai.selectWeapons(proneMech, eastTarget)).toEqual([]);
      expect(ai.selectWeapons(proneMech, northTarget).map((w) => w.id)).toEqual(
        ['ct-front'],
      );
    });
  });

  describe('vehicle and non-Mech arc handling', () => {
    it('fires turrets from their own facing, sponsons and chassis mounts from the hull', () => {
      const frontWeapon = makeWeapon({
        id: 'veh-front',
        vehicleMountLocation: VehicleLocation.FRONT,
        mountingArc: FiringArc.Front,
      });
      const unlockedTurret = makeWeapon({
        id: 'veh-turret-open',
        vehicleMountLocation: VehicleLocation.TURRET,
        vehicleIsTurretMounted: true,
        mountingArcs: [FiringArc.Front],
      });
      const lockedTurret = makeWeapon({
        id: 'veh-turret-locked',
        vehicleMountLocation: VehicleLocation.TURRET,
        vehicleIsTurretMounted: true,
        mountingArc: FiringArc.Front,
        mountingArcs: [FiringArc.Front],
      });
      const leftSponson = makeWeapon({
        id: 'veh-sponson-left',
        vehicleMountLocation: VehicleLocation.LEFT,
        mountingArcs: [FiringArc.Front, FiringArc.Left],
      });
      // Non-turret chassis mount without explicit mountingArc/mountingArcs delegates to getVehicleWeaponArcs.
      const rearChassis = makeWeapon({
        id: 'veh-rear-chassis',
        vehicleMountLocation: VehicleLocation.REAR,
      });
      const leftChassis = makeWeapon({
        id: 'veh-left-chassis',
        vehicleMountLocation: VehicleLocation.LEFT,
      });

      const vehicle = makeUnit({
        unitId: 'tank-1',
        unitType: 'Vehicle',
        combatStateKind: 'vehicle',
        facing: Facing.North,
        torsoTwist: 'left',
        secondaryFacing: Facing.Northeast,
        weapons: [
          frontWeapon,
          unlockedTurret,
          lockedTurret,
          leftSponson,
          rearChassis,
          leftChassis,
        ],
      });

      // (2,-1) = Right of North, Front of the turret facing Northeast.
      expect(
        ai
          .selectWeapons(
            vehicle,
            makeUnit({ unitId: 't-right', position: { q: 2, r: -1 } }),
          )
          .map((w) => w.id),
      ).toEqual(['veh-turret-open', 'veh-turret-locked']);

      // (0,-2) = Front of North.
      expect(
        ai
          .selectWeapons(
            vehicle,
            makeUnit({ unitId: 't-front', position: { q: 0, r: -2 } }),
          )
          .map((w) => w.id),
      ).toEqual([
        'veh-front',
        'veh-turret-open',
        'veh-turret-locked',
        'veh-sponson-left',
      ]);

      // (-2,1) = Left of North.
      expect(
        ai
          .selectWeapons(
            vehicle,
            makeUnit({ unitId: 't-left', position: { q: -2, r: 1 } }),
          )
          .map((w) => w.id),
      ).toEqual(['veh-sponson-left', 'veh-left-chassis']);

      // (0,2) = Rear of North.
      expect(
        ai
          .selectWeapons(
            vehicle,
            makeUnit({ unitId: 't-rear', position: { q: 0, r: 2 } }),
          )
          .map((w) => w.id),
      ).toEqual(['veh-rear-chassis']);
    });

    it('keeps non-Mech unit types and weapons with vehicleMountLocation untwisted', () => {
      const eastTarget = makeUnit({
        unitId: 't-east',
        position: { q: 2, r: -1 },
      });

      for (const unitType of [
        'Vehicle',
        'Support Vehicle',
        'VTOL',
        'Infantry',
        'Battle Armor',
        'ProtoMech',
        'Aerospace',
      ]) {
        const attacker = makeUnit({
          unitId: `u-${unitType}`,
          unitType,
          facing: Facing.North,
          torsoTwist: 'left',
          secondaryFacing: Facing.Northeast,
          weapons: [makeWeapon({ id: 'front', mountingArc: FiringArc.Front })],
        });
        expect(ai.selectWeapons(attacker, eastTarget)).toEqual([]);
      }

      // Even with unitType omitted, vehicleMountLocation keeps the mount untwisted.
      const untypedVehicleMount = makeUnit({
        unitId: 'u-mount-only',
        facing: Facing.North,
        torsoTwist: 'left',
        weapons: [
          makeWeapon({
            id: 'front-veh',
            vehicleMountLocation: VehicleLocation.FRONT,
            mountingArc: FiringArc.Front,
          }),
        ],
      });
      expect(ai.selectWeapons(untypedVehicleMount, eastTarget)).toEqual([]);
    });
  });

  describe('missing arc metadata preservation and same-hex rejection', () => {
    it('preserves omnidirectional behavior when arc and chassis-mount metadata are absent', () => {
      const bareWeapon = makeWeapon({ id: 'bare-ml' });
      const bareTurret = makeWeapon({
        id: 'bare-turret',
        vehicleMountLocation: VehicleLocation.TURRET,
        vehicleIsTurretMounted: true,
      });
      const attacker = makeUnit({
        unitId: 'a-bare',
        facing: Facing.North,
        weapons: [bareWeapon, bareTurret],
      });

      for (const pos of [
        { q: 0, r: -2 },
        { q: 2, r: -1 },
        { q: -2, r: 1 },
        { q: 0, r: 2 },
      ]) {
        expect(
          ai
            .selectWeapons(attacker, makeUnit({ unitId: 't', position: pos }))
            .map((w) => w.id),
        ).toEqual(['bare-ml', 'bare-turret']);
      }
    });

    it('rejects same-hex targets even when arc metadata is absent', () => {
      const attacker = makeUnit({
        unitId: 'a-same',
        position: { q: 1, r: 1 },
        weapons: [makeWeapon({ id: 'bare-ml' })],
      });
      const sameHexTarget = makeUnit({
        unitId: 't-same',
        position: { q: 1, r: 1 },
      });

      expect(ai.selectWeapons(attacker, sameHexTarget)).toEqual([]);
    });
  });

  describe('hull-down restrictions', () => {
    it('excludes leg-mounted Mech weapons while hull-down and preserves torso/arm/locationless weapons', () => {
      const weapons: IWeapon[] = [
        makeWeapon({ id: 'ct-ml', location: 'CT' }),
        makeWeapon({ id: 'ra-ml', location: 'RA' }),
        makeWeapon({ id: 'unlocated-ml' }),
        makeWeapon({ id: 'll-ml', location: 'LL' }),
        makeWeapon({ id: 'rl-ml', location: 'RIGHT_LEG' }),
        makeWeapon({ id: 'fll-ml', location: 'FRONT_LEFT_LEG' }),
        makeWeapon({ id: 'center-leg-ml', location: 'center_leg' }),
      ];
      const hullDownMech = makeUnit({
        unitId: 'hd-mech',
        unitType: 'BattleMech',
        facing: Facing.South,
        hullDown: true,
        weapons,
      });
      const target = makeUnit({ unitId: 't', position: { q: 0, r: 3 } });

      expect(ai.selectWeapons(hullDownMech, target).map((w) => w.id)).toEqual([
        'ct-ml',
        'ra-ml',
        'unlocated-ml',
      ]);
      expect(
        ai.planFireList(hullDownMech, target).map((entry) => entry.weapon.id),
      ).toEqual(['ct-ml', 'ra-ml', 'unlocated-ml']);
    });

    it('excludes front-mounted vehicle weapons while hull-down and keeps turret/side/rear/body mounts', () => {
      const weapons: IWeapon[] = [
        makeWeapon({
          id: 'front-mg',
          vehicleMountLocation: VehicleLocation.FRONT,
          mountingArc: FiringArc.Front,
        }),
        makeWeapon({
          id: 'front-loc-only',
          location: 'front',
          mountingArc: FiringArc.Front,
        }),
        makeWeapon({
          id: 'turret-ac',
          vehicleMountLocation: VehicleLocation.TURRET,
          vehicleIsTurretMounted: true,
          mountingArcs: [
            FiringArc.Front,
            FiringArc.Left,
            FiringArc.Right,
            FiringArc.Rear,
          ],
        }),
        makeWeapon({
          id: 'body-ml',
          vehicleMountLocation: VehicleLocation.BODY,
          mountingArc: FiringArc.Front,
        }),
      ];
      const hullDownTank = makeUnit({
        unitId: 'hd-tank',
        unitType: 'Vehicle',
        combatStateKind: 'vehicle',
        facing: Facing.South,
        hullDown: true,
        weapons,
      });
      const target = makeUnit({ unitId: 't', position: { q: 0, r: 3 } });

      expect(ai.selectWeapons(hullDownTank, target).map((w) => w.id)).toEqual([
        'turret-ac',
        'body-ml',
      ]);

      // When NOT hull-down, front vehicle weapons remain legal.
      const standingTank = { ...hullDownTank, hullDown: false };
      expect(ai.selectWeapons(standingTank, target).map((w) => w.id)).toEqual([
        'front-mg',
        'front-loc-only',
        'turret-ac',
        'body-ml',
      ]);
    });
  });

  describe('underwater and torpedo restrictions', () => {
    it('enforces submerged-target and torpedo-path water rules when grid is supplied', () => {
      const laser = makeWeapon({ id: 'ml', damage: 5, heat: 3 });
      const torpedo = makeWeapon({
        id: 'srt-6',
        damage: 12,
        heat: 4,
        isTorpedo: true,
        underWater: 'fires',
      });
      const attacker = makeUnit({
        unitId: 'a-water',
        position: { q: 0, r: 0 },
        facing: Facing.South,
        weapons: [laser, torpedo],
        // A torpedo launcher is a missile launcher and needs rounds to fire.
        ammo: { 'srt-6': 15 },
      });
      const target = makeUnit({
        unitId: 't-water',
        position: { q: 0, r: 2 },
      });

      // Continuous depth-2 water -> submerged target blocks laser, allows torpedo.
      const allWaterGrid = makeWaterGrid(4, {
        '0,0': 1,
        '0,1': 1,
        '0,2': 2,
      });
      expect(
        ai
          .selectWeapons(attacker, target, { grid: allWaterGrid })
          .map((w) => w.id),
      ).toEqual(['srt-6']);
      expect(
        ai
          .planFireList(attacker, target, { grid: allWaterGrid })
          .map((entry) => entry.weapon.id),
      ).toEqual(['srt-6']);

      // Dry land target -> blocks torpedo, allows laser.
      const dryGrid = makeWaterGrid(4);
      expect(
        ai.selectWeapons(attacker, target, { grid: dryGrid }).map((w) => w.id),
      ).toEqual(['ml']);

      // Shallow water target (depth 1) with dry intervening hex -> blocks torpedo path, allows laser.
      const splitWaterGrid = makeWaterGrid(4, {
        '0,0': 1,
        '0,1': 0,
        '0,2': 1,
      });
      expect(
        ai
          .selectWeapons(attacker, target, { grid: splitWaterGrid })
          .map((w) => w.id),
      ).toEqual(['ml']);

      // Submerged target with dry intervening hex -> blocks both non-torpedo and torpedo.
      const splitSubmergedGrid = makeWaterGrid(4, {
        '0,0': 1,
        '0,1': 0,
        '0,2': 2,
      });
      expect(
        ai.selectWeapons(attacker, target, { grid: splitSubmergedGrid }),
      ).toEqual([]);

      // Without grid -> water rules remain inert so legacy callers keep both weapons.
      expect(ai.selectWeapons(attacker, target).map((w) => w.id)).toEqual([
        'srt-6',
        'ml',
      ]);
    });
  });

  describe('minRange interaction with mount legality', () => {
    it('retains a legal minRange weapon when the only non-minRange weapon is excluded by hull-down or leg arc', () => {
      const legLaser = makeWeapon({
        id: 'll-ml',
        location: 'LL',
        mountingArc: FiringArc.Front,
        damage: 5,
        heat: 3,
        minRange: 0,
      });
      const torsoLrm = makeWeapon({
        id: 'ct-lrm',
        location: 'CT',
        mountingArc: FiringArc.Front,
        damage: 10,
        heat: 4,
        minRange: 6,
        shortRange: 7,
        mediumRange: 14,
        longRange: 21,
        ammoPerTon: 12,
      });
      const attacker = makeUnit({
        unitId: 'a-minrange',
        unitType: 'BattleMech',
        facing: Facing.South,
        hullDown: true,
        weapons: [legLaser, torsoLrm],
        ammo: { 'ct-lrm': 12 },
      });
      const closeTarget = makeUnit({
        unitId: 't-close',
        position: { q: 0, r: 2 },
      });

      expect(ai.selectWeapons(attacker, closeTarget).map((w) => w.id)).toEqual([
        'ct-lrm',
      ]);
    });
  });
});
