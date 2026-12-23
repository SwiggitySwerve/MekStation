/**
 * Focused tests for capitalShipConstructionSource + mapCapitalDefinitionToView.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `BLKDropshipFile.java:67-245`
 *   - `BLKJumpshipFile.java:71-265`
 *   - `BLKWarshipFile.java:72-299`
 *   - `BLKSpaceStationFile.java:71-257`
 *   - `Jumpship.java:89-118`, `Warship.java:65-74`, `SpaceStation.java:70-71`
 *   - `ArmorType.java:96-101,567-664,1186-1371`, `EquipmentType.java:85-126`
 *   - `TestSmallCraft.java:514-560,837-855`, `TestAdvancedAerospace.java:617-661,982-1006`
 */
import * as fs from 'fs';
import * as path from 'path';

import type { IUnitContract } from '@/types/contracts';

import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { ARMOR_IDENTITY_ROWS } from '@/types/formats/ArmorIdentity';
import blkArmorCodes from '@/types/formats/blk-armor-codes.json';
import {
  assessAerospaceSource,
  validateAerospaceSource,
} from '@/utils/construction/aerospace/sourceValidation';
import {
  hasNativeBlkHeader,
  measureBlkSourceMass,
} from '@/utils/construction/blkSourceMass';

import {
  ARMOR_CODES,
  buildCapitalConstructionSource,
  projectCapitalConstructionDocument,
} from '../capitalShipConstructionSource';
import { mapCapitalDefinitionToView } from '../capitalShipView';

const readCapital = (filename: string): IUnitContract =>
  JSON.parse(
    fs.readFileSync(path.join('public/data/units/capital', filename), 'utf8'),
  ) as IUnitContract;

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
});

describe('capital ARMOR_CODES owner alignment', () => {
  it('derives every BLK:aerospace armor tag plus STANDARD from blk-armor-codes.json', () => {
    const aerospaceTags = ARMOR_IDENTITY_ROWS.filter(
      (row) => row.family === 'BLK:aerospace',
    ).map((row) => row.tag);

    for (const tag of ['STANDARD', ...aerospaceTags]) {
      expect(ARMOR_CODES[tag]).toBeDefined();
      expect(
        (blkArmorCodes as Record<string, string>)[String(ARMOR_CODES[tag])],
      ).toBe(tag);
    }
    expect(ARMOR_CODES).toMatchObject({
      STANDARD: 0,
      FERRO_CARBIDE: 11,
      LAMELLOR_FERRO_CARBIDE: 12,
      IMPROVED_FERRO_ALUMINUM: 13,
      FERRO_ALUMINUM: 19,
      HEAVY_FERRO_ALUMINUM: 20,
      LIGHT_FERRO_ALUMINUM: 21,
      FERRO_ALUMINUM_PROTO: 27,
      PRIMITIVE_AERO: 40,
      AEROSPACE: 41,
    });
  });
});

