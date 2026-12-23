/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md */
import React from 'react';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { SvgIcon, type IconSize } from '@/components/ui/SvgIcon';
import { MovementType } from '@/types/gameplay';

import { DemoStepKind, type stepKind } from './demoInspectorModel';

// Two facets keep the blades silver on both the map and the selected row.
// A dark edge separates the blades where they cross.
const silverSword = (
  <g strokeWidth="1" className="stroke-slate-700">
    <path
      data-silver-blade=""
      className="fill-slate-300"
      d="M1.5 1.5 7 3l11 11-4 4L3 7Z"
    />
    <path
      className="fill-slate-50 stroke-none"
      d="M2.6 2.6 6.7 3.6 17 14l-1.6 1.6Z"
    />
    <path className="stroke-slate-400" strokeWidth="3" d="m16 16 5 5" />
    <path
      className="stroke-slate-100"
      strokeWidth="2"
      d="m12.5 18.5 6-6m1.5 9.5 2-2"
    />
  </g>
);

// Shape carries the meaning even without color. Walk and run use the same
// single and double chevrons as the map. A jump follows an arc.
const STEP_ICONS: Record<
  ReturnType<typeof stepKind>,
  readonly [AppIconName | React.ReactElement, string]
> = {
  [DemoStepKind.Initiative]: [
    <g key="die">
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M8 8h.1M16 8h.1M12 12h.1M8 16h.1M16 16h.1" strokeWidth="3" />
    </g>,
    'text-tactical-primary',
  ],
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
  [DemoStepKind.Melee]: [
    <g key="swords">
      <g transform="translate(24 0) scale(-1 1)">{silverSword}</g>
      {silverSword}
    </g>,
    'text-slate-200',
  ],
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
    <SvgIcon
      data-step-kind={kind}
      data-icon-name={kind === DemoStepKind.Melee ? 'swords' : undefined}
      size={size}
      className={tone}
    >
      {icon}
    </SvgIcon>
  );
}
