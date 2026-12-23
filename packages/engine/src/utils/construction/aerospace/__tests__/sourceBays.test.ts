import {
  aerospaceBays,
  computeAerospaceTransportMass,
  readLegacyDockingCollars,
} from '../sourceBays';

// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
// TestEntity.java:1995-2003, TestAero.java:135-162,1166-1174,
// TestAdvancedAerospace.java:281-291,535-537,937-956,
// BLKFile.java:1547-1940, BLKJumpshipFile.java:255-259,
// BLKWarshipFile.java:289-293, BLKSpaceStationFile.java:249.
describe('computeAerospaceTransportMass (MegaMek 48fcb2f64)', () => {
  it('matches pinned Model 96C Howdah with ARTS ASF bay (187.5t, 0 personnel)', () => {
    const res = computeAerospaceTransportMass({
      transporters: [
        'smallcraftbay:2.0:2:2::-1:0',
        'artsasfbay:6.0:4:3::-1:0',
        'cargobay:1283.0:2:1::-1:0',
        'steeragequarters:235.0:0:-1::-1:0',
        '2ndclassquarters:63.0:0:-1::-1:0',
      ],
      clan: false,
    });
    expect(res.available).toBe(true);
    if (!res.available) return;
    expect(res.carryingSpace).toBe(2808);
    expect(res.quarters).toBe(298);
    expect(res.dockingCollars).toBe(0);
    expect(res.dockingCollarCount).toBe(0);
    expect(res.carryingSpaceBreakdown).toEqual({
      supportShared: 1283,
      standardUnitBays: 400,
      navalRepair: 0,
      shuttle: 0,
      artsUnitBays: 1125,
      artsNavalRepair: 0,
    });
    expect(res.personnel).toBe(10); // 2*5 small craft, 0 ARTS ASF
    expect(res.berths).toBe(56); // floor(235/5)=47 + floor(63/7)=9
    expect(res.bayDoors).toBe(8);
    expect(res.errors).toEqual([]);
  });

  it('matches pinned M-9 SDS Battle Station Pavise (ARTS ASF, ARTS naval repair, 12 docking collars)', () => {
    const res = computeAerospaceTransportMass({
      transporters: [
        'smallcraftbay:10.0:1:1::-1:0',
        'artsasfbay:144.0:21:2::-1:0',
        'artsnavalrepairpressurized:800000.0:1:3:f3',
        'artsnavalrepairpressurized:100000.0:1:4:f0',
        'cargobay:50000.0:2:5::-1:0',
        '1stclassquarters:200.0:0:-1::-1:0',
        ...Array<string>(12).fill('dockingcollar'),
        '2ndclassquarters:4606.0:0:-1::-1:0',
        'cargobay:158662.0:1:20::-1:0',
      ],
      clan: false,
    });
    expect(res.available).toBe(true);
    if (!res.available) return;
    expect(res.carryingSpace).toBe(322037);
    expect(res.quarters).toBe(4806);
    expect(res.dockingCollarCount).toBe(12);
    expect(res.dockingCollars).toBe(12000);
    expect(res.carryingSpaceBreakdown).toEqual({
      supportShared: 208662,
      standardUnitBays: 2000,
      navalRepair: 0,
      shuttle: 0,
      artsUnitBays: 27000,
      artsNavalRepair: 84375,
    });
    expect(res.bayHardpointCost).toBe(4);
    expect(res.errors).toEqual([]);
  });

  it('matches pinned Defender Battlecruiser (DropShuttleBay is fixed 11000t regardless of size field)', () => {
    const res = computeAerospaceTransportMass({
      transporters: [
        'smallcraftbay:20.0:10:1::-1:0',
        'cargobay:67892.0:2:2::-1:0',
        'dropshuttlebay:2.0:1:3::1:0',
        'dropshuttlebay:2.0:1:4::2:0',
        'dropshuttlebay:2.0:1:5::4:0',
        'dropshuttlebay:2.0:1:6::5:0',
        '1stclassquarters:600.0:0:-1::-1:0',
        'crewquarters:1890.0:0:-1::-1:0',
      ],
      clan: false,
    });
    expect(res.available).toBe(true);
    if (!res.available) return;
    expect(res.carryingSpace).toBe(115892);
    expect(res.quarters).toBe(2490);
    expect(res.dockingCollars).toBe(0);
    expect(res.dockingCollarCount).toBe(0);
    expect(res.carryingSpaceBreakdown).toEqual({
      supportShared: 67892,
      standardUnitBays: 4000,
      navalRepair: 0,
      shuttle: 44000,
      artsUnitBays: 0,
      artsNavalRepair: 0,
    });
    expect(res.bayHardpointCost).toBe(8);
    expect(res.errors).toEqual([]);
  });

  it('matches pinned Drake SDS, Snowden Mining Station Mk1, Princess Luxury Liner, and Comitatus', () => {
    const drake = computeAerospaceTransportMass({
      transporters: [
        'navalrepairunpressurized:5000.0:1:1:f0',
        'smallcraftbay:4.0:2:2::-1:0',
        '1stclassquarters:140.0:0:-1::-1:0',
        'crewquarters:665.0:0:-1::-1:0',
        'cargobay:3724.5:1:5::-1:0',
      ],
      clan: false,
    });
    expect(drake.available).toBe(true);
    if (drake.available) {
      expect(drake.carryingSpace).toBe(4649.5);
      expect(drake.quarters).toBe(805);
      expect(drake.carryingSpaceBreakdown.navalRepair).toBe(125);
    }

    const snowden = computeAerospaceTransportMass({
      transporters: [
        'smallcraftbay:15.0:1:1::-1:0',
        'cargobay:5000.0:1:2::-1:0',
        'smallcraftbay:20.0:1:3::-1:0',
        'cargobay:4400.0:1:4::-1:0',
        'navalrepairpressurized:5000.0:1:5:f0',
        'navalrepairpressurized:15000.0:1:6:f4',
        'navalrepairpressurized:80000.0:1:8:f5',
        '1stclassquarters:200.0:0:-1::-1:0',
        'crewquarters:518.0:0:-1::-1:0',
        'steeragequarters:4200.0:0:-1::-1:0',
        '2ndclassquarters:1750.0:0:-1::-1:0',
        'cargobay:17263.0:1:12::-1:0',
      ],
      clan: false,
    });
    expect(snowden.available).toBe(true);
    if (snowden.available) {
      expect(snowden.carryingSpace).toBe(41163);
      expect(snowden.quarters).toBe(6668);
      expect(snowden.carryingSpaceBreakdown.navalRepair).toBe(7500);
    }

    const princess = computeAerospaceTransportMass({
      transporters: [
        'smallcraftbay:4.0:2:1::-1:0',
        '2ndclassquarters:1127.0:0:-1::-1:0',
        '1stclassquarters:1600.0:0:-1::-1:0',
        'steeragequarters:605.0:0:-1::-1:0',
        'crewquarters:0.0:0:-1::-1:0',
        'cargobay:450.0:0:6::-1:0',
        'cargobay:952.5:4:7::-1:0',
        'LiquidCargoBay:1291.5:0:8::-1:0',
        'refrigeratedcargobay:841.0:0:9::-1:0',
      ],
      clan: false,
    });
    expect(princess.available).toBe(true);
    if (princess.available) {
      expect(princess.carryingSpace).toBeCloseTo(4588.3974358974365, 11);
      expect(princess.quarters).toBe(3332);
    }

    const comitatus = computeAerospaceTransportMass({
      transporters: [
        'battlearmorbay:5.0:1:1::-1:2',
        'smallcraftbay:5.0:1:2::-1:0',
        '1stclassquarters:80.0:0:-1::-1:0',
        'crewquarters:259.0:0:-1::-1:0',
        'dockingcollar',
        'dockingcollar',
        'dockingcollar',
        'dockingcollar',
        'cargobay:737.0:0:9::-1:0',
      ],
      clan: true,
    });
    expect(comitatus.available).toBe(true);
    if (comitatus.available) {
      expect(comitatus.carryingSpace).toBe(1787);
      expect(comitatus.quarters).toBe(339);
      expect(comitatus.dockingCollarCount).toBe(4);
      expect(comitatus.dockingCollars).toBe(4000);
    }
  });

  it('weighs all aerospace/capital unit, ARTS, repair, and shuttle bays without double-charge', () => {
    const res = computeAerospaceTransportMass({
      transporters: [
        'bay:12.5:0:1::-1:0',
        'asfbay:2.0:1:2::-1:0',
        'artsasfbay:2.0:1:3::-1:0',
        'smallcraftbay:1.0:1:4::-1:0',
        'artssmallcraftbay:2.0:1:5::-1:0',
        'mekbay:2.0:1:6::-1:0',
        'mechbay:1.0:1:7::-1:0',
        'protomekbay:1.2:1:8::-1:0',
        'heavyvehiclebay:1.0:1:9::-1:0',
        'superheavyvehiclebay:1.0:1:10::-1:0',
        'navalrepairpressurized:100.0:1:11:f0',
        'navalrepairunpressurized:100.0:1:12:f1',
        'artsnavalrepairpressurized:100.0:1:13:f2',
        'artsnavalrepairunpressurized:100.0:1:14:f3',
        'reinforcedrepairfacility:105.0:1:15:f4',
        'dropshuttlebay:2.0:1:16:f5',
      ],
      clan: false,
    });
    expect(res.available).toBe(true);
    if (!res.available) return;
    // standardUnitBays: bay(12.5) + asf(300) + sc(200) + mek(300) + mech(150) + proto(60) + heavy(100) + superheavy(200) = 1322.5
    // artsUnitBays: artsasf(375) + artssc(500) = 875
    // navalRepair: press(nextHalf(7.5)=7.5) + unpress(nextHalf(2.5)=2.5) + reinforced(nextHalf(10.5)=10.5) = 20.5
    // artsNavalRepair: artspress(nextHalf(9.375)=9.5) + artsunpress(nextHalf(3.125)=3.5) = 13
    // shuttle: 11000
    expect(res.carryingSpaceBreakdown).toEqual({
      supportShared: 0,
      standardUnitBays: 1322.5,
      navalRepair: 20.5,
      shuttle: 11000,
      artsUnitBays: 875,
      artsNavalRepair: 13,
    });
    const sum = Object.values(res.carryingSpaceBreakdown).reduce(
      (a, b) => a + b,
      0,
    );
    expect(res.carryingSpace).toBe(sum);
    expect(res.carryingSpace).toBe(13231);
    expect(res.quarters).toBe(0);
    expect(res.dockingCollars).toBe(0);
    // personnel: asf(4) + artsasf(0) + sc(5) + artssc(0) + mek(4) + mech(2) + proto(ceil(1.2)*6=12) + heavy(8) + superheavy(15) = 50
    expect(res.personnel).toBe(50);
    expect(res.bayHardpointCost).toBe(12); // 5 repair + 1 shuttle = 6 * 2
    expect(res.errors).toEqual([]);
  });

  it('applies RoundWeight.nextHalfTon truncation to naval repair weights (sub-gram drift guard)', () => {
    // 5.000001 * 0.1 = 0.5000001 -> Java RoundWeight.truncate rounds to grams (0.5) -> 0.5, NOT 1.0.
    const exactBoundary = computeAerospaceTransportMass({
      transporters: ['reinforcedrepairfacility:5.000001:1:1:f0'],
      clan: false,
    });
    expect(exactBoundary.available).toBe(true);
    if (exactBoundary.available) {
      expect(exactBoundary.carryingSpace).toBe(0.5);
      expect(exactBoundary.carryingSpaceBreakdown.navalRepair).toBe(0.5);
    }

    // 40 * 0.025 * 1.25 = 1.25 -> rounds up to 1.5
    const fractional = computeAerospaceTransportMass({
      transporters: ['artsnavalrepairunpressurized:40.0:1:1:f0'],
      clan: false,
    });
    expect(fractional.available).toBe(true);
    if (fractional.available) {
      expect(fractional.carryingSpace).toBe(1.5);
      expect(fractional.carryingSpaceBreakdown.artsNavalRepair).toBe(1.5);
    }
  });

  it('reuses computeSupportTransportWeights for omni, seats, cargo, BA, and legacy 3/4-field bays', () => {
    const kirghiz = computeAerospaceTransportMass({
      transporters: ['troopspace:10.0:omni'],
      clan: true,
    });
    expect(kirghiz.available).toBe(true);
    if (kirghiz.available) {
      expect(kirghiz.carryingSpace).toBe(10);
      expect(kirghiz.quarters).toBe(0);
    }

    const vendetta = computeAerospaceTransportMass({
      transporters: ['standardseats:3.0:0:-1::-1:0'],
      clan: false,
    });
    expect(vendetta.available).toBe(true);
    if (vendetta.available) {
      expect(vendetta.carryingSpace).toBe(0);
      expect(vendetta.quarters).toBe(0.225);
      expect(vendetta.berths).toBe(0); // seats are not TestAero.Quarters berths
    }

    // Legacy 3-field ComStar BA bay (12t/cubicle) + legacy 3-field jump infantry bay (6t/platoon)
    // + 2-field BA bay (BLKFile.java:1872-1874 defaults bitmap to 0 -> IS 8t even if chassis is Clan)
    const legacy = computeAerospaceTransportMass({
      transporters: [
        'battlearmorbay:2.0:1:c*',
        'infantrybay:2.0:1:jump',
        'battlearmorbay:1.0:1',
        'BattleArmorHandles - Troopers:-1',
      ],
      clan: false,
    });
    expect(legacy.available).toBe(true);
    if (legacy.available) {
      // 2*12 + 2*6 + 1*8 = 44
      expect(legacy.carryingSpace).toBe(44);
      // personnel: 2*6 + 2*21 + 1*6 = 60
      expect(legacy.personnel).toBe(60);
    }

    // Legacy 2-field BA bay on a Clan chassis still uses bitmap 0 (IS 8t) per BLKFile.java:1872-1874,
    // whereas 3-field BA bay inherits clanTechBase (Clan 10t) per BLKFile.java:1884-1887.
    const clanLegacy = computeAerospaceTransportMass({
      transporters: ['battlearmorbay:1.0:1', 'battlearmorbay:1.0:1:2'],
      clan: true,
    });
    expect(clanLegacy.available).toBe(true);
    if (clanLegacy.available) {
      expect(clanLegacy.carryingSpace).toBe(18); // 8 + 10
    }
  });

  it('adds legacy <docking_collar> count to transporter dockingcollar entries without double-charge', () => {
    expect(readLegacyDockingCollars('Jumpship', { docking_collar: '2' })).toBe(
      2,
    );
    expect(readLegacyDockingCollars('Warship', { docking_collar: '3' })).toBe(
      3,
    );
    expect(
      readLegacyDockingCollars('SpaceStation', { docking_collar: '4' }),
    ).toBeUndefined();
    expect(
      readLegacyDockingCollars('Dropship', { docking_collar: '1' }),
    ).toBeUndefined();
    expect(
      Number.isNaN(
        readLegacyDockingCollars('Jumpship', { docking_collar: '-1' }) ?? 0,
      ),
    ).toBe(true);

    const res = computeAerospaceTransportMass({
      transporters: ['dockingcollar', 'cargobay:100.0:1:1::-1:0'],
      clan: false,
      legacyDockingCollars: 2,
    });
    expect(res.available).toBe(true);
    if (!res.available) return;
    expect(res.carryingSpace).toBe(100);
    expect(res.quarters).toBe(0);
    expect(res.dockingCollarCount).toBe(3);
    expect(res.dockingCollars).toBe(3000);
  });

  it('reports facing errors for reinforced repair facilities as well as naval repair and shuttle bays', () => {
    const res = computeAerospaceTransportMass({
      transporters: [
        'reinforcedrepairfacility:1000.0:1:1:f3',
        'dropshuttlebay:2.0:1:2::3:0',
        'reinforcedrepairfacility:1000.0:1:3::7:0',
      ],
      clan: false,
    });
    expect(res.available).toBe(true);
    if (!res.available) return;
    expect(res.errors).toEqual([
      'Exceeds maximum of one repair facility or drop shuttle bay per armor facing.',
      'reinforcedrepairfacility is not assigned a legal armor facing.',
    ]);
  });

  it('declines unsupported or malformed bays and invalid legacy collar counts instead of inventing 0', () => {
    const cases: Array<Parameters<typeof computeAerospaceTransportMass>[0]> = [
      { transporters: ['unknownbay:10.0:1:1::-1:0'], clan: false },
      { transporters: ['artsmekbay:2.0:1:1::-1:0'], clan: false },
      { transporters: ['artsdockingcollar'], clan: false },
      {
        transporters: ['artsreinforcedrepairfacility:100.0:1:1:f0'],
        clan: false,
      },
      { transporters: ['cargobay:abc:1:1::-1:0'], clan: false },
      { transporters: ['cargobay::1:1::-1:0'], clan: false },
      { transporters: ['cargobay:-5:1:1::-1:0'], clan: false },
      { transporters: ['troopspace:-1'], clan: false },
      { transporters: ['infantrybay:1.0:1:1:hover:-1:0'], clan: false },
      { transporters: ['navalrepairpressurized:100.0:1:1:fbad'], clan: false },
      { transporters: [''], clan: false },
      { transporters: [], clan: false, legacyDockingCollars: -1 },
      { transporters: [], clan: false, legacyDockingCollars: 1.5 },
      { transporters: [], clan: false, legacyDockingCollars: Number.NaN },
    ];
    for (const input of cases) {
      const res = computeAerospaceTransportMass(input);
      expect(res.available).toBe(false);
      if (!res.available) {
        expect(res.unresolved.length).toBeGreaterThan(0);
        expect('carryingSpace' in res).toBe(false);
        expect('quarters' in res).toBe(false);
        expect('dockingCollars' in res).toBe(false);
      }
    }
  });

  it('keeps aerospaceBays facade consolidated, caller-compatible, and free of invented 0s', () => {
    const ok = aerospaceBays(
      [
        'artsasfbay:6.0:4:3::-1:0',
        'crewquarters:42.0:0:-1::-1:0',
        'dockingcollar',
      ],
      false,
    );
    expect(ok.available).toBe(true);
    expect(ok.carryingSpace).toBe(1125);
    expect(ok.quarters).toBe(42);
    expect(ok.dockingCollars).toBe(1000);
    expect(ok.dockingCollarCount).toBe(1);
    expect(ok.weight).toBe(2167); // 1125 + 42 + 1000, no double-charge
    expect(ok.personnel).toBe(0);
    expect(ok.berths).toBe(6);
    expect(ok.errors).toEqual([]);
    expect(ok.unresolved).toEqual([]);

    const bad = aerospaceBays(['mysterybay:10.0:1:1::-1:0'], false);
    expect(bad.available).toBe(false);
    expect(Number.isNaN(bad.weight)).toBe(true);
    expect(bad.carryingSpace).toBeUndefined();
    expect(bad.quarters).toBeUndefined();
    expect(bad.dockingCollars).toBeUndefined();
    expect(bad.unresolved).toEqual(['mysterybay:10.0:1:1::-1:0']);
  });
});
