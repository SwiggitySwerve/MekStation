import { GameSide } from '@/types/gameplay';

import type { IDemoStep } from './types';

import { useBattleViewer } from '../battleSidesContext';
import { sideLook } from '../sideLook';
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
  const viewer = useBattleViewer();
  const tone = side && sideLook(side, viewer).textClass;
  return <span className={tone}>{children}</span>;
}
