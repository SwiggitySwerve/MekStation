import React, { useId } from 'react';

import { Input, Select } from '@/components/ui/Input';
import { BATTLEMECH_TONNAGE } from '@/services/construction/constructionConstants';
import {
  MECH_DESIGN_YEAR,
  UNIT_TEMPLATES,
  mechTemplateFor,
  type IMechTemplate,
} from '@/unit-editor/unitTemplates';
import {
  getWalkMPRange,
  STARTER_MAX_ENGINE_RATING,
} from '@/utils/construction/mechWalkRange';
import { calculateRunMP } from '@/utils/construction/movementCalculations';

const { min, max, step } = BATTLEMECH_TONNAGE;
const weights = Array.from(
  { length: (max - min) / step + 1 },
  (_, i) => min + i * step,
);
export interface IMechStarterFieldsProps {
  template: IMechTemplate;
  onChange: (value: IMechTemplate) => void;
  year: string;
  onYear: (value: string) => void;
  yearError: boolean;
  yearRef: React.RefObject<HTMLInputElement | null>;
}

export function MechStarterFields({
  template,
  onChange,
  year,
  onYear,
  yearError,
  yearRef,
}: IMechStarterFieldsProps): React.ReactElement {
  const { tonnage, walkMP, techBase } = template;
  const range = getWalkMPRange(tonnage, '', STARTER_MAX_ENGINE_RATING);
  const noteId = useId();
  return (
    <>
      <fieldset className="min-w-0">
        <legend className="text-text-theme-secondary mb-1 text-sm font-semibold">
          Quick Fill
        </legend>
        <div className="grid grid-cols-4 gap-2 max-[360px]:grid-cols-2">
          {UNIT_TEMPLATES.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={
                preset.tonnage === tonnage && preset.walkMP === walkMP
              }
              onClick={() => onChange({ ...preset, techBase })}
              className="bg-surface-deep border-edge-press hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent/15 focus-visible:outline-accent rounded-control min-h-11 min-w-0 border !px-1 py-1 text-center text-sm leading-snug focus-visible:outline-2"
            >
              <span className="text-text-theme-primary block font-normal">
                {preset.name.replace(' Mech', '')}
              </span>
              <span className="text-text-theme-secondary block text-xs tabular-nums">
                {preset.tonnage} t <span className="hidden sm:inline">· </span>
                <span className="block sm:inline">
                  {preset.walkMP}/{calculateRunMP(preset.walkMP)} MP
                </span>
              </span>
            </button>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-[1fr_1.75fr_1fr] gap-2 max-[380px]:grid-cols-[minmax(0,1fr)_minmax(0,1.75fr)]">
        <Select
          variant="compact"
          label="Tonnage"
          className="tabular-nums"
          value={tonnage}
          onChange={(event) =>
            onChange(
              mechTemplateFor(Number(event.target.value), techBase, walkMP),
            )
          }
          options={weights.map((weight) => ({
            value: String(weight),
            label: `${weight} t`,
          }))}
        />
        <Select
          variant="compact"
          label="Walk MP"
          className="tabular-nums"
          value={walkMP}
          onChange={(event) =>
            onChange(
              mechTemplateFor(tonnage, techBase, Number(event.target.value)),
            )
          }
          options={Array.from(
            { length: range.max - range.min + 1 },
            (_, i) => ({
              value: String(i + range.min),
              label: `${i + range.min} walk / ${calculateRunMP(i + range.min)} run`,
            }),
          )}
        />
        <div className="max-[380px]:col-span-2">
          <Input
            ref={yearRef}
            variant="compact"
            type="number"
            inputMode="numeric"
            label="Year"
            className="tabular-nums"
            aria-invalid={yearError}
            min={MECH_DESIGN_YEAR.min}
            max={MECH_DESIGN_YEAR.max}
            value={year}
            aria-describedby={noteId}
            onChange={(event) => onYear(event.target.value)}
          />
        </div>
      </div>
      <p
        role={yearError ? 'alert' : undefined}
        id={noteId}
        className={`-mt-2 text-sm ${yearError ? 'text-error' : 'text-text-theme-secondary'}`}
      >
        {yearError
          ? `Enter a year from ${MECH_DESIGN_YEAR.min} to ${MECH_DESIGN_YEAR.max}.`
          : 'Year and tech base filter the equipment list.'}
      </p>
    </>
  );
}
