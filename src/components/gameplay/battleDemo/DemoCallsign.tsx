/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md */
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
  const tone =
    token?.side === GameSide.Player
      ? 'text-tactical-allied'
      : token?.side === GameSide.Opponent
        ? 'text-tactical-opposing'
        : undefined;
  return <span className={tone}>{token?.name ?? id}</span>;
}
