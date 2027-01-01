/**
 * The choices of a generated map: shape, landform, water, size, woods, hills and map
 * number, and what `children` adds. On a narrow screen they fold to one line.
 * The recipe is the state; every choice hands on a new one.
 */
import React, { useEffect, useId, useState } from 'react';

import type {
  BattlefieldRadius,
  IBattlefieldRecipe,
  IBattlefieldSize,
} from '@/types/battlefield/Battlefield';

import {
  ActionMenu,
  Button,
  Dialog,
  IconButton,
  Input,
  Select,
  Textarea,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  type ISiteProfile,
  type Landform,
  type MountainFlank,
  type SiteWater,
  MOUNTAIN_FLANKS,
} from '@/types/battlefield/SiteProfile';
import { titleWords } from '@/utils/formatting/titleWords';
import {
  SITE_LEVELS,
  type SiteLevel,
  withMountainOn,
} from '@/utils/gameplay/battlefield/levels';
import { sizeRefusal } from '@/utils/gameplay/battlefield/pairs';
import {
  readRecipe,
  recipeText,
  withSize,
} from '@/utils/gameplay/battlefield/recipe';
import {
  TRIAL_SITES,
  trialSite,
} from '@/utils/gameplay/battlefield/trialSites';
import { type IBoardSize, sizeOf } from '@/utils/gameplay/boardShape';
import { startRowOf } from '@/utils/gameplay/deployRows';
import {
  type MapShape,
  RECTANGLE_SIZES,
  shapeOf,
} from '@/utils/gameplay/mapRadii';

const SIZES: readonly { radius: BattlefieldRadius; label: string }[] = [
  { radius: 8, label: 'Small' },
  { radius: 12, label: 'Medium' },
  { radius: 17, label: 'Large' },
  { radius: 5, label: 'Tiny' },
];
const SHAPES: readonly MapShape[] = ['hexagon', 'long', 'wide'];
/** The last hexagon before a long or wide map, to come back to. */
let hexagonBefore: BattlefieldRadius = SIZES[0]!.radius;

/** Steps between the start rows of the two sides, at the least. */
const startsApart = (size: IBoardSize): number =>
  startRowOf('player', size) - startRowOf('opponent', size);

/** The last hexagon, or else the first on offer that a site can be made on. */
const hexagonFor = (site: ISiteProfile): IBattlefieldSize | undefined =>
  [{ radius: hexagonBefore }, ...SIZES].find(
    (size) => !sizeRefusal(sizeOf(size), site),
  );

/**
 * The flanks a mountain can stand on, as the player faces the enemy. The
 * picture of a long map lies on its side, with the player at the left.
 */
const flankName = (flank: MountainFlank, shape: MapShape): string =>
  shape === 'long'
    ? `${titleWords(flank)}, at the ${flank === 'left' ? 'Top' : 'Bottom'}`
    : titleWords(flank);

/** A water as the player reads it. */
const waterName = (water: SiteWater): string =>
  water === 'dry_bed' ? 'Dry River Bed' : titleWords(water);
const LARGEST_SEED = 0xffffffff;
/** How long the copy icon stays a tick. */
const COPIED_MS = 2000;

interface ILevels {
  readonly woods?: SiteLevel;
  readonly hills?: SiteLevel;
}

/**
 * The woods and hills choice that makes a site's vegetation and relief; absent
 * where no choice does, as for a code of another site.
 */
function levelsOf(site: ISiteProfile): ILevels {
  const base = TRIAL_SITES[site.landform]?.[site.water];
  if (!base) return {};
  const made = (choice: { woods: SiteLevel; hills: SiteLevel }) =>
    trialSite(site.landform, site.water, choice);
  // Usual first: where nothing grows every choice of woods makes the same.
  const order: readonly SiteLevel[] = ['usual', 'less', 'more'];
  return {
    woods: order.find(
      (woods) => made({ woods, hills: 'usual' }).vegetation === site.vegetation,
    ),
    hills: order.find(
      (hills) => made({ woods: 'usual', hills }).relief === site.relief,
    ),
  };
}

