/**
 * The choices of a generated map: planet, climate, landform, water, woods,
 * hills, settlement, shape, size, works and map number, and what `children` adds.
 * On a narrow screen they fold to one line. The choice is the state (`siteChoice.ts` reads
 * and changes it); every change hands on a new one.
 */
import React, { useEffect, useId, useMemo, useState } from 'react';

import type {
  BattlefieldRadius,
  IBattlefieldSize,
  IWorksRequest,
} from '@/types/battlefield/Battlefield';
import type {
  IMapChoice,
  IMapPlace,
  ISiteLevels,
} from '@/types/battlefield/MapChoice';
import type { IClimateFacts } from '@/types/battlefield/SiteOptions';

import { Button, ReasonSelect, Select } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { WORKS_KINDS } from '@/types/battlefield/Battlefield';
import {
  CANYON_FLOORS,
  CANYON_RUNS,
  type CanyonRuns,
  CLIMB_HEIGHTS,
  CLIMB_ROADS,
  type ISiteProfile,
  type Landform,
  MOUNTAIN_FLANKS,
  type MountainFlank,
  type ValueSource,
} from '@/types/battlefield/SiteProfile';
import { titleWords } from '@/utils/formatting/titleWords';
import {
  SITE_LEVELS,
  type SiteLevel,
} from '@/utils/gameplay/battlefield/levels';
import {
  canyonRunsOn,
  hexagonRefusal,
  isClimb,
  worksRefusal,
} from '@/utils/gameplay/battlefield/pairs';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import {
  changeSite,
  choiceOf,
  type ChoiceKey,
  CHOICE_KEYS,
  choiceOptions,
  type IChangedSite,
  type ISiteChange,
  numberedMap,
  readSite,
  withWorks,
} from '@/utils/gameplay/battlefield/siteChoice';
import { sizeOf } from '@/utils/gameplay/boardShape';
import { startRowOf } from '@/utils/gameplay/deployRows';
import {
  isGreatSize,
  type MapShape,
  rectangleOf,
  rectanglesOf,
  shapeOf,
  SUPPORTED_MAP_RADII,
} from '@/utils/gameplay/mapRadii';

import type { IPlanets } from './usePlanets';

import { LockedValue } from './LockedValue';
import { MapNumberRow } from './MapNumberRow';
import { PlanetField, StarMapFailed } from './PlanetField';

export interface IMapSize {
  readonly radius: BattlefieldRadius;
  readonly label: string;
}
/** The sizes a map is offered in unless a page gives its own. */
const SIZES: readonly IMapSize[] = [
  { radius: 8, label: 'Small' },
  { radius: 12, label: 'Medium' },
  { radius: 17, label: 'Large' },
  { radius: 5, label: 'Tiny' },
];
/** The works on offer as the player reads them. */
export const WORKS_LABELS: Readonly<Record<IWorksRequest['kind'], string>> = {
  ramparts: 'Ramparts',
  ramparts_and_trenches: 'Ramparts and Trenches',
};
const WORKS_NOTES: typeof WORKS_LABELS = {
  ramparts: "Earth banks that cover 'Mechs, with bunkers for troops.",
  ramparts_and_trenches:
    "Earth banks that cover 'Mechs, with bunkers and trenches for troops.",
};
const SHAPES: readonly MapShape[] = ['hexagon', 'long', 'wide'];
/** Where this browser keeps the last hexagon shown where there are shapes. */
const HEXAGON_KEY = 'mekstation.sandbox.hexagon';

/** The hexagon to come back to from another shape; small where none is kept. */
function hexagonBefore(): BattlefieldRadius {
  let kept: string | null = null;
  try {
    kept = localStorage.getItem(HEXAGON_KEY);
  } catch {
    // No storage, no memory.
  }
  return (
    SUPPORTED_MAP_RADII.find((radius) => String(radius) === kept) ??
    SIZES[0]!.radius
  );
}

/** Keeps the hexagon shown, if the browser takes it. */
function keepHexagon(radius: BattlefieldRadius): void {
  try {
    localStorage.setItem(HEXAGON_KEY, String(radius));
  } catch {
    // Small it is then.
  }
}

interface IRectangle {
  readonly radius: number;
  readonly halfWidth: number;
}

