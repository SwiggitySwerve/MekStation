import type { CSSProperties } from 'react';

import { EquipmentCategory } from '@/types/equipment';
import {
  getEquipmentSurfaceClasses,
  isHeatSinkName,
} from '@/utils/colors/equipmentColors';
import {
  classifySystemComponent,
  getSlotColorClasses,
  type SystemComponentType,
} from '@/utils/colors/slotColors';
import { getSlotFill } from '@/utils/colors/slotFills';
import { abbreviateEquipmentName } from '@/utils/equipment/equipmentNameAbbreviations';

import type { SlotContent } from './criticalSlotTypes';

import styles from '../CustomizerWorkbench.module.css';

/** The spoken name of one slot, numbered from 1. */
export function getSlotAriaLabel(slot: SlotContent): string {
  return slot.name
    ? `Slot ${slot.index + 1}: ${slot.name}`
    : `Empty slot ${slot.index + 1}`;
}

/** Readable mouse targets on desktop; phones and touch pointers keep 44px rows. */
export function getSlotSizeClasses(compact: boolean): string {
  return `min-h-11 px-2 py-1 text-sm lg:pointer-fine:min-h-[30px] lg:pointer-fine:py-0 ${compact ? 'lg:pointer-fine:px-1' : ''}`;
}

/**
 * The owner's category or family hue (the token in its `border-l-<token>`
 * accent class) as `--critical-slot-color` for the bar and patterns, and that
 * token's fill (slotFills.ts) as `--critical-slot-fill`. The slot and its
 * colour-key chip both read these.
 */
export function getSlotColorStyleFromClasses(
  classes: string,
): CSSProperties | undefined {
  const token = /border-l-([a-z]+-\d+)/.exec(classes)?.[1];
  if (!token) return undefined;
  const fill = getSlotFill(token);
  return {
    '--critical-slot-color': `var(--color-${token})`,
    ...(fill ? { '--critical-slot-fill': fill } : {}),
  } as CSSProperties;
}

export function getSlotColorStyle(
  slot: SlotContent,
): CSSProperties | undefined {
  return slot.name
    ? getSlotColorStyleFromClasses(getSlotContentClasses(slot))
    : undefined;
}

export function isMultiSlotEquipment(slot: SlotContent): boolean {
  return slot.type === 'equipment' && (slot.totalSlots ?? 1) > 1;
}

export function isSlotContinuation(slot: SlotContent): boolean {
  return isMultiSlotEquipment(slot) && slot.isFirstSlot === false;
}

/** Fixed systems are tinted in their family hue; rows sit flush. */
export function getSystemSlotClasses(type: SystemComponentType): string {
  return type !== 'structure' && type !== 'armor' && type !== 'empty'
    ? `${getSlotColorClasses(type)} ${styles.criticalFixedSlot} ${styles.criticalTintedSlot}`
    : getSlotColorClasses(type);
}

/** Ammunition adds stripes to its weapon's fill; every other category is solid. */
function getEquipmentPatternClass(category: EquipmentCategory): string {
  return category === EquipmentCategory.AMMUNITION ? styles.criticalAmmo : '';
}

/**
 * Equipment is tinted in its category hue. Ammunition takes its weapon's
 * colour and adds stripes.
 */
export function getEquipmentSlotClasses(
  category: EquipmentCategory,
  name: string,
): string {
  return `${getEquipmentSurfaceClasses(category, name)} ${styles.criticalTintedSlot} ${getEquipmentPatternClass(category)}`;
}

/** Join adjacent occupied rows without removing their individual hit targets. */
export function getMergedSlotClasses(slot: SlotContent): string {
  if (!isMultiSlotEquipment(slot)) return '';
  return `${styles.criticalMergedSlot} ${isSlotContinuation(slot) ? styles.criticalMergedContinuation : styles.criticalMergedFirst} ${slot.isLastSlot ? styles.criticalMergedLast : ''}`;
}

export function getSlotContentClasses(slot: SlotContent): string {
  if (slot.type === 'system' && slot.name) {
    return getSystemSlotClasses(classifySystemComponent(slot.name));
  }
  if (slot.type === 'equipment' && slot.name) {
    return getEquipmentSlotClasses(slot.category, slot.name);
  }
  return 'bg-transparent border-border-theme-strong/60 border-dashed text-text-theme-muted';
}

export function getSlotStateClasses(
  slot: SlotContent,
  isAssignable: boolean,
  isDragOver: boolean,
): string {
  if (isDragOver) {
    return slot.type === 'empty' && isAssignable
      ? 'bg-green-700 border-green-400 text-white scale-[1.02]'
      : 'bg-red-950/70 border-red-400 text-red-100';
  }
  if (isAssignable && slot.type === 'empty') {
    return 'bg-amber-500/10 border-amber-400/70 text-amber-100';
  }
  return getSlotContentClasses(slot);
}

export function getOccupiedSpanClasses(slot: SlotContent): string {
  if (!isMultiSlotEquipment(slot)) return '';
  return [
    'absolute right-0 w-1.5 border-r-2 border-current opacity-70',
    slot.isFirstSlot ? 'top-0 rounded-tr-sm border-t-2' : '-top-2',
    slot.isLastSlot ? 'bottom-0 rounded-br-sm border-b-2' : '-bottom-2',
  ].join(' ');
}

export function getSlotDisplayName(slot: SlotContent): string {
  if (slot.type === 'empty') return 'Available';
  if (isSlotContinuation(slot)) return '';
  if (!slot.name) return '';
  return isHeatSinkName(slot.name)
    ? slot.name
    : abbreviateEquipmentName(slot.name);
}

export function getSingleSlotDisplayName(
  slot: SlotContent,
  isOmni: boolean,
): string {
  const name = getSlotDisplayName(slot);
  return !isOmni || slot.type !== 'equipment' || isSlotContinuation(slot)
    ? name
    : `${name}${slot.isOmniPodMounted ? ' (Pod)' : ' (Fixed)'}`;
}
