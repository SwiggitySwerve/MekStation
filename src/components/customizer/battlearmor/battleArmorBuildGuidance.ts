/**
 * Battle Armor build guidance: the editor's live rule results, each with the
 * control that corrects it. Every check is the existing VAL-BA-* owner the
 * construction validator runs; none is restated here.
 */

import type { BattleArmorState } from '@/unit-editor/battleArmorState';

import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import { validateArmor } from '@/utils/construction/battlearmor/armor';
import { nativeParts } from '@/utils/construction/battlearmor/battleArmorMounts';
import { validateTrooperMass } from '@/utils/construction/battlearmor/mass';
import {
  battleArmorCanFly,
  battleArmorMovementErrors,
} from '@/utils/construction/battlearmor/movement';
import { battleArmorWeaponLimits } from '@/utils/construction/battlearmor/sourceCritical';
import { validateSquadSize } from '@/utils/construction/battlearmor/squad';
import { toBAWeightClass } from '@/utils/construction/battlearmor/weightClass';
import { c3NetworkErrors } from '@/utils/equipment/c3Equipment';

import type {
  IFamilyBuildField,
  IFamilyBuildIssue,
} from '../shared/familyBuildGuidance';

export type BattleArmorGuidanceInput = Pick<
  BattleArmorState,
  | 'squadSize'
  | 'techBase'
  | 'weightClass'
  | 'baArmorType'
  | 'armorPerTrooper'
  | 'groundMP'
  | 'jumpMP'
  | 'umuMP'
  | 'motionType'
  | 'hasMechanicalJumpBoosters'
  | 'weightPerTrooper'
  | 'chassisType'
  | 'techBaseMode'
  | 'equipment'
  | 'hasTurretMount'
  | 'turretSize'
> & {
  /** False until the catalog can tell which mounts are weapons. */
  readonly catalogReady: boolean;
};

/** Controls in the Battle Armor tabs (`BATTLE_ARMOR_TABS`). */
const BA_FIELDS = {
  squadSize: {
    tabId: 'squad',
    tabLabel: 'Squad',
    fieldLabel: 'Squad Size',
    selector: '[data-build-field="ba-squad-size"]',
  },
  armor: {
    tabId: 'squad',
    tabLabel: 'Squad',
    fieldLabel: 'Armor/Trooper',
    selector: '#ba-armor-per-trooper',
  },
  weaponLocation: {
    tabId: 'squad',
    tabLabel: 'Squad',
    fieldLabel: 'Weapon Location',
    selector: '#tabpanel-squad select[aria-label^="Location of "]',
  },
  c3System: {
    tabId: 'squad',
    tabLabel: 'Squad',
    fieldLabel: 'Mounted Equipment',
    selector: '#tabpanel-squad button[aria-label^="Remove "][aria-label*="C3"]',
  },
  trooperMass: {
    tabId: 'chassis',
    tabLabel: 'Chassis',
    fieldLabel: 'Weight/Trooper',
    selector: '#ba-weight-per-trooper',
  },
  motionType: {
    tabId: 'jumpUMU',
    tabLabel: 'Jump/UMU',
    fieldLabel: 'Motion Type',
    selector: '#ba-motion-type',
  },
  groundMP: {
    tabId: 'jumpUMU',
    tabLabel: 'Jump/UMU',
    fieldLabel: 'Ground MP',
    selector: '#ba-ground-mp',
  },
  jumpMP: {
    tabId: 'jumpUMU',
    tabLabel: 'Jump/UMU',
    fieldLabel: 'Jump MP',
    selector: '#ba-jump-mp',
  },
  umuMP: {
    tabId: 'jumpUMU',
    tabLabel: 'Jump/UMU',
    fieldLabel: 'UMU MP',
    selector: '#ba-umu-mp',
  },
} as const satisfies Record<string, IFamilyBuildField>;

function issues(
  messages: readonly string[],
  severity: IFamilyBuildIssue['severity'],
  ruleId: string,
  category: ValidationCategory,
  field: IFamilyBuildField,
  suggestion: string,
): IFamilyBuildIssue[] {
  return messages.map((message) => ({
    ruleId,
    severity,
    category,
    message,
    suggestion,
    field,
  }));
}

