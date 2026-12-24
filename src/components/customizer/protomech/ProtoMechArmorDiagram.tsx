/**
 * ProtoMechArmorDiagram
 *
 * Compact per-type armor diagram for ProtoMech units.
 * Renders 5 standard locations (Head / Torso / Left Arm / Right Arm / Legs)
 * plus an optional Main Gun location when the unit has hasMainGun === true.
 *
 * Layout is intentionally compact so that a full point of 5 ProtoMechs can be
 * displayed side-by-side on a standard desktop viewport without horizontal
 * scroll (each diagram targets ≤ 200px wide).
 *
 * Per-location limits come from the construction owner using current topology
 * and original structure. Layout and silhouette fidelity remain separate.
 *
 * Shows the result only: the fields of the armor tab are the one place to edit.
 */

import React, { useMemo } from 'react';

import { useProtoMechStore } from '@/stores/useProtoMechStore';
import { ProtoMechLocation } from '@/types/construction/UnitLocation';
import { computeProtoArmorLimits } from '@/utils/construction/protomech';

import { ArmorLocationBlock } from '../armor/ArmorLocationBlock';

// =============================================================================
// Types
// =============================================================================

interface ProtoMechArmorDiagramProps {
  className?: string;
}

// Standard 5-location display order
const BASE_LOCATIONS: { loc: ProtoMechLocation; label: string }[] = [
  { loc: ProtoMechLocation.HEAD, label: 'Head' },
  { loc: ProtoMechLocation.TORSO, label: 'Torso' },
  { loc: ProtoMechLocation.LEFT_ARM, label: 'LA' },
  { loc: ProtoMechLocation.RIGHT_ARM, label: 'RA' },
  { loc: ProtoMechLocation.LEGS, label: 'Legs' },
];

// =============================================================================
// Component
// =============================================================================

/**
 * Compact ProtoMech armor diagram.
 *
 * Sized to work inside a 5-column flex row for full-point display.
 * Pip rows use 6px pips to stay narrow.
 */
export function ProtoMechArmorDiagram({
  className = '',
}: ProtoMechArmorDiagramProps): React.ReactElement {
  const tonnage = useProtoMechStore((s) => s.tonnage);
  const hasMainGun = useProtoMechStore((s) => s.hasMainGun);
  const chassisType = useProtoMechStore((s) => s.chassisType);
  const structure = useProtoMechStore((s) => s.structureByLocation);
  const armorByLocation = useProtoMechStore((s) => s.armorByLocation);
  const { byLocation: limits } = useMemo(
    () => computeProtoArmorLimits(tonnage, chassisType, hasMainGun, structure),
    [tonnage, chassisType, hasMainGun, structure],
  );

  const locations = hasMainGun
    ? [...BASE_LOCATIONS, { loc: ProtoMechLocation.MAIN_GUN, label: 'MG' }]
    : BASE_LOCATIONS;

  return (
    <div
      className={`bg-surface-base border-border-theme-subtle flex w-full max-w-[200px] flex-col gap-2 rounded-lg border p-3 ${className}`}
      data-testid="protomech-armor-diagram"
    >
      {/* Minimal ProtoMech silhouette */}
      <div className="flex justify-center">
        <svg viewBox="0 0 60 80" className="h-16 w-auto" aria-hidden="true">
          {/* Head */}
          <rect
            x="22"
            y="4"
            width="16"
            height="12"
            rx="3"
            className="fill-surface-raised stroke-border-theme"
            strokeWidth="1"
          />
          {/* Torso */}
          <rect
            x="18"
            y="18"
            width="24"
            height="22"
            rx="2"
            className="fill-surface-raised stroke-border-theme"
            strokeWidth="1"
          />
          {/* Left arm */}
          <rect
            x="8"
            y="20"
            width="8"
            height="18"
            rx="2"
            className="fill-surface-raised stroke-border-theme"
            strokeWidth="1"
          />
          {/* Right arm */}
          <rect
            x="44"
            y="20"
            width="8"
            height="18"
            rx="2"
            className="fill-surface-raised stroke-border-theme"
            strokeWidth="1"
          />
          {/* Legs */}
          <rect
            x="18"
            y="42"
            width="10"
            height="26"
            rx="2"
            className="fill-surface-raised stroke-border-theme"
            strokeWidth="1"
          />
          <rect
            x="32"
            y="42"
            width="10"
            height="26"
            rx="2"
            className="fill-surface-raised stroke-border-theme"
            strokeWidth="1"
          />
        </svg>
      </div>

      {/* Location blocks — compact column layout */}
      <div className="flex flex-col gap-2">
        {locations.map(({ loc, label }) => {
          const current = (armorByLocation as Record<string, number>)[loc] ?? 0;
          const max = limits[loc];

          return (
            <div key={loc} className="flex flex-col gap-0.5">
              <ArmorLocationBlock
                label={label}
                current={current}
                max={max}
                pipSize={6}
                accentClass="text-cyan-400"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
