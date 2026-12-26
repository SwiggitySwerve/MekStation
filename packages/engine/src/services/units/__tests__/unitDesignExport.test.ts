/**
 * Saved-design downloads round-trip through the real MTF and BLK parsers and
 * the library importers, and refuse or explain anything they cannot carry.
 */
import fs from 'fs';
import path from 'path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { UnitState } from '@/unit-editor/unitState';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { normalizeLocation } from '@/services/conversion/MTFLocations';
import { MTFParserService } from '@/services/conversion/MTFParserService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { createDefaultBattleArmorState } from '@/unit-editor/battleArmorState';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import {
  buildFieldGun,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer.smallUnits';

import {
  exportSavedUnitDesign,
  UnitDesignExportRefusal,
  type IUnitDesignExportLoader,
  type IUnitDesignExportReady,
  type UnitDesignExportResult,
} from '../unitDesignExport';
import {
  getUnitDesignExportFilename,
  getUnitDesignExportFormat,
  UnitDesignExportFormat,
  type IUnitDesignExportSource,
} from '../unitDesignExportFormat';
import { UnitLoaderService } from '../unitLoaderService/unitLoader';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: jest.fn() },
}));

const ROOT = 'public/data/units';

function readDefinition(file: string): Record<string, unknown> {
  const definition = JSON.parse(
    fs.readFileSync(path.join(ROOT, file), 'utf8'),
  ) as Record<string, unknown>;
  const family = file.split('/')[0];
  // A non-mech library save carries its family (importBLKDefinition, saves).
  if (family !== 'battlemechs') definition.family = family;
  return definition;
}

/** The library revision the detail page shows in these tests. */
const SHOWN_VERSION = 3;

/**
 * Serve a catalog definition as the stored data of a saved library design,
 * at the revision the page shows unless the server has moved on.
 */
function savedDesign(
  file: string,
  edit: (definition: Record<string, unknown>) => void = () => undefined,
  /** null: the library response names no revision. */
  serverVersion: number | null = SHOWN_VERSION,
): IUnitDesignExportSource {
  const definition = readDefinition(file);
  edit(definition);
  const stored: Record<string, unknown> = { ...definition };
  if (serverVersion !== null) stored.currentVersion = serverVersion;
  // The API returns the stored JSON as is; the loader validates it.
  jest
    .mocked(customUnitApiService.getById)
    .mockResolvedValue(stored as unknown as IFullUnit);
  return {
    id: 'saved-design-1',
    chassis: String(definition.chassis),
    variant: String(definition.model ?? definition.variant),
    unitType: String(definition.unitType),
    currentVersion: SHOWN_VERSION,
    parsedData: definition,
  };
}

function expectReady(result: UnitDesignExportResult): IUnitDesignExportReady {
  if (result.status !== 'ready') throw new Error(JSON.stringify(result));
  return result;
}

const MECHS = [
  'battlemechs/3-succession-wars/standard/Archer ARC-2D.json',
  'battlemechs/4-clan-invasion/experimental/Mantis MTS-T.json',
  'battlemechs/1-age-of-war/standard/Crossbow CRS-6B.json',
  // A FrankenMek whose locations differ in tonnage and structure.
  'battlemechs/5-civil-war/standard/Temax Cat Ninjabolt TMC-NB.json',
];
const BLK_DESIGNS = [
  'vehicles/AC-2 Carrier.json',
  'vehicles/Aeron Strike VTOL.json',
  'vehicles/AC-2 Carrier (Primitive).json',
  'aerospace/Ahab AHB-443.json',
  'aerospace/Bluehawk Combat Support Fighter MSF-42.json',
  'aerospace/Aquarius Escort.json',
  // Unit and weapon quirks.
  'aerospace/Cheetah OF-17A-R.json',
  'infantry/aa-jump-infantry-292nd-league-regulars.json',
  // Its worn kit is a trooper row in the save and the armor kit once read.
  'infantry/clan-field-gun-point-wheeled-ac2-basic.json',
  'protomechs/Basilisk.json',
];

