/**
 * NonMechIdentityPanel — shared, store-free Overview editor for non-mech units
 *
 * Every non-mech store (Vehicle / Aerospace / BattleArmor / Infantry /
 * ProtoMech) exposes the same unit-identity surface: `chassis`, `model`,
 * `mulId`, `year`, `rulesLevel` and `techBase`, plus `tonnage` on the
 * weight-bearing types. This component is the single presentational editor
 * for that surface — it takes plain values and change callbacks as props and
 * holds NO store reference, so it can be unit-tested in isolation and reused
 * by every per-type Overview wrapper.
 *
 * `techBase` can be chosen where the store has a `setTechBase` action (Battle
 * Armor and infantry) and is a plain value elsewhere. The tonnage is a plain
 * value too: it is set on the Structure tab, beside what it limits.
 */

import React from 'react';

import type { SourceRulesLevel } from '@/utils/construction/unitTechnologyDecoder';

import { Input, Select } from '@/components/ui/Input';
import { ALL_RULES_LEVELS } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';

import {
  DerivedValue,
  EditorCard,
  FieldGrid,
  ReadOnlyNotice,
  SetOnTab,
} from '../shared/EditorParts';
import { customizerStyles as cs } from '../styles';

// =============================================================================
// Types
// =============================================================================

export interface NonMechIdentityPanelProps {
  /** Human label for the unit-type family (e.g. "Vehicle", "Infantry"). */
  unitTypeLabel: string;

  // --- Identity values ---
  /** Unit chassis name. */
  chassis: string;
  /** Unit model designation. */
  model: string;
  /** Master Unit List id (string so the `-1` custom-unit sentinel survives). */
  mulId: string;
  /** Introduction year. */
  year: number;
  /** Rules / tech level shown; may be the loaded Unofficial. */
  rulesLevel: SourceRulesLevel;
  /** The levels the select offers (`offeredRulesLevels`); official by default. */
  rulesLevels?: readonly SourceRulesLevel[];
  techBase: TechBase;
  /** Tons, on the weight-bearing types. */
  tonnage?: number;

  // --- Change callbacks ---
  onChassisChange: (chassis: string) => void;
  onModelChange: (model: string) => void;
  onMulIdChange: (mulId: string) => void;
  onYearChange: (year: number) => void;
  onRulesLevelChange: (rulesLevel: SourceRulesLevel) => void;
  /** Without it the tech base is a plain value. */
  onTechBaseChange?: (techBase: TechBase) => void;

  /** Read-only mode — disables every input. */
  readOnly?: boolean;
  /** Optional extra CSS classes. */
  className?: string;
}

// =============================================================================
// Component
// =============================================================================

/**
 * Renders the shared "Basic Information" panel for a non-mech unit. Purely
 * presentational — every value and setter is a prop.
 */
export function NonMechIdentityPanel({
  unitTypeLabel,
  chassis,
  model,
  mulId,
  year,
  rulesLevel,
  rulesLevels = ALL_RULES_LEVELS,
  techBase,
  tonnage,
  onChassisChange,
  onModelChange,
  onMulIdChange,
  onYearChange,
  onRulesLevelChange,
  onTechBaseChange,
  readOnly = false,
  className = '',
}: NonMechIdentityPanelProps): React.ReactElement {
  return (
    <div
      className={`space-y-6 ${className}`}
      data-testid="non-mech-identity-panel"
    >
      <EditorCard title="Basic Information">
        <FieldGrid>
          <Input
            variant="compact"
            type="text"
            id="nonMechChassis"
            label="Chassis"
            value={chassis}
            onChange={(e) => onChassisChange(e.target.value)}
            disabled={readOnly}
            placeholder="New"
          />
          <Input
            variant="compact"
            type="text"
            id="nonMechModel"
            label="Model"
            value={model}
            onChange={(e) => onModelChange(e.target.value)}
            disabled={readOnly}
            placeholder={unitTypeLabel}
          />
          <Input
            variant="compact"
            type="text"
            id="nonMechMulId"
            label="MUL ID"
            value={mulId}
            // Numbers and hyphens only; empty input collapses to the `-1`
            // sentinel used everywhere for non-canonical custom units.
            onChange={(e) =>
              onMulIdChange(e.target.value.replace(/[^0-9-]/g, '') || '-1')
            }
            disabled={readOnly}
            placeholder="-1"
          />
          <Input
            variant="compact"
            type="number"
            id="nonMechYear"
            label="Year"
            value={year}
            onChange={(e) => {
              const next = parseInt(e.target.value, 10);
              if (next > 0) onYearChange(next);
            }}
            disabled={readOnly}
            min={2000}
            max={3200}
            className={cs.input.noSpinners}
          />
          <Select
            variant="compact"
            id="nonMechRulesLevel"
            label="Tech Level"
            value={rulesLevel}
            onChange={(e) =>
              onRulesLevelChange(e.target.value as SourceRulesLevel)
            }
            disabled={readOnly}
            options={rulesLevels.map((level) => ({
              value: level,
              label: level,
            }))}
          />
          {onTechBaseChange ? (
            <Select
              variant="compact"
              label="Tech Base"
              value={techBase}
              onChange={(e) => onTechBaseChange(e.target.value as TechBase)}
              disabled={readOnly}
              options={[TechBase.INNER_SPHERE, TechBase.CLAN].map((base) => ({
                value: base,
                label: base,
              }))}
              data-testid="non-mech-tech-base"
            />
          ) : (
            <DerivedValue label="Tech Base" data-testid="non-mech-tech-base">
              {techBase}
            </DerivedValue>
          )}
          {tonnage !== undefined && (
            <DerivedValue
              label="Tonnage"
              note={<SetOnTab tab="Structure" />}
              data-testid="non-mech-tonnage"
            >
              {/* Unrounded: small support units are built to the kilogram. */}
              {tonnage} t
            </DerivedValue>
          )}
        </FieldGrid>
      </EditorCard>

      {readOnly && <ReadOnlyNotice unit="unit" />}
    </div>
  );
}
