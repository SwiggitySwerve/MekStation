/**
 * Targeted Battle Armor armor selection & stale source-tech integration tests.
 *
 * Covers the three public armor consumers (`BlkExportBattleArmor`,
 * `suitMassProjection`, `battleArmorDefinitionProjection`) plus public saves
 * (`serializeCustomSmallUnitState` active source and detached) and BLK
 * export -> parse -> mass round-trips.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins):
 * - `megamek@48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `EquipmentType.java:113-123` (`T_ARMOR_BA_STANDARD = 28` .. `T_ARMOR_BA_REACTIVE = 38`)
 *   - `BLKFile.java:973,1950-1989` (`armor_type`, `armor_tech`, `normalizeAllTechBaseArmor`)
 *   - `ArmorType.java:1422-1834` (IS/Clan per-point armor weights)
 */

import { exportBattleArmorUnit } from '@/services/conversion/BlkExportBattleArmor';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { projectBattleArmorDefinition } from '@/services/units/unitLoaderService/battleArmorDefinitionProjection';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { BAArmorType } from '@/types/unit/BattleArmorInterfaces';
import {
  createDefaultBattleArmorState,
  type BattleArmorState,
} from '@/unit-editor/battleArmorState';
import {
  getEditorSaveEra,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

import { deriveBattleArmorSourceMass } from '../sourceMassAdapter';
import { projectBattleArmorStateToBlkSource } from '../suitMassProjection';
import { readCanonicalBA } from './suitMassF4.test-helpers';

const parser = new BlkParserService();

function saveIdentity(state: BattleArmorState, id = 'custom-ba-armor-test') {
  return {
    id,
    chassis: state.chassis,
    variant: state.model,
    era: getEditorSaveEra(state),
  };
}

function stripEditorWrappers(saved: IUnitContract): IUnitContract {
  const clone = JSON.parse(JSON.stringify(saved)) as Record<string, unknown>;
  for (const wrapper of [
    'smallUnitEditor',
    'sourceDefinition',
    'librarySource',
  ]) {
    delete clone[wrapper];
  }
  return UnitContract.parse(clone);
}

function exportAndRoundTripBlk(state: BattleArmorState) {
  const exported = exportBattleArmorUnit(state);
  if (!exported.success || !exported.content) {
    throw new Error(`BLK export failed: ${exported.errors.join('; ')}`);
  }
  const parsed = parser.parse(exported.content);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return {
    doc: parsed.data.document,
    perSuitKg: heaviestSuitKg(parsed.data.document, 'BLK mass'),
  };
}

function heaviestSuitKg(
  source: Parameters<typeof deriveBattleArmorSourceMass>[0],
  label: string,
): number {
  const mass = deriveBattleArmorSourceMass(source);
  if (!Number.isFinite(mass.weightTotal)) {
    throw new Error(`${label} unavailable: ${mass.unavailable ?? 'unknown'}`);
  }
  return Math.max(...mass.troopers.map((t) => Math.round(t.total * 1000)));
}

function projectMassOrThrow(state: BattleArmorState) {
  const projected = projectBattleArmorStateToBlkSource(state);
  if (!projected.ok) {
    throw new Error(`Mass projection failed: ${projected.reason}`);
  }
  return {
    source: projected.source,
    perSuitKg: heaviestSuitKg(projected.source, 'Projected mass'),
  };
}

/**
 * BLK export, mass projection and public save of one edited suit agree on the
 * armor code, tech base and kg, and the save drops the stale source tech.
 */
function expectArmorEndpoints(
  edited: BattleArmorState,
  [type, code, tech, kg]: readonly [
    keyof typeof BAArmorType,
    number,
    number,
    number,
  ],
): IUnitContract {
  const blk = exportAndRoundTripBlk(edited);
  expect(blk.doc.armorType).toBe(code);
  expect(blk.doc.armorTech).toBe(tech);
  expect(blk.perSuitKg).toBe(kg);

  const mass = projectMassOrThrow(edited);
  expect(mass.source.armorType).toBe(code);
  expect(mass.source.armorTech).toBe(tech);
  expect(mass.perSuitKg).toBe(kg);

  const saved = serializeCustomSmallUnitState(edited, saveIdentity(edited));
  expect(saved.armor?.type).toBe(type);
  expect(saved.armor?.sourceTechLevel).toBeUndefined();
  return saved;
}

describe('Battle Armor shared armor selection & stale sourceArmorTech rules', () => {
  const elementalFireDef = readCanonicalBA(
    'Elemental Battle Armor (Fire) [AP Gauss](Sqd5).json',
  );
  const ailetteDef = readCanonicalBA('Ailette Rescue PA(L) (Sqd4).json');

  describe.each([
    ['active librarySource', {}],
    ['detached (librarySource: undefined)', { librarySource: undefined }],
  ])('guarded typed edits on %s saves', (_label, sourceStatus) => {
    it.each([
      // armorType stays 35, sourceArmorTech stays 12; 955 - 300 + 350 kg
      [elementalFireDef, ['STEALTH_IMPROVED', 33, 2, 1005] as const],
      // back to STANDARD on the Clan Fire-Resistant suit; 955 - 300 + 250 kg
      [elementalFireDef, ['STANDARD', 28, 2, 905] as const],
      // stale opposite-side Clan sourceArmorTech (2) on the IS Ailette.
      // IS Reactive is 60 kg/pt (375 - 25 + 60 = 410 kg), NOT Clan Reactive 35 kg/pt (385 kg).
      [ailetteDef, ['REACTIVE', 38, 1, 410] as const],
    ])(
      'reconciles baArmorType with stale armorType & sourceArmorTech (%#)',
      (definition, expected) => {
        const [type, code, , kg] = expected;
        const edited: BattleArmorState = {
          ...mapBattleArmorDefinitionToState(definition),
          ...sourceStatus,
          baArmorType: BAArmorType[type],
          isModified: true,
        };
        const saved = expectArmorEndpoints(edited, expected);

        const projectedDef = projectBattleArmorDefinition(edited) as {
          armor: { type: string; perTrooper: number; sourceTechLevel?: number };
        };
        expect(projectedDef.armor.type).toBe(type);
        expect('sourceTechLevel' in projectedDef.armor).toBe(true);
        expect(projectedDef.armor.sourceTechLevel).toBeUndefined();

        const reopened = mapBattleArmorDefinitionToState(
          stripEditorWrappers(saved),
        );
        expect(reopened.armorType).toBe(code);
        expect(reopened.baArmorType).toBe(BAArmorType[type]);
        expect(reopened.sourceArmorTech).toBeUndefined();
        expect(reopened.weightPerTrooper).toBe(kg);
        expect(exportAndRoundTripBlk(reopened).perSuitKg).toBe(kg);
      },
    );
  });

  describe('active librarySource legacy edits', () => {
    it('honors legacy numeric armorType edits on active-source units when baArmorType stays at source baseline and clears stale sourceArmorTech', () => {
      // Clan Elemental Fire (35 -> 38) with stale baArmorType=FIRE_RESISTANT and sourceArmorTech=12
      expectArmorEndpoints(
        {
          ...mapBattleArmorDefinitionToState(elementalFireDef),
          armorType: 38,
          isModified: true,
        },
        ['REACTIVE', 38, 2, 1005],
      );
      // IS Ailette (28 -> 38) with stale baArmorType=STANDARD and opposite-side sourceArmorTech=2
      expectArmorEndpoints(
        {
          ...mapBattleArmorDefinitionToState(ailetteDef),
          armorType: 38,
          isModified: true,
        },
        ['REACTIVE', 38, 1, 410],
      );
    });

    it('clears stale sourceArmorTech on active-source unit when both armorType and baArmorType are directly mutated without store sync', () => {
      expectArmorEndpoints(
        {
          ...mapBattleArmorDefinitionToState(ailetteDef),
          armorType: 38,
          baArmorType: BAArmorType.REACTIVE,
          isModified: true,
        },
        ['REACTIVE', 38, 1, 410],
      );
    });
  });

  describe('intentional caller differences and unrelated edit retention', () => {
    it('preserves direct legacy numeric armorType on unmodified default states without clobbering to STANDARD', () => {
      const syntheticFireResistant: BattleArmorState = {
        ...createDefaultBattleArmorState(),
        armorType: 35,
      };

      const projectedDef = projectBattleArmorDefinition(
        syntheticFireResistant,
      ) as { armor: { type: string } };
      expect(projectedDef.armor.type).toBe('FIRE_RESISTANT');

      const blk = exportAndRoundTripBlk(syntheticFireResistant);
      expect(blk.doc.armorType).toBe(35);

      const mass = projectMassOrThrow(syntheticFireResistant);
      expect(mass.source.armorType).toBe(35);
    });

    it('names the 0 of a draft as 28 in BLK export and mass projection, keeps other raw codes in BLK export and rejects unknown codes in definition projection', () => {
      const freshDraft = createDefaultBattleArmorState();
      const draftBlk = exportBattleArmorUnit(freshDraft);
      expect(draftBlk.success).toBe(true);
      expect(draftBlk.content).toContain('<armor_type>\n28\n</armor_type>');
      expect(projectMassOrThrow(freshDraft).source.armorType).toBe(28);
      expect(
        (
          projectBattleArmorDefinition(freshDraft) as {
            armor: { type: string };
          }
        ).armor.type,
      ).toBe('STANDARD');

      const rawCodeOne: BattleArmorState = {
        ...freshDraft,
        armorType: 1,
      };
      const rawCodeOneBlk = exportBattleArmorUnit(rawCodeOne);
      expect(rawCodeOneBlk.success).toBe(true);
      expect(rawCodeOneBlk.content).toContain('<armor_type>\n1\n</armor_type>');
      expect(() => projectBattleArmorDefinition(rawCodeOne)).toThrow(
        'Unknown battle armor code: 1',
      );

      expect(() =>
        projectBattleArmorDefinition({
          ...freshDraft,
          armorType: 999,
          isModified: true,
        }),
      ).toThrow('Unknown battle armor code: 999');
    });

    it('retains opposite-side sourceArmorTech on unrelated edits for both active-source and detached saves, BLK export, and mass', () => {
      for (const detached of [false, true]) {
        const unrelatedEdit: BattleArmorState = {
          ...mapBattleArmorDefinitionToState(ailetteDef),
          ...(detached ? { librarySource: undefined } : {}),
          armorPerTrooper: 2,
          isModified: true,
        };

        // 2 pts of Clan Standard BA armor (25 kg/pt) -> 375 + 25 = 400 kg (IS Standard would be 450 kg)
        const blk = exportAndRoundTripBlk(unrelatedEdit);
        expect(blk.doc.armorType).toBe(28);
        expect(blk.doc.armorTech).toBe(2);
        expect(blk.perSuitKg).toBe(400);

        const mass = projectMassOrThrow(unrelatedEdit);
        expect(mass.source.armorType).toBe(28);
        expect(mass.source.armorTech).toBe(2);
        expect(mass.perSuitKg).toBe(400);

        const saved = serializeCustomSmallUnitState(
          unrelatedEdit,
          saveIdentity(unrelatedEdit),
        );
        expect(saved.armor?.type).toBe('STANDARD');
        expect(saved.armor?.sourceTechLevel).toBe(2);

        const reopened = mapBattleArmorDefinitionToState(
          stripEditorWrappers(saved),
        );
        expect(reopened.sourceArmorTech).toBe(2);
        expect(reopened.weightPerTrooper).toBe(400);
        expect(exportAndRoundTripBlk(reopened).perSuitKg).toBe(400);
      }
    });

    it('preserves native subtype codes (29, 30, 32) on matching/unrelated edits and detects active-source subtype switches (32 -> 31)', () => {
      const stealthDoc = UnitContract.parse({
        ...ailetteDef,
        armor: { type: 'STEALTH', perTrooper: 1, sourceTechLevel: 2 },
      });
      const mapped = mapBattleArmorDefinitionToState(stealthDoc);
      expect(mapped.armorType).toBe(32);
      expect(mapped.baArmorType).toBe(BAArmorType.STEALTH_BASIC);

      // Unrelated edit retains subtype 32 ('STEALTH') and sourceArmorTech 2
      const unrelated: BattleArmorState = {
        ...mapped,
        armorPerTrooper: 2,
        isModified: true,
      };
      expect(exportAndRoundTripBlk(unrelated).doc.armorType).toBe(32);
      expect(exportAndRoundTripBlk(unrelated).doc.armorTech).toBe(2);
      expect(projectMassOrThrow(unrelated).source.armorType).toBe(32);
      expect(projectMassOrThrow(unrelated).source.armorTech).toBe(2);
      expect(
        (
          projectBattleArmorDefinition(unrelated) as {
            armor: { type: string; sourceTechLevel?: number };
          }
        ).armor,
      ).toMatchObject({ type: 'STEALTH', sourceTechLevel: 2 });

      // Subtype switch (32 STEALTH -> 31 BA_STEALTH_BASIC) keeps same baArmorType but clears stale sourceArmorTech
      const subtypeSwitch: BattleArmorState = {
        ...mapped,
        armorType: 31,
        isModified: true,
      };
      expect(exportAndRoundTripBlk(subtypeSwitch).doc.armorType).toBe(31);
      expect(exportAndRoundTripBlk(subtypeSwitch).doc.armorTech).toBe(1);
      expect(projectMassOrThrow(subtypeSwitch).source.armorType).toBe(31);
      expect(projectMassOrThrow(subtypeSwitch).source.armorTech).toBe(1);
      const savedSwitch = serializeCustomSmallUnitState(
        subtypeSwitch,
        saveIdentity(subtypeSwitch),
      );
      expect(savedSwitch.armor?.type).toBe('BA_STEALTH_BASIC');
      expect(savedSwitch.armor?.sourceTechLevel).toBeUndefined();

      // Standard Prototype (29) & Advanced (30) preserved on matching STANDARD typed armor
      for (const [code, contractType] of [
        [29, 'BA_STANDARD_PROTOTYPE'],
        [30, 'BA_STANDARD_ADVANCED'],
      ] as const) {
        const proto: BattleArmorState = {
          ...createDefaultBattleArmorState(),
          armorType: code,
          baArmorType: BAArmorType.STANDARD,
          isModified: true,
        };
        expect(exportAndRoundTripBlk(proto).doc.armorType).toBe(code);
        expect(projectMassOrThrow(proto).source.armorType).toBe(code);
        expect(
          (projectBattleArmorDefinition(proto) as { armor: { type: string } })
            .armor.type,
        ).toBe(contractType);
      }
    });
  });
});
