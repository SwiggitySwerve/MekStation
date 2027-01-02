import React, { useRef, useState } from 'react';

import { Dialog, IconButton } from '@/components/ui';

import type { IMiniatureLoadout } from './loadout/types';

import { mountLabel } from './loadout/view';
import styles from './ModelEnlargement.module.css';
import { ModelRotation } from './ModelRotation';

interface IRotation {
  readonly angle: number;
  readonly rotate: (angle: number) => void;
  readonly step: number;
}

/** A turn across the studio. The editor uses a fixed drag sensitivity. */
export function useModelDrag(
  angle: number,
  rotate: IRotation['rotate'],
  pixelsPerDegree?: number,
): Pick<
  React.DOMAttributes<HTMLDivElement>,
  | 'onPointerDown'
  | 'onPointerMove'
  | 'onPointerUp'
  | 'onPointerCancel'
  | 'onLostPointerCapture'
> {
  const drag = useRef<{ x: number; initial: number; pointer: number } | null>(
    null,
  );
  const release = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  };
  return {
    onPointerDown(event: React.PointerEvent<HTMLDivElement>): void {
      // React also bubbles events from the credit, zoom and inspection portals.
      if (
        event.button !== 0 ||
        !event.isPrimary ||
        !(event.target instanceof Node) ||
        !event.currentTarget.contains(event.target)
      )
        return;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      drag.current = {
        x: event.clientX,
        initial: angle,
        pointer: event.pointerId,
      };
    },
    onPointerMove(event: React.PointerEvent<HTMLDivElement>): void {
      const start = drag.current;
      if (start?.pointer !== event.pointerId) return;
      const delta = event.clientX - start.x;
      rotate(
        start.initial +
          (pixelsPerDegree
            ? delta / pixelsPerDegree
            : (360 * delta) / event.currentTarget.clientWidth),
      );
    },
    onPointerUp: release,
    onPointerCancel: release,
    onLostPointerCapture: release,
  };
}

/** Both sizes share the fitted parts, pose and selection. Never reload a unit on zoom.
 * @spec src/components/gameplay/miniatureWorkshop/RULES.md
 */
export function ModelEnlargement({
  title,
  children,
  loadout,
  notice,
  ...rotation
}: IRotation & {
  readonly title: string;
  readonly children: React.ReactNode;
  readonly loadout: IMiniatureLoadout;
  readonly notice?: React.ReactNode;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const drag = useModelDrag(rotation.angle, rotation.rotate);
  const selected = loadout.equipment.find(
    (item) => item.instanceId === loadout.selectedInstanceId,
  );
  return (
    <>
      <IconButton
        label="Enlarge Model"
        icon="zoom-in"
        aria-haspopup="dialog"
        className="bg-surface-deep border-edge-press border"
        onClick={() => setOpen(true)}
      />
      <Dialog
        isOpen={open}
        title={title}
        subtitle={selected ? 'Selected · ' + mountLabel(selected) : undefined}
        className={`max-w-3xl ${styles.enlargement}`}
        onClose={() => setOpen(false)}
        topLayer
      >
        <div
          className={`bg-surface-deep rounded-control cursor-grab touch-pan-y select-none active:cursor-grabbing ${styles.picture}`}
          {...drag}
        >
          {children}
        </div>
        <div className={`${styles.controls} space-y-2`}>
          {notice}
          <ModelRotation
            {...rotation}
            label="Enlarged Model Angle"
            className={styles.rotation}
          />
        </div>
      </Dialog>
    </>
  );
}
