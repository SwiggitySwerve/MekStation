import React from 'react';
import { createPortal } from 'react-dom';

/**
 * Where the bar's menu orders render. `undefined` is the embedded bar, so
 * the orders stay inline; an element is the immersive match's menu, which
 * receives them through a portal; `null` is that menu still mounting, so
 * nothing renders rather than flashing the orders inline first.
 */
export function MenuOutlet({
  host,
  children,
}: {
  readonly host: HTMLElement | null | undefined;
  readonly children: React.ReactNode;
}): React.ReactElement | null {
  if (host === undefined) return <>{children}</>;
  if (host === null) return null;
  return createPortal(children, host);
}

/** Keep one missing seat's question and answers together above the scrolling options. */
export const PauseDecisionHost = React.createContext<
  HTMLElement | null | undefined
>(undefined);

/** Reveal a newly actionable question even when the options are open. */
export const RevealPauseQuestion = React.createContext<
  (() => void) | undefined
>(undefined);

/** Keep a closed network visible even when its repair tools are folded. */
export const PauseRecoveryHost = React.createContext<
  | {
      readonly tools: HTMLElement | null;
      readonly request: HTMLElement | null;
      readonly setRequestPanel: React.RefCallback<HTMLDivElement>;
      readonly status: HTMLElement | null | undefined;
      readonly attention: HTMLElement | null;
    }
  | undefined
>(undefined);
