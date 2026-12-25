/**
 * Color Legend Component
 *
 * Collapsible color reference panel explaining the color system.
 */

import React, { useId, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import {
  EQUIPMENT_CATEGORY_COLORS,
  getEquipmentSurfaceClasses,
  HEATSINK_COLORS,
  isHeatSinkName,
} from '@/utils/colors/equipmentColors';
import {
  getSlotColorClasses,
  SystemComponentType,
} from '@/utils/colors/slotColors';
import { TECH_BASE_COLORS } from '@/utils/colors/techBaseColors';

import {
  getEquipmentSlotClasses,
  getSlotColorStyleFromClasses,
  getSystemSlotClasses,
} from '../critical-slots/SlotVisualHelpers';
import styles from '../CustomizerWorkbench.module.css';

/** What decides an item's colour. */
export interface ColouredItem {
  readonly category: EquipmentCategory;
  readonly name: string;
}

interface ColorLegendProps {
  /** Initially expanded */
  defaultExpanded?: boolean;
  /** Additional CSS classes */
  className?: string;
  /** Show the categories used by this unit inline on desktop. */
  equipment?: readonly ColouredItem[];
}

interface ColorSwatchProps {
  bgClass: string;
  label: string;
  compact?: boolean;
  /** Inline key group: equipment categories or fixed systems. */
  group?: 'equipment' | 'systems';
}

// Keep the empty-slot pattern legible at legend scale.
const EMPTY_SWATCH_CLASSES = styles.criticalLegendEmptyChip;

/** Fixed systems with a family accent, in the order the slots read. */
const FIXED_SYSTEM_FAMILIES: { type: SystemComponentType; label: string }[] = [
  { type: 'engine', label: 'Engine' },
  { type: 'gyro', label: 'Gyro' },
  { type: 'actuator', label: 'Actuators' },
  { type: 'cockpit', label: 'Cockpit / Life Support / Sensors' },
];

/** A miniature slot: the slot's own fill, bar and pattern classes. */
function slotBarChip(slotClasses: string): string {
  return `${styles.criticalLegendSlotChip} ${slotClasses}`;
}

/**
 * Ammunition takes its weapon's colour, so the key shows the stripes on the
 * neutral ammunition fill rather than one weapon's colour.
 */
const AMMO_KEY = {
  label: 'Ammo (Striped)',
  slotClasses: `${getEquipmentSurfaceClasses(EquipmentCategory.AMMUNITION, '')} ${styles.criticalTintedSlot} ${styles.criticalAmmo}`,
};

function ColorSwatch({
  bgClass,
  label,
  compact = false,
  group,
}: ColorSwatchProps) {
  return (
    <div
      className={`flex min-w-0 items-center gap-1 ${compact ? 'whitespace-nowrap' : ''}`}
      data-legend-group={group}
    >
      <div
        aria-hidden="true"
        className={`${styles.criticalLegendBar} border-border-theme-strong shrink-0 rounded-sm border ${bgClass}`}
        style={getSlotColorStyleFromClasses(bgClass)}
      />
      <span className="text-text-theme-primary text-[13px]">{label}</span>
    </div>
  );
}

/**
 * Collapsible color reference panel
 */
export function ColorLegend({
  defaultExpanded = false,
  className = '',
  equipment,
}: ColorLegendProps): React.ReactElement {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const panelId = useId();
  // One entry per label, styled exactly as its slots are.
  const inlineColors = new Map(
    equipment?.map(({ category, name }) => {
      if (category === EquipmentCategory.AMMUNITION)
        return [AMMO_KEY.label, AMMO_KEY.slotClasses];
      const { label } = isHeatSinkName(name)
        ? HEATSINK_COLORS
        : EQUIPMENT_CATEGORY_COLORS[category];
      return [label, getEquipmentSlotClasses(category, name)];
    }),
  );

  const equipmentTypes = [
    ...(Object.keys(EQUIPMENT_CATEGORY_COLORS) as EquipmentCategory[]).map(
      (category) =>
        category === EquipmentCategory.AMMUNITION
          ? AMMO_KEY
          : {
              label: EQUIPMENT_CATEGORY_COLORS[category].label,
              slotClasses: `${getEquipmentSurfaceClasses(category, '')} ${styles.criticalTintedSlot}`,
            },
    ),
    {
      label: 'Heat Sinks',
      slotClasses: getEquipmentSlotClasses(
        EquipmentCategory.MISC_EQUIPMENT,
        HEATSINK_COLORS.label,
      ),
    },
  ];

  const techBases = [
    { techBase: TechBase.INNER_SPHERE, label: 'Inner Sphere' },
    { techBase: TechBase.CLAN, label: 'Clan' },
  ];

  return (
    <div className={`bg-surface-base relative ${className}`}>
      {equipment && (
        <div
          role="group"
          aria-label="Colour key"
          className="hidden flex-wrap items-center justify-end gap-x-2.5 gap-y-0.5 py-1 sm:flex"
        >
          {/* Two balanced rows, one per group: the unit's equipment
              categories, then (after a full-width line break, which adds a
              second 2px row gap) the fixed systems and Empty. Swatches stay direct children of the key so
              each item is one swatch + label. */}
          {[...inlineColors].map(([label, slotClasses]) => (
            <ColorSwatch
              key={label}
              compact
              group="equipment"
              label={label}
              bgClass={slotBarChip(slotClasses)}
            />
          ))}
          {/* Empty, so there is nothing to announce. */}
          <div className="h-0 basis-full" data-testid="colour-key-row-break" />
          {FIXED_SYSTEM_FAMILIES.map(({ type, label }) => (
            <ColorSwatch
              key={type}
              compact
              group="systems"
              label={label}
              bgClass={slotBarChip(getSystemSlotClasses(type))}
            />
          ))}
          <ColorSwatch
            compact
            group="systems"
            label="Empty"
            bgClass={EMPTY_SWATCH_CLASSES}
          />
        </div>
      )}
      <button
        type="button"
        aria-expanded={isExpanded}
        aria-controls={panelId}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setIsExpanded(false);
        }}
        onClick={() => setIsExpanded(!isExpanded)}
        // Boxed like the toolbar buttons beside it (secondary border and
        // fill, cream text), not bare text with a chevron.
        className={`text-text-theme-primary border-border-theme bg-surface-raised hover:bg-border-theme focus-visible:outline-accent flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border !px-3 !py-0 text-sm transition-colors focus-visible:outline-2 max-sm:gap-1 max-sm:!px-1 ${equipment ? 'sm:hidden' : ''}`}
      >
        <span className="font-medium sm:whitespace-nowrap">Colour Key</span>
        <span
          className={`transform transition-transform ${isExpanded ? 'rotate-180' : ''}`}
        >
          <AppIcon name="chevron-down" size="inline" aria-hidden="true" />
        </span>
      </button>

      {isExpanded && (
        <div
          id={panelId}
          className={`border-border-theme bg-surface-base absolute top-full right-0 z-20 max-h-[60dvh] w-[32rem] max-w-[calc(100vw-2rem)] space-y-4 overflow-y-auto rounded-lg border p-3 shadow-xl ${equipment ? 'sm:hidden' : ''}`}
        >
          <p className="text-text-theme-secondary text-xs">
            Each slot is tinted in its equipment category or system colour, with
            a matching bar. Ammunition takes its weapon&apos;s colour with
            stripes, and dashed outlines are empty or unhittable.
          </p>
          {/* System Components */}
          <div>
            <h4 className="text-text-theme-secondary mb-2 text-xs font-semibold uppercase">
              System Components
            </h4>
            <div className="grid grid-cols-2 gap-1">
              {FIXED_SYSTEM_FAMILIES.map(({ type, label }) => (
                <ColorSwatch
                  key={type}
                  bgClass={slotBarChip(getSystemSlotClasses(type))}
                  label={label}
                />
              ))}
              <ColorSwatch
                bgClass={getSlotColorClasses('structure')}
                label="Endo / Ferro (Unhittable)"
              />
              <ColorSwatch bgClass={EMPTY_SWATCH_CLASSES} label="Empty Slot" />
            </div>
          </div>

          {/* Equipment Types */}
          <div>
            <h4 className="text-text-theme-secondary mb-2 text-xs font-semibold uppercase">
              Equipment Types
            </h4>
            <div className="grid grid-cols-2 gap-1">
              {equipmentTypes.map(({ label, slotClasses }) => (
                <ColorSwatch
                  key={label}
                  bgClass={slotBarChip(slotClasses)}
                  label={label}
                />
              ))}
            </div>
          </div>

          {/* Tech Base */}
          <div>
            <h4 className="text-text-theme-secondary mb-2 text-xs font-semibold uppercase">
              Tech Base
            </h4>
            <div className="grid grid-cols-2 gap-1">
              {techBases.map(({ techBase, label }) => (
                <ColorSwatch
                  key={techBase}
                  bgClass={TECH_BASE_COLORS[techBase].bg}
                  label={label}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
