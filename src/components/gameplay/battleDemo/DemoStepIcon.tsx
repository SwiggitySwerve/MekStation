import React from 'react';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { SvgIcon, type IconSize } from '@/components/ui/SvgIcon';
import { MovementType } from '@/types/gameplay';

import { DemoStepKind, type stepKind } from './demoInspectorModel';

// Shape carries the meaning even without color. Walk and run use the same
// single and double chevrons as the map. A jump follows an arc.
const STEP_ICONS: Record<
  ReturnType<typeof stepKind>,
  readonly [AppIconName | React.ReactElement, string]
> = {
  [DemoStepKind.Initiative]: ['roll', 'text-tactical-primary'],
  [MovementType.Walk]: ['chevron-right', 'text-tactical-allied'],
  [MovementType.Run]: ['chevrons-right', 'text-tactical-allied'],
  [MovementType.Jump]: [
    <path key="jump" d="M2 18C6 2 16 2 21 17m-7-3 7 4 1-8" />,
    'text-tactical-allied',
  ],
  [DemoStepKind.Lock]: ['lock', 'text-tactical-text-secondary'],
  [DemoStepKind.Declare]: ['encounter', 'text-tactical-warning'],
  [DemoStepKind.Hit]: ['impact', 'text-tactical-warning'],
  [DemoStepKind.Miss]: ['close', 'text-tactical-text-muted'],
  [DemoStepKind.Internal]: [
    <path
      key="breach"
      d="m4 3 8 3 8-3v8c0 4-4 8-8 10-4-2-8-6-8-10z M14 4l-5 8h6l-4 8"
    />,
    'text-tactical-danger',
  ],
  [DemoStepKind.Engine]: [
    <path
      key="destroyed"
      d="M3 4l7 3 2-5 3 6 6-3-3 7 4 4-7-1-3 7-2-7-8 3 5-7Z M10 10l4 4m0-4-4 4"
    />,
    'text-tactical-danger',
  ],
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
  return typeof icon === 'string' ? (
    <AppIcon name={icon} data-step-kind={kind} size={size} className={tone} />
  ) : (
    <SvgIcon data-step-kind={kind} size={size} className={tone}>
      {icon}
    </SvgIcon>
  );
}
