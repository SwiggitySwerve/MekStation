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
    it.each([
      ['nc3', 'dropShip', 5000, 50],
      ['navaltugadaptor', 'dropShip', 800, 180],
      // SDS Self-Destruct: min(NEXT_TON(tonnage * 0.1), 10000)
      ['sdsselfdestructsystem', 'dropShip', 5000, 500],
      ['sdsselfdestructsystem', 'warShip', 500_000, 10_000],
      // SmallCraft: Caspar 5% / Imp 7%, Caspar II 6% / Imp 8% (NEXT_HALF_TON)
      ['caspardronecontrolsystem', 'smallCraft', 105, 5.5],
      ['improvedcaspardronecontrolsystem', 'smallCraft', 100, 7],
      // DropShip: Caspar 4% / Imp 8%, Caspar II 8% / Imp 12% (NEXT_HALF_TON)
      ['caspariidronecontrolsystem', 'dropShip', 3000, 240],
      ['improvedcaspariidronecontrolsystem', 'dropShip', 3000, 360],
      // WarShip: Caspar 6% / Imp 10%, Caspar II 12% / Imp 16% (NEXT_TON via ETYPE_JUMPSHIP)
      ['caspardronecontrolsystem', 'warShip', 100_005, 6001],
      ['improvedcaspardronecontrolsystem', 'spaceStation', 10_005, 1201],
      // ATAC (base capped at 50,000 t) and DTAC add size * 150.
      ['autotacticalanalysiscomputer', 'dropShip', 10_000, 3200, 20],
      // 3,000,000 * 0.02 = 60,000 -> capped at 50,000 + 300 * 150 = 95,000
      ['autotacticalanalysiscomputer', 'spaceStation', 3_000_000, 95_000, 300],
      ['directtacticalanalysissystem', 'warShip', 100_000, 8400, 36],
      // Delegated: MASH, Communications, BoobyTrap, DroneOS, DroneCarrierControl, SRCS.
      ['boobytrap', 'conventionalFighter', 20, 2],
      ['droneoperatingsystem', 'conventionalFighter', 20, 2.5],
      ['dronecarriercontrolsystem', 'dropShip', 3000, 5, 6],
      ['mash-equipment', 'dropShip', 3000, 12.5, 10],
      ['communications-equipment', 'dropShip', 3000, 0, 0],
      ['improvedshieldedaerosrcs', 'aerospaceFighter', 50, 3],
    ] as const)(
      'computes %s on a %s of %i t as %d t',
      (...[id, family, tonnage, weight, size]) => {
        expect(
          resolveAerospaceVariableMass(
            { id, special: ['Variable weight'] },
            { family, tonnage, ...(size === undefined ? {} : { size }) },
          ),
        ).toEqual({ kind: 'resolved', weight });
      },
    );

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
        Array.from({ length: 3 }, () => ({
          arc: 'Nose',
          weight: 100_000,
          weaponSlots: 10,
          usesWeaponSlot: true,
        })),
        { family: 'warShip', hasNavalC3: false },
      );
      expect(result.slotsPerArc).toBe(20);
      expect(result.total).toBe(30_000);
    });
  });
});
