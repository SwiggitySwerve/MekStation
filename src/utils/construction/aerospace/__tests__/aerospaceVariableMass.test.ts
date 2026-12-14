import { ceilComponentTons } from '@/utils/physical/weightUtils';

import { isNativeMegaMekWeaponMount } from '../../catalogWeight';
import {
  computeAerospaceExtraSlotCost,
  isMassDriverWeapon,
  isTargetingComputerEntry,
  resolveAerospaceVariableMass,
  resolveTargetingComputerMass,
  usesAerospaceWeaponSlot,
} from '../aerospaceVariableMass';

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - MiscType.java:614-616, 724-840, 12539-12544
 * - RoundWeight.java:56-60, 119-121
 * - TestAero.java:102-111, 335-363
 * - TestSmallCraft.java:153-185
 * - TestAdvancedAerospace.java:169-206
 * - weapons/tag/TAGWeapon.java, weapons/c3/ISC3M.java, ISC3MBS.java
 */
describe('aerospaceVariableMass (pinned MegaMek 48fcb2f64)', () => {
  it('withholds unsupported variable registry weights instead of returning a fixed zero', () => {
    const result = resolveAerospaceVariableMass(
      {
        id: 'unregistered-variable',
        special: ['Java variable weight: 1.401298464324817e-45'],
        weight: 0,
      },
      { family: 'smallCraft', tonnage: 120 },
    );
    expect(result.kind).toBe('unsupported');
  });

  describe('RoundWeight gram-truncated ceilings', () => {
    it('removes floating-point noise before half-ton and ton ceilings', () => {
      expect(ceilComponentTons(0.1 + 0.2 + 0.2, 'half-ton')).toBe(0.5);
      expect(ceilComponentTons(1.0000001, 'half-ton')).toBe(1);
      expect(ceilComponentTons(1.000001, 'half-ton')).toBe(1.5);
      expect(ceilComponentTons(4.0000001, 'ton')).toBe(4);
      expect(ceilComponentTons(4.000001, 'ton')).toBe(5);
    });
  });

  describe('isNativeMegaMekWeaponMount (TAG & C3 Master classification)', () => {
    it('classifies fire weapons, TAG variants and C3 Master units as native WeaponType', () => {
      expect(
        isNativeMegaMekWeaponMount({ id: 'medium-laser', category: 'Energy' }),
      ).toBe(true);
      expect(isNativeMegaMekWeaponMount({ id: 'tag', category: 'TAG' })).toBe(
        true,
      );
      expect(
        isNativeMegaMekWeaponMount({ id: 'clan-tag', category: 'TAG' }),
      ).toBe(true);
      expect(
        isNativeMegaMekWeaponMount({ id: 'clan-light-tag', category: 'TAG' }),
      ).toBe(true);
      expect(
        isNativeMegaMekWeaponMount({
          id: 'c3-master',
          category: 'C3 System',
        }),
      ).toBe(true);
      expect(
        isNativeMegaMekWeaponMount({
          id: 'c3-boosted-master',
          category: 'C3 System',
        }),
      ).toBe(true);
    });

    it('keeps C3 Slave, C3i, Emergency C3 Master, NC3 and ECM as MiscType', () => {
      expect(
        isNativeMegaMekWeaponMount({ id: 'c3-slave', category: 'C3 System' }),
      ).toBe(false);
      expect(
        isNativeMegaMekWeaponMount({ id: 'c3i', category: 'C3 System' }),
      ).toBe(false);
      expect(
        isNativeMegaMekWeaponMount({
          id: 'c3emergencymaster',
          category: 'C3 System',
        }),
      ).toBe(false);
      expect(
        isNativeMegaMekWeaponMount({ id: 'nc3', category: 'Miscellaneous' }),
      ).toBe(false);
      expect(
        isNativeMegaMekWeaponMount({ id: 'guardian-ecm', category: 'ECM' }),
      ).toBe(false);
    });
  });

  describe('Targeting Computer detection and mass', () => {
    it('detects both registry and legacy targeting computer records and applies IS /4 vs Clan /5', () => {
      const isTc = {
        id: 'istargeting-computer-registry',
        category: 'Miscellaneous',
        techBase: 'INNER_SPHERE',
      };
      const clanTc = {
        id: 'cltargeting-computer-registry',
        category: 'Miscellaneous',
        techBase: 'CLAN',
      };
      expect(isTargetingComputerEntry(isTc)).toBe(true);
      expect(isTargetingComputerEntry(clanTc)).toBe(true);
      expect(
        isTargetingComputerEntry({
          id: 'guardian-ecm',
          category: 'ECM',
        }),
      ).toBe(false);

      // MiscType.java:614-616: RoundWeight.nextTon(basis / (clan ? 5 : 4))
      expect(resolveTargetingComputerMass(isTc, 12)).toBe(3);
      expect(resolveTargetingComputerMass(isTc, 12.5)).toBe(4);
      expect(resolveTargetingComputerMass(clanTc, 15)).toBe(3);
      expect(resolveTargetingComputerMass(clanTc, 15.5)).toBe(4);
      expect(resolveTargetingComputerMass(clanTc, 0)).toBe(0);
    });
  });

  describe('resolveAerospaceVariableMass', () => {
    it('computes Naval C3, Naval Tug Adaptor and SDS Self-Destruct System', () => {
      expect(
        resolveAerospaceVariableMass(
          { id: 'nc3', special: ['Variable weight'] },
          { family: 'dropShip', tonnage: 5000 },
        ),
      ).toEqual({ kind: 'resolved', weight: 50 });

      expect(
        resolveAerospaceVariableMass(
          { id: 'navaltugadaptor', special: ['Variable weight'] },
          { family: 'dropShip', tonnage: 800 },
        ),
      ).toEqual({ kind: 'resolved', weight: 180 });

      // SDS Self-Destruct: min(NEXT_TON(tonnage * 0.1), 10000)
      expect(
        resolveAerospaceVariableMass(
          { id: 'sdsselfdestructsystem', special: ['Variable weight'] },
          { family: 'dropShip', tonnage: 5000 },
        ),
      ).toEqual({ kind: 'resolved', weight: 500 });
      expect(
        resolveAerospaceVariableMass(
          { id: 'sdsselfdestructsystem', special: ['Variable weight'] },
          { family: 'warShip', tonnage: 500_000 },
        ),
      ).toEqual({ kind: 'resolved', weight: 10_000 });
    });

    it('computes Caspar and Caspar II percentages and JumpShip-hierarchy nextTon rounding', () => {
      // SmallCraft: Caspar 5% / Imp 7%, Caspar II 6% / Imp 8% (NEXT_HALF_TON)
      expect(
        resolveAerospaceVariableMass(
          { id: 'caspardronecontrolsystem', special: ['Variable weight'] },
          { family: 'smallCraft', tonnage: 105 },
        ),
      ).toEqual({ kind: 'resolved', weight: 5.5 });
      expect(
        resolveAerospaceVariableMass(
          {
            id: 'improvedcaspardronecontrolsystem',
            special: ['Variable weight'],
          },
          { family: 'smallCraft', tonnage: 100 },
        ),
      ).toEqual({ kind: 'resolved', weight: 7 });

      // DropShip: Caspar 4% / Imp 8%, Caspar II 8% / Imp 12% (NEXT_HALF_TON)
      expect(
        resolveAerospaceVariableMass(
          { id: 'caspariidronecontrolsystem', special: ['Variable weight'] },
          { family: 'dropShip', tonnage: 3000 },
        ),
      ).toEqual({ kind: 'resolved', weight: 240 });
      expect(
        resolveAerospaceVariableMass(
          {
            id: 'improvedcaspariidronecontrolsystem',
            special: ['Variable weight'],
          },
          { family: 'dropShip', tonnage: 3000 },
        ),
      ).toEqual({ kind: 'resolved', weight: 360 });

      // WarShip: Caspar 6% / Imp 10%, Caspar II 12% / Imp 16% (NEXT_TON via ETYPE_JUMPSHIP)
      expect(
        resolveAerospaceVariableMass(
          { id: 'caspardronecontrolsystem', special: ['Variable weight'] },
          { family: 'warShip', tonnage: 100_005 },
        ),
      ).toEqual({ kind: 'resolved', weight: 6001 });
      expect(
        resolveAerospaceVariableMass(
          {
            id: 'improvedcaspardronecontrolsystem',
            special: ['Variable weight'],
          },
          { family: 'spaceStation', tonnage: 10_005 },
        ),
      ).toEqual({ kind: 'resolved', weight: 1201 });
    });

    it('computes ATAC (capped at 50,000 t base) and DTAC with size * 150', () => {
      expect(
        resolveAerospaceVariableMass(
          { id: 'autotacticalanalysiscomputer', special: ['Variable weight'] },
          { family: 'dropShip', tonnage: 10_000, size: 20 },
        ),
      ).toEqual({ kind: 'resolved', weight: 3200 });

      // 3,000,000 * 0.02 = 60,000 -> capped at 50,000 + 300 * 150 = 95,000
      expect(
        resolveAerospaceVariableMass(
          { id: 'autotacticalanalysiscomputer', special: ['Variable weight'] },
          { family: 'spaceStation', tonnage: 3_000_000, size: 300 },
        ),
      ).toEqual({ kind: 'resolved', weight: 95_000 });

      expect(
        resolveAerospaceVariableMass(
          { id: 'directtacticalanalysissystem', special: ['Variable weight'] },
          { family: 'warShip', tonnage: 100_000, size: 36 },
        ),
      ).toEqual({ kind: 'resolved', weight: 8400 });
    });

    it('delegates MASH, Communications, BoobyTrap, DroneOS, DroneCarrierControl and SRCS', () => {
      expect(
        resolveAerospaceVariableMass(
          { id: 'boobytrap', special: ['Variable weight'] },
          { family: 'conventionalFighter', tonnage: 20 },
        ),
      ).toEqual({ kind: 'resolved', weight: 2 });

      expect(
        resolveAerospaceVariableMass(
          { id: 'droneoperatingsystem', special: ['Variable weight'] },
          { family: 'conventionalFighter', tonnage: 20 },
        ),
      ).toEqual({ kind: 'resolved', weight: 2.5 });

      expect(
        resolveAerospaceVariableMass(
          { id: 'dronecarriercontrolsystem', special: ['Variable weight'] },
          { family: 'dropShip', tonnage: 3000, size: 6 },
        ),
      ).toEqual({ kind: 'resolved', weight: 5 });

      expect(
        resolveAerospaceVariableMass(
          { id: 'mash-equipment', special: ['Variable weight'] },
          { family: 'dropShip', tonnage: 3000, size: 10 },
        ),
      ).toEqual({ kind: 'resolved', weight: 12.5 });

      expect(
        resolveAerospaceVariableMass(
          { id: 'communications-equipment', special: ['Variable weight'] },
          { family: 'dropShip', tonnage: 3000, size: 0 },
        ),
      ).toEqual({ kind: 'resolved', weight: 0 });

      expect(
        resolveAerospaceVariableMass(
          { id: 'improvedshieldedaerosrcs', special: ['Variable weight'] },
          { family: 'aerospaceFighter', tonnage: 50 },
        ),
      ).toEqual({ kind: 'resolved', weight: 3 });
    });

    it('reports unsupported variable-weight items explicitly rather than charging zero', () => {
      const result = resolveAerospaceVariableMass(
        { id: 'unknown-variable-gadget', special: ['Variable weight'] },
        { family: 'dropShip', tonnage: 2000 },
      );
      expect(result.kind).toBe('unsupported');
    });
  });

  describe('usesAerospaceWeaponSlot & computeAerospaceExtraSlotCost', () => {
    it('enforces SmallCraft vs DropShip/Capital BAP/ECM slot distinction (TestAero.java:335-363)', () => {
      const ecm = { id: 'guardian-ecm', category: 'ECM' };
      const bap = { id: 'beagle-active-probe', category: 'Active Probe' };
      const hpg = { id: 'mobilehpg', category: 'Miscellaneous' };

      expect(usesAerospaceWeaponSlot(ecm, 'aerospaceFighter')).toBe(true);
      expect(usesAerospaceWeaponSlot(ecm, 'smallCraft')).toBe(true);
      expect(usesAerospaceWeaponSlot(ecm, 'dropShip')).toBe(false);
      expect(usesAerospaceWeaponSlot(bap, 'smallCraft')).toBe(true);
      expect(usesAerospaceWeaponSlot(bap, 'warShip')).toBe(false);

      // Mobile HPG takes a slot on all aerospace families
      expect(usesAerospaceWeaponSlot(hpg, 'dropShip')).toBe(true);
      expect(usesAerospaceWeaponSlot(hpg, 'warShip')).toBe(true);
    });

    it('splits spheroid side rear arcs and doubles extra slot cost when Naval C3 is present', () => {
      const mounts = [
        // 13 weapons in Left Side forward -> excess = floor((13-1)/12) = 1, 13 t * 1 / 10 = 1.3 -> 1.5 t
        ...Array.from({ length: 13 }, () => ({
          arc: 'Left Side',
          weight: 1,
          weaponSlots: 1,
          usesWeaponSlot: true,
        })),
        // 2 weapons in Left Side rear -> separate arc on spheroid, no excess
        ...Array.from({ length: 2 }, () => ({
          arc: 'Left Side (R)',
          weight: 5,
          weaponSlots: 1,
          usesWeaponSlot: true,
        })),
      ];

      const base = computeAerospaceExtraSlotCost(mounts, {
        family: 'dropShip',
        hasNavalC3: false,
      });
      expect(base.total).toBe(1.5);
      expect(base.byArc['Left Side']).toBe(1.5);
      expect(base.byArc['Left Side (R)']).toBeUndefined();

      const withNc3 = computeAerospaceExtraSlotCost(mounts, {
        family: 'dropShip',
        hasNavalC3: true,
      });
      expect(withNc3.total).toBe(3);
    });

    it('counts Mass Drivers as 10 weapon slots on WarShip (TestAdvancedAerospace.java:187-189)', () => {
      expect(isMassDriverWeapon('mass-driver-heavy-registry')).toBe(true);
      expect(isMassDriverWeapon('naval-ppc-heavy-registry')).toBe(false);

      // 3 mass drivers in Nose = 30 slots on WarShip (20 slots/arc) -> excess = trunc(29/20) = 1
      // weight = 300,000 t -> ceil(30000 / 1) = 30,000 t
      const result = computeAerospaceExtraSlotCost(
        [
          {
            arc: 'Nose',
            weight: 100_000,
            weaponSlots: 10,
            usesWeaponSlot: true,
          },
          {
            arc: 'Nose',
            weight: 100_000,
            weaponSlots: 10,
            usesWeaponSlot: true,
          },
          {
            arc: 'Nose',
            weight: 100_000,
            weaponSlots: 10,
            usesWeaponSlot: true,
          },
        ],
        { family: 'warShip', hasNavalC3: false },
      );
      expect(result.slotsPerArc).toBe(20);
      expect(result.total).toBe(30_000);
    });
  });
});
