/**
 * Cold BLK import, motion identity, custom beast mount, and editor-weapon
 * guard tests for conventional Infantry. The detached-store edit cases are in
 * src/stores/__tests__/useInfantryStore.importBLKDefinition.infantryColdRoundTrip.test.ts.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKFile.java:654-742,1167-1247`
 * - `BLKInfantryFile.java:64-66,93-111,183-260,357-388`
 * - `ConvInfantry.java:106-125,283-285,1297-1328,1980-2016,2093-2105,2890-2893`
 * - `EntityMovementMode.java:256-305`
 * - `InfantryMount.java:213-308`
 */

import { createInfantryHandler } from '@/services/units/handlers/InfantryUnitHandler';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { projectInfantryEditorDefinition } from '@/services/units/unitLoaderService/infantryDefinitionProjection';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import {
  computeInfantryStateBV,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  computeInfantryCarryingWeightFromContract,
  computeInfantryCarryingWeightFromState,
} from '@/utils/construction/infantry/carryingWeight';
import { resolveEffectiveInfantryFacts } from '@/utils/construction/infantry/infantryEffectiveFacts';
import {
  AMBIGUOUS_INFANTRY_MECHANIZED_REASON,
  resolveEffectiveInfantryMotion,
} from '@/utils/construction/infantry/infantryMotionFacts';
import { mapSourceArmorKit } from '@/utils/construction/infantry/libraryMappingHelpers';
import { computeInfantrySourceConstruction } from '@/utils/construction/infantry/sourceWeight';

import {
  blkExporter,
  loadCatalogDoc,
  openFromContract,
  detach,
  exportBlkOrThrow,
  parseBlkOrThrow,
  importBlkOrThrow,
} from './infantryBlkRoundTrip.test-helpers';

