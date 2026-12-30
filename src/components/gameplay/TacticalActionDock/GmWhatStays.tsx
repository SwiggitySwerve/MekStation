import React from 'react';
import { createPortal } from 'react-dom';

import { BattleAction } from '../compactBattle/BattleWindow';

/** A narrow attack picker needs the full row for the two unit names. */
export const GmFactsHost = React.createContext<HTMLDivElement | null>(null);

/** Keep the explanation in the same scroll area as the fields. */
export function GmWhatStays({
  facts,
  children,
}: React.PropsWithChildren<{
  readonly facts: string;
}>): React.ReactElement {
  const id = React.useId();
  const [open, setOpen] = React.useState(false);
  const heading = React.useContext(GmFactsHost);
  const button = (
    <BattleAction
      icon="info"
      label="What Stays?"
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      onClick={() => {
        if (heading && !open)
          heading
            .closest('[data-correction-form]')
            ?.querySelector('[data-battle-scroll]')
            ?.scrollTo?.(0, 0);
        setOpen(!open);
      }}
    />
  );
  const explanation = open && (
    <p id={id} className="px-2">
      {facts}
    </p>
  );
  return (
    <div className="w-full">
      {heading && explanation}
      <div className="flex items-start">
        <div className="min-w-0 flex-1">{children}</div>
        {heading ? createPortal(button, heading) : button}
      </div>
      {!heading && explanation}
    </div>
  );
}
