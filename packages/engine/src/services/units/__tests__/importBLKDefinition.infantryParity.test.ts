/**
 * Focused parity tests for Infantry BLK import projection vs pinned MegaMek JVM
 * (`Tau Zombie Manei Domini Attack Squad.blk`, issue 3 of bv-routes-neon.md).
 *
 * Pinned authority (`config/reference-policy/derivation.json` goalPins):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `BLKInfantryFile.java:183-191,230,242-246` (armor kit load order: legacy `<armorKit>` before `<Troopers Equipment>`)
 *   - `BLKInfantryFile.java:277-339` (`prostheticEnhancement1/2`, legacy `prostheticEnhancement`, `extraneousPair1/2`, counts)
 *   - `ProstheticEnhancementType.java:44-63,211-232` (enum names, damage/trooper, Anti-Mek bonus)
 *   - `ConvInfantry.java:1297-1328,2247-2249,2284-2286,2318-2351,2396-2408`
 *   - `InfantryBVCalculator.java:58-74,139-163,201-215`
 *   - `MiscType.java:3644-3662` (`Word of Blake Infantry Kit`, `damageDivisor = 2.0`)
 * - mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985`:
 *   - `data/mekfiles/infantry/3085/Word of Blake/Tau Zombie Manei Domini Attack Squad.blk`
 *   - SHA-256 `cbc0ad86986d8cf3da9f1c7066630beaf0ce7e5c136d1324e69893aa6eb13778`
 *   - Pinned JVM reference (`reference-full.jsonl`): total `123` (`defensiveValue: 27.0`, `offensiveValue: 95.86512`, `damageDivisor: 3.0`)
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';

import { getBlkExportService } from '@/services/conversion/BlkExportServiceCore';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';
import {
  computeInfantryStateBV,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { calculateInfantryBVFromUnit } from '@/utils/construction/infantry/infantryBVAdapter';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { createInfantryHandler } from '../handlers/InfantryUnitHandler';
import { importBLKDefinition } from '../importBLKDefinition';

// Exact bytes from git -C mm-data show 50f7efef0c9f775b0258f8283525ed4f906e1985:"data/mekfiles/infantry/3085/Word of Blake/Tau Zombie Manei Domini Attack Squad.blk"
const TAU_ZOMBIE_SHA256 =
  'cbc0ad86986d8cf3da9f1c7066630beaf0ce7e5c136d1324e69893aa6eb13778';
const TAU_ZOMBIE_BLK =
  "# MegaMek Data (C) 2025-2026 by The MegaMek Team is licensed under CC BY-NC-SA 4.0.\n# To view a copy of this license, visit https://creativecommons.org/licenses/by-nc-sa/4.0/\n#\n# NOTICE: The MegaMek organization is a non-profit group of volunteers\n# creating free software for the BattleTech community.\n#\n# MechWarrior, BattleMech, `Mech and AeroTech are registered trademarks\n# of The Topps Company, Inc. All Rights Reserved.\n#\n# Catalyst Game Labs and the Catalyst Game Labs logo are trademarks of\n# InMediaRes Productions, LLC.\n#\n# MechWarrior Copyright Microsoft Corporation. MegaMek Data was created under\n# Microsoft's \"Game Content Usage Rules\"\n# <https://www.xbox.com/en-US/developers/rules> and it is not endorsed by or\n# affiliated with Microsoft.\n\n#Saved from version 0.51.01 on 2026-07-12\n<UUID>\n019f583e-b686-74c4-bded-aab637e36624\n</UUID>\n\n<UnitType>\nInfantry\n</UnitType>\n\n<Name>\nManei Domini Attack Squad\n</Name>\n\n<Model>\n'Tau Zombie'\n</Model>\n\n<mul id:>\n3167\n</mul id:>\n\n<year>\n3065\n</year>\n\n<type>\nIS Level 4\n</type>\n\n<role>\nAmbusher\n</role>\n\n<motion_type>\nLeg\n</motion_type>\n\n<Troopers Equipment>\nAntiMekGear\nWord of Blake Infantry Kit\n</Troopers Equipment>\n\n<Field Guns Equipment>\n</Field Guns Equipment>\n\n<overview>\n<p>The Manei Domini's Tau Zombie attack squads were among the most terrifying infantry formations fielded during the Jihad. Deployed in six-trooper squads rather than full platoons, each Zombie carried an extensive array of cybernetic enhancements: myomer-augmented muscles, prosthetic arms mounting built-in TK Enforcer weapons and magnetic grapples, multi-modal cybernetic eyes with infrared and laser targeting, full-body dermal armor reinforced by triple-strength myomer implants, and pain shunts that blocked all but the most catastrophic injuries. Armed with Mauser 1200 LSS laser rifles and heavy support lasers, Zombies fought with a mechanical relentlessness that unnerved even veteran soldiers. They never surrendered and never fled, continuing to fight through wounds that would incapacitate ordinary infantry. Surgically implanted suicide charges ensured that even a fallen Zombie remained dangerous, detonating when killed to inflict casualties on anyone nearby.</p>\n</overview>\n\n<source>\nTR:3085\n</source>\n\n<published>\nRS:3085u-CE\n</published>\n\n<squad_size>\n6\n</squad_size>\n\n<squadn>\n1\n</squadn>\n\n<secondn>\n4\n</secondn>\n\n<Primary>\nLaser Rifle (Mauser 1200 LSS)\n</Primary>\n\n<Secondary>\nSupport Laser (Heavy)\n</Secondary>\n\n<augmentation>\nartificial_pain_shunt\ncyber_imp_visual\ncyber_imp_laser\ndermal_armor\ntsm_implant\npl_ienhanced\nsuicide_implants\n</augmentation>\n\n<prostheticEnhancement1>\nBallistic\n</prostheticEnhancement1>\n\n<prostheticEnhancement1Count>\n2\n</prostheticEnhancement1Count>\n\n<prostheticEnhancement2>\nGrappler\n</prostheticEnhancement2>\n\n<prostheticEnhancement2Count>\n2\n</prostheticEnhancement2Count>\n\n";

const blkParser = new BlkParserService();
const blkExporter = getBlkExportService();

describe('Infantry BLK import projection parity (Tau Zombie & prosthetic/kit rules)', () => {
  it('matches pinned JVM BV (123), prosthetics, and armorKit across handler, importBLKDefinition, catalog adapter, editor, and export round-trip', async () => {
    expect(createHash('sha256').update(TAU_ZOMBIE_BLK).digest('hex')).toBe(
      TAU_ZOMBIE_SHA256,
    );

    // 1. Native handler baseline (pinned Java reference-full.jsonl: total 123, def 27.0, off 95.86512)
    const parsedDoc = blkParser.parse(TAU_ZOMBIE_BLK);
    if (!parsedDoc.success) throw new Error(parsedDoc.error.errors.join('; '));
    const handler = createInfantryHandler();
    const handlerParsed = handler.parse(parsedDoc.data.document);
    if (!handlerParsed.success)
      throw new Error(handlerParsed.error.errors.join('; '));
    const handlerUnit = handlerParsed.data.unit;
    const handlerBrk = calculateInfantryBVFromUnit(handlerUnit);
    expect(handler.calculateBV(handlerUnit)).toBe(123);
    expect(handlerBrk.structureBV).toBeCloseTo(27, 6);
    expect(handlerBrk.platoonBV).toBeCloseTo(95.86512, 5);
    expect(handlerUnit.damageDivisor).toBe(3);

    // 2. Canonical JSON baseline
    const canonical = UnitContract.parse(
      JSON.parse(
        fs.readFileSync(
          'public/data/units/infantry/manei-domini-attack-squad-tau-zombie.json',
          'utf8',
        ),
      ),
    );
    expect(calculateUnitBV(canonical)).toBe(123);

    // 3. Production BLK import -> UnitContract projection
    const imported = await importBLKDefinition(TAU_ZOMBIE_BLK);
    if (!imported.success) {
      throw new Error(
        `importBLKDefinition failed: ${imported.error.message} (${imported.error.validationErrors?.join('; ') ?? ''})`,
      );
    }
    const definition = UnitContract.parse(imported.data.definition);
    // Both BV entry points on the imported UnitContract must match pinned Java 123
    expect(calculateUnitBV(definition)).toBe(123);
    const catalogBrk = calculateInfantryBVFromUnit(definition as never);
    expect(catalogBrk.final).toBe(123);
    expect(catalogBrk.structureBV).toBeCloseTo(27, 6);
    expect(catalogBrk.platoonBV).toBeCloseTo(95.86512, 5);

    expect(definition).toMatchObject({
      armorKit: 'Word of Blake Infantry Kit',
      damageDivisor: 3,
      prostheticEnhancements: {
        prostheticEnhancement1: 'BALLISTIC',
        prostheticEnhancement2: 'GRAPPLER',
      },
      prostheticEnhancementCounts: {
        prostheticEnhancement1: 2,
        prostheticEnhancement2: 2,
      },
    });

    // 4. Editor load -> state BV -> serialize -> BLK export -> re-import preserves 123
    const mapped = mapInfantryDefinition(definition);
    expect(mapped.armorKit).toBe(InfantryArmorKit.STANDARD);
    const state: InfantryState = {
      ...createDefaultInfantryState(mapped),
      ...mapped,
    };
    expect(computeInfantryStateBV(state).final).toBe(123);

    const saved = serializeCustomSmallUnitState(state, {
      id: 'custom-tau-zombie',
      chassis: state.chassis,
      variant: state.model,
      era: Era.JIHAD,
    });
    expect(calculateUnitBV(saved)).toBe(123);

    const exported = blkExporter.export(state);
    if (!exported.success || !exported.content)
      throw new Error(exported.errors.join('; '));
    const reimported = await importBLKDefinition(exported.content);
    if (!reimported.success) throw new Error(reimported.error.message);
    expect(calculateUnitBV(reimported.data.definition)).toBe(123);
  });

  it('projects legacy single-slot <prostheticEnhancement>, default count 1, and <extraneousPair1/2> (count 2) per BLKInfantryFile.java:277-339', async () => {
    const legacyAndExtraneous = TAU_ZOMBIE_BLK.replace(
      /<prostheticEnhancement1>[\s\S]*?<\/prostheticEnhancement2Count>/,
      [
        '<prostheticEnhancement>',
        'Vibroblade',
        '</prostheticEnhancement>',
        '<extraneousPair1>',
        'Climbing Claws',
        '</extraneousPair1>',
      ].join('\n'),
    );

    const parsedDoc = blkParser.parse(legacyAndExtraneous);
    if (!parsedDoc.success) throw new Error(parsedDoc.error.errors.join('; '));
    const handler = createInfantryHandler();
    const handlerUnit = handler.parse(parsedDoc.data.document).data!.unit;
    const handlerBV = handler.calculateBV(handlerUnit);

    const imported = await importBLKDefinition(legacyAndExtraneous);
    if (!imported.success) throw new Error(imported.error.message);
    const definition = UnitContract.parse(imported.data.definition);

    expect(definition).toMatchObject({
      prostheticEnhancements: {
        prostheticEnhancement1: 'VIBROBLADE',
        extraneousPair1: 'CLIMBING_CLAWS',
      },
      prostheticEnhancementCounts: {
        prostheticEnhancement1: 1,
        extraneousPair1: 2,
      },
    });
    expect(calculateUnitBV(definition)).toBe(handlerBV);
    expect(calculateInfantryBVFromUnit(definition as never).final).toBe(
      handlerBV,
    );
  });

  it('gives legacy <armorKit> precedence over <Troopers Equipment> per BLKInfantryFile.java:183-191,242-246', async () => {
    const withLegacyKit = `${TAU_ZOMBIE_BLK}\n<armorKit>\nFlak, Standard\n</armorKit>\n`;
    const imported = await importBLKDefinition(withLegacyKit);
    if (!imported.success) throw new Error(imported.error.message);
    const definition = UnitContract.parse(imported.data.definition);
    expect(definition.armorKit).toBe('Flak, Standard');
    // Flak, Standard has damageDivisor 1.0 + dermal_armor 1.0 = 2.0 (vs WoB 2.0 + 1.0 = 3.0)
    expect(definition.damageDivisor).toBe(2);
    const parsedDoc = blkParser.parse(withLegacyKit);
    if (!parsedDoc.success) throw new Error(parsedDoc.error.errors.join('; '));
    const handlerBV = createInfantryHandler().calculateBV(
      createInfantryHandler().parse(parsedDoc.data.document).data!.unit,
    );
    expect(calculateUnitBV(definition)).toBe(handlerBV);
    expect(calculateInfantryBVFromUnit(definition as never).final).toBe(
      handlerBV,
    );
  });

  it('omits zero-count prosthetic slots so UnitContract stays valid (ConvInfantry.java:2248,2301-2302)', async () => {
    const zeroCount = TAU_ZOMBIE_BLK.replace(
      /<prostheticEnhancement1Count>\s*2\s*<\/prostheticEnhancement1Count>/,
      '<prostheticEnhancement1Count>\n0\n</prostheticEnhancement1Count>',
    );
    const imported = await importBLKDefinition(zeroCount);
    if (!imported.success) throw new Error(imported.error.message);
    const definition = UnitContract.parse(imported.data.definition);
    expect(definition.prostheticEnhancements).toEqual({
      prostheticEnhancement2: 'GRAPPLER',
    });
    expect(definition.prostheticEnhancementCounts).toEqual({
      prostheticEnhancement2: 2,
    });
  });

  it('rejects unknown prosthetic enhancement names in both regular and extraneous slots (BLKInfantryFile.java:280-282,326-328)', async () => {
    const unknownEnhancement = TAU_ZOMBIE_BLK.replace(
      '<prostheticEnhancement1>\nBallistic\n</prostheticEnhancement1>',
      '<prostheticEnhancement1>\nPlasmaClaw9000\n</prostheticEnhancement1>',
    );
    const imported = await importBLKDefinition(unknownEnhancement);
    expect(imported.success).toBe(false);
    if (!imported.success) {
      expect(imported.error.validationErrors?.join(' ')).toMatch(
        /prosthetic enhancement/i,
      );
    }

    const unknownExtraneous = `${TAU_ZOMBIE_BLK}\n<extraneousPair1>\nPlasmaClaw9000\n</extraneousPair1>\n`;
    const importedExtraneous = await importBLKDefinition(unknownExtraneous);
    expect(importedExtraneous.success).toBe(false);
    if (!importedExtraneous.success) {
      expect(importedExtraneous.error.validationErrors?.join(' ')).toMatch(
        /prosthetic enhancement/i,
      );
    }
  });
});
