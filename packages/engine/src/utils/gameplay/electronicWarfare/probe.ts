/**
 * How far a unit's active probe reaches, whether it comes from equipment, the
 * Improved Sensors quirk, a pilot ability or an implant: the one owner of
 * MegaMek 48fcb2f64a1b Entity.java:6913-7015 `getBAPRange`. ECM is not asked
 * here; a reader that cares looks along its own line. Not represented: the
 * one hex of an EI cockpit.
 */
import type { IUnitGameState } from '@/types/gameplay';

import type { IActiveProbeMount } from './types';

import { normalizeEquipmentText } from '../gameState/criticalHitPayloadPredicates';
import { infantryKind } from '../infantry/identity';
import { hasQuirk } from '../quirkModifiers/catalog';
import { unitAbilityIds } from '../spaModifiers/canonicalize';
import { hasSPA } from '../spaModifiers/catalog';
import { workingActiveProbes } from './fromUnits';

/** Entity.java:6975-6999: what each probe reaches on its own. */
function mountRange({ type, sourceEquipmentId }: IActiveProbeMount): number {
  const name = normalizeEquipmentText(sourceEquipmentId);
  if (name.includes('improvedsensors')) return 2;
  if (name.includes('isbalight')) return 4;
  if (name.includes('clbalight')) return 5;
  switch (type) {
    case 'bloodhound':
      return 8;
    case 'clan-active-probe':
    case 'watchdog-cews':
    case 'nova-cews':
      return 5;
    case 'light-active-probe':
      return 3;
    default:
      return 4;
  }
}

/** The reach in hexes; 0 for a unit with no working probe of any kind. */
export function probeRange(unit: IUnitGameState): number {
  if (unit.destroyed || unit.shutdown === true) return 0;
  const abilities = unitAbilityIds(unit);
  const has = (id: string): boolean => hasSPA(abilities, id);

  // Sensory implants (Entity.java:6924-6949).
  const enhanced = has('enh_mm_implants');
  const multiModal = enhanced || has('mm_implants');
  const basic = has('cyber_imp_audio') || has('cyber_imp_visual');
  const infantry =
    infantryKind({
      unitType: unit.unitType,
      combatStateKind: unit.combatState?.kind,
    }) === 'platoon';
  const implanted =
    ((basic || multiModal) && infantry) ||
    (multiModal && (has('vdni') || has('bvdni')));
  const implantAlone = implanted ? (enhanced ? 3 : 2) : 0;
  const implantBonus = implanted && multiModal ? (enhanced ? 2 : 1) : 0;

  // The quirk is worth 2 more beside a probe (Entity.java:6951-6966).
  const quirk = hasQuirk(unit.unitQuirks ?? [], 'imp_sensors');
  const eagleEyes = has('eagle_eyes') ? 1 : 0;

  const [mount] = workingActiveProbes(unit);
  if (mount) {
    return mountRange(mount) + implantBonus + (quirk ? 2 : 0) + eagleEyes;
  }
  const quirkAlone = quirk ? (unit.clanSensors ? 5 : 4) : 0;
  return implantAlone + quirkAlone + eagleEyes;
}
