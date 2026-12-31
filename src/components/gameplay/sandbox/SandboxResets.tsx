/**
 * The sandbox menu's button for the automatic resets and the form it opens.
 * Each change is written to the setup at once and counts from the next round.
 */
import React, { useEffect, useRef } from 'react';

import type { ISandboxResets } from '@/types/battlefield/SandboxSetup';

import { AppIcon } from '@/components/ui/AppIcon';

import { BattleCheck, BattleSelect } from '../compactBattle/BattleFields';
import { useBattleSurface } from '../compactBattle/BattleSurface';
import { BattleAction, BattleSection } from '../compactBattle/BattleWindow';
import { BATTLE_MENU_ITEM } from '../compactBattle/GmToolsLink';
import { useResets, useResetsForm } from './useResetsForm';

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
  const { shown, setShown, save } = useResetsForm();
  const { resets, on } = useResets();
  const dismissPanel = useBattleSurface()?.dismissPanel;
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) setShown(false);
  }, [open, setShown]);
  // The next battle's menu starts without the form.
  useEffect(() => () => setShown(false), [setShown]);
  useEffect(() => {
    if (shown) close.current?.focus({ preventScroll: true });
  }, [shown]);

  /** Back to the battle: the form's menu closes with it. */
  const dismiss = (): void => {
    setShown(false);
    dismissPanel?.();
  };
  const label = on ? 'Automatic Resets: On' : 'Automatic Resets';

  if (!shown)
    return (
      <button
        type="button"
        className={BATTLE_MENU_ITEM}
        title={label}
        aria-label={label}
        onClick={() => setShown(true)}
      >
        <AppIcon
          name="loop"
          className={`inline-block size-4 ${on ? 'text-accent' : ''}`}
        />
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
            // The picture, not the target around it, meets the right edge.
            className="-mr-2.5"
            onClick={dismiss}
          />
        </div>
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="text-tactical-text-secondary p-0 text-xs">
            At the Start of Each Round, Restore for Both Sides
          </legend>
          <div className="flex flex-wrap justify-between gap-x-3 [&_label]:gap-1">
            {PUT_BACK.map(([key, name]) => (
              <BattleCheck
                key={key}
                label={name}
                checked={resets.eachTurn[key]}
                onChange={(value) =>
                  save({
                    ...resets,
                    eachTurn: { ...resets.eachTurn, [key]: value },
                  })
                }
              />
            ))}
          </div>
          {resets.eachTurn.damage && (
            <p className="text-tactical-text-secondary m-0 text-xs">
              A lost torso stays lost, and so does its arm. A gyro or leg hit
              stays if the unit fell after it.
            </p>
          )}
        </fieldset>
        <div className="border-edge-box mt-2 border-t pt-2">
          <div
            aria-hidden="true"
            className="text-tactical-text-secondary mb-1 text-xs"
          >
            When Any Unit Is Destroyed or Ejects
          </div>
          <BattleSelect
            hideLabel
            label="When Any Unit Is Destroyed or Ejects"
            className="min-h-11 min-w-0 flex-1 truncate bg-transparent"
            options={WHEN_LOST}
            value={resets.unitLost}
            onChange={(event) => {
              const chosen = WHEN_LOST.find(
                ({ value }) => value === event.target.value,
              );
              if (chosen) save({ ...resets, unitLost: chosen.value });
            }}
          />
          {resets.unitLost === 'restart' && (
            <p className="text-tactical-text-secondary m-0 text-xs">
              Same map and units, new dice.
            </p>
          )}
        </div>
      </BattleSection>
    </div>
  );
}