describe('Infantry cold BLK import, detached edits, motion identity, and custom mounts', () => {
  // MiscType.java:2756-2856,3258-3296 at 48fcb2f64. These properties
  // belong in construction data, while replay's BV vocabulary stays narrow.
  it.each([
    ['clan-foot-point-laser-marine.json', ['spacesuit']],
    [
      'beast-infantry-hipposaur-auto-rifle-lrr.json',
      ['encumberingarmor', 'spacesuit'],
    ],
    [
      'field-artillery-platoon-affs-motorized-thumper-3067+.json',
      ['encumberingarmor'],
    ],
  ] as const)(
    'retains the native effective suit flags through detached BLK import for %s',
    async (file, flags) => {
      const source = loadCatalogDoc(file);
      const blk = exportBlkOrThrow(detach(openFromContract(source)));
      const reread = await importBlkOrThrow(blk);
      expect(reread.effectiveArmorFlags).toEqual(flags);
      expect(calculateUnitBV(reread)).toBe(calculateUnitBV(source));
      const parsed = createInfantryHandler().parse(parseBlkOrThrow(blk));
      if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
      expect(parsed.data.unit.bvArmorFlags).toEqual([]);
    },
  );

  describe('Gap 1: custom divisor and kit BV across cold BLK import and detached divisor edits', () => {
    it('preserves customArmorName, customArmorDamageDivisor, armorFlags, and exact BV on cold BLK import', async () => {
      const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const customContract = UnitContract.parse({
        ...baseFoot,
        armorKit: undefined,
        equipment: [],
        customArmorName: 'Prototype Plate',
        customArmorDamageDivisor: 2.5,
        damageDivisor: 2.5,
        armorFlags: ['spacesuit', 'dest'],
      });
      const expectedBV = calculateUnitBV(customContract);
      const blk = exportBlkOrThrow(detach(openFromContract(customContract)));
      const reimported = await importBlkOrThrow(blk);

      expect(reimported.armorKit).toBeUndefined();
      expect(reimported.customArmorName).toBe('Prototype Plate');
      expect(reimported.customArmorDamageDivisor).toBe(2.5);
      expect(reimported.armorFlags).toEqual(['spacesuit', 'dest']);
      expect(calculateUnitBV(reimported)).toBe(expectedBV);
      expect(computeInfantryStateBV(openFromContract(reimported)).final).toBe(
        expectedBV,
      );
    });

    it('treats legacy armorKit "None" as no named kit when custom armor exists, and rejects unknown <armorKit> on BLK import', async () => {
      expect(
        mapSourceArmorKit({
          armorKit: 'None',
          customArmorDamageDivisor: 3,
        } as IUnitContract),
      ).toBe(InfantryArmorKit.STANDARD);
      expect(
        mapSourceArmorKit({
          armorKit: 'None',
          customArmorDamageDivisor: 1,
        } as IUnitContract),
      ).toBe(InfantryArmorKit.NONE);

      const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const validBlk = exportBlkOrThrow(detach(openFromContract(baseFoot)));
      const badKitBlk = `${validBlk}\n<armorKit>\nNotARealInfantryKit\n</armorKit>\n`;
      const imported = await importBLKDefinition(badKitBlk);
      expect(imported.success).toBe(false);
    });
  });

  describe('Gap 3: cold BLK import motion identity, Mixed Tech, disposableWeapon, srmMunition, and legacy <antimek>', () => {
    it('preserves Motorized SCUBA, Submarine, Microlite, Microcopter, and Micro-Copter through handler, importBLKDefinition, cold reopen, and re-export', async () => {
      const frogmenDoc = loadCatalogDoc(
        'frogmen-blue-water-marine-response-teams-frogmen.json',
      );
      const copterDoc = loadCatalogDoc(
        'vtol-infantry-hachiman-taro-enterprise-extraction-force.json',
      );
      const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const subDoc = UnitContract.parse({
        ...baseFoot,
        motionType: 'SUBMARINE',
        motiveType: 'Submarine',
        specializations: 4096,
      });
      const microliteDoc = UnitContract.parse({
        ...baseFoot,
        motionType: 'VTOL',
        motiveType: 'Microlite',
        platoon: { squadSize: 5, squadCount: 2, totalTroopers: 10 },
      });

      const cases: Array<{
        readonly label: string;
        readonly doc: IUnitContract;
        readonly expectedHandlerMotion: SquadMotionType;
        readonly expectedContractMotion: string;
        readonly expectedMotive: string;
        readonly blkTransform?: (blk: string) => string;
      }> = [
        {
          label: 'Motorized SCUBA',
          doc: frogmenDoc,
          expectedHandlerMotion: SquadMotionType.UMU,
          expectedContractMotion: 'UMU',
          expectedMotive: 'Motorized SCUBA',
        },
        {
          label: 'Submarine',
          doc: subDoc,
          expectedHandlerMotion: SquadMotionType.UMU,
          expectedContractMotion: 'SUBMARINE',
          expectedMotive: 'Submarine',
        },
        {
          label: 'Microlite',
          doc: microliteDoc,
          expectedHandlerMotion: SquadMotionType.VTOL,
          expectedContractMotion: 'VTOL',
          expectedMotive: 'Microlite',
        },
        {
          label: 'Microcopter',
          doc: copterDoc,
          expectedHandlerMotion: SquadMotionType.VTOL,
          expectedContractMotion: 'VTOL',
          expectedMotive: 'Microcopter',
        },
        {
          label: 'Micro-Copter hyphenated',
          doc: copterDoc,
          expectedHandlerMotion: SquadMotionType.VTOL,
          expectedContractMotion: 'VTOL',
          expectedMotive: 'Micro-Copter',
          blkTransform: (blk) => blk.replace('Microcopter', 'Micro-Copter'),
        },
      ];

      const handler = createInfantryHandler();
      for (const entry of cases) {
        const expectedBV = calculateUnitBV(entry.doc);
        const expectedWeight = computeInfantryCarryingWeightFromContract(
          entry.doc,
        );
        const rawBlk = exportBlkOrThrow(detach(openFromContract(entry.doc)));
        const blk = entry.blkTransform ? entry.blkTransform(rawBlk) : rawBlk;

        const handlerResult = handler.parse(parseBlkOrThrow(blk));
        expect(handlerResult.success).toBe(true);
        expect(handlerResult.data!.unit.motionType).toBe(
          entry.expectedHandlerMotion,
        );

        const reimported = await importBlkOrThrow(blk);
        expect(reimported.motionType).toBe(entry.expectedContractMotion);
        expect(reimported.motiveType).toBe(entry.expectedMotive);
        expect(calculateUnitBV(reimported)).toBe(expectedBV);
        expect(computeInfantryCarryingWeightFromContract(reimported)).toEqual(
          expectedWeight,
        );

        // Cold reopen -> re-export must NOT degrade to Leg
        const reopened = openFromContract(reimported);
        expect(reopened.motiveDeclaration).toBe(entry.expectedMotive);
        expect(computeInfantryStateBV(reopened).final).toBe(expectedBV);
        expect(computeInfantryCarryingWeightFromState(reopened)).toEqual(
          expectedWeight,
        );
        const secondBlk = parseBlkOrThrow(exportBlkOrThrow(detach(reopened)));
        expect(secondBlk.motionType).toBe(entry.expectedMotive);
      }
    });

    it('projects Mixed Tech componentTechBases, numeric specialization, disposableWeapon, srmMunition, and legacy <antimek>', async () => {
      // Mixed (Clan Chassis) Advanced + numeric specialization (2) + duplicate Demolition Charges
      const demoDoc = loadCatalogDoc('clan-engineer-point-demolition.json');
      const demoBlk = exportBlkOrThrow(detach(openFromContract(demoDoc)));
      const handler = createInfantryHandler();
      const demoHandler = handler.parse(parseBlkOrThrow(demoBlk));
      expect(demoHandler.success).toBe(true);
      expect(demoHandler.data!.unit.specialization).toBe(
        InfantrySpecialization.ENGINEER,
      );

      const demoReimported = await importBlkOrThrow(demoBlk);
      expect(demoReimported.techBase).toBe('MIXED');
      expect(demoReimported.componentTechBases).toEqual({ chassis: 'CLAN' });
      expect(demoReimported.specializations).toBe(2);
      expect(calculateUnitBV(demoReimported)).toBe(calculateUnitBV(demoDoc));
      expect(computeInfantryCarryingWeightFromContract(demoReimported)).toEqual(
        computeInfantryCarryingWeightFromContract(demoDoc),
      );

      // Mixed (IS Chassis) Advanced
      const mixedIsBlk = demoBlk.replace(
        'Mixed (Clan Chassis) Advanced',
        'Mixed (IS Chassis) Advanced',
      );
      const mixedIsReimported = await importBlkOrThrow(mixedIsBlk);
      expect(mixedIsReimported.techBase).toBe('MIXED');
      expect(mixedIsReimported.componentTechBases).toEqual({
        chassis: 'INNER_SPHERE',
      });

      // disposableWeapon + srmMunition round-trip through export -> importBLKDefinition -> reopen -> re-export
      const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const withExtras = UnitContract.parse({
        ...baseFoot,
        rulesLevel: 'ADVANCED',
        disposableWeapon: 'InfantryDisposableSRM',
        srmMunition: 'Inferno',
      });
      const extrasBlk = exportBlkOrThrow(detach(openFromContract(withExtras)));
      const extrasReimported = await importBlkOrThrow(extrasBlk);
      expect(extrasReimported.disposableWeapon).toBe('InfantryDisposableSRM');
      expect(extrasReimported.srmMunition).toBe('Inferno');

      const extrasReopened = openFromContract(extrasReimported);
      expect(extrasReopened.disposableWeapon).toBe('InfantryDisposableSRM');
      expect(extrasReopened.srmMunition).toBe('Inferno');
      const extrasSecondDoc = parseBlkOrThrow(
        exportBlkOrThrow(detach(extrasReopened)),
      );
      expect(extrasSecondDoc.rawTags['disposableWeapon']).toBe(
        'InfantryDisposableSRM',
      );
      expect(extrasSecondDoc.rawTags['srmMunition']).toBe('Inferno');

      // Legacy <antimek>4</antimek> projects AntiMekGear into TROOPERS equipment and carrying weight
      const plainBlk = exportBlkOrThrow(detach(openFromContract(baseFoot)));
      const legacyAntiMekBlk = `${plainBlk}\n<antimek>\n4\n</antimek>\n`;
      const legacyHandler = handler.parse(parseBlkOrThrow(legacyAntiMekBlk));
      expect(legacyHandler.success).toBe(true);
      expect(legacyHandler.data!.unit.hasAntiMechTraining).toBe(true);

      const legacyReimported = await importBlkOrThrow(legacyAntiMekBlk);
      expect(
        legacyReimported.equipment?.some(
          (e) => e.location === 'TROOPERS' && e.name === 'AntiMekGear',
        ),
      ).toBe(true);
      expect(
        computeInfantryCarryingWeightFromContract(legacyReimported),
      ).toEqual(
        computeInfantrySourceConstruction(parseBlkOrThrow(legacyAntiMekBlk)),
      );
      expect(openFromContract(legacyReimported).hasAntiMechTraining).toBe(true);
    });

    it('enforces negative controls on cold BLK import: <antimek>8</antimek>, non-int antimek, low-level disposableWeapon, and invalid motion_type', async () => {
      const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const plainBlk = exportBlkOrThrow(detach(openFromContract(baseFoot)));

      // <antimek>8</antimek> means NO Anti-Mek gear (BLKInfantryFile.java:252)
      const antiMek8Blk = `${plainBlk}\n<antimek>\n8\n</antimek>\n`;
      const antiMek8 = await importBlkOrThrow(antiMek8Blk);
      expect(
        antiMek8.equipment?.some((e) => /anti-?mek/i.test(e.name ?? e.id)),
      ).toBe(false);
      expect(openFromContract(antiMek8).hasAntiMechTraining).toBe(false);

      // Non-integer <antimek> fails closed
      const badAntiMek = await importBLKDefinition(
        `${plainBlk}\n<antimek>\nbogus\n</antimek>\n`,
      );
      expect(badAntiMek.success).toBe(false);

      // <disposableWeapon> at Standard (Level 2) fails closed (BLKInfantryFile.java:359-363)
      const standardLevelBlk = plainBlk.replace(
        '<type>\nIS Level 3\n</type>',
        '<type>\nIS Level 2\n</type>',
      );
      expect(standardLevelBlk).toContain('<type>\nIS Level 2\n</type>');
      const lowLevelDisposable = await importBLKDefinition(
        `${standardLevelBlk}\n<disposableWeapon>\nInfantryDisposableSRM\n</disposableWeapon>\n`,
      );
      expect(lowLevelDisposable.success).toBe(false);

      // Unrecognized / ambiguous <motion_type> fails closed (BLKInfantryFile.java:101-104)
      const badMotion = await importBLKDefinition(
        plainBlk.replace(
          '<motion_type>\nLeg\n</motion_type>',
          '<motion_type>\nHovercraft\n</motion_type>',
        ),
      );
      expect(badMotion.success).toBe(false);
      const ambigMech = await importBLKDefinition(
        plainBlk.replace(
          '<motion_type>\nLeg\n</motion_type>',
          '<motion_type>\nMechanized\n</motion_type>',
        ),
      );
      expect(ambigMech.success).toBe(false);
    });
  });

  describe('Gap 4: custom Beast:Custom:... mounts and editor-table secondary weapons', () => {
    it('allows non-BV export and projection on catalog-derived state with editor-table secondary weapon, and prices it', () => {
      const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const edited: InfantryState = {
        ...detach(openFromContract(baseFoot), true),
        secondaryWeapon: 'SRM Launcher',
        secondaryWeaponId: 'inf-srm2',
        secondaryWeaponCount: 2,
      };

      // Non-BV callers succeed without throwing on editor display weapon name
      const effective = resolveEffectiveInfantryFacts(edited);
      expect(effective.motion.ok).toBe(true);
      const exported = blkExporter.export(edited);
      expect(exported.success).toBe(true);
      const parsed = parseBlkOrThrow(exported.content!);
      expect(parsed.secondary).toBe('SRM Launcher (Light)');
      expect(parsed.secondn).toBe(2);

      const projected = projectInfantryEditorDefinition(edited);
      expect(projected.secondaryWeapon).toEqual({
        id: 'inf-srm2',
        name: 'SRM Launcher',
        count: 2,
      });

      // Two support weapons per squad cost the platoon its 1 MP
      // (ConvInfantry.java:1133-1142, 48fcb2f64), so the speed factor is 0.44:
      // 28 x 1.5 + (20 x 1.59 + 8 x 2.91) x 2 x 0.44 = 90.5 before rounding.
      const bv = computeInfantryStateBV(edited);
      expect(bv.secondaryBV * 28).toBeCloseTo(8 * 2.91, 6);
      expect(bv.motiveMultiplier).toBe(0.44);
      expect(bv.final).toBe(90);
    });

    it('keeps BV fail-closed for a weapon that names nothing', () => {
      const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const effective = resolveEffectiveInfantryFacts({
        ...detach(openFromContract(baseFoot), true),
        secondaryWeapon: 'Phaser',
        secondaryWeaponCount: 2,
      });
      expect(effective.motion.ok).toBe(true);
      expect(() => effective.movement).toThrow(
        "Infantry weapon 'Phaser' is not an editor or catalog infantry weapon",
      );
    });
  });

  describe('Gap 5: resolveEffectiveInfantryMotion beast validation and direct motionType override reconciliation', () => {
    it('rejects invalid Beast specs directly in resolveEffectiveInfantryMotion', () => {
      const badSpecs = [
        'Beast:Dragon',
        'Horse',
        'Beast:Custom:Bad,TINY,0.5,3,INF_LEG,0,0,1.0,0,0,0',
      ];
      for (const spec of badSpecs) {
        const resolved = resolveEffectiveInfantryMotion({
          motionType: SquadMotionType.BEAST,
          infantryMotive: InfantryMotive.FOOT,
          beastMount: spec,
          umuMP: 0,
          motiveDeclaration: undefined,
          librarySource: undefined,
        });
        expect(resolved.ok).toBe(false);
      }

      const goodCustom = resolveEffectiveInfantryMotion({
        motionType: SquadMotionType.BEAST,
        infantryMotive: InfantryMotive.FOOT,
        beastMount: 'Beast:Custom:Raptor,LARGE,0.6,5,INF_LEG,1,1,1.5,0,0,0',
        umuMP: 0,
        motiveDeclaration: undefined,
        librarySource: undefined,
      });
      expect(goodCustom).toMatchObject({
        ok: true,
        contractMotionType: 'BEAST',
        motiveType: 'Beast:Custom:Raptor,LARGE,0.6,5,INF_LEG,1,1,1.5,0,0,0',
      });
    });

    it('reconciles direct motionType override while infantryMotive remains FOOT without diverging motiveType vs contractMotionType', () => {
      const motorizedOverride = resolveEffectiveInfantryMotion({
        motionType: SquadMotionType.MOTORIZED,
        infantryMotive: InfantryMotive.FOOT,
        beastMount: undefined,
        umuMP: 0,
        motiveDeclaration: undefined,
        librarySource: undefined,
      });
      expect(motorizedOverride).toMatchObject({
        ok: true,
        contractMotionType: 'MOTORIZED',
        motiveType: 'Motorized',
      });

      const motiveOnlyOverride = resolveEffectiveInfantryMotion({
        motionType: SquadMotionType.FOOT,
        infantryMotive: InfantryMotive.MOTORIZED,
        beastMount: undefined,
        umuMP: 0,
        motiveDeclaration: undefined,
        librarySource: undefined,
      });
      expect(motiveOnlyOverride).toMatchObject({
        ok: true,
        contractMotionType: 'MOTORIZED',
        motiveType: 'Motorized',
      });

      const ambigMech = resolveEffectiveInfantryMotion({
        motionType: SquadMotionType.MECHANIZED,
        infantryMotive: InfantryMotive.FOOT,
        beastMount: undefined,
        umuMP: 0,
        motiveDeclaration: undefined,
        librarySource: undefined,
      });
      expect(ambigMech).toEqual({
        ok: false,
        reason: AMBIGUOUS_INFANTRY_MECHANIZED_REASON,
      });
    });
  });
});
