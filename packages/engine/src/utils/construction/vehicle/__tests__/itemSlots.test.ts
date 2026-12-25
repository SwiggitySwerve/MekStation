import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { projectEditorVehicleSourceRuleInput } from '../editorSourceRules';
import { validateSupportVehicleEquipment } from '../equipmentValidation';
import {
  combatVehicleSlotErrors,
  supportVehicleSlotErrors,
  type VehicleSlotUnit,
} from '../itemSlots';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

function loadCanonicalVehicleSlots(
  file: string,
  stripSourceIdentity: 'none' | 'ammo' | 'all' = 'none',
): string[] {
  const raw = JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/vehicles', file),
      'utf8',
    ),
  );
  const state = mapToVehicleState(raw);
  const projected = projectEditorVehicleSourceRuleInput(
    stripSourceIdentity === 'none'
      ? state
      : {
          ...state,
          equipment: state.equipment.map((mount) => {
            if (stripSourceIdentity === 'all' || mount.isAmmo) {
              const { sourceIdentity: _drop, ...rest } = mount;
              return rest;
            }
            return mount;
          }),
        },
  );
  if (projected.unitType === UnitType.SUPPORT_VEHICLE) {
    return supportVehicleSlotErrors(projected);
  }
  return combatVehicleSlotErrors(
    projected,
    projected.unitType === UnitType.VTOL,
  );
}

// Bandit (C) Hovercraft G (mm-data 3058Uu): pinned Java reports
// "Using 2 slot(s) too many" against 15 available (TestTank.java:331-337).
const bandit: VehicleSlotUnit = {
  tonnage: 50,
  equipment: [
    ...Array(4).fill('CLHeavyMG:OMNI'),
    'Clan Heavy Machine Gun Array:OMNI',
    'CLERMediumLaser:OMNI',
    ...Array(4).fill('CLLightMG:OMNI'),
    'CLLMGA:OMNI',
    'CLCASE:OMNI',
    'CLActiveProbe:OMNI',
    'CLECMSuite:OMNI',
    'Clan Heavy Machine Gun Ammo - Full:OMNI',
    'Clan Light Machine Gun Ammo - Half:OMNI',
  ].map((equipmentId) => ({ equipmentId, location: 'Body' })),
  movement: { jumpMP: 0 },
  engineType: 0,
  engineRating: 250,
  clanEngine: false,
  armorType: 1,
  armorTechLevel: 6,
  techBase: 'CLAN',
  transporters: ['troopspace:5.0', 'BattleArmorHandles - troopers:-1'],
};

// Brunel Dump Truck AC20 (Operation Klondike), a 150-ton LargeSupportTank:
// Java reports 14 too many against 20 and Basic Fire Control outside the body.
const brunel: VehicleSlotUnit = {
  tonnage: 150,
  equipment: [
    ['IS Ammo MG - Full', 'Body'],
    ['IS Ammo AC/20', 'Body'],
    ['IS Ammo AC/20', 'Body'],
    ['IS Ammo AC/20', 'Body'],
    ['ISOffRoadChassis', 'Body'],
    ['Machine Gun', 'Front'],
    ['Machine Gun', 'Front'],
    ['Basic Fire Control', 'Rear'],
    ['Autocannon/20', 'Rear'],
    ['Autocannon/20', 'Rear'],
    ['Autocannon/20', 'Rear'],
  ].map(([equipmentId, location]) => ({ equipmentId, location })),
  movement: { jumpMP: 0 },
  engineType: 1,
  engineRating: 150,
  clanEngine: false,
  armorType: 0,
  techBase: 'INNER_SPHERE',
  transporters: [],
};

