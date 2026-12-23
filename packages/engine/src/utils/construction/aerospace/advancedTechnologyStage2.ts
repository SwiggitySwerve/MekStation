/**
 * Stage 2 component legality scanner for pinned MegaMek
 * `TestEntity.hasIllegalTechLevels` (`TestEntity.java:1255-1454`).
 *
 * Pinned authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestEntity.java:1255-1304` (mounted equipment & `AmmoType`)
 *   - `TestEntity.java:1305-1338` (Aero cockpit)
 *   - `TestEntity.java:1367-1393` (placeholder engine)
 *   - `TestEntity.java:1394-1452` (uniform armor)
 *   - `EquipmentType.java:1653-1675`, `ITechnology.java:85-99,185-216`
 */

import type { SimpleRulesOrdinal } from '../unitTechnology';
import type {
  AdvancedAerospaceTechViolationReason,
  IAdvancedAerospaceEquipmentTechFact,
  IAdvancedAerospaceTechViolation,
} from './advancedTechnology.types';
import type { IExtractedAdvancedAerospaceInputs } from './advancedTechnologySource';

import {
  convertSimpleOrdinalToCompoundLevel,
  formatCompoundTechLevelName,
  TA_PLACEHOLDER_ENGINE,
  TA_STANDARD_AERO_COCKPIT,
  type ISystemTechComponentFact,
} from './advancedTechnologyFacts';

export interface IResolvedAdvancedAerospaceMount {
  readonly location: string;
  readonly fact: IAdvancedAerospaceEquipmentTechFact;
}

export function isOppositeTechBase(
  componentTechBase: 'IS' | 'CLAN' | 'ALL',
  unitIsClan: boolean,
  isMixedTech: boolean,
): boolean {
  if (isMixedTech) return false;
  return (
    (unitIsClan && componentTechBase === 'IS') ||
    (!unitIsClan && componentTechBase === 'CLAN')
  );
}

function classifyViolationReason(
  rulesIllegal: boolean,
  techBaseIllegal: boolean,
): AdvancedAerospaceTechViolationReason | undefined {
  if (rulesIllegal && techBaseIllegal) return 'rules-level-and-tech-base';
  if (rulesIllegal) return 'rules-level';
  if (techBaseIllegal) return 'tech-base';
  return undefined;
}

/**
 * Execute Stage 2 legality checks across resolved equipment/ammo mounts,
 * standard Aero cockpit, placeholder engine, and uniform armor in exact
 * pinned Java order (`TestEntity.java:1255-1452`).
 */
export function scanAdvancedAerospaceStage2Violations(
  inp: IExtractedAdvancedAerospaceInputs,
  resolvedMounts: readonly IResolvedAdvancedAerospaceMount[],
  entityMinRulesLevel: SimpleRulesOrdinal,
): IAdvancedAerospaceTechViolation[] {
  const violations: IAdvancedAerospaceTechViolation[] = [];
  const ammoLevelName = formatCompoundTechLevelName(inp.ammoTechLevel);
  const unitLevelName = formatCompoundTechLevelName(inp.unitCompoundTechLevel);

  // 1. Mounted equipment & ammunition (`TestEntity.java:1256-1304`).
  for (const { location, fact } of resolvedMounts) {
    if (fact.ignoredForTechLevel) continue;
    const eqRulesLevel = inp.isMixedTech
      ? fact.minRulesLevelAny
      : inp.isClan
        ? fact.minRulesLevelClan
        : fact.minRulesLevelIS;
    const eqLevelName = formatCompoundTechLevelName(
      convertSimpleOrdinalToCompoundLevel(
        eqRulesLevel,
        fact.techBase === 'CLAN',
      ),
    );
    if (fact.isAmmo) {
      // TestEntity.java:1271-1287: AmmoType compares against ammoRulesLevel only.
      if (eqRulesLevel > inp.ammoRulesLevelOrdinal) {
        violations.push({
          kind: 'ammo',
          componentName: fact.name,
          location,
          reason: 'rules-level',
          componentRulesLevel: eqRulesLevel,
          allowedRulesLevel: inp.ammoRulesLevelOrdinal,
          message: `Ammo illegal at unit's tech level (${ammoLevelName}, ${inp.unitYear}): ${fact.name}, (${eqLevelName})`,
        });
      }
      continue;
    }
    const reason = classifyViolationReason(
      eqRulesLevel > entityMinRulesLevel,
      isOppositeTechBase(fact.techBase, inp.isClan, inp.isMixedTech),
    );
    if (reason) {
      violations.push({
        kind: 'equipment',
        componentName: fact.name,
        location,
        reason,
        componentRulesLevel: eqRulesLevel,
        allowedRulesLevel: entityMinRulesLevel,
        message: `Equipment illegal at unit's tech level (${ammoLevelName}, ${inp.unitYear}): ${fact.name}, (${eqLevelName})`,
      });
    }
  }

  // 2 & 3. Cockpit (`:1308-1338`) and placeholder engine (`:1367-1393`).
  const checkSystem = (
    kind: 'cockpit' | 'engine',
    label: 'Cockpit' | 'Engine',
    fact: ISystemTechComponentFact,
  ) => {
    const level = inp.isMixedTech
      ? fact.minRulesLevelAny
      : inp.isClan
        ? fact.minRulesLevelClan
        : fact.minRulesLevelIS;
    const reason = classifyViolationReason(
      level > entityMinRulesLevel,
      isOppositeTechBase(fact.techBase, inp.isClan, inp.isMixedTech),
    );
    if (!reason) return;
    const levelName = formatCompoundTechLevelName(
      convertSimpleOrdinalToCompoundLevel(level, false),
    );
    violations.push({
      kind,
      componentName: fact.name,
      reason,
      componentRulesLevel: level,
      allowedRulesLevel: entityMinRulesLevel,
      message: `${label} is illegal at unit's tech level (${unitLevelName}, ${inp.unitYear}): ${fact.name} (${levelName})`,
    });
  };
  checkSystem('cockpit', 'Cockpit', TA_STANDARD_AERO_COCKPIT);
  checkSystem('engine', 'Engine', TA_PLACEHOLDER_ENGINE);

  // 4. Uniform Armor (`TestEntity.java:1395-1451`).
  // ArmorType extends EquipmentType -> 1-arg findMinimumRulesLevel(clan) delegates to 0-arg (minRulesLevelAny).
  if (inp.armor.stage2Fact) {
    const armorRulesLevel = inp.armor.stage2Fact.minRulesLevelAny;
    const armorReason = classifyViolationReason(
      armorRulesLevel > entityMinRulesLevel,
      isOppositeTechBase(
        inp.armor.stage2Fact.techBase,
        inp.isClan,
        inp.isMixedTech,
      ),
    );
    if (armorReason) {
      const armorLevelName = formatCompoundTechLevelName(
        convertSimpleOrdinalToCompoundLevel(
          armorRulesLevel,
          inp.armor.stage2Fact.techBase === 'CLAN',
        ),
      );
      violations.push({
        kind: 'armor',
        componentName: inp.armor.stage2ArmorTypeName,
        reason: armorReason,
        componentRulesLevel: armorRulesLevel,
        allowedRulesLevel: entityMinRulesLevel,
        message: `Armor is illegal at unit's tech level (${unitLevelName}, ${inp.unitYear}): ${inp.armor.stage2ArmorTypeName} (${armorLevelName})`,
      });
    }
  }

  return violations;
}
