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

/** The pause places a prerequisite before decisions, but keeps optional help below. */
export const PauseRecoveryHost = React.createContext<
  HTMLElement | null | undefined
>(undefined);