describe('capital native BLK routing and real-catalog parity', () => {
  it.each([
    ['Achilles (3088).json', 4500, 72, undefined],
    ['Aegis Heavy Cruiser (2372).json', 750000, 672.5, 0],
    ['Agamemnon Heavy Cruiser.json', 814995, 500, 8150],
    ['Avalon Cruiser.json', 770000, 1771, 7700],
    ['Avatar Heavy Cruiser (2531).json', 830000, 1260, 8300],
    ['Monsoon Battleship (LF) (2574).json', 1310000, 2357.5, 13100],
    ['Tramp JumpShip (2755) (LF).json', 249998.5, 30, 2500],
    ['Comitatus JumpShip (2995).json', 249999.5, 120, 0],
    ['Crucible Station.json', 6000, 75, 0],
    ['Aquilla Transport JumpShip.json', 99998, 17.5, 0],
    ['Gaajian System Patrol Boat (2485).json', 1496.5, 43, undefined],
  ] as const)(
    '%s routes through measureBlkSourceMass with exact pinned Java mass (%s t)',
    (file, expectedExact, expectedArmor, expectedLf) => {
      const def = readCapital(file);
      const source = buildCapitalConstructionSource(def, def.tonnage!);
      expect(source).toBeDefined();
      expect(source!.mappedUnitType).toBe(def.unitType);
      expect(hasNativeBlkHeader(source!)).toBe(true);

      const mass = measureBlkSourceMass(source as never);
      expect(mass).toBeDefined();
      expect(mass!.weightExact).toBe(expectedExact);
      expect(mass!.terms.getWeightArmor).toBe(expectedArmor);
      if (expectedLf !== undefined) {
        expect(mass!.terms.getWeightLFBattery).toBe(expectedLf);
      }

      const assessed = assessAerospaceSource(source!);
      expect(assessed.measuredWeight).toBe(expectedExact);
      expect(assessed.errors).toEqual([]);
    },
  );

  it('catches real overweight violations on previously silent armor, LF-battery, JumpShip and Space Station ships', () => {
    // 1. HEAVY_FERRO_ALUMINUM DropShip (Achilles 3088: 4500/4500 t) made overweight by +100 t cargo
    const achilles = readCapital('Achilles (3088).json') as unknown as Record<
      string,
      unknown
    >;
    const overweightHeavyDrop = {
      ...achilles,
      transporters: [
        ...(achilles.transporters as string[]),
        'cargobay:100:1:1',
      ],
    } as unknown as IUnitContract;
    expect(
      mapCapitalDefinitionToView(overweightHeavyDrop, 'tab-heavy')
        .constructionErrors,
    ).toContain('Weight: 4600.0 is greater than 4500.0');

    // 2. FERRO_CARBIDE WarShip (Aegis 2372: 750000/750000 t) made overweight by +500 t cargo
    const aegis = readCapital(
      'Aegis Heavy Cruiser (2372).json',
    ) as unknown as Record<string, unknown>;
    const overweightFerroCarbide = {
      ...aegis,
      transporters: [...(aegis.transporters as string[]), 'cargobay:500:1:1'],
    } as unknown as IUnitContract;
    expect(
      mapCapitalDefinitionToView(overweightFerroCarbide, 'tab-fc')
        .constructionErrors,
    ).toContain('Weight: 750500.0 is greater than 750000.0');

    // 3. LF-battery WarShip (Avatar 2531: 830000/830000 t incl. 8300 t LF battery):
    //    adding +10 t cargo overflows ONLY when LF battery mass is actually counted.
    const avatar = readCapital(
      'Avatar Heavy Cruiser (2531).json',
    ) as unknown as Record<string, unknown>;
    const overweightLfWarship = {
      ...avatar,
      transporters: [...(avatar.transporters as string[]), 'cargobay:10:1:1'],
    } as unknown as IUnitContract;
    expect(
      mapCapitalDefinitionToView(overweightLfWarship, 'tab-lf')
        .constructionErrors,
    ).toContain('Weight: 830010.0 is greater than 830000.0');

    // 4. JumpShip (Tramp 2755 LF: 249998.5/250000 t incl. 2500 t LF battery):
    //    adding +10 t cargo overflows ONLY when JumpShip + LF battery are validated.
    const tramp = readCapital(
      'Tramp JumpShip (2755) (LF).json',
    ) as unknown as Record<string, unknown>;
    const overweightJumpShip = {
      ...tramp,
      transporters: [...(tramp.transporters as string[]), 'cargobay:10:1:1'],
    } as unknown as IUnitContract;
    expect(
      mapCapitalDefinitionToView(overweightJumpShip, 'tab-js')
        .constructionErrors,
    ).toContain('Weight: 250008.5 is greater than 250000.0');

    // 5. Space Station (Crucible Station: 6000/6000 t): adding +50 t cargo overflows.
    const crucible = readCapital('Crucible Station.json') as unknown as Record<
      string,
      unknown
    >;
    const overweightStation = {
      ...crucible,
      transporters: [...(crucible.transporters as string[]), 'cargobay:50:1:1'],
    } as unknown as IUnitContract;
    expect(
      mapCapitalDefinitionToView(overweightStation, 'tab-ss')
        .constructionErrors,
    ).toContain('Weight: 6050.0 is greater than 6000.0');
  });

  it('reproduces real invalid catalog ships (overweight DropShip & WarShip)', () => {
    const nekohonoo = mapCapitalDefinitionToView(
      readCapital("Nekohono'o (HQ).json"),
      'tab-neko',
    );
    expect(nekohonoo.constructionErrors).toContain(
      'Weight: 18211.0 is greater than 16000.0',
    );

    const newSyrtis = mapCapitalDefinitionToView(
      readCapital('New Syrtis Carrier (2557).json'),
      'tab-syrtis',
    );
    expect(newSyrtis.constructionErrors).toContain(
      'Weight: 920004.0 is greater than 920000.0',
    );
  });

  it('honors sourceTechType and componentTechBases.armor on Mixed Clan-chassis DropShip', () => {
    const confederate = readCapital(
      'Confederate C (3048).json',
    ) as unknown as Record<string, unknown>;
    const withSourceTech = {
      ...confederate,
      sourceTechType: 'Mixed (Clan Chassis) Advanced',
      componentTechBases: { armor: 'INNER_SPHERE' },
    } as unknown as IUnitContract;

    const source = buildCapitalConstructionSource(
      withSourceTech,
      withSourceTech.tonnage!,
    );
    expect(source).toBeDefined();
    expect(source!.type).toBe('Mixed (Clan Chassis) Advanced');
    expect(source!.rawTags.armor_tech_level).toBe('1');

    const mass = measureBlkSourceMass(source as never);
    expect(mass?.weightExact).toBe(1900);
    expect(mass?.terms.getWeightEngine).toBe(464);
    expect(mass?.terms.getWeightArmor).toBe(36);
    expect(
      mapCapitalDefinitionToView(withSourceTech, 'tab-confed')
        .constructionErrors,
    ).toEqual([]);
  });
});