/** A setting with one choice only, as text where its select would stand. */
function OnlyChoice({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}): React.ReactElement {
  return (
    <dl>
      <dt className="text-text-theme-secondary mb-1 text-sm">{label}</dt>
      <dd className="text-text-theme-primary flex min-h-8 items-center text-sm pointer-coarse:min-h-11">
        {value}
      </dd>
    </dl>
  );
}

/** Woods or Hills; a site no choice makes reads "From Code". */
function LevelSelect({
  label,
  value,
  disabled,
  description,
  onChange,
}: {
  readonly label: string;
  readonly value?: SiteLevel;
  readonly disabled?: boolean;
  readonly description?: string;
  readonly onChange: (level: SiteLevel) => void;
}): React.ReactElement {
  return (
    <Select
      label={label}
      value={value ?? ''}
      disabled={disabled}
      description={description}
      onChange={(event) => {
        const level = SITE_LEVELS.find((l) => l === event.target.value);
        if (level) onChange(level);
      }}
      options={[
        ...(value ? [] : [{ value: '', label: 'From Code', disabled: true }]),
        ...SITE_LEVELS.map((level) => ({
          value: level,
          label: titleWords(level),
        })),
      ]}
    />
  );
}

/**
 * The settings in one line, e.g. "Valley, River, Small, More Woods". A usual
 * level is left out.
 */
function summaryOf(
  { site, radius, halfWidth }: IBattlefieldRecipe,
  { woods, hills }: ILevels,
): string {
  const levels =
    woods || hills
      ? [
          { name: 'Woods', level: woods },
          ...(site.landform === 'mountain_side'
            ? []
            : [{ name: 'Hills', level: hills }]),
        ].flatMap(({ name, level }) => {
          if (!level) return [`${name} From Code`];
          return level === 'usual' ? [] : [`${titleWords(level)} ${name}`];
        })
      : ['From Code'];
  const shape = shapeOf({ radius, halfWidth });
  return [
    titleWords(site.landform),
    waterName(site.water),
    shape === 'hexagon'
      ? SIZES.find((size) => size.radius === radius)?.label
      : titleWords(shape),
    ...(site.mountainOn ? [`Mountain ${titleWords(site.mountainOn)}`] : []),
    ...levels,
  ].join(', ');
}

/** Takes a pasted map code, or says why it cannot be used. */
function UseCodeDialog({
  onUse,
  onClose,
}: {
  readonly onUse: (recipe: IBattlefieldRecipe) => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const use = () => {
    const read = readRecipe(code);
    if ('error' in read) return setError(read.error);
    onUse(read.recipe);
    onClose();
  };
  return (
    <Dialog
      isOpen
      onClose={onClose}
      title="Use Map Code"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!code.trim()} onClick={use}>
            Use Code
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          use();
        }}
      >
        <Input
          label="Map Code"
          value={code}
          error={error}
          autoComplete="off"
          onChange={(event) => {
            setCode(event.target.value);
            setError(undefined);
          }}
        />
      </form>
    </Dialog>
  );
}

