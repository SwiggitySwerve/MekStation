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
 * `techBase` is rendered read-only: only BattleArmor and Infantry stores have
 * a `setTechBase` action, and editing tech base after construction is a
 * deeper change than this panel covers. Weight-bearing families supply their
 * own Structure field so Overview cannot bypass its limits or refusal messages.
 */

import React from 'react';

import { Input, Select } from '@/components/ui/Input';
import { ALL_RULES_LEVELS, RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';

import {
  DerivedValue,
  EditorCard,
  ReadOnlyNotice,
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
  /** Rules / tech level. */
  rulesLevel: RulesLevel;
  /** Tech base — rendered read-only (see file header). */
  techBase: TechBase;
  /** The same control used in the family’s Structure tab. */
  tonnageField?: React.ReactElement;

  // --- Change callbacks ---
  onChassisChange: (chassis: string) => void;
  onModelChange: (model: string) => void;
  onMulIdChange: (mulId: string) => void;
  onYearChange: (year: number) => void;
  onRulesLevelChange: (rulesLevel: RulesLevel) => void;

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
  techBase,
  tonnageField,
  onChassisChange,
  onModelChange,
  onMulIdChange,
  onYearChange,
  onRulesLevelChange,
  readOnly = false,
  className = '',
}: NonMechIdentityPanelProps): React.ReactElement {
  return (
    <div
      className={`space-y-6 p-4 ${className}`}
      data-testid="non-mech-identity-panel"
    >
      <EditorCard title="Basic Information">
        <div className={cs.layout.formStack}>
          {/* Chassis / Model / MUL ID */}
          <div className={cs.layout.threeColumn}>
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
          </div>

          {/* Year / Tech Level / Tonnage-or-TechBase */}
          <div className={cs.layout.threeColumn}>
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
              onChange={(e) => onRulesLevelChange(e.target.value as RulesLevel)}
              disabled={readOnly}
              options={ALL_RULES_LEVELS.map((level) => ({
                value: level,
                label: level,
              }))}
            />
            {tonnageField}
            <DerivedValue label="Tech Base" data-testid="non-mech-tech-base">
              {techBase}
            </DerivedValue>
          </div>
        </div>
      </EditorCard>

      {readOnly && <ReadOnlyNotice unit="unit" />}
    </div>
  );
}