describe('supported families download and read back', () => {
  it.each(MECHS)(
    'writes %s as an MTF whose grid matches the save',
    async (file) => {
      const source = savedDesign(file);
      const result = expectReady(await exportSavedUnitDesign(source));
      expect(result.file.format).toBe(UnitDesignExportFormat.MTF);
      expect(result.file.filename).toBe(
        `${source.chassis} ${source.variant}.mtf`,
      );
      expect(result.caveats).toEqual([]);
      expect(result.readBackMatches).toBe(true);

      // Independently of the helper's own check: the real parser reads the
      // saved grid back, cell for cell, never an empty grid.
      const parsed = new MTFParserService().parse(result.file.content);
      expect(parsed.success).toBe(true);
      const saved = source.parsedData?.criticalSlots as Record<
        string,
        (string | null)[]
      >;
      const filled = (cells: readonly (string | null)[] = []) =>
        cells.filter((cell) => cell !== null).length;
      for (const [location, cells] of Object.entries(saved)) {
        const read = parsed.unit?.criticalSlots[normalizeLocation(location)];
        expect(filled(read)).toBe(filled(cells));
      }
      expect(result.file.content).not.toContain('saved-design-1');
    },
  );

  it('carries a non-standard gyro and native weapon quirks', async () => {
    const mantis = expectReady(
      await exportSavedUnitDesign(savedDesign(MECHS[1])),
    );
    expect(mantis.file.content.split('\n')).toContain('gyro:XL Gyro');
    expect(
      new MTFParserService().parse(mantis.file.content).unit?.gyro.type,
    ).toBe('XL');

    const crossbow = expectReady(
      await exportSavedUnitDesign(savedDesign(MECHS[2])),
    );
    expect(crossbow.file.content.split('\n')).toEqual(
      expect.arrayContaining([
        'weaponquirk:mod_weapons:LA:3:LRM 10',
        'weaponquirk:mod_weapons:RA:3:LRM 10',
      ]),
    );
  });

  it.each(BLK_DESIGNS)(
    'writes %s as a BLK the parser reads back',
    async (file) => {
      const source = savedDesign(file);
      const result = expectReady(await exportSavedUnitDesign(source));
      expect(result.file.format).toBe(UnitDesignExportFormat.BLK);
      expect(result.file.filename.endsWith('.blk')).toBe(true);
      expect(result.readBackMatches).toBe(true);
      expect(result.caveats).toEqual([]);

      const parsed = new BlkParserService().parse(result.file.content);
      if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
      expect(parsed.data.document.name).toBe(source.chassis);
      expect(parsed.data.document.model).toBe(source.variant);
      expect(result.file.content).not.toContain('saved-design-1');
    },
  );

  // A support vehicle, a combat vehicle's fuel and a Clan platoon.
  it.each([
    ['vehicles/Dune Buggy.json', 'IS Level 5', 'PETROCHEMICALS'],
    [
      'vehicles/Hesiod Utility Vehicle A (Harvester).json',
      undefined,
      'ALCOHOL',
    ],
    ['infantry/clan-foot-point-lrm.json', 'Clan Level 5', undefined],
  ])('keeps the level and fuel type of %s', async (file, level, fuelType) => {
    const result = expectReady(await exportSavedUnitDesign(savedDesign(file)));
    expect(result.caveats).toEqual([]);
    const parsed = new BlkParserService().parse(result.file.content);
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
    const { type, rawTags } = parsed.data.document;
    if (level) expect(type).toBe(level);
    else expect(type).not.toMatch(/Level 5/);
    expect(rawTags.fuelType).toBe(fuelType);
  });

  it('writes the level of an Unofficial design changed to Advanced', async () => {
    const result = expectReady(
      await exportSavedUnitDesign(
        savedDesign('vehicles/Dune Buggy.json', (definition) => {
          definition.rulesLevel = 'ADVANCED';
        }),
      ),
    );
    expect(result.file.content).toContain('IS Level 3');
  });
});

