/**
 * The button beside Fight with the automatic resets that are on. It opens the
 * battle's options over the page: the resets and whether the computer finishes
 * crippled units. Each change is saved at once.
 */
import React, { useEffect, useState } from 'react';

import type {
  ISandboxResets,
  ISandboxSetup,
} from '@/types/battlefield/SandboxSetup';

import {
  useResets,
  useResetsForm,
} from '@/components/gameplay/sandbox/useResetsForm';
import { Button, Checkbox, Select } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { Dialog } from '@/components/ui/Dialog';
import {
  PUT_BACK,
  RESET_WORDS,
  resetsLine,
  resetsShort,
  WHEN_LOST,
} from '@/lib/sandbox/resetWords';

function ResetsFields({
  resets,
  onChange,
}: {
  readonly resets: ISandboxResets;
  readonly onChange: (resets: ISandboxResets) => void;
}): React.ReactElement {
  const then = WHEN_LOST.find(({ value }) => value === resets.unitLost)?.then;
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className="text-text-theme-secondary p-0 text-sm">
          {RESET_WORDS.eachRound}
        </legend>
        <div className="flex flex-wrap gap-x-6">
          {PUT_BACK.map(([key, name]) => (
            <Checkbox
              key={key}
              label={name}
              checked={resets.eachTurn[key]}
              onChange={(value) =>
                onChange({
                  ...resets,
                  eachTurn: { ...resets.eachTurn, [key]: value },
                })
              }
            />
          ))}
        </div>
        {resets.eachTurn.damage && (
          <p className="text-text-theme-secondary text-xs">
            {RESET_WORDS.damageStays}
          </p>
        )}
      </fieldset>
      <div>
        <Select
          label={RESET_WORDS.whenLost}
          options={WHEN_LOST}
          value={resets.unitLost}
          onChange={(event) => {
            const chosen = WHEN_LOST.find(
              ({ value }) => value === event.target.value,
            );
            if (chosen) onChange({ ...resets, unitLost: chosen.value });
          }}
        />
        {then && (
          <p className="text-text-theme-secondary mt-1 text-xs">{then}</p>
        )}
      </div>
    </div>
  );
}

/** A part of the options under its heading. */
function Part({
  heading,
  children,
}: {
  readonly heading: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-text-theme-primary text-sm font-semibold">
        {heading}
      </h4>
      {children}
    </section>
  );
}

export function BattleOptions({
  setup,
  finishCrippled,
  onFinishCrippled,
  className = '',
}: {
  /** The page's setup, for a first change before any is stored. */
  readonly setup: () => ISandboxSetup;
  readonly finishCrippled: boolean;
  readonly onFinishCrippled: (on: boolean) => void;
  readonly className?: string;
}): React.ReactElement {
  const { resets } = useResets();
  const save = useResetsForm((state) => state.save);
  const [open, setOpen] = useState(false);
  // Storage is read after the first draw: the server has none.
  const [read, setRead] = useState(false);
  useEffect(() => setRead(true), []);
  const shown = read ? resets : undefined;
  const words = `Options: ${resetsLine(shown)}`;
  const on =
    !!shown &&
    (shown.unitLost !== 'nothing' ||
      Object.values(shown.eachTurn).some(Boolean));

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        // A phone shows shorter words; the name says them all in full.
        aria-label={words}
        title="Battle Options"
        aria-haspopup="dialog"
        // Wide enough for two lines of every reset, inside the button's height.
        className={`min-w-0 flex-1 basis-52 justify-start! py-0! text-left leading-tight md:flex-none md:basis-auto ${className}`}
        onClick={() => setOpen(true)}
      >
        <AppIcon
          name="loop"
          size="inline"
          className={`shrink-0 ${on ? 'text-accent' : ''}`}
        />
        <span className="md:hidden">{`Options: ${resetsShort(shown)}`}</span>
        <span className="max-md:hidden">{words}</span>
      </Button>
      <Dialog
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Battle Options"
        className="max-w-md"
      >
        <div className="flex flex-col gap-6">
          <Part heading={RESET_WORDS.title}>
            <ResetsFields
              resets={resets}
              onChange={(next) => save(next, setup())}
            />
          </Part>
          <Part heading="Computer Player">
            <Checkbox
              label="Computer Finishes Crippled Units"
              checked={finishCrippled}
              onChange={onFinishCrippled}
            />
          </Part>
        </div>
      </Dialog>
    </>
  );
}
