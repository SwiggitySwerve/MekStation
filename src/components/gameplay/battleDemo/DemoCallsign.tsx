import { GameSide } from '@/types/gameplay';

import type { IDemoStep } from './types';

import { demoUnitToken } from './demoInspectorModel';

/** Preserve each unit's map color in the action, timeline and damage rows. */
export function DemoCallsign({
  step,
  id,
}: {
  readonly step: IDemoStep;
  readonly id: string;
}): React.ReactElement {
  const token = demoUnitToken(step, id);
  return <DemoSide side={token?.side}>{token?.name ?? id}</DemoSide>;
}

export function DemoSide({
  side,
  children,
}: React.PropsWithChildren<{ readonly side?: GameSide }>): React.ReactElement {
  const tone =
    side === GameSide.Player
      ? 'text-tactical-allied'
      : side === GameSide.Opponent
        ? 'text-tactical-opposing'
        : undefined;
  return <span className={tone}>{children}</span>;
}
