import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { Select } from '@/components/ui/Input';
import { Stepper } from '@/components/ui/Stepper';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { isHardenedArmor } from '@/utils/construction/mechMovement';
import { MAX_ENGINE_RATING } from '@/utils/construction/mechWalkRange';
import {
  JumpJetType,
  jumpsAsFarAsItRuns,
  JUMP_JET_DEFINITIONS,
  calculateRunMP,
} from '@/utils/construction/movementCalculations';
import { formatTons } from '@/utils/formatting';
import { plural } from '@/utils/formatting/plural';
import { getEffectiveWalkMP } from '@/utils/gameplay/movement/calculations';

import type {
  StructureEnhancementOption,
  StructureTabCalculations,
} from './StructureTabViewTypes';

import { customizerStyles as cs } from '../styles';
import {
  STRUCTURE_CARD,
  STRUCTURE_CONTROL_WIDTH,
  STRUCTURE_HELP,
  STRUCTURE_META,
  STRUCTURE_READONLY_FIELD,
  STRUCTURE_READONLY_ROW,
  STRUCTURE_READONLY_SPACER,
  STRUCTURE_ROW_GRID,
  STRUCTURE_ROW_LABEL,
  STRUCTURE_ROW_STACK,
} from './StructureTabRowLayout';

/** "→ 3 final": the resulting value after the base setting is applied. */
function FinalValue({
  name,
  children,
}: {
  readonly name: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <span
      className="inline-flex items-baseline gap-1.5 tabular-nums"
      title={`Final ${name}`}
    >
      <span className="text-text-theme-muted" aria-hidden="true">
        →
      </span>
      <span className={`text-sm font-semibold ${cs.text.value}`}>
        {children}
      </span>
      <span className={cs.text.secondary}>final</span>
    </span>
  );
}

interface StructureTabMovementSectionProps {
  readonly readOnly: boolean;
  readonly walkMP: number;
  readonly runMP: number;
  readonly armorType?: string;
  readonly walkMPRange: { min: number; max: number };
  readonly maxJumpMP: number;
  readonly maxRunMP?: number;
  readonly jumpMP: number;
  readonly jumpJetType: JumpJetType;
  readonly enhancement: MovementEnhancementType | null;
  readonly enhancementOptions: readonly StructureEnhancementOption[];
  readonly tonnage: number;
  readonly calculations: StructureTabCalculations;
  readonly handleWalkMPChange: (newWalkMP: number) => void;
  readonly handleJumpMPChange: (newJumpMP: number) => void;
  readonly handleJumpJetTypeChange: (
    e: React.ChangeEvent<HTMLSelectElement>,
  ) => void;
  readonly handleEnhancementChange: (
    e: React.ChangeEvent<HTMLSelectElement>,
  ) => void;
}