/**
 * One sentence for each suit place over a limit. The body's counts take in the
 * turret, which shares its limit, so the turret has no sentence of its own.
 */
function weaponLimitMessages(state: BattleArmorGuidanceInput): string[] {
  const rows = battleArmorWeaponLimits(state);
  const hasTurret = rows.some(
    (row) => row.location === BattleArmorLocation.TURRET,
  );
  return rows
    .filter((row) => row.location !== BattleArmorLocation.TURRET)
    .flatMap(({ location, antiMek, antiPersonnel }) => {
      const place =
        hasTurret && location === BattleArmorLocation.BODY
          ? 'Body and Turret have'
          : `${location} has`;
      return (
        [
          ["anti-'Mech", antiMek],
          ['anti-personnel', antiPersonnel],
        ] as const
      )
        .filter(([, count]) => count.used > count.max)
        .map(
          ([kind, { used, max }]) =>
            `${place} ${used} ${kind} weapons, but only ${max} ${max === 1 ? 'is' : 'are'} allowed`,
        );
    });
}

export function getBattleArmorBuildGuidance(
  state: BattleArmorGuidanceInput,
): IFamilyBuildIssue[] {
  const squad = validateSquadSize(state.squadSize, state.techBase);
  const result = [
    ...issues(
      squad.errors,
      'error',
      'VAL-BA-SQUAD',
      ValidationCategory.CONSTRUCTION,
      BA_FIELDS.squadSize,
      'Choose a squad of 1 to 6 troopers.',
    ),
    ...issues(
      squad.warnings,
      'warning',
      'VAL-BA-SQUAD',
      ValidationCategory.CONSTRUCTION,
      BA_FIELDS.squadSize,
      'Keep the size if the design calls for it.',
    ),
    ...issues(
      validateTrooperMass(state.weightPerTrooper, state.weightClass).errors,
      'error',
      'VAL-BA-CLASS',
      ValidationCategory.WEIGHT,
      BA_FIELDS.trooperMass,
      'Lower the trooper mass or choose a heavier weight class.',
    ),
    ...issues(
      state.catalogReady ? weaponLimitMessages(state) : [],
      'error',
      'VAL-BA-WEAPONS',
      ValidationCategory.CONSTRUCTION,
      BA_FIELDS.weaponLocation,
      'Move a weapon to another location or remove it.',
    ),
    ...issues(
      c3NetworkErrors(state.equipment.map((mount) => mount.equipmentId)),
      'error',
      'VAL-BA-NETWORK',
      ValidationCategory.EQUIPMENT,
      BA_FIELDS.c3System,
      'Remove one of the C3 systems.',
    ),
  ];
  const weightClass = toBAWeightClass(state.weightClass);
  if (weightClass === undefined) return result;
  const grounded =
    state.motionType === SquadMotionType.VTOL &&
    !battleArmorCanFly({ weightClass, chassisType: state.chassisType });
  const movement = battleArmorMovementErrors({
    ...state,
    weightClass,
    equipment: state.equipment.map((mount) => nativeParts(mount)[0]),
    // One fault, one sentence: a suit that cannot fly is told so above.
    ...(grounded ? { jumpMP: 0 } : {}),
  });
  return [
    ...result,
    ...issues(
      grounded
        ? [
            'VTOL movement requires a two-legged suit of PA(L), Light or Medium class',
          ]
        : [],
      'error',
      'VAL-BA-MOVE-TYPE',
      ValidationCategory.MOVEMENT,
      BA_FIELDS.motionType,
      'Choose another motion type, a lighter weight class or a two-legged chassis.',
    ),
    ...issues(
      validateArmor(state.armorPerTrooper, state.baArmorType, weightClass)
        .errors,
      'error',
      'VAL-BA-ARMOR',
      ValidationCategory.ARMOR,
      BA_FIELDS.armor,
      'Lower the armor per trooper.',
    ),
    ...movement.flatMap(({ field: name, message }) => {
      const field = BA_FIELDS[name];
      return issues(
        [message],
        'error',
        'VAL-BA-MP',
        ValidationCategory.MOVEMENT,
        field,
        `Lower ${field.fieldLabel}.`,
      );
    }),
  ];
}
