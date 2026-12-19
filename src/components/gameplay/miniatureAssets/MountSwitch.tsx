/**
 * The device switch for prepared weapon mounts. Any screen that offers
 * battle appearances may render it; the state lives in `preferences.ts`.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import React, { useId } from 'react';

import { setMountSwitch, useMountSwitch } from './preferences';

export function MountSwitch({
  className = '',
}: {
  readonly className?: string;
}): React.ReactElement {
  const on = useMountSwitch();
  const help = useId();
  return (
    <div className={'flex min-w-0 flex-col gap-1 ' + className}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-describedby={help}
        onClick={() => setMountSwitch(!on)}
        className="group text-tactical-text focus-visible:ring-tactical-primary inline-flex min-h-11 w-fit items-center gap-3 rounded-lg pr-2 text-sm font-medium focus-visible:ring-2"
      >
        <span
          aria-hidden="true"
          className="border-tactical-border bg-tactical-surface-raised group-aria-checked:border-tactical-primary group-aria-checked:bg-tactical-primary relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors motion-reduce:transition-none"
        >
          <span className="bg-tactical-text-secondary group-aria-checked:bg-tactical-surface absolute left-0.5 size-5 rounded-full transition-transform group-aria-checked:translate-x-5 motion-reduce:transition-none" />
        </span>
        Show Fitted Weapon Mounts
      </button>
      <p
        id={help}
        className="text-tactical-text-secondary text-xs leading-relaxed"
      >
        Shows fitted weapons on every design that has a weapon mount, on this
        device; an appearance chosen for a single design still wins.
      </p>
    </div>
  );
}