export function StructureTabMovementSection({
  readOnly,
  walkMP,
  runMP,
  armorType,
  walkMPRange,
  maxJumpMP,
  maxRunMP,
  jumpMP,
  jumpJetType,
  enhancement,
  enhancementOptions,
  tonnage,
  calculations,
  handleWalkMPChange,
  handleJumpMPChange,
  handleJumpJetTypeChange,
  handleEnhancementChange,
}: StructureTabMovementSectionProps): React.ReactElement {
  // Compute the canonical TSM-active walk / run preview for the tooltip.
  // `getEffectiveWalkMP` is the single source of truth for the combined
  // TSM bonus + heat-induced movement penalty (per the heat-management
  // spec's "TSM Walk-MP Combined With Heat Penalty" requirement). Sample
  // at heat 9 — the TSM activation threshold — so the tooltip surfaces
  // the canonical "TSM active" walk MP rather than embedding the
  // arithmetic inline.
  const tsmEffectiveWalkMP = getEffectiveWalkMP(walkMP, 9, true);
  const tsmEffectiveRunMP = calculateRunMP(tsmEffectiveWalkMP, armorType);
  const hardenedNote = isHardenedArmor(armorType) ? ' − 1 hardened armor' : '';
  // A partial wing jumps further than the jets the control sets.
  const wingMP = calculations.totalJumpMP - calculations.jumpMP;
  const jumpLabel = wingMP > 0 ? 'Jump Jets' : 'Jump MP';

  return (
    <div className={`${cs.panel.main} ${STRUCTURE_CARD}`}>
      <div className="border-border-theme mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b pb-3">
        <h3 className={cs.text.cardTitle}>Mobility</h3>
        <p className={`${cs.text.secondary} m-0`}>
          Base settings and derived movement limits
        </p>
      </div>

      <div className={STRUCTURE_ROW_STACK}>
        <div className={STRUCTURE_ROW_GRID}>
          <label className={STRUCTURE_ROW_LABEL} htmlFor="walk-mp">
            Walk MP
          </label>
          <Stepper
            id="walk-mp"
            label="Walk MP"
            value={walkMP}
            min={walkMPRange.min}
            max={walkMPRange.max}
            disabled={readOnly}
            describedBy="walk-mp-help"
            className={STRUCTURE_CONTROL_WIDTH}
            onChange={handleWalkMPChange}
            onInput={(raw) =>
              handleWalkMPChange(parseInt(raw, 10) || walkMPRange.min)
            }
          />
          <div className={STRUCTURE_META}>
            <FinalValue name="Walk MP">{walkMP}</FinalValue>
          </div>
          <p id="walk-mp-help" className={`${STRUCTURE_HELP} m-0`}>
            {`Range ${walkMPRange.min}–${walkMPRange.max} for a ${formatTons(tonnage, 0)} 'Mech (max engine ${MAX_ENGINE_RATING}).`}
          </p>
        </div>

        <div className={STRUCTURE_ROW_GRID}>
          <span className={STRUCTURE_ROW_LABEL}>Run MP</span>
          {/* Derived, not editable: a locked, recessed read-only well the
              size of a stepper's value field, with no - and + buttons. */}
          <div className={STRUCTURE_READONLY_ROW}>
            <span aria-hidden="true" className={STRUCTURE_READONLY_SPACER} />
            <output
              aria-label="Run MP"
              aria-describedby="run-mp-help"
              className={STRUCTURE_READONLY_FIELD}
            >
              <AppIcon
                name="lock"
                size="inline"
                aria-hidden="true"
                className="text-text-theme-secondary"
              />
              {runMP}
            </output>
            <span aria-hidden="true" className={STRUCTURE_READONLY_SPACER} />
          </div>
          <div className={STRUCTURE_META}>
            <FinalValue name="Run MP">
              {runMP}
              {maxRunMP && (
                <span
                  className="text-text-theme-primary ml-1.5 cursor-help font-bold"
                  title={
                    enhancement === MovementEnhancementType.MASC
                      ? `MASC Sprint: Walk ${walkMP} × 2${hardenedNote} = ${maxRunMP}`
                      : enhancement === MovementEnhancementType.TSM
                        ? `TSM at 9+ heat: effective Walk ${tsmEffectiveWalkMP} (base ${walkMP} + 2 TSM − 1 heat), Run ${tsmEffectiveRunMP}`
                        : enhancement === MovementEnhancementType.SUPERCHARGER
                          ? `Supercharger Sprint: Walk ${walkMP} × 2${hardenedNote} = ${maxRunMP}`
                          : `Enhanced max: ${maxRunMP}`
                  }
                >
                  [{maxRunMP}]
                </span>
              )}
            </FinalValue>
          </div>
          <p id="run-mp-help" className={`${STRUCTURE_HELP} m-0`}>
            Follows Walk MP; it is not set directly.
          </p>
        </div>

        <div className={STRUCTURE_ROW_GRID}>
          <label className={STRUCTURE_ROW_LABEL} htmlFor="jump-mp">
            {jumpLabel}
          </label>
          <Stepper
            id="jump-mp"
            label={jumpLabel}
            value={jumpMP}
            min={0}
            max={maxJumpMP}
            disabled={readOnly}
            describedBy="jump-mp-help"
            className={STRUCTURE_CONTROL_WIDTH}
            onChange={handleJumpMPChange}
            onInput={(raw) => handleJumpMPChange(parseInt(raw, 10) || 0)}
          />
          <div className={STRUCTURE_META}>
            <FinalValue name="Jump MP">{calculations.totalJumpMP}</FinalValue>
          </div>
          <p id="jump-mp-help" className={`${STRUCTURE_HELP} m-0`}>
            Max {maxJumpMP} (
            {jumpsAsFarAsItRuns(jumpJetType) ? 'run speed' : 'walk speed'}
            ).
            {jumpMP > 0 &&
              ` Jump jets: ${formatTons(calculations.jumpJetWeight)} / ${plural(calculations.jumpJetSlots, 'slot')}.`}
            {wingMP > 0 && ` Partial Wing: +${wingMP} MP.`}
          </p>
        </div>

        <div className={STRUCTURE_ROW_GRID}>
          <label className={STRUCTURE_ROW_LABEL} htmlFor="jump-type">
            Jump Type
          </label>
          {/* Stays usable with no jump jets, but reads as secondary until
              a Jump MP is set. */}
          <Select
            variant="compact"
            id="jump-type"
            className={`${STRUCTURE_CONTROL_WIDTH} ${jumpMP === 0 ? 'text-text-theme-secondary' : ''}`}
            disabled={readOnly}
            aria-describedby={jumpMP === 0 ? 'jump-type-help' : undefined}
            value={jumpJetType}
            onChange={handleJumpJetTypeChange}
            options={JUMP_JET_DEFINITIONS.filter(
              (def) => def.type !== JumpJetType.MECHANICAL,
            ).map((def) => ({ value: def.type, label: def.name }))}
          />
          {jumpMP === 0 && (
            <p id="jump-type-help" className={`${STRUCTURE_HELP} m-0`}>
              No jump jets installed
            </p>
          )}
        </div>

        <div className={STRUCTURE_ROW_GRID}>
          <label className={STRUCTURE_ROW_LABEL} htmlFor="movement-enhancement">
            Enhancement
          </label>
          <Select
            variant="compact"
            className={STRUCTURE_CONTROL_WIDTH}
            disabled={readOnly}
            id="movement-enhancement"
            aria-label="Movement Enhancement"
            value={enhancement ?? ''}
            onChange={handleEnhancementChange}
            options={enhancementOptions.map((opt) => ({
              value: opt.value ?? '',
              label: opt.label,
            }))}
          />
          {enhancement && (
            <p className={`${STRUCTURE_HELP} m-0`}>
              {enhancement === MovementEnhancementType.MASC &&
                'Sprint = Walk × 2 when activated. Risk of leg damage on failed roll.'}
              {enhancement === MovementEnhancementType.TSM && (
                <>
                  Activates at 9+ heat: +2 Walk MP, but -1 from heat penalty =
                  net +1 MP.
                  <br />
                  <span className="text-accent">
                    Doubles physical attack damage.
                  </span>
                </>
              )}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
