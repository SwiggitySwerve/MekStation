/**
 * Under a generated map: what was checked on it, and the player's own rating
 * of it, which is kept in this browser.
 */
import React, { useState } from 'react';

import type { AppIconName } from '@/components/ui/AppIcon';

import { Button, Input } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  type IMapMark,
  NOTE_LENGTH,
  readMapMark,
  removeMapMark,
  saveMapMark,
} from '@/lib/sandbox/mapMarks';
import {
  type BattlefieldResult,
  FIGURE_WARNINGS,
  type FigureWarning,
  type IBattlefield,
} from '@/types/battlefield/Battlefield';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';

/** How each warned figure reads: its sentence, scale, unit and digits. */
const WARNINGS: Record<
  FigureWarning,
  { what: string; scale: number; unit: string; digits: number }
> = {
  walkDifference: {
    what: 'Walk to the middle differs by',
    scale: 100,
    unit: '%',
    digits: 0,
  },
  coverDifference: {
    what: 'Cover differs by',
    scale: 100,
    unit: ' points',
    digits: 0,
  },
  heightDifference: {
    what: 'Height differs by',
    scale: 1,
    unit: ' levels',
    digits: 1,
  },
};

/**
 * A warned figure and its limit, both rounded alike, with as many more digits
 * as it takes for the two to read differently.
 */
function warningText(name: FigureWarning, value: number): string {
  const { what, scale, unit, digits } = WARNINGS[name];
  const limit = FIGURE_WARNINGS[name];
  const read = (of: number, places: number) => (of * scale).toFixed(places);
  let places = digits;
  while (places < 6 && read(value, places) === read(limit, places)) places++;
  return `${what} ${read(value, places)}${unit}. Warning from ${read(limit, places)}${unit}.`;
}

function CheckLine({
  icon,
  tone,
  children,
}: {
  readonly icon: AppIconName;
  readonly tone: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <li className="flex items-start gap-2">
      <AppIcon name={icon} size="inline" className={`mt-1 ${tone}`} />
      <span>{children}</span>
    </li>
  );
}

/** What was found on a playable map that is worth saying. */
function notesOf({
  uneven,
  settlementDropped,
  warnings,
  figures,
}: IBattlefield): readonly string[] {
  return [
    ...(uneven ? ['Uneven: no even map came in 8 tries.'] : []),
    ...(settlementDropped ? ['The town did not fit, so it was left out.'] : []),
    ...warnings.map((name) => warningText(name, figures[name])),
  ];
}

const RATINGS = [
  {
    mark: 'good',
    label: 'Good',
    icon: 'thumb-up',
    on: 'aria-pressed:border-sky-400 aria-pressed:bg-sky-400/20 aria-pressed:text-sky-300',
  },
  {
    mark: 'bad',
    label: 'Bad',
    icon: 'thumb-down',
    on: 'aria-pressed:border-orange-400 aria-pressed:bg-orange-400/20 aria-pressed:text-orange-300',
  },
] as const;

/** Good or Bad and a note; a note is kept once the map is rated. */
function Rating({ recipe }: { readonly recipe: string }): React.ReactElement {
  const [mark, setMark] = useState(() => readMapMark(recipe)?.mark);
  const [note, setNote] = useState(() => readMapMark(recipe)?.note ?? '');
  const keep = (next: IMapMark['mark'], text: string) =>
    saveMapMark({ recipe, mark: next, ...(text && { note: text }) });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {RATINGS.map((rating) => (
        <Button
          key={rating.mark}
          type="button"
          variant="secondary"
          aria-pressed={mark === rating.mark}
          className={`inline-flex items-center gap-2 ${rating.on}`}
          onClick={() => {
            if (mark === rating.mark) {
              removeMapMark(recipe);
              setMark(undefined);
            } else {
              keep(rating.mark, note);
              setMark(rating.mark);
            }
          }}
        >
          <AppIcon name={rating.icon} size="inline" />
          {rating.label}
        </Button>
      ))}
      <div className="min-w-48 flex-1">
        <Input
          aria-label="Note"
          placeholder="Note"
          autoComplete="off"
          maxLength={NOTE_LENGTH}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
            if (mark) keep(mark, event.target.value);
          }}
        />
      </div>
    </div>
  );
}

export function MapReport({
  result,
}: {
  readonly result: BattlefieldResult;
}): React.ReactElement {
  const recipe = recipeText(
    result.ok ? result.battlefield.recipe : result.recipe,
  );
  return (
    <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
      <section className="text-sm" data-testid="map-checks">
        <h3 className="text-text-theme-primary mb-2 font-semibold">Checks</h3>
        <ul className="text-text-theme-secondary space-y-1">
          {result.ok ? (
            <>
              <CheckLine icon="check-circle" tone="text-green-400">
                Playable
              </CheckLine>
              {notesOf(result.battlefield).map((note) => (
                <CheckLine key={note} icon="warning" tone="text-amber-400">
                  {note}
                </CheckLine>
              ))}
            </>
          ) : (
            result.faults.map((fault) => (
              <CheckLine key={fault.text} icon="warning" tone="text-amber-400">
                {fault.text}
              </CheckLine>
            ))
          )}
        </ul>
      </section>
      <section className="text-sm">
        <h3 className="text-text-theme-primary mb-2 font-semibold">
          Your Rating
        </h3>
        <Rating key={recipe} recipe={recipe} />
      </section>
    </div>
  );
}
