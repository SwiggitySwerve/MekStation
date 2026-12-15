/** @spec openspec/specs/multi-unit-tabs/spec.md */
import React, { useId } from 'react';

import { BATTLEMECH_TONNAGE } from '@/services/construction/constructionConstants';
import {
  MECH_DESIGN_YEAR,
  UNIT_TEMPLATES,
  mechTemplateFor,
  type IMechTemplate,
} from '@/stores/unitTemplates';
import { getWalkMPRange } from '@/utils/construction/mechWalkRange';
import { calculateRunMP } from '@/utils/construction/movementCalculations';

const { min, max, step } = BATTLEMECH_TONNAGE;
const weights = Array.from(
  { length: (max - min) / step + 1 },
  (_, i) => min + i * step,
);
const field =
  'text-text-theme-primary bg-surface-deep border-border-theme focus-visible:outline-accent block min-h-11 w-full min-w-0 rounded-md border px-2 text-base tabular-nums focus-visible:outline-2';
const label =
  'text-text-theme-secondary flex min-w-0 flex-col gap-1.5 text-sm font-medium';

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
  const range = getWalkMPRange(tonnage);
  const noteId = useId();
  return (
    <>
      <fieldset className="min-w-0">
        <legend className="text-text-theme-secondary mb-1.5 text-sm font-medium">
          Quick Fill
        </legend>
        <div className="grid grid-cols-4 gap-1.5 max-[360px]:grid-cols-2">
          {UNIT_TEMPLATES.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onChange({ ...preset, techBase })}
              className="bg-surface-deep border-border-theme hover:border-accent focus-visible:outline-accent min-h-11 min-w-0 rounded-md border !px-1 py-1.5 text-center text-sm leading-snug focus-visible:outline-2"
            >
              <span className="text-text-theme-primary block font-medium">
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
        <label className={label}>
          Tonnage
          <select
            className={field}
            value={tonnage}
            onChange={(event) =>
              onChange(
                mechTemplateFor(Number(event.target.value), techBase, walkMP),
              )
            }
          >
            {weights.map((weight) => (
              <option key={weight} value={weight}>
                {weight} t
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Walk MP
          <select
            className={field}
            value={walkMP}
            onChange={(event) =>
              onChange(
                mechTemplateFor(tonnage, techBase, Number(event.target.value)),
              )
            }
          >
            {Array.from({ length: range.max - range.min + 1 }, (_, i) => (
              <option key={i} value={i + range.min}>
                {i + range.min} walk / {calculateRunMP(i + range.min)} run
              </option>
            ))}
          </select>
        </label>
        <label className={`${label} max-[380px]:col-span-2`}>
          Year
          <input
            ref={yearRef}
            type="number"
            inputMode="numeric"
            className={field}
            aria-invalid={yearError}
            min={MECH_DESIGN_YEAR.min}
            max={MECH_DESIGN_YEAR.max}
            value={year}
            aria-describedby={noteId}
            onChange={(event) => onYear(event.target.value)}
          />
        </label>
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
