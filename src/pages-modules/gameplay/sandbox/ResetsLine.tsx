/**
 * The line beside Fight that says which automatic resets are on. A press opens
 * their form over the page; each change is saved at once.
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
import { Checkbox, Select } from '@/components/ui';
import { Dialog } from '@/components/ui/Dialog';
import {
  PUT_BACK,
  RESET_WORDS,
  resetsLine,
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

export function ResetsLine({
  setup,
  className = '',
}: {
  /** The page's setup, for a first change before any is stored. */
  readonly setup: () => ISandboxSetup;
  readonly className?: string;
}): React.ReactElement {
  const { resets } = useResets();
  const save = useResetsForm((state) => state.save);
  const [open, setOpen] = useState(false);
  // Storage is read after the first draw: the server has none.
  const [read, setRead] = useState(false);
  useEffect(() => setRead(true), []);

  return (
    <>
      <button
        type="button"
        title="Change Automatic Resets"
        aria-haspopup="dialog"
        className={`text-text-theme-secondary hover:text-text-theme-primary focus-visible:ring-accent rounded-control min-h-8 min-w-0 flex-1 basis-40 cursor-pointer p-0 text-left text-sm underline underline-offset-4 focus-visible:ring-2 focus-visible:outline-none md:flex-none md:basis-auto pointer-coarse:min-h-11 ${className}`}
        onClick={() => setOpen(true)}
      >
        {resetsLine(read ? resets : undefined)}
      </button>
      <Dialog
        isOpen={open}
        onClose={() => setOpen(false)}
        title={RESET_WORDS.title}
        className="max-w-md"
      >
        <ResetsFields
          resets={resets}
          onChange={(next) => save(next, setup())}
        />
      </Dialog>
    </>
  );
}