describe('caveats name what does not survive', () => {
  it('reports a legacy weapon quirk the MTF cannot place', async () => {
    const result = expectReady(
      await exportSavedUnitDesign(
        savedDesign(MECHS[0], (definition) => {
          definition.weaponQuirks = { 'Medium Laser': ['accurate_weapon'] };
        }),
      ),
    );
    expect(result.readBackMatches).toBe(false);
    expect(result.caveats.join()).toMatch(
      /Weapon quirks saved without a slot are not written \(Medium Laser\)/,
    );
    expect(result.file.content).not.toMatch(/weapon_?quirk:accurate_weapon/);
  });

  /** A loader whose read-back copy differs, as a lossy importer would. */
  function lossyReadBack(change: (state: UnitState) => UnitState) {
    const real = new UnitLoaderService();
    const loader: IUnitDesignExportLoader = {
      loadCustomUnit: (id, family) => real.loadCustomUnit(id, family),
      mapToUnitState: (definition, canonical) =>
        change(real.mapToUnitState(definition, canonical)),
    };
    return loader;
  }

  it('reports equipment that the read-back places differently', async () => {
    const result = expectReady(
      await exportSavedUnitDesign(
        savedDesign(MECHS[0]),
        lossyReadBack((state) => ({
          ...state,
          equipment: state.equipment.map((mount) => ({
            ...mount,
            slots: undefined,
          })),
        })),
      ),
    );
    expect(result.readBackMatches).toBe(false);
    expect(result.caveats.join()).toMatch(
      /Equipment the file does not place as saved: .*slots/,
    );
  });

  it('reports the same item in the same slots but another location', async () => {
    const result = expectReady(
      await exportSavedUnitDesign(
        savedDesign(MECHS[0]),
        lossyReadBack((state) => ({
          ...state,
          equipment: state.equipment.map((mount) =>
            mount.equipmentId === 'ac-10'
              ? { ...mount, location: 'Left Arm' as typeof mount.location }
              : mount,
          ),
        })),
      ),
    );
    expect(result.caveats).toEqual(
      expect.arrayContaining([
        'Equipment the file does not place as saved: ac-10 in Right Arm slots 4,5,6,7,8,9,10.',
        'Equipment placed differently when the file is read: ac-10 in Left Arm slots 4,5,6,7,8,9,10.',
      ]),
    );
  });

  it('reports lines that change when the imported file is written again', async () => {
    const result = expectReady(
      await exportSavedUnitDesign(
        savedDesign(MECHS[0]),
        lossyReadBack((state) => ({ ...state, clanName: 'Renamed Copy' })),
      ),
    );
    expect(result.readBackMatches).toBe(false);
    expect(result.caveats).toContain(
      'Writing the imported file again gains "clanname:Renamed Copy".',
    );
  });

  it('keeps laser heat sinks', async () => {
    const result = expectReady(
      await exportSavedUnitDesign(
        savedDesign('battlemechs/6-dark-age/experimental/Notos B.json'),
      ),
    );
    expect(result.file.content).toMatch(/^heat sinks:\d+ Laser/im);
    expect(result.caveats).toEqual([]);
    expect(result.readBackMatches).toBe(true);
  });

  it('names where a nested saved setting parts ways with the file', async () => {
    // The file's system names are single words in capitals.
    const result = expectReady(
      await exportSavedUnitDesign(
        savedDesign(MECHS[0], (definition) => {
          definition.fluff = { systemManufacturer: { 'Jump Jet': 'HildCo' } };
        }),
      ),
    );
    expect(result.caveats).toContainEqual(
      expect.stringContaining('fluff differs'),
    );
  });

  // BA mounts sit in <Squad Equipment> with their suit location and AP flag
  // as line tokens (BLKFile.java:1030-1037,1505-1527); reading the file puts
  // them back on Left Arm, Body and the rest (BLKBattleArmorFile.java:197-236).
  it('reads BA mounts back on their suit locations with their AP flags', async () => {
    const result = expectReady(
      await exportSavedUnitDesign(
        savedDesign('battlearmor/Achileus Light Battle Armor (WoB)(Sqd4).json'),
      ),
    );
    expect(result.file.format).toBe(UnitDesignExportFormat.BLK);
    expect(result.file.content).toContain('InfantryAssaultRifle:APM:LA');
    expect(result.checked.join(' ')).toMatch(/trooper and anti-personnel/i);
    expect(result.caveats).toEqual([]);
    expect(result.readBackMatches).toBe(true);
  });

  // The file mounts the claws a new suit has as settings, and names the battle
  // armor type (28, EquipmentType.java:113) where the draft holds a plain 0.
  it.each([
    [TechBase.INNER_SPHERE, '1'],
    [TechBase.CLAN, '2'],
  ])(
    'reads a new %s suit back without a difference',
    async (techBase, tech) => {
      const suit = serializeCustomSmallUnitState(
        createDefaultBattleArmorState({
          name: 'Probe A',
          techBase,
        }),
        {
          id: 'saved-design-1',
          chassis: 'Probe',
          variant: 'A',
          era: Era.CLAN_INVASION,
        },
      );
      jest.mocked(customUnitApiService.getById).mockResolvedValue({
        ...suit,
        currentVersion: SHOWN_VERSION,
      } as unknown as IFullUnit);
      const result = expectReady(
        await exportSavedUnitDesign({
          id: suit.id,
          chassis: String(suit.chassis),
          variant: 'A',
          unitType: suit.unitType,
          currentVersion: SHOWN_VERSION,
        }),
      );
      expect(result.file.content).toContain('BABattleClaw:LA');
      expect(result.file.content).toContain('<armor_type>\n28\n');
      expect(result.file.content).toContain(`<armor_tech>\n${tech}\n`);
      expect(result.caveats).toEqual([]);
      expect(result.readBackMatches).toBe(true);
    },
  );

  // The file says "Rifle (Bolt-Action)" for the editor's "Rifle".
  it('reads a new platoon back without a difference', async () => {
    const platoon = serializeCustomSmallUnitState(
      {
        ...createDefaultInfantryState({
          name: 'Probe A',
          techBase: TechBase.INNER_SPHERE,
        }),
        secondaryWeapon: 'SRM Launcher',
        secondaryWeaponId: 'inf-srm2',
        secondaryWeaponCount: 1,
      },
      {
        id: 'saved-design-1',
        chassis: 'Probe',
        variant: 'A',
        era: Era.CLAN_INVASION,
      },
    );
    jest.mocked(customUnitApiService.getById).mockResolvedValue({
      ...platoon,
      currentVersion: SHOWN_VERSION,
    } as unknown as IFullUnit);
    const result = expectReady(
      await exportSavedUnitDesign({
        id: platoon.id,
        chassis: String(platoon.chassis),
        variant: 'A',
        unitType: platoon.unitType,
        currentVersion: SHOWN_VERSION,
      }),
    );
    expect(result.file.content).toContain('SRM Launcher (Light)');
    expect(result.caveats).toEqual([]);
  });

  it('names the field gun and its rounds when a file cannot hold them all', async () => {
    const platoon = serializeCustomSmallUnitState(
      {
        ...createDefaultInfantryState({
          name: 'Probe A',
          techBase: TechBase.INNER_SPHERE,
        }),
        fieldGuns: [buildFieldGun(findFieldGunById('ac20')!, 5000)],
      },
      {
        id: 'saved-design-1',
        chassis: 'Probe',
        variant: 'A',
        era: Era.CLAN_INVASION,
      },
    );
    jest.mocked(customUnitApiService.getById).mockResolvedValue({
      ...platoon,
      currentVersion: SHOWN_VERSION,
    } as unknown as IFullUnit);
    expect(
      await exportSavedUnitDesign({
        id: platoon.id,
        chassis: String(platoon.chassis),
        variant: 'A',
        unitType: platoon.unitType,
        currentVersion: SHOWN_VERSION,
      }),
    ).toMatchObject({
      status: 'refused',
      message:
        'A BLK file cannot hold 5,000 rounds for the Autocannon/20; set 50 or fewer and save again.',
      details: [],
    });
  });

  it('still names what a BA file does not carry once its mounts read back', async () => {
    const result = expectReady(
      await exportSavedUnitDesign(
        savedDesign('battlearmor/Sea Fox Amphibious Armor (Sqd4).json'),
      ),
    );
    expect(result.readBackMatches).toBe(false);
    expect(result.caveats).toEqual([
      'Saved settings that read back differently: jump MP is 3 in the save, 0 in the file.',
    ]);
  });

  // Omissions the file makes the same way twice: writing the imported copy
  // again gives the same text, so only comparing the saved design with what
  // MekStation reads from the file finds them.
  it('reports a changed armor allocation the writer leaves out of the file', async () => {
    const real = new UnitLoaderService();
    const result = expectReady(
      await exportSavedUnitDesign(savedDesign('vehicles/AC-2 Carrier.json'), {
        loadCustomUnit: async (id, family) => {
          const loaded = await real.loadCustomUnit(id, family);
          const editor = loaded.familyState;
          if (editor?.store !== 'vehicle') return loaded;
          // A turret allocation on a design with no turret: the BLK writer
          // has no block for it, so both writes leave it out the same way.
          return {
            ...loaded,
            familyState: {
              ...editor,
              state: {
                ...editor.state,
                armorAllocation: { ...editor.state.armorAllocation, TURRET: 9 },
              },
            },
          };
        },
        mapToUnitState: (definition, canonical) =>
          real.mapToUnitState(definition, canonical),
      }),
    );
    expect(result.readBackMatches).toBe(false);
    expect(result.caveats).toEqual([
      'Saved settings that read back differently: armor allocation differs at TURRET.',
    ]);
  });

  it('says which checks ran and what they cannot see', async () => {
    const mech = expectReady(
      await exportSavedUnitDesign(savedDesign(MECHS[0])),
    );
    expect(mech.checked.join(' ')).toMatch(/critical slots/);
    // Checks name what is compared; the caveats say whether it matched.
    expect(mech.checked.join(' ')).not.toMatch(
      /reads back (with )?the same|gives the same file/,
    );
    expect(mech.checked.join(' ')).toMatch(/other programs may differ/i);
    const vehicle = expectReady(
      await exportSavedUnitDesign(savedDesign('vehicles/AC-2 Carrier.json')),
    );
    expect(vehicle.checked.join(' ')).toMatch(/BLK has no slot numbers/);
    const infantry = expectReady(
      await exportSavedUnitDesign(
        savedDesign('infantry/aa-jump-infantry-292nd-league-regulars.json'),
      ),
    );
    expect(infantry.checked.join(' ')).toMatch(/Weapons compared as settings/);
  });
});