describe('subtype loader fidelity, tag hygiene, and fail-closed guards', () => {
  it('emits lithium-fusion only when hasLFBattery is true on WarShip/JumpShip, never as "0" and never on SpaceStation/DropShip', () => {
    const aegis = readCapital('Aegis Heavy Cruiser (2372).json'); // WarShip hasLFBattery: false
    const aegisSource = buildCapitalConstructionSource(aegis, aegis.tonnage!);
    expect('lithium-fusion' in aegisSource!.rawTags).toBe(false);
    expect('lfbattery' in aegisSource!.rawTags).toBe(false);

    const avatar = readCapital('Avatar Heavy Cruiser (2531).json'); // WarShip hasLFBattery: true
    const avatarSource = buildCapitalConstructionSource(
      avatar,
      avatar.tonnage!,
    );
    expect(avatarSource!.rawTags['lithium-fusion']).toBe('');
    expect('lfbattery' in avatarSource!.rawTags).toBe(false);

    // SpaceStation loader ignores lithium-fusion (BLKSpaceStationFile.java)
    const crucible = readCapital('Crucible Station.json') as unknown as Record<
      string,
      unknown
    >;
    const stationWithLf = {
      ...crucible,
      hasLFBattery: true,
    } as unknown as IUnitContract;
    const stationSource = buildCapitalConstructionSource(
      stationWithLf,
      stationWithLf.tonnage!,
    );
    expect('lithium-fusion' in stationSource!.rawTags).toBe(false);
    expect(validateAerospaceSource(stationSource!)).toEqual([]);

    // DropShip loader ignores kf_core, sail, lithium-fusion, grav_decks, jump_range
    const achilles = readCapital('Achilles (3088).json');
    const dropSource = buildCapitalConstructionSource(
      achilles,
      achilles.tonnage!,
    );
    expect('kf_core' in dropSource!.rawTags).toBe(false);
    expect('sail' in dropSource!.rawTags).toBe(false);
    expect('lithium-fusion' in dropSource!.rawTags).toBe(false);
    expect('grav_decks' in dropSource!.rawTags).toBe(false);
    expect('jump_range' in dropSource!.rawTags).toBe(false);
  });

  it('preserves subtype defaults and ignored inputs without fabricating wrong values', () => {
    // WarShip omitting driveCoreType defaults to Compact (1), NOT Standard (0)
    const aegis = readCapital(
      'Aegis Heavy Cruiser (2372).json',
    ) as unknown as Record<string, unknown>;
    const { driveCoreType: _core, ...aegisNoCore } = aegis;
    const aegisSource = buildCapitalConstructionSource(
      aegisNoCore as unknown as IUnitContract,
      aegis.tonnage as number,
    );
    expect('kf_core' in aegisSource!.rawTags).toBe(false);
    expect(measureBlkSourceMass(aegisSource as never)?.weightExact).toBe(
      750000,
    );

    // WarShip ignores originalBuildYear (BLKWarshipFile.java does not read it)
    const warWithOrig = {
      ...aegis,
      originalBuildYear: 2140,
    } as unknown as IUnitContract;
    const warOrigSource = buildCapitalConstructionSource(
      warWithOrig,
      warWithOrig.tonnage!,
    );
    expect(warOrigSource!.year).toBe(2372);
    expect(warOrigSource!.originalBuildYear).toBeUndefined();

    // SpaceStation omitting hasSail defaults to no sail (SpaceStation.java:71)
    const crucible = readCapital('Crucible Station.json') as unknown as Record<
      string,
      unknown
    >;
    const { hasSail: _sail, ...crucibleNoSail } = crucible;
    const stationSource = buildCapitalConstructionSource(
      crucibleNoSail as unknown as IUnitContract,
      crucible.tonnage as number,
    );
    expect('sail' in stationSource!.rawTags).toBe(false);
    expect(
      measureBlkSourceMass(stationSource as never)?.terms.getWeightSail,
    ).toBe(0);

    // DropShip preserves both year and originalBuildYear separately (BLKDropshipFile.java:67-69)
    const gaajian = readCapital(
      'Gaajian System Patrol Boat (2485).json',
    ) as unknown as Record<string, unknown>;
    const gaajianRefit = {
      ...gaajian,
      year: 3060,
      originalBuildYear: 2485,
    } as unknown as IUnitContract;
    const gaajianSource = buildCapitalConstructionSource(
      gaajianRefit,
      gaajianRefit.tonnage!,
    );
    expect(gaajianSource!.year).toBe(3060);
    expect(gaajianSource!.originalBuildYear).toBe(2485);
    expect(
      measureBlkSourceMass(gaajianSource as never)?.terms.getWeightEngine,
    ).toBe(429);

    // DropShip omitting designType defaults to MILITARY (1) per BLKDropshipFile.java:180-184
    const achilles = readCapital('Achilles (3088).json') as unknown as Record<
      string,
      unknown
    >;
    const { designType: _dt, ...achillesNoDesignType } = achilles;
    const dropNoDtSource = buildCapitalConstructionSource(
      achillesNoDesignType as unknown as IUnitContract,
      achilles.tonnage as number,
    );
    expect(dropNoDtSource!.designType).toBeUndefined();
    expect(measureBlkSourceMass(dropNoDtSource as never)?.weightExact).toBe(
      4500,
    );
  });

  it('orders armor arcs in canonical BLK order regardless of object property order and accepts unarmored ships', () => {
    const achilles = readCapital('Achilles (3088).json') as unknown as Record<
      string,
      unknown
    >;
    const shuffledDrop = {
      ...achilles,
      armor: {
        type: 'HEAVY_FERRO_ALUMINUM',
        byArc: { AFT: 174, LEFT_SIDE: 260, NOSE: 290, RIGHT_SIDE: 260 },
      },
    } as unknown as IUnitContract;
    const shuffledSource = buildCapitalConstructionSource(
      shuffledDrop,
      shuffledDrop.tonnage!,
    );
    expect(shuffledSource!.armor).toEqual([290, 260, 260, 174]);

    // Unarmored ship (0 points on all arcs) is valid and NOT an error
    const unarmoredDrop = {
      ...achilles,
      armor: {
        type: 'AEROSPACE',
        byArc: { NOSE: 0, RIGHT_SIDE: 0, LEFT_SIDE: 0, AFT: 0 },
      },
    } as unknown as IUnitContract;
    const unarmoredSource = buildCapitalConstructionSource(
      unarmoredDrop,
      unarmoredDrop.tonnage!,
    );
    const unarmoredMass = measureBlkSourceMass(unarmoredSource as never);
    expect(unarmoredMass?.terms.getWeightArmor).toBe(0);
    expect(
      mapCapitalDefinitionToView(unarmoredDrop, 'tab-unarmored')
        .constructionErrors,
    ).toEqual([]);
  });

  it.each([
    ['blank chassis', { chassis: ' ' }, /chassis/i],
    ['missing chassis', { chassis: undefined }, /chassis/i],
    [
      'unknown arc replacing a required one',
      { armor: { byArc: { NOSE: 1, AFT: 2, LEFT_SIDE: 3, OTHER: 4 } } },
      /armor/i,
    ],
    ['invalid transporter line', { transporters: [null] }, /transporter/i],
    [
      'invalid equipment location',
      { equipment: [{ id: 'item', location: 'constructor' }] },
      /location/i,
    ],
  ] as const)(
    'refuses %s before constructing a native source',
    (_, patch, reason) => {
      const ship = { ...readCapital('Achilles (3088).json'), ...patch };
      expect(
        projectCapitalConstructionDocument(ship as IUnitContract, 4500),
      ).toEqual({
        kind: 'incomplete',
        reason: expect.stringMatching(reason),
      });
    },
  );

  it('fails closed on genuinely incomplete or unknown facts instead of fabricating defaults or silently skipping', () => {
    const achilles = readCapital('Achilles (3088).json') as unknown as Record<
      string,
      unknown
    >;

    // 1. Unknown armor tag fails closed (never defaults to 41 or silently skips)
    const unknownArmor = {
      ...achilles,
      armor: { ...(achilles.armor as object), type: 'UNOBTAINIUM' },
    } as unknown as IUnitContract;
    expect(
      mapCapitalDefinitionToView(unknownArmor, 'tab-bad-armor')
        .constructionErrors,
    ).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Construction weight unavailable:.*armor_type/i),
      ]),
    );

    // 2. Missing year fails closed instead of fabricating 2500
    const { year: _y, ...missingYear } = achilles;
    expect(
      mapCapitalDefinitionToView(
        missingYear as unknown as IUnitContract,
        'tab-no-year',
      ).constructionErrors,
    ).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Construction weight unavailable:.*year/i),
      ]),
    );

    // 3. Missing structuralIntegrity fails closed instead of assuming SI = 0
    const { structuralIntegrity: _si, ...missingSi } = achilles;
    expect(
      mapCapitalDefinitionToView(
        missingSi as unknown as IUnitContract,
        'tab-no-si',
      ).constructionErrors,
    ).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /Construction weight unavailable:.*structural_integrity/i,
        ),
      ]),
    );

    // 4. Missing armor arc fails closed
    const missingArc = {
      ...achilles,
      armor: {
        type: 'HEAVY_FERRO_ALUMINUM',
        byArc: { NOSE: 290, RIGHT_SIDE: 260, LEFT_SIDE: 260 },
      },
    } as unknown as IUnitContract;
    expect(
      mapCapitalDefinitionToView(missingArc, 'tab-missing-arc')
        .constructionErrors,
    ).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Construction weight unavailable:.*armor/i),
      ]),
    );

    // 5. Bare MIXED techBase without sourceTechType or componentTechBases.chassis fails closed
    const bareMixed = {
      ...achilles,
      techBase: 'MIXED',
    } as unknown as IUnitContract;
    expect(
      mapCapitalDefinitionToView(bareMixed, 'tab-bare-mixed')
        .constructionErrors,
    ).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Construction weight unavailable:.*mixed/i),
      ]),
    );
  });
});