export function GeneratedMapForm({
  recipe,
  onChange,
  open,
  onOpen,
  children,
}: {
  readonly recipe: IBattlefieldRecipe;
  /** `typed`: the number is still being typed. */
  readonly onChange: (recipe: IBattlefieldRecipe, typed?: boolean) => void;
  /**
   * Whether a narrow screen shows the settings. The page keeps it, for the form
   * is made anew when a map appears where none was.
   */
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
  readonly children?: React.ReactNode;
}): React.ReactElement {
  const { site } = recipe;
  const size = sizeOf(recipe);
  const shape = shapeOf(recipe);
  /** Takes a site and a size; a site that cannot have it takes one it can. */
  const take = (next: ISiteProfile, wanted: IBattlefieldSize) => {
    if (shape === 'hexagon') hexagonBefore = recipe.radius;
    const fitting = sizeRefusal(sizeOf(wanted), next)
      ? (hexagonFor(next) ?? RECTANGLE_SIZES.long)
      : wanted;
    onChange(withSize({ ...recipe, site: next }, fitting));
  };
  const shapes = SHAPES.map((of) => {
    const made: IBattlefieldSize =
      of === 'hexagon'
        ? (hexagonFor(site) ?? { radius: hexagonBefore })
        : RECTANGLE_SIZES[of];
    return { of, made, refusal: sizeRefusal(sizeOf(made), site) };
  });
  /** Why a shape is greyed out for this landform, if one is. */
  const noShape = shapes.find(({ refusal }) => refusal)?.refusal;
  const reasonId = useId();
  const { woods, hills } = levelsOf(site);
  // What is in the number field while it is being typed, for the seed it made;
  // a seed set any other way shows itself.
  const [typed, setTyped] = useState<{ text: string; of: number }>();
  const hintId = useId();
  const [using, setUsing] = useState(false);
  /** The code just copied; the tick shows while it is the map's code. */
  const [copied, setCopied] = useState('');
  const [byHand, setByHand] = useState<string>();
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(''), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const change = (next: Partial<IBattlefieldRecipe>, typing?: boolean) => {
    onChange({ ...recipe, ...next }, typing);
  };
  const place = (
    landform: Landform,
    water: SiteWater,
    levels: ILevels = { woods, hills },
  ) => {
    const made = trialSite(landform, water, {
      woods: levels.woods ?? 'usual',
      hills: levels.hills ?? 'usual',
    });
    take(
      landform === 'mountain_side'
        ? withMountainOn(made, site.mountainOn ?? 'either')
        : made,
      recipe,
    );
  };
  const waters = Object.keys(TRIAL_SITES[site.landform] ?? {}) as SiteWater[];
  const refusalAt = (radius: BattlefieldRadius) =>
    sizeRefusal(sizeOf({ radius }), site);
  /** Why a size is greyed out for this landform, if one is. */
  const tooSmall = SIZES.map(({ radius }) => refusalAt(radius)).find(Boolean);
  const grows = site.plants !== 'none' || site.vegetation > 0;

  const copy = async () => {
    const code = recipeText(recipe);
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
    } catch {
      setByHand(code);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="secondary"
        className="flex items-center justify-between gap-2 text-left @2xl:hidden"
        aria-expanded={open}
        onClick={() => onOpen(!open)}
      >
        {summaryOf(recipe, { woods, hills })}
        <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size="inline" />
      </Button>
      <div
        data-testid="map-settings"
        className={`${open ? 'grid' : 'hidden @2xl:grid'} grid-cols-2 items-start gap-2`}
      >
        <Select
          label="Map Shape"
          value={shape}
          aria-describedby={noShape && reasonId}
          onChange={(event) => {
            const chosen = shapes.find(({ of }) => of === event.target.value);
            if (chosen) take(site, chosen.made);
          }}
          options={shapes.map(({ of, refusal }) => ({
            value: of,
            label: titleWords(of),
            disabled: !!refusal,
          }))}
        />
        {size.halfWidth !== undefined ? (
          <OnlyChoice
            label="Size"
            value={`${2 * Math.max(size.radius, size.halfWidth) + 1} by ${2 * Math.min(size.radius, size.halfWidth) + 1} Hexes`}
          />
        ) : (
          <Select
            label="Size"
            value={String(recipe.radius)}
            onChange={(event) => {
              const chosen = SIZES.find(
                ({ radius }) => String(radius) === event.target.value,
              );
              if (chosen) take(site, { radius: chosen.radius });
            }}
            description={tooSmall}
            options={SIZES.map(({ radius, label }) => ({
              value: String(radius),
              label: `${label}, Radius ${radius}`,
              disabled: !!refusalAt(radius),
            }))}
          />
        )}
        <p className="text-text-theme-secondary col-span-2 text-xs">
          {`The forces start ${startsApart(size)} hexes apart. `}
          <span id={reasonId}>{noShape}</span>
        </p>
        <Select
          label="Landform"
          value={site.landform}
          onChange={(event) => {
            const landform = event.target.value as Landform;
            const offered = Object.keys(
              TRIAL_SITES[landform] ?? {},
            ) as SiteWater[];
            const water = offered.includes(site.water)
              ? site.water
              : offered[0];
            if (water) place(landform, water);
          }}
          // One that needs another size or shape takes it when it is chosen.
          options={Object.keys(TRIAL_SITES).map((landform) => ({
            value: landform,
            label: titleWords(landform),
          }))}
        />
        <div data-testid="generated-water">
          {waters.length > 1 ? (
            <Select
              label="Water"
              value={site.water}
              onChange={(event) =>
                place(site.landform, event.target.value as SiteWater)
              }
              options={waters.map((water) => ({
                value: water,
                label: waterName(water),
              }))}
            />
          ) : (
            <OnlyChoice label="Water" value={waterName(site.water)} />
          )}
        </div>
        <LevelSelect
          label="Woods"
          value={woods}
          disabled={!grows}
          description={grows ? undefined : 'Nothing grows here.'}
          onChange={(level) =>
            place(site.landform, site.water, { woods: level, hills })
          }
        />
        {/* A mountain side has no hills to choose, but a flank. */}
        {site.landform === 'mountain_side' ? (
          <Select
            label="Mountain On"
            value={site.mountainOn ?? 'either'}
            onChange={(event) => {
              const flank = MOUNTAIN_FLANKS.find(
                (known) => known === event.target.value,
              );
              change({ site: withMountainOn(site, flank ?? 'either') });
            }}
            options={[
              ...MOUNTAIN_FLANKS.map((flank) => ({
                value: flank,
                label: flankName(flank, shape),
              })),
              { value: 'either', label: 'Either' },
            ]}
          />
        ) : (
          <LevelSelect
            label="Hills"
            value={hills}
            onChange={(level) =>
              place(site.landform, site.water, { woods, hills: level })
            }
          />
        )}
        <div className="col-span-2 flex items-start gap-2">
          {/* 12 characters and the field's own padding. */}
          <div className="w-[calc(12ch+1.75rem)] shrink-0">
            <Input
              label="Map Number"
              variant="compact"
              aria-describedby={hintId}
              inputMode="numeric"
              autoComplete="off"
              className="tabular-nums"
              value={
                typed?.of === recipe.seed ? typed.text : String(recipe.seed)
              }
              onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, '');
                if (Number(digits) > LARGEST_SEED) return;
                const seed = digits ? Number(digits) : recipe.seed;
                setTyped({ text: digits, of: seed });
                if (digits) change({ seed }, true);
              }}
              onBlur={() => setTyped(undefined)}
            />
          </div>
          {/* Level with the field, under its label. */}
          <div className="mt-6 flex items-center gap-2">
            <IconButton
              icon={copied === recipeText(recipe) ? 'check' : 'copy'}
              label="Copy Map Code"
              onClick={() => void copy()}
            />
            <ActionMenu
              label="More Map Actions"
              items={[
                { label: 'Use Map Code', onSelect: () => setUsing(true) },
              ]}
            />
            <span role="status" className="sr-only">
              {copied === recipeText(recipe) ? 'Copied' : ''}
            </span>
          </div>
        </div>
        <p id={hintId} className="text-text-theme-secondary col-span-2 text-xs">
          The same number and settings give the same map.
        </p>
        <div className="col-span-2">{children}</div>
      </div>

      {using && (
        <UseCodeDialog onClose={() => setUsing(false)} onUse={onChange} />
      )}
      {byHand && (
        <Dialog
          isOpen
          onClose={() => setByHand(undefined)}
          title="Copy Map Code"
        >
          <Textarea
            label="Map Code"
            description="Copying is not allowed here. Select the code and copy it by hand."
            readOnly
            rows={5}
            className="break-all"
            value={byHand}
            onFocus={(event) => event.target.select()}
          />
        </Dialog>
      )}
    </div>
  );
}
