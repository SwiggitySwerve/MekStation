import { UnitContract } from '@/types/contracts';
import {
  computeInfantryStateBV,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  loadCatalogDoc,
  openFromContract,
  saveAndStripWrappers,
} from '@/utils/construction/infantry/__tests__/infantryContract.test-helpers';
import {
  computeInfantryCarryingWeightFromContract,
  computeInfantryCarryingWeightFromState,
} from '@/utils/construction/infantry/carryingWeight';
import {
  buildFieldGun,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';
import { infantryEditedEquipment } from '@/utils/construction/infantry/infantrySourceMounts';

/**
 * 45 representative infantry catalog units spanning every feature class:
 * 30 evenly sampled corpus units + 15 targeted feature units (artillery,
 * Clan/IS/Mixed field guns, AntiMekGear, specializations, Microcopter,
 * Motorized SCUBA, Beast mounts, Manei Domini cybernetics/prosthetics,
 * Sneak Suits, faction armor kits, duplicate trooper/gun rows).
 */
const REPRESENTATIVE_UNIT_FILES = [
  'aa-jump-infantry-292nd-league-regulars.json',
  'beast-infantry-kangaroo-sniper.json',
  'clan-field-gun-point-tracked-clbx10-advanced.json',
  'clan-field-gunners-uac5.json',
  'clan-jump-point-mauser-iic-advanced.json',
  'clan-mechanized-tracked-point-srm.json',
  'clan-support-point-25-person.json',
  'field-artillery-platoon-affs-tracked-thumper-3067+.json',
  'field-artillery-platoon-fwlm-motorized-thumper-cannon-3079+.json',
  'field-gun-century-mhaf-wheeled-ac2.json',
  'field-gun-level-i-wobm-tracked-rac2.json',
  'field-gun-platoon-affs-wheeled-ac20-3067+.json',
  'field-gun-platoon-ccaf-wheeled-ac10-3045+.json',
  'field-gun-platoon-dcms-wheeled-lbx10-3040+.json',
  'field-gun-platoon-lcaf-tracked-uac20-3060+.json',
  'field-gunners-lbx2.json',
  'foot-platoon-affs-riot-police-3067+.json',
  'foot-platoon-dcms-rifle-2620+.json',
  'foot-squad-anti-mech-flamer.json',
  'jump-laser-infantry-principes-iii-103rd-jump-battalion.json',
  'jump-platoon-comstar-rifle.json',
  'manei-domini-recon-squad-tau-wraith.json',
  'mechanized-hover-platoon-ccaf-srm-3055+.json',
  'mechanized-tracked-level-i-comguards-lrm.json',
  'mechanized-tracked-platoon-dcms-combat-engineers-2620+.json',
  'mechanized-wheeled-century-mhaf-mg.json',
  'mechanized-wheeled-platoon-ccaf-rifle-aa-3056+.json',
  'mob-huge.json',
  'motorized-platoon-ccaf-laser-tag-3051+.json',
  'motorized-platoon-lcaf-mg-3058+.json',
  'clan-field-gun-point-motorized-ac2-basic.json',
  'beast-infantry-branth-sniper.json',
  'frogmen-blue-water-marine-response-teams-frogmen.json',
  'vtol-infantry-hachiman-taro-enterprise-extraction-force.json',
  'beast-infantry-aerial.json',
  'manei-domini-attack-squad-tau-zombie.json',
  'commando-battlefield-infiltration-units.json',
  'clan-foot-point-laser-marine.json',
  'foot-platoon-rifle-mountain.json',
  'foot-platoon-laser-tag.json',
  'foot-platoon-laser-heavy-xct.json',
  'foot-platoon-rifle-paratrooper.json',
  'clan-jump-point-mg.json',
  'clan-engineer-point-demolition.json',
  'clan-field-artillery-arrow-iv.json',
] as const;

describe('infantry portable round-trip without librarySource (45 representative units)', () => {
  it.each(REPRESENTATIVE_UNIT_FILES)(
    'preserves exact carrying mass, terms, BV, installations, and tech side without librarySource: %s',
    (filename) => {
      const doc = loadCatalogDoc(filename);
      const stockWeight = computeInfantryCarryingWeightFromContract(doc);
      expect(stockWeight.available).toBe(true);
      const stockBV = calculateUnitBV(doc);

      const mapped = openFromContract(doc);
      const withoutSource: InfantryState = {
        ...mapped,
        librarySource: undefined,
      };

      // Live state without librarySource must preserve exact mass and BV.
      expect(computeInfantryCarryingWeightFromState(withoutSource)).toEqual(
        stockWeight,
      );
      expect(computeInfantryStateBV(withoutSource).final).toBe(stockBV);

      // Save without librarySource, strip editor wrappers, and reopen cold.
      const portable = saveAndStripWrappers(withoutSource);
      expect(computeInfantryCarryingWeightFromContract(portable)).toEqual(
        stockWeight,
      );
      expect(calculateUnitBV(portable)).toBe(stockBV);
      expect(portable.techBase).toBe(doc.techBase);
      // ConvInfantry.java:1230-1266 (48fcb2f64) distinguishes the native
      // properties of a suit from the smaller set of BV modifiers.
      expect(portable.effectiveArmorFlags ?? []).toEqual(
        doc.effectiveArmorFlags ?? [],
      );
      expect(portable.armorFlags ?? []).toEqual(doc.armorFlags ?? []);
      expect(portable.componentTechBases?.chassis).toBe(
        doc.componentTechBases?.chassis,
      );

      const reopened = openFromContract(portable);
      expect(computeInfantryCarryingWeightFromState(reopened)).toEqual(
        stockWeight,
      );
      expect(computeInfantryStateBV(reopened).final).toBe(stockBV);
    },
  );
});

describe('infantry duplicate mounts, exact assignment identity, and negative cases', () => {
  it('preserves Paramedics (bit 256), Submarine, and Microlite declarations without librarySource', () => {
    const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');

    // Paramedics (256) adds +0.05 t/trooper (TestInfantry.java:643-646) despite mapping to InfantrySpecialization.NONE
    const paramedicsDoc = UnitContract.parse({
      ...baseFoot,
      specializations: 256,
    });
    const paramedicsWeight =
      computeInfantryCarryingWeightFromContract(paramedicsDoc);
    const paramedicsPortable = saveAndStripWrappers({
      ...openFromContract(paramedicsDoc),
      librarySource: undefined,
    });
    expect(paramedicsPortable.specializations).toBe(256);
    expect(
      computeInfantryCarryingWeightFromContract(paramedicsPortable),
    ).toEqual(paramedicsWeight);

    // Submarine (0.9 t/trooper, walk 0 / umu 3, SCUBA bit 4096)
    const submarineDoc = UnitContract.parse({
      ...baseFoot,
      motionType: 'SUBMARINE',
      motiveType: 'Submarine',
      specializations: 4096,
    });
    const subWeight = computeInfantryCarryingWeightFromContract(submarineDoc);
    const subBV = calculateUnitBV(submarineDoc);
    const subPortable = saveAndStripWrappers({
      ...openFromContract(submarineDoc),
      librarySource: undefined,
    });
    expect(subPortable.motionType).toBe('SUBMARINE');
    expect(subPortable.motiveType).toBe('Submarine');
    expect(subPortable.specializations).toBe(4096);
    expect(computeInfantryCarryingWeightFromContract(subPortable)).toEqual(
      subWeight,
    );
    expect(calculateUnitBV(subPortable)).toBe(subBV);

    // Microlite (1.4 t/trooper vs 1.9 VTOL, jump 6 vs 5)
    const microliteDoc = UnitContract.parse({
      ...baseFoot,
      motionType: 'VTOL',
      motiveType: 'Microlite',
      platoon: { squadSize: 5, squadCount: 2, totalTroopers: 10 },
    });
    const microliteWeight =
      computeInfantryCarryingWeightFromContract(microliteDoc);
    const microliteBV = calculateUnitBV(microliteDoc);
    const microlitePortable = saveAndStripWrappers({
      ...openFromContract(microliteDoc),
      librarySource: undefined,
    });
    expect(microlitePortable.motionType).toBe('VTOL');
    expect(microlitePortable.motiveType).toBe('Microlite');
    expect(
      computeInfantryCarryingWeightFromContract(microlitePortable),
    ).toEqual(microliteWeight);
    expect(calculateUnitBV(microlitePortable)).toBe(microliteBV);
  });
  it('preserves duplicate trooper gear, duplicate Clan field guns, and exact single-assignment removal', () => {
    // Duplicate trooper Demolition Charges
    const demoDoc = loadCatalogDoc('clan-engineer-point-demolition.json');
    const demoPortable = saveAndStripWrappers({
      ...openFromContract(demoDoc),
      librarySource: undefined,
    });
    expect(
      (demoPortable.equipment ?? []).filter(
        (m) => m.name === 'Demolition Charge' && m.location === 'TROOPERS',
      ),
    ).toHaveLength(2);

    // Duplicate catalog field guns (3x AC/2 + 3x ammo): remove exactly ONE assignment
    const ac2Doc = loadCatalogDoc('field-gun-century-mhaf-wheeled-ac2.json');
    const ac2State = openFromContract(ac2Doc);
    expect(ac2State.fieldGuns).toHaveLength(3);
    const oneRemoved: InfantryState = {
      ...ac2State,
      librarySource: undefined,
      fieldGuns: ac2State.fieldGuns.slice(1),
    };
    const portableTwo = saveAndStripWrappers(oneRemoved);
    const remainingGuns = (portableTwo.equipment ?? []).filter(
      (m) => m.location === 'FIELD_GUNS' && m.name === 'Autocannon/2',
    );
    const remainingAmmo = (portableTwo.equipment ?? []).filter(
      (m) => m.location === 'FIELD_GUNS' && m.name === 'IS Ammo AC/2',
    );
    expect(remainingGuns).toHaveLength(2);
    expect(remainingAmmo).toHaveLength(3);

    // Removing ALL 3 AC/2 guns prunes orphaned IS Ammo AC/2 bins
    const allRemoved: InfantryState = {
      ...ac2State,
      librarySource: undefined,
      fieldGuns: [],
    };
    const portableZero = saveAndStripWrappers(allRemoved);
    expect(
      (portableZero.equipment ?? []).filter((m) => m.location === 'FIELD_GUNS'),
    ).toEqual([]);
    expect(portableZero.fieldGuns).toBeUndefined();
  });

  it('keeps the exact surviving spelling when removing one of two duplicate-type assignments by identity', () => {
    const ac5 = findFieldGunById('ac5')!;
    const kept = infantryEditedEquipment(
      {
        mountedInstallations: [
          {
            id: 'inf-mount-0',
            equipmentId: 'autocannon-5',
            name: 'Autocannon/5',
            location: 'FIELD_GUNS',
            sourceRow: 0,
          },
          {
            id: 'inf-mount-1',
            equipmentId: 'isac5',
            name: 'ISAC5',
            location: 'FIELD_GUNS',
            sourceRow: 1,
          },
        ],
      },
      [
        {
          ...buildFieldGun(ac5, 0),
          assignmentId: 'inf-mount-1',
          sourceRow: 1,
        },
      ],
    );
    expect(kept).toEqual([
      { id: 'isac5', name: 'ISAC5', location: 'FIELD_GUNS' },
    ]);
  });

  it('rejects duplicate or missing assignment identities instead of silently aliasing', () => {
    const ac5 = findFieldGunById('ac5')!;
    const base = {
      mountedInstallations: [
        {
          id: 'inf-mount-0',
          equipmentId: 'autocannon-5',
          name: 'Autocannon/5',
          location: 'FIELD_GUNS' as const,
          sourceRow: 0,
        },
      ],
    };

    // Two field guns claiming the exact same assignment row
    expect(() =>
      infantryEditedEquipment(base, [
        { ...buildFieldGun(ac5, 0), assignmentId: 'inf-mount-0', sourceRow: 0 },
        { ...buildFieldGun(ac5, 0), assignmentId: 'inf-mount-0', sourceRow: 0 },
      ]),
    ).toThrow(/duplicate|already claimed/i);

    // Field gun claiming a missing source row
    expect(() =>
      infantryEditedEquipment(base, [
        { ...buildFieldGun(ac5, 0), assignmentId: 'inf-mount-9', sourceRow: 9 },
      ]),
    ).toThrow(/missing|unknown/i);

    // Mismatched assignmentId vs sourceRow on two distinct rows
    expect(() =>
      infantryEditedEquipment(
        {
          mountedInstallations: [
            {
              id: 'inf-mount-0',
              equipmentId: 'autocannon-5',
              name: 'Autocannon/5',
              location: 'FIELD_GUNS',
              sourceRow: 0,
            },
            {
              id: 'inf-mount-1',
              equipmentId: 'autocannon-5',
              name: 'Autocannon/5',
              location: 'FIELD_GUNS',
              sourceRow: 1,
            },
          ],
        },
        [
          {
            ...buildFieldGun(ac5, 0),
            assignmentId: 'inf-mount-0',
            sourceRow: 1,
          },
        ],
      ),
    ).toThrow(/mismatched/i);

    // Duplicate sourceRow inside mountedInstallations itself
    expect(() =>
      infantryEditedEquipment(
        {
          mountedInstallations: [
            {
              id: 'inf-mount-0',
              equipmentId: 'autocannon-5',
              name: 'Autocannon/5',
              location: 'FIELD_GUNS',
              sourceRow: 0,
            },
            {
              id: 'inf-mount-1',
              equipmentId: 'autocannon-5',
              name: 'Autocannon/5',
              location: 'FIELD_GUNS',
              sourceRow: 0,
            },
          ],
        },
        [],
      ),
    ).toThrow(/duplicate infantry source equipment row/i);
  });

  it('preserves disposableWeapon and srmMunition when present and omits invented defaults on fresh drafts', () => {
    const fresh = createDefaultInfantryState();
    const portableFresh = saveAndStripWrappers(fresh);
    expect(portableFresh.equipment).toBeUndefined();
    expect(portableFresh.fieldGuns).toBeUndefined();
    expect(portableFresh.specializations).toBeUndefined();
    expect(portableFresh.componentTechBases).toBeUndefined();
    expect(portableFresh.disposableWeapon).toBeUndefined();
    expect(portableFresh.srmMunition).toBeUndefined();

    // Synthetic unit with disposableWeapon + srmMunition
    const baseDoc = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
    const withExtras = UnitContract.parse({
      ...baseDoc,
      rulesLevel: 'ADVANCED',
      disposableWeapon: 'InfantryDisposableSRM',
      srmMunition: 'Inferno',
    });
    const portableExtras = saveAndStripWrappers({
      ...openFromContract(withExtras),
      librarySource: undefined,
    });
    expect(portableExtras.disposableWeapon).toBe('InfantryDisposableSRM');
    expect(portableExtras.srmMunition).toBe('Inferno');
  });
});
