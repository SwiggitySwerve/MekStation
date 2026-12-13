/**
 * Infantry Weapon Table
 *
 * The editor's primary and secondary weapon options: a view over the
 * equipment catalog. Each option names one catalog infantry weapon
 * (`catalogId`) and takes its damage, ranges and heat from it, so an editor
 * weapon and the catalog weapon it names can never disagree (see
 * `catalogInfantryWeapon.ts`, checked against pinned MegaMek 48fcb2f64).
 *
 * Only editor-scale fields with no catalog equivalent live here: the display
 * name, the heavy-weapon validation flag, the editor BV divisor and secondary
 * ratio, and the ammo and special tags.
 *
 * Heavy weapons may only be the primary weapon for Mechanized or Motorized
 * motive platoons (VAL-INF-WEAPON).
 *
 * @spec openspec/changes/add-infantry-construction/specs/infantry-unit-system/spec.md
 * @spec openspec/changes/add-templated-infantry-battlearmor-record-sheets/specs/infantry-unit-system/spec.md
 *   (Requirement: Primary Weapon Types — infantryDamage field)
 */

import { IInfantryWeaponEntry } from '@/types/unit/InfantryInterfaces';

import { loadEquipmentCatalog } from '../equipmentBV/catalogLoader';
import { findCatalogInfantryWeapon } from './catalogInfantryWeapon';

type EditorWeapon = Omit<
  IInfantryWeaponEntry,
  'infantryDamage' | 'rangeShort' | 'rangeMedium' | 'rangeLong' | 'heat'
>;

/**
 * Each option's catalog weapon, by the first rule that applies: the pinned
 * Java name or alias is the editor name; the generic TechManual (p.273) weapon
 * of its kind. The editor's old numbers had no source and decide nothing.
 * Sorted: light/common first, heavy support last.
 */
const EDITOR_WEAPONS: readonly EditorWeapon[] = [
  // --- Standard personal weapons ---
  {
    id: 'inf-rifle',
    name: 'Rifle',
    // Generic: InfantryRifleBoltActionWeapon.
    catalogId: 'rifle-bolt-action-registry',
    isHeavy: false,
    damageDivisor: 10,
    ammoType: '',
    special: [],
    secondaryRatio: 4,
  },
  {
    id: 'inf-auto-rifle',
    name: 'Auto-Rifle',
    // Alias "Auto-Rifle": InfantryRifleAutoRifleWeapon.
    catalogId: 'infantryassaultrifle-registry',
    isHeavy: false,
    damageDivisor: 10,
    ammoType: 'auto-rifle',
    special: ['ballistic'],
    secondaryRatio: 3,
  },
  {
    id: 'inf-laser-rifle',
    name: 'Laser Rifle',
    // Name "Laser Rifle": InfantryRifleLaserWeapon.
    catalogId: 'laser-rifle-registry',
    isHeavy: false,
    damageDivisor: 10,
    ammoType: '',
    special: ['energy'],
    secondaryRatio: 4,
  },
  {
    id: 'inf-needler',
    name: 'Needler',
    // Generic: InfantryRifleNeedlerWeapon.
    catalogId: 'needler-rifle-registry',
    isHeavy: false,
    damageDivisor: 10,
    ammoType: 'needler',
    special: ['anti-infantry'],
    secondaryRatio: 4,
  },
  {
    id: 'inf-gyrojet',
    name: 'Gyrojet Rifle',
    // Name "Gyrojet Rifle": InfantryRifleGyrojetRifleWeapon.
    catalogId: 'gyrojet-rifle-registry',
    isHeavy: false,
    damageDivisor: 10,
    ammoType: 'gyrojet',
    special: ['vacuum-capable'],
    secondaryRatio: 4,
  },
  {
    id: 'inf-flamer',
    name: 'Flamer',
    // Generic: InfantrySupportPortableFlamerWeapon.
    catalogId: 'flamer-man-portable-registry',
    isHeavy: false,
    damageDivisor: 10,
    ammoType: 'flamer',
    special: ['heat', 'incendiary'],
    secondaryRatio: 4,
  },
  // --- Missile launchers (secondary-typical) ---
  {
    id: 'inf-srm2',
    name: 'SRM Launcher',
    // Alias "InfantrySRM": InfantrySupportSRMLightWeapon.
    catalogId: 'infantrysrmlight-registry',
    isHeavy: false,
    damageDivisor: 6,
    ammoType: 'srm',
    special: ['missile'],
    secondaryRatio: 4,
  },
  {
    id: 'inf-lrm5',
    name: 'LRM Launcher',
    // Alias "LRM Launcher": InfantrySupportLRMWeapon.
    catalogId: 'infantrylrm-registry',
    isHeavy: false,
    damageDivisor: 6,
    ammoType: 'lrm',
    special: ['missile', 'indirect'],
    secondaryRatio: 4,
  },
  // --- Heavy support weapons (Mechanized / Motorized only) ---
  {
    id: 'inf-mg',
    name: 'Machine Gun',
    // Generic: InfantrySupportMGLightWeapon.
    catalogId: 'machine-gun-light-registry',
    isHeavy: false,
    damageDivisor: 10,
    ammoType: 'mg',
    special: ['ballistic'],
    secondaryRatio: 2,
  },
  {
    id: 'inf-support-heavy-mg',
    name: 'Support Heavy MG',
    // Generic: InfantrySupportMGPortableWeapon.
    catalogId: 'machine-gun-portable-registry',
    isHeavy: true,
    damageDivisor: 5,
    ammoType: 'mg-heavy',
    special: ['ballistic', 'support'],
    secondaryRatio: 2,
  },
  {
    id: 'inf-support-laser',
    name: 'Support Laser',
    // Name "Support Laser": InfantrySupportLaserWeapon.
    catalogId: 'support-laser-registry',
    isHeavy: true,
    damageDivisor: 5,
    ammoType: '',
    special: ['energy', 'support'],
    secondaryRatio: 3,
  },
  {
    id: 'inf-support-ppc',
    name: 'Support PPC',
    // Alias "Infantry Support PPC": InfantrySupportHeavyPPCWeapon.
    catalogId: 'particle-cannon-support-registry',
    isHeavy: true,
    damageDivisor: 3,
    ammoType: '',
    special: ['energy', 'support'],
    secondaryRatio: 3,
  },
];