describe('the file comes from the revision on screen', () => {
  it('stops when the library holds a newer revision than the page shows', async () => {
    const result = await exportSavedUnitDesign(
      savedDesign(MECHS[0], undefined, SHOWN_VERSION + 1),
    );
    expect(result).toEqual({
      status: 'refused',
      reason: UnitDesignExportRefusal.STALE_REVISION,
      format: UnitDesignExportFormat.MTF,
      message:
        'This design was saved again (version 4) after this page showed version 3. Reload the page to download the version now in the library.',
      details: [],
    });
  });

  it('stops when the library cannot say which revision it served', async () => {
    const result = await exportSavedUnitDesign(
      savedDesign(BLK_DESIGNS[0], undefined, null),
    );
    expect(result).toMatchObject({
      status: 'refused',
      reason: UnitDesignExportRefusal.UNKNOWN_IDENTITY,
    });
  });

  it('refuses a design the page cannot identify, without loading it', async () => {
    const loader: IUnitDesignExportLoader = {
      loadCustomUnit: jest.fn(),
      mapToUnitState: jest.fn(),
    };
    const shown = savedDesign(MECHS[0]);
    for (const source of [
      { ...shown, id: ' ' },
      { ...shown, currentVersion: 0 },
      { ...shown, currentVersion: undefined as unknown as number },
    ]) {
      expect(await exportSavedUnitDesign(source, loader)).toMatchObject({
        status: 'refused',
        reason: UnitDesignExportRefusal.UNKNOWN_IDENTITY,
        message:
          'MekStation cannot tell which saved revision this page shows, so no file was written. Reload the page and try again.',
      });
    }
    expect(loader.loadCustomUnit).not.toHaveBeenCalled();
  });

  it('refuses a load that answers for another design', async () => {
    const real = new UnitLoaderService();
    const result = await exportSavedUnitDesign(savedDesign(MECHS[0]), {
      loadCustomUnit: async (_id, family) =>
        real.loadCustomUnit('another-design', family),
      mapToUnitState: (definition, canonical) =>
        real.mapToUnitState(definition, canonical),
    });
    expect(result).toMatchObject({
      status: 'refused',
      reason: UnitDesignExportRefusal.UNKNOWN_IDENTITY,
    });
  });
});