/** The sides of a rectangle in hexes, e.g. "39 × 23", the longer one first. */
const sidesOf = ({ radius, halfWidth }: IRectangle, between = ' × '): string =>
  [Math.max(radius, halfWidth), Math.min(radius, halfWidth)]
    .map((half) => 2 * half + 1)
    .join(between);

/** The same in words, e.g. "39 by 23 Hexes". */
const hexesAcross = (size: IRectangle): string =>
  `${sidesOf(size, ' by ')} Hexes`;

/** Which board a map lies on, e.g. "Long", and of a great one its size too. */
export const rectangleName = (size: IBattlefieldSize): string => {
  const shape = titleWords(shapeOf(size));
  const { radius, halfWidth } = size;
  return halfWidth !== undefined && isGreatSize(size)
    ? `${shape}, ${hexesAcross({ radius, halfWidth })}`
    : shape;
};

/** A size in words, e.g. "Small, Radius 8" or "39 by 23 Hexes", the longer side first. */
function sizeName(
  { radius, halfWidth }: IBattlefieldSize,
  sizes: readonly IMapSize[],
): string {
  if (halfWidth !== undefined) return hexesAcross({ radius, halfWidth });
  const size = sizes.find((one) => one.radius === radius);
  return size ? `${size.label}, Radius ${radius}` : `Radius ${radius}`;
}

/** Steps between the start rows of the two sides, at the least. */
function startsApart(stored: IBattlefieldSize): number {
  const size = sizeOf(stored);
  return startRowOf('player', size) - startRowOf('opponent', size);
}

/** A value of a list as the player reads it. */
const valueName = (value: string): string =>
  value === 'dry_bed' ? 'Dry River Bed' : titleWords(value);
/**
 * The flanks a mountain can stand on, as the player faces the enemy. The
 * picture of a long map lies on its side, with the player at the left.
 */
const flankName = (flank: MountainFlank, shape: MapShape): string =>
  shape === 'long'
    ? `${titleWords(flank)} (${flank === 'left' ? 'Above' : 'Below'})`
    : titleWords(flank);
/** What the directions of a canyon mean for the battle. */
const RUNS_NOTES: Readonly<Record<CanyonRuns, string>> = {
  along: 'The canyon runs from one force to the other.',
  across: 'The canyon lies between the two forces.',
};
/**
 * What is not usual of a canyon, e.g. "Across" and "Wide Floor", or of a
 * mountain climb, e.g. "Your Side Top".
 */
export const unusualNames = ({
  canyonRuns,
  canyonFloor,
  high,
  climbHeight,
  climbRoad,
}: Pick<
  ISiteProfile,
  'canyonRuns' | 'canyonFloor' | 'high' | 'climbHeight' | 'climbRoad'
>): readonly string[] => [
  ...(canyonRuns ? [titleWords(canyonRuns)] : []),
  ...(canyonFloor ? [`${titleWords(canyonFloor)} Floor`] : []),
  ...(high === 'south' ? ['Your Side Top'] : []),
  ...(climbHeight === 'low' ? ['Low Height'] : []),
  ...(climbRoad === 'off' ? ['No Road'] : []),
];
/** A choice where its field does not stand beside it: None alone says little. */
const choiceName = (key: ChoiceKey, value: string): string =>
  value === 'none' ? `No ${titleWords(key)}` : valueName(value);
/** The entry that leaves a value to the map number. */
const ANY = '';

/**
 * What another rule or player fixed, and who: "the host" reads "Set by the
 * host". `number` is the map itself, so it also closes Use Map Code.
 */
export type MapLocks = Partial<
  Record<ChoiceKey | 'woods' | 'hills' | 'planet' | 'size' | 'number', string>
>;

export const lockedChoices = (
  locked: MapLocks | undefined,
): readonly ChoiceKey[] => CHOICE_KEYS.filter((key) => locked?.[key]);

/** The word after a value that the player did not choose, and what it means. */
const SOURCE_NOTES: Partial<
  Record<ValueSource, { readonly word: string; readonly text: string }>
> = {
  planet: {
    word: 'From Planet',
    text: 'From Planet: recorded for this world.',
  },
  planet_unpublished: {
    word: 'From Planet, Unpublished',
    text: 'From Planet, Unpublished: in the data of this world, but no published book gives it.',
  },
  drawn: { word: 'Random', text: 'Random: the map number decides it.' },
  assumed: {
    word: 'Usual',
    text: 'Usual: nobody recorded it, so the usual value stands.',
  },
};
const FROM_CODE = {
  word: 'From Code',
  text: 'From Code: it stays until you change a choice.',
};

