/**
 * The maps marked in this browser: Good and Bad for each landform, and two of
 * them side by side, each to be fought on with the units chosen.
 */
import React, { useMemo, useRef, useState } from 'react';

import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import { BattlefieldPicture } from '@/components/gameplay/BattlefieldPicture';
import { frameOf } from '@/components/gameplay/battlefieldPicture.geometry';
import { useLaidOutSize } from '@/components/gameplay/battlefieldPicture.starts';
import {
  rectangleName,
  unusualNames,
  WORKS_LABELS,
} from '@/components/gameplay/mapPicker/MapSiteForm';
import { heightWarningOf } from '@/components/gameplay/mapPicker/openingWords';
import { Button, Disclosure, Select } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { type IMapMark } from '@/lib/sandbox/mapMarks';
import { ratedCounts, RATINGS } from '@/lib/sandbox/mapRating';
import { type IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
import { titleWords } from '@/utils/formatting/titleWords';
import { battlefieldOf } from '@/utils/gameplay/battlefield/generate';
import { readRecipe } from '@/utils/gameplay/battlefield/recipe';
import { shapeOf } from '@/utils/gameplay/mapRadii';

import { CopyMarks } from './CopyMarks';
import { CHECKING_STARTS, NO_MAP } from './fightReasons';
import { mapPictureOf, startZonesOf } from './mapPictureOf';
import { MapWarning, RATED_FILL, warningsOf } from './MapReport';
import { useStartCheck } from './useStartCheck';

/** A mark whose map this version can draw. */
interface IMarked extends IMapMark {
  readonly of: IBattlefieldRecipe;
}

const markText = ({ mark, note }: IMapMark): string =>
  `${titleWords(mark)}${note ? `: ${note}` : ''}`;

const nameOf = ({
  site,
  seed,
  radius,
  halfWidth,
  works,
}: IBattlefieldRecipe): string => {
  const shape = shapeOf({ radius, halfWidth });
  return [
    `Map ${seed}`,
    titleWords(site.landform),
    titleWords(site.water),
    shape === 'hexagon'
      ? `Radius ${radius}`
      : rectangleName({ radius, halfWidth }),
    ...unusualNames(site),
    ...(works ? [WORKS_LABELS[works.kind]] : []),
  ].join(', ');
};

function ComparedMap({
  marked,
  forces,
  fightReason,
  onFightOn,
}: {
  readonly marked: IMarked;
  readonly forces: Pick<ISandboxSetup, 'player' | 'opponent'>;
  readonly fightReason?: string;
  readonly onFightOn: (recipe: IBattlefieldRecipe) => void;
}): React.ReactElement {
  const { of: recipe } = marked;
  const result = useMemo(() => battlefieldOf(recipe, undefined), [recipe]);
  const drawn = useMemo(
    () =>
      result.ok
        ? {
            picture: mapPictureOf(result.battlefield),
            zones: startZonesOf(result.battlefield),
          }
        : undefined,
    [result],
  );
  const frame = useRef<HTMLDivElement>(null);
  const size = useLaidOutSize(frame);
  /** Under a pixel for each unit of the picture, the start marks are enlarged. */
  const small =
    !!size?.width &&
    !!drawn &&
    size.width < frameOf(drawn.picture.hexes, drawn.picture.turn).width;
  const { player, opponent } = forces;
  const starts = useStartCheck(
    useMemo(
      () =>
        fightReason || !result.ok
          ? undefined
          : { player, opponent, map: { kind: 'generated' as const, recipe } },
      [fightReason, result, player, opponent, recipe],
    ),
  );
  const reason =
    fightReason ??
    (!result.ok ? NO_MAP : starts.checking ? CHECKING_STARTS : starts.reason);
  const reasonId = `${React.useId()}-reason`;
  return (
    <div data-testid="compared-map" className="flex min-w-0 flex-col gap-1">
      {drawn && (
        // No taller than leaves the choice and Fight in the window.
        <div
          ref={frame}
          className="w-full max-w-[max(16rem,calc((100dvh_-_22rem)*0.87))]"
        >
          <BattlefieldPicture
            picture={drawn.picture}
            zones={drawn.zones}
            smallHexes={small}
            label={nameOf(recipe)}
          />
        </div>
      )}
      <p className="text-text-theme-secondary flex items-start gap-1 text-sm">
        <span
          className={`rounded-tag flex size-5 shrink-0 items-center justify-center text-white ${RATED_FILL[marked.mark]}`}
        >
          <AppIcon
            name={RATINGS.find((one) => one.mark === marked.mark)!.icon}
            size="inline"
          />
        </span>
        <span className="min-w-0 break-words">{markText(marked)}</span>
      </p>
      {/* Over the warnings, so that the buttons of both maps stand level. */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          className="min-h-11 max-md:w-full max-md:px-1"
          disabled={!!reason}
          aria-describedby={reason ? reasonId : undefined}
          onClick={() => onFightOn(recipe)}
        >
          Fight on This Map
        </Button>
        {reason && (
          <p id={reasonId} className="text-text-theme-muted text-sm">
            {reason}
          </p>
        )}
      </div>
      {result.ok &&
        [
          ...warningsOf(result.battlefield),
          ...heightWarningOf(result.battlefield, starts.opening),
        ].map((text) => <MapWarning key={text} text={text} />)}
    </div>
  );
}

export function MarkedMaps({
  marks,
  forces,
  fightReason,
  onFightOn,
  options,
}: {
  readonly marks: readonly IMapMark[];
  readonly forces: Pick<ISandboxSetup, 'player' | 'opponent'>;
  readonly fightReason?: string;
  readonly onFightOn: (recipe: IBattlefieldRecipe) => void;
  /** The battle options, which a phone has here: Fight starts with them. */
  readonly options?: React.ReactNode;
}): React.ReactElement | null {
  const [open, setOpen] = useState(false);
  /** The maps of the two sides, the newest two when the list is opened. */
  const [chosen, setChosen] = useState<readonly (string | undefined)[]>([]);
  // The newest first. A map of another version cannot be drawn.
  const marked = useMemo(
    () =>
      [...marks].reverse().flatMap((mark): IMarked[] => {
        const read = readRecipe(mark.recipe);
        return 'recipe' in read ? [{ ...mark, of: read.recipe }] : [];
      }),
    [marks],
  );
  if (marks.length === 0) return null;
  const landforms = Array.from(
    new Set(marked.map(({ of }) => of.site.landform)),
  ).sort();
  // Each side keeps its map while that one is marked; a side without takes the
  // newest that the other does not hold.
  const held = [0, 1].map((side) =>
    marked.find(({ recipe }) => recipe === chosen[side]),
  );
  const free = marked.filter((one) => !held.includes(one));
  const two = held.flatMap((one) => {
    const shown = one ?? free.shift();
    return shown ? [shown] : [];
  });

  return (
    <Disclosure
      title={`Marked Maps (${marked.length})`}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // Kept from the start, so that a mark changed later moves neither.
        if (next) setChosen(two.map((one) => one.recipe));
      }}
      data-testid="marked-maps"
    >
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <ul className="text-text-theme-primary flex flex-wrap gap-x-4 text-sm tabular-nums">
          {landforms.map((landform) => {
            const of = marked.filter(
              (one) => one.of.site.landform === landform,
            );
            const good = of.filter((one) => one.mark === 'good').length;
            return (
              <li key={landform}>
                {`${titleWords(landform)}: ${ratedCounts(good, of.length - good)}`}
              </li>
            );
          })}
        </ul>
        <CopyMarks marks={marks} />
      </div>
      {open && (
        <div className="flex flex-col gap-3">
          {options && <div className="flex md:hidden">{options}</div>}
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-4">
            {two.map((one, side) => (
              <Select
                key={side}
                label={side === 0 ? 'First Map' : 'Second Map'}
                value={one.recipe}
                onChange={(event) =>
                  setChosen(
                    two.map((shown, at) =>
                      at === side ? event.target.value : shown.recipe,
                    ),
                  )
                }
                options={marked.map((option) => ({
                  value: option.recipe,
                  label: `${nameOf(option.of)}, ${titleWords(option.mark)}`,
                }))}
              />
            ))}
          </div>
          {/* Side by side at every width, on a phone to the card's edges. */}
          <div className="grid grid-cols-2 items-start gap-2 max-md:-mx-6 md:gap-4">
            {two.map((one) => (
              <ComparedMap
                key={one.recipe}
                marked={one}
                forces={forces}
                fightReason={fightReason}
                onFightOn={onFightOn}
              />
            ))}
          </div>
        </div>
      )}
    </Disclosure>
  );
}