describe('refusals', () => {
  const neverLoads: IUnitDesignExportLoader = {
    loadCustomUnit: jest.fn(),
    mapToUnitState: jest.fn(),
  };

  it('keeps capital ships view-only without loading them', async () => {
    const source = savedDesign('capital/Achilles (2582).json');
    const result = await exportSavedUnitDesign(source, neverLoads);
    expect(result).toMatchObject({
      status: 'refused',
      reason: UnitDesignExportRefusal.READ_ONLY_FAMILY,
    });
    expect(getUnitDesignExportFormat(source)).toBeUndefined();
    expect(neverLoads.loadCustomUnit).not.toHaveBeenCalled();
  });

  it('refuses a unit type with no file format', async () => {
    const result = await exportSavedUnitDesign(
      {
        id: 'x',
        chassis: 'Gun',
        variant: 'Emplacement',
        unitType: 'Building',
        currentVersion: 1,
      },
      neverLoads,
    );
    expect(result).toMatchObject({
      status: 'refused',
      reason: UnitDesignExportRefusal.UNSUPPORTED_UNIT_TYPE,
    });
  });

  it('refuses a design that does not load, with the loader reason', async () => {
    const result = await exportSavedUnitDesign(savedDesign(MECHS[0]), {
      loadCustomUnit: async () => ({ success: false, error: 'gone' }),
      mapToUnitState: jest.fn(),
    });
    expect(result).toEqual({
      status: 'refused',
      reason: UnitDesignExportRefusal.LOAD_FAILED,
      format: UnitDesignExportFormat.MTF,
      message: 'This saved design could not be loaded, so no file was written.',
      details: ['gone'],
    });
  });

  it('refuses what the MTF writer cannot express instead of guessing', async () => {
    const real = new UnitLoaderService();
    const result = await exportSavedUnitDesign(savedDesign(MECHS[0]), {
      loadCustomUnit: async (id, family) => {
        const loaded = await real.loadCustomUnit(id, family);
        return loaded.state
          ? {
              ...loaded,
              state: { ...loaded.state, cockpitType: 'Wobbly' as never },
            }
          : loaded;
      },
      mapToUnitState: (definition, canonical) =>
        real.mapToUnitState(definition, canonical),
    });
    expect(result).toMatchObject({
      status: 'refused',
      reason: UnitDesignExportRefusal.EXPORT_FAILED,
    });
  });

  it('refuses a file that reads back under another name', async () => {
    const source = { ...savedDesign(MECHS[0]), variant: 'ARC-2X' };
    const result = await exportSavedUnitDesign(source);
    expect(result).toMatchObject({
      status: 'refused',
      reason: UnitDesignExportRefusal.IDENTITY_MISMATCH,
      details: ['model "ARC-2D" instead of "ARC-2X"'],
    });
  });
});

describe('file names', () => {
  it('uses only chassis and model, made safe for a file system', () => {
    expect(
      getUnitDesignExportFilename(
        'Atlas',
        'AS7-D/../x',
        UnitDesignExportFormat.MTF,
      ),
    ).toBe('Atlas AS7-D-..-x.mtf');
    expect(
      getUnitDesignExportFilename('', '', UnitDesignExportFormat.BLK),
    ).toBe('unit.blk');
    expect(
      getUnitDesignExportFilename(
        "'Battle Tripod'",
        'R-H3L-2X',
        UnitDesignExportFormat.MTF,
      ),
    ).toBe('Battle Tripod R-H3L-2X.mtf');
  });
});