/** Woods or Hills; of a site no choice makes it reads "From Code". */
function LevelSelect({
  label,
  value,
  unknown,
  disabled,
  hint,
  onChange,
}: {
  readonly label: string;
  readonly value?: SiteLevel;
  /** What stands there without a value. */
  readonly unknown: string;
  readonly disabled?: boolean;
  /** Stands under the field, so that it stays level with its neighbour. */
  readonly hint?: string;
  readonly onChange: (level: SiteLevel) => void;
}): React.ReactElement {
  const hintId = useId();
  return (
    <div>
      <Select
        label={label}
        value={value ?? ''}
        disabled={disabled}
        aria-describedby={hint && hintId}
        onChange={(event) => {
          const level = SITE_LEVELS.find((l) => l === event.target.value);
          if (level) onChange(level);
        }}
        options={[
          ...(value ? [] : [{ value: '', label: unknown, disabled: true }]),
          ...SITE_LEVELS.map((level) => ({
            value: level,
            label: titleWords(level),
          })),
        ]}
      />
      {hint && (
        <p id={hintId} className="text-text-theme-secondary mt-1 text-xs">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Whether the Woods setting does anything on this site. */
const grows = (site: ISiteProfile): boolean =>
  site.plants !== 'none' || site.vegetation > 0;

/** The side, the height and the road of a mountain climb. */
function ClimbSelects({
  site,
  disabled,
  onChange,
}: {
  readonly site: ISiteProfile;
  readonly disabled: boolean;
  /** Without a value the usual one: foot, high, with a road. */
  readonly onChange: (levels: Partial<ISiteLevels>) => void;
}): React.ReactElement {
  return (
    <>
      {/* The player starts in the south. */}
      <Select
        label="Your Side"
        value={site.high === 'south' ? 'top' : 'foot'}
        disabled={disabled}
        onChange={(event) =>
          onChange({
            high: event.target.value === 'top' ? 'south' : undefined,
          })
        }
        options={[
          { value: 'foot', label: 'Foot' },
          { value: 'top', label: 'Top' },
        ]}
      />
      <Select
        label="Height"
        value={site.climbHeight ?? 'high'}
        disabled={disabled}
        onChange={(event) =>
          onChange({
            climbHeight: event.target.value === 'low' ? 'low' : undefined,
          })
        }
        options={CLIMB_HEIGHTS.map((height) => ({
          value: height,
          label: titleWords(height),
        }))}
      />
      <Select
        label="Road"
        value={site.climbRoad ?? 'on'}
        disabled={disabled}
        onChange={(event) =>
          onChange({
            climbRoad: event.target.value === 'off' ? 'off' : undefined,
          })
        }
        options={CLIMB_ROADS.map((road) => ({
          value: road,
          label: titleWords(road),
        }))}
      />
    </>
  );
}

/**
 * The settings in one line, e.g. "Valley, River, Small, More Woods". What is
 * usual is left out: woods, hills, no works, the way and the floor of a canyon,
 * the side, height and road of a climb and a temperate climate without a planet.
 * Of the hills of a mountain side or a climb nothing is said: they change
 * nothing there.
 */
function summaryOf(
  { recipe: { site, radius, halfWidth, works }, place }: IMapChoice,
  sizes: readonly IMapSize[],
  levels: ISiteLevels | undefined,
  planet: string | undefined,
): string {
  const shape = shapeOf({ radius, halfWidth });
  // The hills change nothing on either.
  const mountain = site.landform === 'mountain_side' || isClimb(site);
  return [
    planet,
    !place && site.climate === 'temperate'
      ? undefined
      : valueName(site.climate),
    valueName(site.landform),
    choiceName('water', site.water),
    site.settlement === 'none' ? undefined : valueName(site.settlement),
    shape === 'hexagon'
      ? sizes.find((size) => size.radius === radius)?.label
      : rectangleName({ radius, halfWidth }),
    site.mountainOn && `Mountain ${flankName(site.mountainOn, shape)}`,
    ...unusualNames(site),
    ...(levels
      ? (['woods', 'hills'] as const).map((key) =>
          levels[key] === 'usual' || (key === 'hills' ? mountain : !grows(site))
            ? undefined
            : `${titleWords(levels[key])} ${titleWords(key)}`,
        )
      : [place ? undefined : 'From Code']),
    works && WORKS_LABELS[works.kind],
  ]
    .filter(Boolean)
    .join(', ');
}

/** What a change gave up, one sentence each, or why it was not made. */
function saidOf({ dropped, refused }: IChangedSite): readonly string[] {
  if (refused) return [`Not changed. ${refused}`];
  return dropped.map(
    ({ key, value, reason }) =>
      `${choiceName(key, value)} dropped: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`,
  );
}

export interface IMapSiteFormProps {
  readonly value: IMapChoice;
  /** `typed`: the number is still being typed. */
  readonly onChange: (value: IMapChoice, typed?: boolean) => void;
  /** Offers the planets, and gives the facts of the chosen one. */
  readonly planets?: IPlanets;
  /** The world of the map, where the page chooses it and no planet is offered. */
  readonly facts?: IClimateFacts;
  readonly locked?: MapLocks;
  readonly sizes?: readonly IMapSize[];
  /** Only the sandbox: no other battle says who holds them (`WORKS_ELSEWHERE`). */
  readonly offersWorks?: boolean;
  /**
   * Offers Long and Wide beside the hexagons, and the landforms that need one of
   * them, where the page can fight on one.
   */
  readonly shapes?: boolean;
  /**
   * Whether a narrow screen shows the settings. The page keeps it, for the form
   * is made anew when a map appears where none was.
   */
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
  readonly children?: React.ReactNode;
}

export function MapSiteForm({
  value,
  onChange,
  planets,
  facts: given,
  locked,
  sizes = SIZES,
  offersWorks = false,
  shapes = false,
  open,
  onOpen,
  children,
}: IMapSiteFormProps): React.ReactElement {
  const { recipe, place, levels: kept } = value;
  const { site, radius, halfWidth } = recipe;
  const shape = shapeOf(recipe);
  const mountain = site.landform === 'mountain_side';
  const climb = isClimb(site);
  /** How a canyon runs; nothing where there is no choice of it. */
  const runs =
    site.landform === 'canyon' ? canyonRunsOn(sizeOf(recipe), site) : undefined;
  useEffect(() => {
    if (shapes && shape === 'hexagon') keepHexagon(radius);
  }, [shapes, shape, radius]);
  const facts = planets ? planets.facts : given;
  /** The planet's facts are not here, so nothing can be asked of it. */
  const unread = !!place && !facts;
  const fixed = useMemo(() => lockedChoices(locked), [locked]);
  const { choices, levels } = useMemo(
    () => readSite({ recipe, levels: kept }, facts),
    [recipe, kept, facts],
  );
  // Asked again only for other choices: a typed number has the same ones.
  const chosen = JSON.stringify(
    CHOICE_KEYS.map((key) => (fixed.includes(key) ? site[key] : choices[key])),
  );
  const options = useMemo(() => {
    const values = JSON.parse(chosen) as readonly (string | null)[];
    return choiceOptions(
      Object.fromEntries(
        CHOICE_KEYS.flatMap((key, at) =>
          values[at] ? [[key, values[at]]] : [],
        ),
      ),
      sizeOf({ radius, halfWidth }),
      facts,
      fixed,
    );
  }, [chosen, radius, halfWidth, facts, fixed]);
  /** What the last change gave up, while its map is the one chosen. */
  const [said, setSaid] = useState<{
    readonly of: string;
    readonly lines: readonly string[];
  }>();
  const apply = (
    change: ISiteChange,
    at: IMapPlace | undefined,
    also?: string,
  ) => {
    const next = changeSite(value, facts, change, fixed);
    setSaid({
      of: recipeText(next.recipe),
      lines: [...(also && !next.refused ? [also] : []), ...saidOf(next)],
    });
    if (next.refused) return;
    onChange(choiceOf({ ...next, place: at }));
  };
  const goTo = (at: IMapPlace | undefined) => {
    const world = at ? { facts: planets?.factsOf(at) } : {};
    // Another planet decides its climate; another day of it changes none.
    if (!at || at.system === place?.system || locked?.climate)
      return apply({ world }, at);
    apply(
      { world, choices: { climate: undefined } },
      at,
      choices.climate || !levels
        ? 'Climate now follows the planet.'
        : undefined,
    );
  };
  const lines = said?.of === recipeText(recipe) ? said.lines : [];

  /** One of the lists that `choiceOptions` gives. */
  const list = (key: ChoiceKey) => {
    const by = locked?.[key];
    if (by)
      return (
        <LockedValue label={titleWords(key)} by={by}>
          {valueName(site[key])}
        </LockedValue>
      );
    const source = site.sources[key];
    const known = source && SOURCE_NOTES[source];
    return (
      <ReasonSelect
        label={titleWords(key)}
        value={choices[key] ?? (known ? ANY : site[key])}
        shown={valueName(site[key])}
        // A code's planet is not told, so its words would mislead.
        note={known && !levels && !unread ? FROM_CODE : known}
        disabled={unread}
        options={[
          { value: ANY, label: 'Any' },
          ...options[key]
            .filter(
              ({ value: name }) =>
                shapes ||
                key !== 'landform' ||
                !hexagonRefusal(name as Landform),
            )
            .map(({ value: name, reason }) => ({
              value: name,
              label: valueName(name),
              reason,
            })),
        ]}
        onChange={(name) =>
          apply({ choices: { [key]: name || undefined } }, place)
        }
      />
    );
  };
  const level = (key: 'woods' | 'hills') => {
    const by = locked?.[key];
    if (by)
      return (
        <LockedValue label={titleWords(key)} by={by}>
          {levels ? titleWords(levels[key]) : 'From Code'}
        </LockedValue>
      );
    const bare = key === 'woods' && !grows(site);
    return (
      <LevelSelect
        label={titleWords(key)}
        value={levels?.[key]}
        unknown={unread ? 'Not Known' : 'From Code'}
        disabled={unread || bare}
        hint={bare ? 'Nothing grows here.' : undefined}
        onChange={(to) => apply({ levels: { [key]: to } }, place)}
      />
    );
  };
  const noWorks = worksRefusal(site, sizeOf(recipe));

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="secondary"
        className="flex items-center justify-between! gap-2 text-left @2xl:hidden"
        aria-expanded={open}
        onClick={() => onOpen(!open)}
      >
        {summaryOf(value, sizes, levels, planets?.selected?.name)}
        <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size="inline" />
      </Button>
      {/* Over the fold: it is why a planet's map cannot be changed. */}
      {planets?.state === 'failed' && (
        <StarMapFailed held={unread} onRetry={planets.retry} />
      )}
      <div
        data-testid="map-settings"
        className={`${open ? 'grid' : 'hidden @2xl:grid'} grid-cols-2 items-start gap-2`}
      >
        {planets && (
          <div className="col-span-2">
            <PlanetField
              place={place}
              planets={planets}
              lockedBy={locked?.planet}
              onChange={goTo}
            />
          </div>
        )}
        <div className="col-span-2">{list('climate')}</div>
        {list('landform')}
        <div data-testid="generated-water">{list('water')}</div>
        {(options.settlement.length > 1 || locked?.settlement) && (
          <div className="col-span-2">{list('settlement')}</div>
        )}
        <div aria-live="polite" className="col-span-2 empty:hidden">
          {lines.map((line) => (
            <p key={line} className="text-text-theme-primary text-sm">
              {line}
            </p>
          ))}
        </div>
        {shapes && !locked?.size && (
          <Select
            label="Map Shape"
            value={shape}
            disabled={unread}
            onChange={(event) => {
              const to = event.target.value as MapShape;
              const size =
                to === 'hexagon'
                  ? { radius: hexagonBefore() }
                  : rectangleOf(to, recipe);
              apply({ size }, place);
            }}
            options={SHAPES.map((to) => ({
              value: to,
              label: titleWords(to),
            }))}
          />
        )}
        <div className={shapes && !locked?.size ? undefined : 'col-span-2'}>
          {locked?.size ? (
            <LockedValue label="Size" by={locked.size}>
              {sizeName(recipe, sizes)}
            </LockedValue>
          ) : shape !== 'hexagon' ? (
            <Select
              label="Size"
              value={String(radius)}
              disabled={unread}
              onChange={(event) => {
                const size = rectanglesOf(shape).find(
                  (one) => String(one.radius) === event.target.value,
                );
                if (size) apply({ size }, place);
              }}
            >
              {/* The words do not fit beside the shape on a phone. */}
              {rectanglesOf(shape).map((one) => (
                <option
                  key={one.radius}
                  value={one.radius}
                  aria-label={hexesAcross(one)}
                >
                  {sidesOf(one)}
                </option>
              ))}
            </Select>
          ) : (
            <Select
              label="Size"
              value={String(radius)}
              disabled={unread}
              onChange={(event) => {
                const to = sizes.find(
                  (one) => String(one.radius) === event.target.value,
                );
                if (to) apply({ size: { radius: to.radius } }, place);
              }}
              options={sizes.map((one) => ({
                value: String(one.radius),
                label: sizeName(one, sizes),
              }))}
            />
          )}
        </div>
        {shapes && (
          <p className="text-text-theme-secondary col-span-2 text-xs">
            {`The forces start ${startsApart(recipe)} hexes apart.`}
          </p>
        )}
        {level('woods')}
        {/* The hills change nothing on a climb or a mountain side. */}
        {climb ? (
          <ClimbSelects
            site={site}
            disabled={unread}
            onChange={(levels) => apply({ levels }, place)}
          />
        ) : mountain ? (
          <Select
            label="Mountain On"
            value={site.mountainOn ?? ANY}
            disabled={unread}
            onChange={(event) => {
              const mountainOn = MOUNTAIN_FLANKS.find(
                (flank) => flank === event.target.value,
              );
              apply({ levels: { mountainOn } }, place);
            }}
            options={[
              ...MOUNTAIN_FLANKS.map((flank) => ({
                value: flank,
                label: flankName(flank, shape),
              })),
              { value: ANY, label: 'Either' },
            ]}
          />
        ) : (
          level('hills')
        )}
        {runs && (
          <>
            <Select
              label="Canyon Runs"
              value={runs}
              disabled={unread}
              onChange={(event) => {
                const to = CANYON_RUNS.find(
                  (way) => way === event.target.value,
                );
                // The usual way of this shape stays the usual one of another.
                const canyonRuns =
                  to === canyonRunsOn(sizeOf(recipe)) ? undefined : to;
                apply({ levels: { canyonRuns } }, place);
              }}
              options={CANYON_RUNS.map((way) => ({
                value: way,
                label: titleWords(way),
              }))}
            />
            <Select
              label="Floor"
              value={site.canyonFloor ?? 'narrow'}
              disabled={unread}
              onChange={(event) => {
                const to = CANYON_FLOORS.find(
                  (floor) => floor === event.target.value,
                );
                const canyonFloor = to === 'wide' ? to : undefined;
                apply({ levels: { canyonFloor } }, place);
              }}
              options={CANYON_FLOORS.map((floor) => ({
                value: floor,
                label: titleWords(floor),
              }))}
            />
            <p className="text-text-theme-secondary col-span-2 text-xs">
              {RUNS_NOTES[runs]}
            </p>
          </>
        )}
        {offersWorks && (
          <div className="col-span-2">
            <Select
              label="Works"
              value={recipe.works?.kind ?? 'none'}
              disabled={unread || !!noWorks}
              description={
                noWorks ?? (recipe.works && WORKS_NOTES[recipe.works.kind])
              }
              onChange={(event) => {
                const kind = WORKS_KINDS.find((k) => k === event.target.value);
                // The player starts in the south and holds the works.
                onChange(withWorks(value, kind && { kind, holder: 'south' }));
              }}
              options={[
                { value: 'none', label: 'None' },
                ...WORKS_KINDS.map((kind) => ({
                  value: kind,
                  label: WORKS_LABELS[kind],
                })),
              ]}
            />
          </div>
        )}
        <MapNumberRow
          recipe={recipe}
          disabled={unread}
          lockedBy={locked?.number}
          // A code would change what is locked.
          takesRectangles={shapes}
          takesCodes={!Object.values(locked ?? {}).some(Boolean)}
          takesWorks={offersWorks}
          numbered={(seed) => numberedMap(value, seed, facts, fixed)}
          onNumber={(next) => onChange(next, true)}
          onCode={(used) => {
            const at = planets?.placeOf(used);
            onChange(choiceOf({ recipe: used, place: at }));
          }}
        />
        <div className="col-span-2">{children}</div>
      </div>
    </div>
  );
}
