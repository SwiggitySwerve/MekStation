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

import fs from 'node:fs';
import path from 'node:path';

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

const BA_DIR = 'public/data/units/battlearmor';
const parser = new BlkParserService();

function readCatalogBA(filename: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(BA_DIR, filename), 'utf8')),
  );
}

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
  const mass = deriveBattleArmorSourceMass(parsed.data.document);
  if (!Number.isFinite(mass.weightTotal)) {
    throw new Error(`BLK mass unavailable: ${mass.unavailable ?? 'unknown'}`);
  }
  return {
    content: exported.content,
    doc: parsed.data.document,
    perSuitKg: Math.max(
      ...mass.troopers.map((t) => Math.round(t.total * 1000)),
    ),
  };
}

function projectMassOrThrow(state: BattleArmorState) {
  const projected = projectBattleArmorStateToBlkSource(state);
  if (!projected.ok) {
    throw new Error(`Mass projection failed: ${projected.reason}`);
  }
  const mass = deriveBattleArmorSourceMass(projected.source);
  if (!Number.isFinite(mass.weightTotal)) {
    throw new Error(
      `Projected mass unavailable: ${mass.unavailable ?? 'unknown'}`,
    );
  }
  return {
    source: projected.source,
    perSuitKg: Math.max(
      ...mass.troopers.map((t) => Math.round(t.total * 1000)),
    ),
  };
}