function view(option: EditorWeapon): IInfantryWeaponEntry {
  const weapon = findCatalogInfantryWeapon(option.catalogId);
  if (weapon?.id !== option.catalogId)
    throw new Error(
      `Editor infantry weapon ${option.id} names no catalog infantry weapon ${option.catalogId}`,
    );
  return {
    ...option,
    infantryDamage: weapon.infantryDamage,
    rangeShort: weapon.shortRange,
    rangeMedium: weapon.mediumRange,
    rangeLong: weapon.longRange,
    heat: weapon.heat,
  };
}

let table: readonly IInfantryWeaponEntry[] | undefined;
let tableCatalog: ReturnType<typeof loadEquipmentCatalog> | undefined;

/**
 * All infantry weapons available for primary and secondary selection, read
 * from the catalog; rebuilt when the catalog is replaced or reset.
 */
export function getInfantryWeaponTable(): readonly IInfantryWeaponEntry[] {
  const catalog = loadEquipmentCatalog();
  if (!table || tableCatalog !== catalog) {
    table = EDITOR_WEAPONS.map(view);
    tableCatalog = catalog;
  }
  return table;
}

// ============================================================================
// Lookup helpers
// ============================================================================

/**
 * Fast lookup by weapon ID.
 * Returns undefined if the ID is not in the table.
 */
export function findWeaponById(id: string): IInfantryWeaponEntry | undefined {
  return getInfantryWeaponTable().find((w) => w.id === id);
}

/**
 * Return all weapons that are legal as a primary weapon for a given
 * isHeavy constraint. Foot/Jump platoons may not use heavy primaries.
 */
export function getPrimaryWeaponOptions(
  allowHeavy: boolean,
): readonly IInfantryWeaponEntry[] {
  const all = getInfantryWeaponTable();
  return allowHeavy ? all : all.filter((w) => !w.isHeavy);
}