describe('vehicle item slots (Tank.getFreeSlots, TestSupportVehicle)', () => {
  it('reports the Bandit (C) G overrun with exact Java ammo grouping', () => {
    // MegaMek 48fcb2f64 Tank.java:2650-2662: Clan HMG ammo (MG_HEAVY:3) and
    // Clan LMG ammo (MG_LIGHT:1) are distinct ammoType:rackSize slots -> 2 too many.
    expect(combatVehicleSlotErrors(bandit)).toEqual([
      'Not enough item slots available! Using 2 slot(s) too many.',
    ]);
  });

  it('accepts the same tank once it fits (no ammo, no troop space)', () => {
    expect(
      combatVehicleSlotErrors({
        ...bandit,
        equipment: bandit.equipment.filter(
          (mount) => !/Ammo/.test(mount.equipmentId),
        ),
        transporters: [],
      }),
    ).toEqual([]);
  });

  it('counts engines, jump jets and heavy ferro like Java', () => {
    // 10 t: 7 slots (Tank.java:2581-2583). XL (IS) +2 (:2624-2630), jump
    // jets 1 however many (:2600-2610), heavy ferro 3 (:2688-2689), lasers 1.
    const laser = { equipmentId: 'Medium Laser', location: 'Front' };
    const jets = Array(3).fill({
      equipmentId: 'VehicleJumpJet',
      location: 'Body',
    });
    const tank = {
      ...bandit,
      tonnage: 10,
      transporters: [],
      engineType: 2,
      clanEngine: false,
      armorType: 6,
      movement: { jumpMP: 3 },
    };
    expect(
      combatVehicleSlotErrors({ ...tank, equipment: [...jets, laser] }),
    ).toEqual([]);
    expect(
      combatVehicleSlotErrors({ ...tank, equipment: [...jets, laser, laser] }),
    ).toEqual(['Not enough item slots available! Using 1 slot(s) too many.']);
  });

  it('counts armor listed as equipment once, through the armor type', () => {
    // Luduan Scout Vehicle (mm-data 3145/Liao), valid in Java: 25 t, 10 slots.
    // Its BLK lists "IS Vehicular Stealth"; Tank.java:2604-2606 skips armor
    // types and :2700 charges vehicular stealth 2 through the armor code.
    const luduan: VehicleSlotUnit = {
      ...bandit,
      tonnage: 25,
      techBase: 'INNER_SPHERE',
      armorType: 22,
      armorTechLevel: 5,
      transporters: [],
      equipment: [
        ['IS Vehicular Stealth', 'Body'],
        ['ISMagshotGR Ammo', 'Body'],
        ['ISAngelECMSuite', 'Body'],
        ['BloodhoundActiveProbe', 'Body'],
        ['ISMagshotGR', 'Turret'],
        ['ISMagshotGR', 'Turret'],
        ['ISMagshotGR', 'Turret'],
        ['ISTAG', 'Turret'],
      ].map(([equipmentId, location]) => ({ equipmentId, location })),
    };
    expect(combatVehicleSlotErrors(luduan)).toEqual([]);
  });

  it('abstains when a mount is unresolved or its Java slots depend on the unit', () => {
    const unresolved = {
      ...bandit,
      equipment: [
        ...bandit.equipment,
        { equipmentId: 'Not A Real Item', location: 'Body' },
      ],
    };
    expect(combatVehicleSlotErrors(unresolved)).toEqual([]);
    // Blue Shield: locations - 1 on the unit (MiscType.java:1315-1320).
    const blueShield = {
      ...bandit,
      equipment: [
        ...bandit.equipment,
        { equipmentId: 'Blue Shield Particle Field Damper', location: 'Body' },
      ],
    };
    expect(combatVehicleSlotErrors(blueShield)).toEqual([]);
  });

  it('reports the Brunel AC20 support-vehicle overrun and fire control location', () => {
    // Java 14, now matched: the full MG ammo record lists the machine guns
    // it feeds (AmmoType.isAmmoValid, AmmoType.java:17147-17155).
    expect(
      validateSupportVehicleEquipment({
        ...brunel,
        motionType: GroundMotionType.WHEELED,
      }),
    ).toEqual([
      'Not enough item slots available! Using 14 slot(s) too many.',
      'Basic Fire Control must be mounted in the body.',
    ]);
  });

  it('places small support vehicle ammo with its weapon', () => {
    // TestSupportVehicle.java:1618-1622: 5 slots, five 1-slot guns, no ammo slot.
    const mount = (equipmentId: string) => ({ equipmentId, location: 'Body' });
    const equipment = [
      ...Array(5).fill(mount('Machine Gun')),
      mount('IS Ammo MG - Full'),
    ];
    expect(
      supportVehicleSlotErrors({ ...brunel, tonnage: 4, equipment }),
    ).toEqual([]);
    expect(
      supportVehicleSlotErrors({ ...brunel, tonnage: 9, equipment }),
    ).toEqual(['Not enough item slots available! Using 1 slot(s) too many.']);
  });

  it.each([
    { tonnage: 4.999, expected: [] },
    {
      tonnage: 5,
      expected: ['Not enough item slots available! Using 1 slot(s) too many.'],
    },
    {
      tonnage: 5.001,
      expected: ['Not enough item slots available! Using 1 slot(s) too many.'],
    },
  ])(
    'starts distinct ammo slots at 5 tons ($tonnage t)',
    ({ tonnage, expected }) => {
      // TestSupportVehicle:1618-1640; EntityWeightClass:80-97 (<5 t is small).
      const mount = (equipmentId: string) => ({
        equipmentId,
        location: 'Body',
      });
      expect(
        supportVehicleSlotErrors({
          ...brunel,
          tonnage,
          equipment: [
            ...Array(5).fill(mount('Machine Gun')),
            mount('IS Ammo MG - Full'),
            mount('IS Ammo MG - Full'),
          ],
        }),
      ).toEqual(expected);
    },
  );

  it("reports Debbie 'The Warcrime Wagon' once its vehicle flamers resolve", () => {
    // mm-data TOS/Tortuga, an 80-ton SupportTank: pinned Java reports 10 too
    // many against 13. Its nine "Flamer (Vehicle)" mounts are Java's
    // ISVehicleFlamer (weapons/flamers/innerSphere/ISVehicleFlamer.java, tech
    // ALL), the catalog's vehicle-flamer; unresolved, the check abstained.
    const at = (location: string, names: string[]) =>
      names.map((equipmentId) => ({ equipmentId, location }));
    const flamer = 'Flamer (Vehicle)';
    const mg = 'Machine Gun';
    const debbie: VehicleSlotUnit = {
      ...brunel,
      tonnage: 80,
      engineType: 1,
      engineRating: 160,
      armorType: 45,
      armorTechLevel: 1,
      equipment: [
        ...at('Body', [
          'Basic Fire Control',
          ...Array(3).fill('IS Ammo SRM-2'),
          ...Array(9).fill('IS Vehicle Flamer Ammo'),
          ...Array(9).fill('IS Ammo MG - Full'),
        ]),
        ...at('Front', ['Combine', flamer, mg, mg, 'SRM 2']),
        ...at('Right', [flamer, flamer, flamer, mg, mg, mg]),
        ...at('Left', [flamer, flamer, flamer, mg, mg, mg]),
        ...at('Rear', [flamer, flamer, mg]),
      ],
    };
    // MegaMek 48fcb2f64 TestSupportVehicle.java:1032-1037,1570-1663: 20 weapons
    // + 3 distinct ammoType:rackSize groups (SRM:2, VEHICLE_FLAMER:2, MG:2),
    // fire control 0 -> 23 used vs 13 available = 10 too many.
    expect(supportVehicleSlotErrors(debbie)).toEqual([
      'Not enough item slots available! Using 10 slot(s) too many.',
    ]);
  });

  it('matches pinned Java on canonical overrun vehicles in loaded and resolved editor forms', () => {
    const cases: readonly (readonly [string, string])[] = [
      [
        "Debbie 'The Warcrime Wagon'.json",
        'Not enough item slots available! Using 10 slot(s) too many.',
      ],
      [
        'Bandit (C) Hovercraft G.json',
        'Not enough item slots available! Using 2 slot(s) too many.',
      ],
      [
        'Brunel Dump Truck (LRM).json',
        'Not enough item slots available! Using 4 slot(s) too many.',
      ],
      [
        'Brunel Dump Truck (AC).json',
        'Not enough item slots available! Using 14 slot(s) too many.',
      ],
    ];
    for (const [file, expected] of cases) {
      expect(loadCanonicalVehicleSlots(file, 'none')).toEqual([expected]);
      expect(loadCanonicalVehicleSlots(file, 'ammo')).toEqual([expected]);
    }
    // Debbie, Brunel LRM and Brunel AC have no Clan CASE source-identity-only mount,
    // so stripping every mount's sourceIdentity also yields the exact Java overrun.
    expect(
      loadCanonicalVehicleSlots("Debbie 'The Warcrime Wagon'.json", 'all'),
    ).toEqual(['Not enough item slots available! Using 10 slot(s) too many.']);
    expect(
      loadCanonicalVehicleSlots('Brunel Dump Truck (LRM).json', 'all'),
    ).toEqual(['Not enough item slots available! Using 4 slot(s) too many.']);
    expect(
      loadCanonicalVehicleSlots('Brunel Dump Truck (AC).json', 'all'),
    ).toEqual(['Not enough item slots available! Using 14 slot(s) too many.']);
  });

  it.each([
    'Ranger Armored Fighting Vehicle VV1.json',
    'Asher Hover Scout.json',
    'Shoden Assault Vehicle (LB-X).json',
    'Joust Medium Tank BE700.json',
    'Dreadnought Mk II Land Trailer Configuration #1.json',
    'Odin Scout Tank (Spotter).json',
    'Ballista Artillery Trailer.json',
    'Behemoth Heavy Tank (Refit).json',
    'Maxim Heavy Hover Transport (Escort).json',
    'Sturmvogel Maritime Patrol WiGE (LB-2X).json',
    'Swallow Attack WiGE (Spotter).json',
    'Yasha VTOL (Interdictor).json',
  ])(
    'produces zero false-positive slot errors on tight legal unit %s (loaded and resolved editor)',
    (file) => {
      expect(loadCanonicalVehicleSlots(file, 'none')).toEqual([]);
      expect(loadCanonicalVehicleSlots(file, 'ammo')).toEqual([]);
      expect(loadCanonicalVehicleSlots(file, 'all')).toEqual([]);
    },
  );

  describe('Java ammoType:rackSize grouping and bin distinctions (Tank.java:2650-2662, TestSupportVehicle.java:1618-1641)', () => {
    // 10 t combat vehicle: 5 + floor(10/5) = 7 available slots.
    // With 6 1-slot weapons, 1 ammo slot fits (7/7 -> []) and 2 ammo slots
    // overrun by 1 (8/7 -> "Using 1 slot(s) too many.").
    const sixSlotHull: VehicleSlotUnit = {
      tonnage: 10,
      equipment: Array(6).fill({
        equipmentId: 'Medium Laser',
        location: 'Front',
      }),
      movement: { jumpMP: 0 },
      engineType: 0,
      engineRating: 100,
      clanEngine: false,
      armorType: 0,
      techBase: 'INNER_SPHERE',
      transporters: [],
    };
    const withAmmo = (ids: readonly string[]) =>
      combatVehicleSlotErrors({
        ...sixSlotHull,
        equipment: [
          ...sixSlotHull.equipment,
          ...ids.map((equipmentId) => ({ equipmentId, location: 'Body' })),
        ],
      });

    it.each([
      [
        'SRM-2 + SRM-2 Inferno (native)',
        ['IS Ammo SRM-2', 'IS Ammo SRM-2 Inferno'],
      ],
      [
        'ammo-srm-2 + generic srm-inferno-ammo (editor)',
        ['ammo-srm-2', 'srm-inferno-ammo'],
      ],
      [
        'ammo-lrm-15 + generic lrm-swarm-ammo (editor)',
        ['ammo-lrm-15', 'lrm-swarm-ammo'],
      ],
      [
        'clan-ammo-atm-6 + generic atm-he-ammo (editor)',
        ['clan-ammo-atm-6', 'atm-he-ammo'],
      ],
      ['IS + Clan SRM-2 (same SRM:2)', ['IS Ammo SRM-2', 'Clan Ammo SRM-2']],
      ['IS + Clan AMS (same AMS:2)', ['ISAMS Ammo', 'CLAMS Ammo']],
      [
        'MG full + half (same MG:2)',
        ['IS Ammo MG - Full', 'IS Machine Gun Ammo - Half'],
      ],
      [
        'LMG full + half (same MG_LIGHT:1)',
        [
          'IS Light Machine Gun Ammo - Full',
          'IS Light Machine Gun Ammo - Half',
        ],
      ],
      [
        'MML-7 LRM + SRM (same MML:7)',
        ['IS Ammo MML-7 LRM', 'IS Ammo MML-7 SRM'],
      ],
      [
        'LB 10-X slug + cluster (same AC_LBX:10)',
        ['IS LB 10-X AC Ammo', 'IS LB 10-X Cluster Ammo'],
      ],
      [
        'ATM-6 standard + ER + HE (same ATM:6)',
        ['Clan Ammo ATM-6', 'Clan Ammo ATM-6 ER', 'Clan Ammo ATM-6 HE'],
      ],
      [
        'Arrow IV standard + homing (same ARROW_IV:20)',
        ['ISArrowIVAmmo', 'ISArrowIVHomingAmmo'],
      ],
      [
        'unknown ammo bin alongside known bin keeps conservative lower bound',
        ['IS Ammo SRM-2', 'IS Ammo Mysterious Unknown'],
      ],
    ])('merges same-group bins into 1 slot: %s', (_label, ammoIds) => {
      expect(withAmmo(ammoIds)).toEqual([]);
    });

    it.each([
      ['SRM-2 vs SRM-4 (native)', ['IS Ammo SRM-2', 'IS Ammo SRM-4']],
      ['ammo-srm-2 vs ammo-srm-4 (editor)', ['ammo-srm-2', 'ammo-srm-4']],
      [
        'SRM-2 vs Vehicle Flamer vs MG (resolved editor Debbie bins)',
        ['ammo-srm-2', 'is-vehicle-flamer-ammo-registry', 'ammo-mg-full'],
      ],
      [
        'HMG full vs LMG half (resolved editor Bandit bins)',
        ['heavy-machine-gun-ammo-full', 'light-machine-gun-ammo-half'],
      ],
      [
        'LRM-20 vs MG full (resolved editor Brunel LRM bins)',
        ['ammo-lrm-20', 'ammo-mg-full'],
      ],
      [
        'Long Tom artillery vs Long Tom cannon',
        ['ISLongTomAmmo', 'ISLongTomCannonAmmo'],
      ],
    ])(
      'counts distinct ammoType:rackSize groups separately: %s',
      (_label, ammoIds) => {
        expect(withAmmo(ammoIds)).toEqual([
          `Not enough item slots available! Using ${ammoIds.length - 1} slot(s) too many.`,
        ]);
      },
    );

    it.each(['ISAntiPersonnelPod', 'antipersonnelpod', 'ISBPod', 'b-pod'])(
      'keeps non-ammo pod %s counted as equipment, not ammunition',
      (podId) => {
        // 7 available slots: 6 lasers + 1 pod (1 tank slot) + 1 SRM-2 ammo (1 slot) = 8 -> 1 too many.
        expect(
          combatVehicleSlotErrors({
            ...sixSlotHull,
            equipment: [
              ...sixSlotHull.equipment,
              { equipmentId: podId, location: 'Body' },
              { equipmentId: 'ammo-srm-2', location: 'Body' },
            ],
          }),
        ).toEqual([
          'Not enough item slots available! Using 1 slot(s) too many.',
        ]);
      },
    );
    it('groups shared launcher/ammo catalog IDs as ammo when explicit isAmmo is supplied', () => {
      // Hwacha HW1 (50 t SV, 10 slots): 3x MRM 20 (9 slots) + 5x mrm-20 ammo bins (1 slot) = 10 -> valid.
      expect(
        supportVehicleSlotErrors({
          ...brunel,
          tonnage: 50,
          equipment: [
            ...Array(3).fill({
              equipmentId: 'mrm-20',
              location: 'Turret',
              isAmmo: false,
            }),
            {
              equipmentId: 'advanced-fire-control',
              location: 'Body',
              isAmmo: false,
            },
            ...Array(5).fill({
              equipmentId: 'mrm-20',
              location: 'Body',
              isAmmo: true,
            }),
          ],
        }),
      ).toEqual([]);
      // Adding a distinct MRM 10 ammo bin (MRM:10) pushes it to 11/10 -> 1 too many.
      expect(
        supportVehicleSlotErrors({
          ...brunel,
          tonnage: 50,
          equipment: [
            ...Array(3).fill({
              equipmentId: 'mrm-20',
              location: 'Turret',
              isAmmo: false,
            }),
            {
              equipmentId: 'advanced-fire-control',
              location: 'Body',
              isAmmo: false,
            },
            ...Array(5).fill({
              equipmentId: 'mrm-20',
              location: 'Body',
              isAmmo: true,
            }),
            { equipmentId: 'mrm-10', location: 'Body', isAmmo: true },
          ],
        }),
      ).toEqual(['Not enough item slots available! Using 1 slot(s) too many.']);
    });
  });
});