describe('Battle Armor shared armor selection & stale sourceArmorTech rules', () => {
  const elementalFireDef = readCatalogBA(
    'Elemental Battle Armor (Fire) [AP Gauss](Sqd5).json',
  );
  const ailetteDef = readCatalogBA('Ailette Rescue PA(L) (Sqd4).json');

  describe('active librarySource guarded typed-vs-legacy edits', () => {
    it('reconciles edited baArmorType with stale armorType & sourceArmorTech on Clan BA across BLK, mass, projection, and active public save', () => {
      const edited: BattleArmorState = {
        ...mapBattleArmorDefinitionToState(elementalFireDef),
        baArmorType: BAArmorType.STEALTH_IMPROVED, // code 33; armorType stays 35, sourceArmorTech stays 12
        isModified: true,
      };

      const blk = exportAndRoundTripBlk(edited);
      expect(blk.doc.armorType).toBe(33);
      expect(blk.doc.armorTech).toBe(2);
      expect(blk.perSuitKg).toBe(1005); // 955 - 300 + 350 kg

      const mass = projectMassOrThrow(edited);
      expect(mass.source.armorType).toBe(33);
      expect(mass.source.armorTech).toBe(2);
      expect(mass.perSuitKg).toBe(1005);

      const projectedDef = projectBattleArmorDefinition(edited) as {
        armor: { type: string; perTrooper: number; sourceTechLevel?: number };
      };
      expect(projectedDef.armor.type).toBe('STEALTH_IMPROVED');
      expect('sourceTechLevel' in projectedDef.armor).toBe(true);
      expect(projectedDef.armor.sourceTechLevel).toBeUndefined();

      const saved = serializeCustomSmallUnitState(edited, saveIdentity(edited));
      expect(saved.armor?.type).toBe('STEALTH_IMPROVED');
      expect(saved.armor?.sourceTechLevel).toBeUndefined();

      const reopened = mapBattleArmorDefinitionToState(
        stripEditorWrappers(saved),
      );
      expect(reopened.armorType).toBe(33);
      expect(reopened.baArmorType).toBe(BAArmorType.STEALTH_IMPROVED);
      expect(reopened.sourceArmorTech).toBeUndefined();
      expect(reopened.weightPerTrooper).toBe(1005);
      expect(exportAndRoundTripBlk(reopened).perSuitKg).toBe(1005);
    });

    it('reconciles typed edit back to STANDARD on active Fire-Resistant BA and clears stale sourceArmorTech', () => {
      const edited: BattleArmorState = {
        ...mapBattleArmorDefinitionToState(elementalFireDef),
        baArmorType: BAArmorType.STANDARD, // armorType stays 35, sourceArmorTech stays 12
        isModified: true,
      };

      const blk = exportAndRoundTripBlk(edited);
      expect(blk.doc.armorType).toBe(28);
      expect(blk.doc.armorTech).toBe(2);
      expect(blk.perSuitKg).toBe(905); // 955 - 300 + 250 kg

      const mass = projectMassOrThrow(edited);
      expect(mass.source.armorType).toBe(28);
      expect(mass.source.armorTech).toBe(2);
      expect(mass.perSuitKg).toBe(905);

      const saved = serializeCustomSmallUnitState(edited, saveIdentity(edited));
      expect(saved.armor?.type).toBe('STANDARD');
      expect(saved.armor?.sourceTechLevel).toBeUndefined();

      const reopened = mapBattleArmorDefinitionToState(
        stripEditorWrappers(saved),
      );
      expect(reopened.armorType).toBe(28);
      expect(reopened.sourceArmorTech).toBeUndefined();
      expect(reopened.weightPerTrooper).toBe(905);
    });

    it('clears stale opposite-side Clan sourceArmorTech (2) on IS Ailette when baArmorType is edited to REACTIVE', () => {
      const edited: BattleArmorState = {
        ...mapBattleArmorDefinitionToState(ailetteDef),
        baArmorType: BAArmorType.REACTIVE, // armorType stays 28, sourceArmorTech stays 2 (Clan)
        isModified: true,
      };

      // IS Reactive is 60 kg/pt (375 - 25 + 60 = 410 kg), NOT Clan Reactive 35 kg/pt (385 kg).
      const blk = exportAndRoundTripBlk(edited);
      expect(blk.doc.armorType).toBe(38);
      expect(blk.doc.armorTech).toBe(1);
      expect(blk.perSuitKg).toBe(410);

      const mass = projectMassOrThrow(edited);
      expect(mass.source.armorType).toBe(38);
      expect(mass.source.armorTech).toBe(1);
      expect(mass.perSuitKg).toBe(410);

      const saved = serializeCustomSmallUnitState(edited, saveIdentity(edited));
      expect(saved.armor?.type).toBe('REACTIVE');
      expect(saved.armor?.sourceTechLevel).toBeUndefined();

      const reopened = mapBattleArmorDefinitionToState(
        stripEditorWrappers(saved),
      );
      expect(reopened.armorType).toBe(38);
      expect(reopened.sourceArmorTech).toBeUndefined();
      expect(reopened.weightPerTrooper).toBe(410);
    });

    it('honors legacy numeric armorType edits on active-source units when baArmorType stays at source baseline and clears stale sourceArmorTech', () => {
      // Clan Elemental Fire (35 -> 38) with stale baArmorType=FIRE_RESISTANT and sourceArmorTech=12
      const clanLegacyEdit: BattleArmorState = {
        ...mapBattleArmorDefinitionToState(elementalFireDef),
        armorType: 38,
        isModified: true,
      };
      const clanBlk = exportAndRoundTripBlk(clanLegacyEdit);
      expect(clanBlk.doc.armorType).toBe(38);
      expect(clanBlk.doc.armorTech).toBe(2);
      expect(clanBlk.perSuitKg).toBe(1005);

      const clanMass = projectMassOrThrow(clanLegacyEdit);
      expect(clanMass.source.armorType).toBe(38);
      expect(clanMass.source.armorTech).toBe(2);
      expect(clanMass.perSuitKg).toBe(1005);

      const clanSaved = serializeCustomSmallUnitState(
        clanLegacyEdit,
        saveIdentity(clanLegacyEdit),
      );
      expect(clanSaved.armor?.type).toBe('REACTIVE');
      expect(clanSaved.armor?.sourceTechLevel).toBeUndefined();

      // IS Ailette (28 -> 38) with stale baArmorType=STANDARD and opposite-side sourceArmorTech=2
      const isLegacyEdit: BattleArmorState = {
        ...mapBattleArmorDefinitionToState(ailetteDef),
        armorType: 38,
        isModified: true,
      };
      const isBlk = exportAndRoundTripBlk(isLegacyEdit);
      expect(isBlk.doc.armorType).toBe(38);
      expect(isBlk.doc.armorTech).toBe(1);
      expect(isBlk.perSuitKg).toBe(410);

      const isMass = projectMassOrThrow(isLegacyEdit);
      expect(isMass.source.armorType).toBe(38);
      expect(isMass.source.armorTech).toBe(1);
      expect(isMass.perSuitKg).toBe(410);

      const isSaved = serializeCustomSmallUnitState(
        isLegacyEdit,
        saveIdentity(isLegacyEdit),
      );
      expect(isSaved.armor?.type).toBe('REACTIVE');
      expect(isSaved.armor?.sourceTechLevel).toBeUndefined();
    });

    it('clears stale sourceArmorTech on active-source unit when both armorType and baArmorType are directly mutated without store sync', () => {
      const bothEdited: BattleArmorState = {
        ...mapBattleArmorDefinitionToState(ailetteDef),
        armorType: 38,
        baArmorType: BAArmorType.REACTIVE,
        isModified: true,
      };

      const blk = exportAndRoundTripBlk(bothEdited);
      expect(blk.doc.armorType).toBe(38);
      expect(blk.doc.armorTech).toBe(1);
      expect(blk.perSuitKg).toBe(410);

      const mass = projectMassOrThrow(bothEdited);
      expect(mass.source.armorType).toBe(38);
      expect(mass.source.armorTech).toBe(1);
      expect(mass.perSuitKg).toBe(410);

      const saved = serializeCustomSmallUnitState(
        bothEdited,
        saveIdentity(bothEdited),
      );
      expect(saved.armor?.type).toBe('REACTIVE');
      expect(saved.armor?.sourceTechLevel).toBeUndefined();
    });
  });

  describe('detached public saves (librarySource: undefined) and guarded edits', () => {
    it('reconciles edited baArmorType (non-Standard and back-to-Standard) on detached modified BA and clears stale sourceArmorTech', () => {
      const detachedStealth: BattleArmorState = {
        ...mapBattleArmorDefinitionToState(elementalFireDef),
        librarySource: undefined,
        baArmorType: BAArmorType.STEALTH_IMPROVED,
        isModified: true,
      };

      const stealthBlk = exportAndRoundTripBlk(detachedStealth);
      expect(stealthBlk.doc.armorType).toBe(33);
      expect(stealthBlk.doc.armorTech).toBe(2);
      expect(stealthBlk.perSuitKg).toBe(1005);

      const stealthMass = projectMassOrThrow(detachedStealth);
      expect(stealthMass.source.armorType).toBe(33);
      expect(stealthMass.source.armorTech).toBe(2);
      expect(stealthMass.perSuitKg).toBe(1005);

      const stealthSaved = serializeCustomSmallUnitState(
        detachedStealth,
        saveIdentity(detachedStealth),
      );
      expect(stealthSaved.armor?.type).toBe('STEALTH_IMPROVED');
      expect(stealthSaved.armor?.sourceTechLevel).toBeUndefined();
      const stealthReopened = mapBattleArmorDefinitionToState(
        stripEditorWrappers(stealthSaved),
      );
      expect(stealthReopened.armorType).toBe(33);
      expect(stealthReopened.sourceArmorTech).toBeUndefined();
      expect(stealthReopened.weightPerTrooper).toBe(1005);

      // Detached back-to-STANDARD edit on modified Fire-Resistant BA
      const detachedStandard: BattleArmorState = {
        ...mapBattleArmorDefinitionToState(elementalFireDef),
        librarySource: undefined,
        baArmorType: BAArmorType.STANDARD,
        isModified: true,
      };

      const standardBlk = exportAndRoundTripBlk(detachedStandard);
      expect(standardBlk.doc.armorType).toBe(28);
      expect(standardBlk.doc.armorTech).toBe(2);
      expect(standardBlk.perSuitKg).toBe(905);

      const standardMass = projectMassOrThrow(detachedStandard);
      expect(standardMass.source.armorType).toBe(28);
      expect(standardMass.source.armorTech).toBe(2);
      expect(standardMass.perSuitKg).toBe(905);

      const standardSaved = serializeCustomSmallUnitState(
        detachedStandard,
        saveIdentity(detachedStandard),
      );
      expect(standardSaved.armor?.type).toBe('STANDARD');
      expect(standardSaved.armor?.sourceTechLevel).toBeUndefined();
      const standardReopened = mapBattleArmorDefinitionToState(
        stripEditorWrappers(standardSaved),
      );
      expect(standardReopened.armorType).toBe(28);
      expect(standardReopened.sourceArmorTech).toBeUndefined();
      expect(standardReopened.weightPerTrooper).toBe(905);
    });

    it('clears stale opposite-side sourceArmorTech on detached IS Ailette edited via baArmorType', () => {
      const detachedReactive: BattleArmorState = {
        ...mapBattleArmorDefinitionToState(ailetteDef),
        librarySource: undefined,
        baArmorType: BAArmorType.REACTIVE,
        isModified: true,
      };

      const blk = exportAndRoundTripBlk(detachedReactive);
      expect(blk.doc.armorType).toBe(38);
      expect(blk.doc.armorTech).toBe(1);
      expect(blk.perSuitKg).toBe(410);

      const mass = projectMassOrThrow(detachedReactive);
      expect(mass.source.armorType).toBe(38);
      expect(mass.source.armorTech).toBe(1);
      expect(mass.perSuitKg).toBe(410);

      const saved = serializeCustomSmallUnitState(
        detachedReactive,
        saveIdentity(detachedReactive),
      );
      expect(saved.armor?.type).toBe('REACTIVE');
      expect(saved.armor?.sourceTechLevel).toBeUndefined();
      expect(
        mapBattleArmorDefinitionToState(stripEditorWrappers(saved))
          .weightPerTrooper,
      ).toBe(410);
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

    it('preserves raw numeric codes in BLK export while normalizing legacy draft 0 to 28 in mass projection and rejecting unknown codes in definition projection', () => {
      const freshDraft = createDefaultBattleArmorState();
      const draftBlk = exportBattleArmorUnit(freshDraft);
      expect(draftBlk.success).toBe(true);
      expect(draftBlk.content).toContain('<armor_type>\n0\n</armor_type>');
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
