/** The map number, and the code that stands for the whole map. */
import React, { useEffect, useId, useState } from 'react';

import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
import type { IMapChoice } from '@/types/battlefield/MapChoice';

import {
  ActionMenu,
  Button,
  Dialog,
  IconButton,
  Input,
  Textarea,
} from '@/components/ui';
import {
  readRecipe,
  recipeText,
  WORKS_ELSEWHERE,
} from '@/utils/gameplay/battlefield/recipe';

import { LockedValue } from './LockedValue';

const LARGEST_SEED = 0xffffffff;
/** How long the copy icon stays a tick. */
const COPIED_MS = 2000;

/** Takes a pasted map code, or says why it cannot be used. */
function UseCodeDialog({
  takesWorks,
  takesRectangles,
  onUse,
  onClose,
}: {
  readonly takesWorks: boolean;
  readonly takesRectangles: boolean;
  readonly onUse: (recipe: IBattlefieldRecipe) => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const use = () => {
    const read = readRecipe(code);
    if ('error' in read) return setError(read.error);
    if (read.recipe.works && !takesWorks) return setError(WORKS_ELSEWHERE);
    if (!takesRectangles && read.recipe.halfWidth !== undefined)
      return setError(
        'This map code is of a long or wide map. It cannot be used here.',
      );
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

export function MapNumberRow({
  recipe,
  disabled,
  lockedBy,
  takesCodes,
  takesWorks,
  takesRectangles,
  numbered,
  onNumber,
  onCode,
}: {
  readonly recipe: IBattlefieldRecipe;
  readonly disabled: boolean;
  readonly lockedBy?: string;
  /** Whether a pasted code may take the place of the map. */
  readonly takesCodes: boolean;
  /** Whether that code may ask for works. */
  readonly takesWorks: boolean;
  /** Whether a code may be of a long or wide map. */
  readonly takesRectangles: boolean;
  /** The same choices under another number. */
  readonly numbered: (seed: number) => IMapChoice;
  /** The number is still being typed. */
  readonly onNumber: (map: IMapChoice) => void;
  readonly onCode: (recipe: IBattlefieldRecipe) => void;
}): React.ReactElement {
  // What is in the number field while it is being typed, for the map it made;
  // a map set any other way shows itself.
  const [typed, setTyped] = useState<{
    text: string;
    made: IBattlefieldRecipe;
  }>();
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
    <>
      <div className="col-span-2 flex items-start gap-2">
        {/* 12 characters and the field's own padding. */}
        <div className="w-[calc(12ch+1.75rem)] shrink-0">
          {lockedBy ? (
            <LockedValue label="Map Number" by={lockedBy}>
              {recipe.seed}
            </LockedValue>
          ) : (
            <Input
              label="Map Number"
              variant="compact"
              aria-describedby={hintId}
              inputMode="numeric"
              autoComplete="off"
              className="tabular-nums"
              value={typed?.made === recipe ? typed.text : String(recipe.seed)}
              disabled={disabled}
              onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, '');
                if (Number(digits) > LARGEST_SEED) return;
                const made = digits ? numbered(Number(digits)) : undefined;
                setTyped({ text: digits, made: made?.recipe ?? recipe });
                if (made) onNumber(made);
              }}
              onBlur={() => setTyped(undefined)}
            />
          )}
        </div>
        {/* Level with the field, under its label. */}
        <div className="mt-6 flex items-center gap-2">
          <IconButton
            icon={copied === recipeText(recipe) ? 'check' : 'copy'}
            label="Copy Map Code"
            onClick={() => void copy()}
          />
          {takesCodes && (
            <ActionMenu
              label="More Map Actions"
              items={[
                { label: 'Use Map Code', onSelect: () => setUsing(true) },
              ]}
            />
          )}
          <span role="status" className="sr-only">
            {copied === recipeText(recipe) ? 'Copied' : ''}
          </span>
        </div>
      </div>
      <p id={hintId} className="text-text-theme-secondary col-span-2 text-xs">
        The same number and settings give the same map.
      </p>
      {using && (
        <UseCodeDialog
          takesWorks={takesWorks}
          takesRectangles={takesRectangles}
          onClose={() => setUsing(false)}
          onUse={onCode}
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
    </>
  );
}
