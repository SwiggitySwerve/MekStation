/**
 * The sandbox menu's button for the automatic resets and the form it opens.
 * Each change is written to the setup at once and counts from the next turn.
 */
import React, { useEffect, useRef, useState } from 'react';

import type { ISandboxResets } from '@/types/battlefield/SandboxSetup';

import { AppIcon } from '@/components/ui/AppIcon';
import { readSandboxSetup, saveSandboxSetup } from '@/lib/sandbox/sandboxSetup';

import { BattleCheck, BattleSelect } from '../compactBattle/BattleFields';
import { BattleAction, BattleSection } from '../compactBattle/BattleWindow';
import { BATTLE_MENU_ITEM } from '../compactBattle/GmToolsLink';

const OFF: ISandboxResets = {
  unitLost: 'nothing',
  eachTurn: { damage: false, heat: false, ammo: false },
};

const PUT_BACK = [
  ['damage', 'Damage'],
  ['heat', 'Heat'],
  ['ammo', 'Ammo'],
] as const;

const WHEN_LOST: { value: ISandboxResets['unitLost']; label: string }[] = [
  { value: 'nothing', label: 'Nothing' },
  { value: 'restart', label: 'Start Again' },
];

/** While the form is open it takes the menu over, as a question does. */
export function SandboxResets({
  open,
}: {
  readonly open: boolean;
}): React.ReactElement {
  const [shown, setShown] = useState(false);
  const [resets, setResets] = useState(() => readSandboxSetup()?.resets ?? OFF);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const closed = useRef(false);

  useEffect(() => {
    if (!open) setShown(false);
  }, [open]);
  useEffect(() => {
    if (shown) {
      close.current?.focus({ preventScroll: true });
    } else if (closed.current) {
      closed.current = false;
      trigger.current?.focus();
    }
  }, [shown]);

  const change = (next: ISandboxResets): void => {
    setResets(next);
    const setup = readSandboxSetup();
    if (setup) saveSandboxSetup({ ...setup, resets: next });
  };
  const dismiss = (): void => {
    closed.current = true;
    setShown(false);
  };

  const on =
    resets.unitLost !== 'nothing' ||
    Object.values(resets.eachTurn).some(Boolean);
  const label = on ? 'Automatic Resets, On' : 'Automatic Resets';

  if (!shown)
    return (
      <button
        ref={trigger}
        type="button"
        className={BATTLE_MENU_ITEM}
        title={label}
        aria-label={label}
        aria-pressed={on}
        data-shows-on
        onClick={() => setShown(true)}
      >
        <AppIcon name="refresh" className="inline-block size-4" />
      </button>
    );
  return (
    // The menu dissolves a group that stands directly in it, so this box holds
    // the form together.
    <div className="w-full min-w-0 basis-full" data-sandbox-resets>
      <BattleSection
        role="group"
        aria-label="Automatic Resets"
        data-takes-over
        className="px-2 pb-1 text-sm"
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          dismiss();
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <strong>Automatic Resets</strong>
          <BattleAction
            ref={close}
            icon="close"
            label="Close Automatic Resets"
            onClick={dismiss}
          />
        </div>
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="text-tactical-text-secondary p-0 text-xs">
            Each Turn, Put Back
          </legend>
          <div className="flex flex-wrap justify-between gap-x-2">
            {PUT_BACK.map(([key, name]) => (
              <BattleCheck
                key={key}
                label={name}
                checked={resets.eachTurn[key]}
                onChange={(value) =>
                  change({
                    ...resets,
                    eachTurn: { ...resets.eachTurn, [key]: value },
                  })
                }
              />
            ))}
          </div>
          <p className="text-tactical-text-secondary m-0 text-xs">
            Some damage stays: a lost torso, and hits that made the unit fall.
          </p>
        </fieldset>
        <div className="border-edge-box mt-2 border-t pt-2">
          <div
            aria-hidden="true"
            className="text-tactical-text-secondary text-xs"
          >
            When a Unit Is Lost
          </div>
          <BattleSelect
            hideLabel
            label="When a Unit Is Lost"
            options={WHEN_LOST}
            value={resets.unitLost}
            onChange={(event) => {
              const chosen = WHEN_LOST.find(
                ({ value }) => value === event.target.value,
              );
              if (chosen) change({ ...resets, unitLost: chosen.value });
            }}
          />
        </div>
      </BattleSection>
    </div>
  );
}
