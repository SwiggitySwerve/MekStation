/**
 * The choices of a generated map: landform, water, size, woods, hills and map
 * number, with the map (`children`) under them, on a phone under the landform
 * and water. The recipe is the state; every choice hands on a new one.
 */
import React, { useState } from 'react';

import type {
  BattlefieldRadius,
  IBattlefieldRecipe,
} from '@/types/battlefield/Battlefield';
import type {
  ISiteProfile,
  Landform,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

import {
  ActionMenu,
  Button,
  Dialog,
  Input,
  Select,
  Textarea,
} from '@/components/ui';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { titleWords } from '@/utils/formatting/titleWords';
import { readRecipe, recipeText } from '@/utils/gameplay/battlefield/recipe';
import {
  SITE_LEVELS,
  type SiteLevel,
  TRIAL_SITES,
  trialSite,
} from '@/utils/gameplay/battlefield/trialSites';

const SIZES: readonly { radius: BattlefieldRadius; label: string }[] = [
  { radius: 8, label: 'Small, Radius 8' },
  { radius: 12, label: 'Medium, Radius 12' },
  { radius: 17, label: 'Large, Radius 17' },
  { radius: 5, label: 'Tiny, Radius 5' },
];
const LARGEST_SEED = 0xffffffff;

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
  children,
}: {
  readonly recipe: IBattlefieldRecipe;
  /** `typed`: the number is still being typed. */
  readonly onChange: (recipe: IBattlefieldRecipe, typed?: boolean) => void;
  readonly children?: React.ReactNode;
}): React.ReactElement {
  const { site } = recipe;
  const { woods, hills } = levelsOf(site);
  // What is in the number field while it is being typed; else the seed.
  const [typed, setTyped] = useState<string>();
  const [using, setUsing] = useState(false);
  const [said, setSaid] = useState('');
  const [byHand, setByHand] = useState<string>();

  const change = (next: Partial<IBattlefieldRecipe>, typing?: boolean) => {
    setSaid('');
    onChange({ ...recipe, ...next }, typing);
  };
  const place = (
    landform: Landform,
    water: SiteWater,
    levels: ILevels = { woods, hills },
  ) =>
    change({
      site: trialSite(landform, water, {
        woods: levels.woods ?? 'usual',
        hills: levels.hills ?? 'usual',
      }),
    });
  const waters = Object.keys(TRIAL_SITES[site.landform] ?? {}) as SiteWater[];
  const grows = site.plants !== 'none' || site.vegetation > 0;

  const copy = async () => {
    const code = recipeText(recipe);
    try {
      await navigator.clipboard.writeText(code);
      setSaid('Map code copied.');
    } catch {
      setByHand(code);
    }
  };

  return (
    // The groups wrap in one row; on a phone the map moves between them.
    <div className="flex flex-wrap items-start gap-4">
      <div className="flex min-w-0 flex-wrap items-start gap-4 max-md:order-1 max-md:w-full max-md:[&>*]:flex-1">
        <div className="w-40 max-md:w-auto">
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
            options={(Object.keys(TRIAL_SITES) as Landform[]).map(
              (landform) => ({
                value: landform,
                label: titleWords(landform),
              }),
            )}
          />
        </div>
        <div className="w-32 max-md:w-auto" data-testid="generated-water">
          {waters.length > 1 ? (
            <Select
              label="Water"
              value={site.water}
              onChange={(event) =>
                place(site.landform, event.target.value as SiteWater)
              }
              options={waters.map((water) => ({
                value: water,
                label: titleWords(water),
              }))}
            />
          ) : (
            <dl>
              <dt className="text-text-theme-secondary mb-1 text-sm">Water</dt>
              <dd className="text-text-theme-primary flex min-h-8 items-center pointer-coarse:min-h-11">
                {titleWords(site.water)}
              </dd>
            </dl>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap items-start gap-4 max-md:order-3 max-md:grid max-md:w-full max-md:grid-cols-2">
        <div className="w-48 max-md:col-span-2 max-md:w-auto">
          <Select
            label="Size"
            value={String(recipe.radius)}
            onChange={(event) => {
              const size = SIZES.find(
                ({ radius }) => String(radius) === event.target.value,
              );
              if (size) change({ radius: size.radius });
            }}
            options={SIZES.map(({ radius, label }) => ({
              value: String(radius),
              label,
            }))}
          />
        </div>
        <div className="w-32 max-md:w-auto">
          <LevelSelect
            label="Woods"
            value={woods}
            disabled={!grows}
            description={grows ? undefined : 'Nothing grows here.'}
            onChange={(level) =>
              place(site.landform, site.water, { woods: level, hills })
            }
          />
        </div>
        <div className="w-32 max-md:w-auto">
          <LevelSelect
            label="Hills"
            value={hills}
            onChange={(level) =>
              place(site.landform, site.water, { woods, hills: level })
            }
          />
        </div>
        <div className="flex items-end gap-2 max-md:col-span-2">
          {/* 12 characters and the field's own padding. */}
          <div className="w-[calc(12ch+1.75rem)]">
            <Input
              label="Map Number"
              inputMode="numeric"
              autoComplete="off"
              className="tabular-nums"
              value={typed ?? String(recipe.seed)}
              onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, '');
                if (Number(digits) > LARGEST_SEED) return;
                setTyped(digits);
                if (digits) change({ seed: Number(digits) }, true);
              }}
              onBlur={() => setTyped(undefined)}
            />
          </div>
          <Button
            type="button"
            variant="secondary"
            className="whitespace-nowrap"
            onClick={() => {
              setTyped(undefined);
              change({ seed: newMapNumber() });
            }}
          >
            New Map
          </Button>
          <ActionMenu
            label="More Map Actions"
            items={[
              { label: 'Copy Map Code', onSelect: () => void copy() },
              { label: 'Use Map Code', onSelect: () => setUsing(true) },
            ]}
          />
        </div>
      </div>

      {/* Empty until there is something to say, and then it is read out. */}
      <p
        role="status"
        className="text-text-theme-secondary text-sm empty:hidden max-md:order-3 max-md:w-full"
      >
        {said}
      </p>
      <div className="w-full min-w-0 max-md:order-2 md:order-last">
        {children}
      </div>

      {using && (
        <UseCodeDialog
          onClose={() => setUsing(false)}
          onUse={(next) => {
            setTyped(undefined);
            setSaid('');
            onChange(next);
          }}
        />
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
