/**
 * The form of the sandbox's automatic resets.
 * Each change is written to the setup at once and counts from the next round.
 */
import React, { useEffect, useRef } from 'react';

import type { ISandboxResets } from '@/types/battlefield/SandboxSetup';

import { FOCUS_RING } from '@/components/gameplay/AttackIntentComposer/composer.theme';
import { AppIcon } from '@/components/ui/AppIcon';
import { useSandboxUnits } from '@/lib/sandbox/useSandboxUnits';

import { BattleCheck, BattleSelect } from '../compactBattle/BattleFields';
import { useBattleSurface } from '../compactBattle/BattleSurface';
import { BattleAction, BattleSection } from '../compactBattle/BattleWindow';
import { useResets, useResetsForm } from './useResetsForm';

const PUT_BACK = [
  ['damage', 'Damage'],
  ['heat', 'Heat'],
  ['ammo', 'Ammo'],
] as const;

const WHEN_LOST: { value: ISandboxResets['unitLost']; label: string }[] = [
  { value: 'nothing', label: 'Nothing' },
  { value: 'respawn', label: 'Respawn' },
  { value: 'restart', label: 'Start Again' },
];

/** While the form is shown the sandbox panel holds nothing else. */
export function SandboxResets(): React.ReactElement {
  const { setShown, save } = useResetsForm();
  const { resets } = useResets();
  const units = useSandboxUnits();
  const dismissPanel = useBattleSurface()?.dismissPanel;
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    close.current?.focus({ preventScroll: true });
  }, []);

  /** Back to the battle: the form's panel closes with it. */
  const dismiss = (): void => {
    setShown(false);
    dismissPanel?.();
  };

  return (
    <div className="w-full min-w-0 px-1" data-sandbox-resets>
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
            className="-mr-3"
            onClick={dismiss}
          />
        </div>
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="text-tactical-text-secondary p-0 text-xs">
            Restore Both Sides at the Start of Each Round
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
              Lost torsos and some critical hits stay.
            </p>
          )}
        </fieldset>
        <button
          type="button"
          className={`text-tactical-text rounded-control flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 p-0 ${FOCUS_RING}`}
          onClick={() => units?.restoreEveryone()}
        >
          Restore Everyone Now
          <AppIcon name="repair" className="size-5" />
        </button>
        <div className="border-edge-box border-t pt-2">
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
          {resets.unitLost === 'respawn' && (
            <p className="text-tactical-text-secondary mt-1 mb-0 text-xs">
              It comes back where it started, next round.
            </p>
          )}
          {resets.unitLost === 'restart' && (
            <p className="text-tactical-text-secondary mt-1 mb-0 text-xs">
              Same map and units, new dice.
            </p>
          )}
        </div>
      </BattleSection>
    </div>
  );
}
