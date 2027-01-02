import React, { useRef } from 'react';

interface IComparisonPanel {
  readonly id: string;
  readonly label: string;
  readonly model: React.ReactNode;
}

/** The original, map and studio views share a drag surface and rotation. */
export function ComparisonStage({
  pinOnPhone,
  angle,
  rotate,
  reference,
  candidate,
  children,
}: {
  readonly pinOnPhone: boolean;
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
      className={[
        'border-tactical-border bg-surface-deep grid cursor-grab touch-pan-y border-t px-1 select-none active:cursor-grabbing',
        reference ? 'grid-cols-2 pb-3' : 'grid-cols-1 pb-1 sm:pb-3',
        pinOnPhone ? 'max-sm:sticky max-sm:top-0 max-sm:z-10' : '',
      ].join(' ')}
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
                : 'h-[var(--studio-height)]') +
              ' w-full sm:h-[clamp(15rem,34vw,24rem)] lg:h-[clamp(15rem,39vh,26rem)]'
            }
          >
            {panel.model}
          </div>
          <figcaption
            className={`text-tactical-text-secondary mt-1 text-sm ${reference ? '' : 'order-first sm:order-last'}`}
          >
            {panel.label}
          </figcaption>
        </figure>
      ))}
      {children}
    </div>
  );
}
