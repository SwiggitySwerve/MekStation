import React from 'react';

import type { IconSize } from '@/components/ui/SvgIcon';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { MovementType } from '@/types/gameplay';

import { DemoStepKind, type stepKind } from './demoInspectorModel';

// Shape carries the meaning even without color. Walk and run use the same
// single and double chevrons as the map. A jump follows an arc.
const STEP_ICONS: Record<
  ReturnType<typeof stepKind>,
  readonly [AppIconName, string]
> = {
  [DemoStepKind.Initiative]: ['roll', 'text-tactical-primary'],
  [MovementType.Walk]: ['chevron-right', 'text-tactical-allied'],
  [MovementType.Run]: ['chevrons-right', 'text-tactical-allied'],
  [MovementType.Jump]: ['jump', 'text-tactical-allied'],
  [DemoStepKind.Lock]: ['lock', 'text-tactical-text-secondary'],
  [DemoStepKind.Declare]: ['encounter', 'text-tactical-warning'],
  [DemoStepKind.Hit]: ['impact', 'text-tactical-warning'],
  [DemoStepKind.Miss]: ['close', 'text-tactical-text-muted'],
  [DemoStepKind.Internal]: ['breach', 'text-tactical-danger'],
  [DemoStepKind.Engine]: ['destroyed', 'text-tactical-danger'],
  [DemoStepKind.Melee]: ['swords', ''],
  [DemoStepKind.Pass]: ['skip-forward', 'text-tactical-text-muted'],
  [DemoStepKind.Heat]: ['flame', 'text-tactical-warning'],
  [DemoStepKind.Result]: ['check', 'text-tactical-success'],
};

export function StepIcon({
  kind,
  size = 'toolbar',
}: {
  readonly kind: ReturnType<typeof stepKind>;
  readonly size?: IconSize;
}): React.ReactElement {
  const [icon, tone] = STEP_ICONS[kind];
  return (
    <AppIcon name={icon} data-step-kind={kind} size={size} className={tone} />
  );
}
