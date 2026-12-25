import React from 'react';

import { Badge, Button } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  PilotExperienceLevel,
  IPilotSkills,
  PILOT_TEMPLATES,
  MIN_SKILL_VALUE,
  MAX_SKILL_VALUE,
  getPilotRating,
  GUNNERY_IMPROVEMENT_COSTS,
  PILOTING_IMPROVEMENT_COSTS,
} from '@/types/pilot';

import { CombatSkills } from '../CombatSkills';
import { SkillLevelBadge, skillTextClass } from '../SkillLevel';
import { WizardState, calculatePointCost } from './WizardTypes';

// =============================================================================
// SkillSlider
// =============================================================================

interface SkillSliderProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  improvementCosts: Record<number, number>;
}

export function SkillSlider({
  label,
  value,
  onChange,
  improvementCosts,
}: SkillSliderProps): React.ReactElement {
  const nextCost = improvementCosts[value];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-text-theme-primary text-sm font-medium">
          {label}
        </span>
        <div className="flex items-center gap-2">
          <span
            className={`text-2xl font-bold tabular-nums ${skillTextClass(value)}`}
          >
            {value}
          </span>
          <SkillLevelBadge value={value} />
        </div>
      </div>

      <div className="relative">
        <input
          type="range"
          aria-label={label}
          min={MIN_SKILL_VALUE}
          max={MAX_SKILL_VALUE}
          value={value}
          onChange={(e) => onChange(parseInt(e.target.value))}
          className="bg-surface-raised [&::-webkit-slider-thumb]:bg-accent [&::-webkit-slider-thumb]:shadow-accent/30 [&::-moz-range-thumb]:bg-accent h-2 w-full cursor-pointer appearance-none rounded-lg [&::-moz-range-thumb]:h-5 [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:cursor-pointer [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:shadow-lg [&::-webkit-slider-thumb]:transition-transform [&::-webkit-slider-thumb]:hover:scale-110"
        />

        <div className="mt-1 flex justify-between px-2">
          {Array.from(
            { length: MAX_SKILL_VALUE - MIN_SKILL_VALUE + 1 },
            (_, i) => (
              <div
                key={i}
                className={`h-1.5 w-0.5 rounded-full ${
                  i + MIN_SKILL_VALUE <= value
                    ? 'bg-accent'
                    : 'bg-border-theme-subtle'
                }`}
              />
            ),
          )}
        </div>
      </div>

      {nextCost && value > MIN_SKILL_VALUE && (
        <p className="text-text-theme-secondary text-xs">
          Cost to improve:{' '}
          <span className="text-accent font-medium">{nextCost} XP</span>
        </p>
      )}
    </div>
  );
}

// =============================================================================
// TemplateSelector
// =============================================================================

interface TemplateSelectorProps {
  selected: PilotExperienceLevel;
  onChange: (level: PilotExperienceLevel) => void;
}

function TemplateSelector({
  selected,
  onChange,
}: TemplateSelectorProps): React.ReactElement {
  const levels = Object.values(PilotExperienceLevel);

  return (
    <div className="grid grid-cols-2 gap-3">
      {levels.map((level) => {
        const template = PILOT_TEMPLATES[level];
        const isSelected = selected === level;

        return (
          <button
            key={level}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onChange(level)}
            className={`flex flex-col items-start rounded-lg border-2 p-4 text-left ${
              isSelected
                ? 'border-accent bg-accent/10'
                : 'border-border-theme-subtle bg-surface-raised/30 hover:border-border-theme'
            }`}
          >
            <div className="mb-2 flex w-full items-center justify-between">
              <h4
                className={`font-semibold ${isSelected ? 'text-accent' : 'text-text-theme-primary'}`}
              >
                {template.name}
              </h4>
              <span className="text-accent font-bold tabular-nums">
                {getPilotRating(template.skills)}
              </span>
            </div>
            <p className="text-text-theme-secondary mb-2 text-xs">
              {template.description}
            </p>
            {template.startingXp > 0 && (
              <Badge variant="amber" size="sm">
                +{template.startingXp} XP
              </Badge>
            )}
          </button>
        );
      })}
    </div>
  );
}

// =============================================================================
// PointCost
// =============================================================================

/** The XP the chosen skills cost over 4/5; nothing when they cost none. */
export function PointCost({
  skills,
}: {
  readonly skills: IPilotSkills;
}): React.ReactElement | null {
  const pointCost = calculatePointCost(skills);
  if (pointCost <= 0) return null;

  return (
    <p className="text-text-theme-secondary border-border-theme-subtle border-t pt-3 text-center text-sm">
      Total XP Investment:{' '}
      <span className="text-accent font-bold">{pointCost}</span>
    </p>
  );
}

// =============================================================================
// SkillsStep
// =============================================================================

interface SkillsStepProps {
  state: WizardState;
  onTemplateLevelChange: (level: PilotExperienceLevel) => void;
  onCustomSkillChange: (skill: keyof IPilotSkills, value: number) => void;
  onReroll: () => void;
}

export function SkillsStep({
  state,
  onTemplateLevelChange,
  onCustomSkillChange,
  onReroll,
}: SkillsStepProps): React.ReactElement {
  return (
    <div className="space-y-6">
      <h3 className="text-text-theme-primary text-center font-semibold">
        {state.mode === 'template' && 'Select Experience Level'}
        {state.mode === 'custom' && 'Configure Skills'}
        {state.mode === 'random' && 'Random Skills'}
      </h3>

      {state.mode === 'template' && (
        <TemplateSelector
          selected={state.templateLevel}
          onChange={onTemplateLevelChange}
        />
      )}

      {state.mode === 'custom' && (
        <div className="space-y-6">
          <SkillSlider
            label="Gunnery"
            value={state.customSkills.gunnery}
            onChange={(v) => onCustomSkillChange('gunnery', v)}
            improvementCosts={GUNNERY_IMPROVEMENT_COSTS}
          />
          <SkillSlider
            label="Piloting"
            value={state.customSkills.piloting}
            onChange={(v) => onCustomSkillChange('piloting', v)}
            improvementCosts={PILOTING_IMPROVEMENT_COSTS}
          />
          <CombatSkills skills={state.customSkills}>
            <PointCost skills={state.customSkills} />
          </CombatSkills>
        </div>
      )}

      {state.mode === 'random' && state.randomSkills && (
        <div className="space-y-4">
          <CombatSkills skills={state.randomSkills} title="Generated Skills" />

          <div className="flex justify-center">
            <Button
              variant="secondary"
              onClick={onReroll}
              leftIcon={<AppIcon name="refresh" size="inline" />}
            >
              Reroll
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
