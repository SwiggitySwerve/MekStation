/**
 * @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import React, { useRef } from 'react';

interface IComparisonPanel {
  readonly id: string;
  readonly label: string;
  readonly model: React.ReactNode;
}

/** The original, map and studio views share a drag surface and rotation. */
export function ComparisonStage({
  angle,
  rotate,
  reference,
  candidate,
  children,
}: {
  readonly angle: number;
  readonly rotate: (value: number) => void;
  readonly reference?: IComparisonPanel;
  readonly candidate: IComparisonPanel;
  readonly children?: React.ReactNode;
}): React.ReactElement {
  const drag = useRef<{ x: number; initial: number; pointer: number } | null>(
    null,
  );
  const panels = reference ? [reference, candidate] : [candidate];
  return (
    <div
      className={
        'border-tactical-border bg-surface-deep grid cursor-grab touch-pan-y border-y px-1 pb-3 select-none active:cursor-grabbing ' +
        (reference ? 'grid-cols-2' : 'grid-cols-1')
      }
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          x: event.clientX,
          initial: angle,
          pointer: event.pointerId,
        };
      }}
      onPointerMove={(event) => {
        const data = drag.current;
        if (data?.pointer === event.pointerId)
          rotate(
            data.initial +
              (360 * (event.clientX - data.x)) /
                event.currentTarget.clientWidth,
          );
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
    >
      {panels.map((panel) => (
        <figure
          key={panel.id}
          className="relative flex min-w-0 flex-col items-center"
        >
          <div
            className={
              (reference
                ? 'h-[clamp(10rem,39vw,21rem)]'
                : 'h-[min(80vw,42dvh)]') +
              ' w-full sm:h-[clamp(15rem,34vw,24rem)] lg:h-[clamp(15rem,39vh,26rem)]'
            }
          >
            {panel.model}
          </div>
          <figcaption
            className={
              (panel === reference
                ? 'text-tactical-text-secondary'
                : 'text-tactical-primary') + ' mt-1 text-sm font-semibold'
            }
          >
            {panel.label}
          </figcaption>
        </figure>
      ))}
      {children}
    </div>
  );
}
