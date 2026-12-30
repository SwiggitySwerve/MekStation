import React from 'react';

import {
  AppIcon,
  Button,
  Disclosure,
  pressedTint,
  Select,
} from '@/components/ui';
import { GameSide } from '@/types/gameplay';

import { MechPosture } from '../tabletop/mechMesh';

function poseName(pose: MechPosture): string {
  return pose.charAt(0).toUpperCase() + pose.slice(1);
}

export function WorkshopView({
  posture,
  setPosture,
  tabletop,
  setTabletop,
  side,
  setSide,
  silhouette,
  setSilhouette,
  onReset,
}: {
  readonly posture: MechPosture;
  readonly setPosture: (value: MechPosture) => void;
  readonly tabletop: boolean;
  readonly setTabletop: (value: boolean) => void;
  readonly side: GameSide;
  readonly setSide: (value: GameSide) => void;
  readonly silhouette: boolean;
  readonly setSilhouette: (value: boolean) => void;
  readonly onReset: () => void;
}): React.ReactElement {
  return (
    <Disclosure
      title={
        <>
          <span className="text-text-theme-primary font-semibold">View</span>
          <span className="flex-1 text-right">
            {poseName(posture)} · {tabletop ? 'Map' : 'Studio'}
            {side === GameSide.Opponent && ' · Opposing colors'}
            {silhouette && ' · Silhouette'}
          </span>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0">
          <Select
            variant="compact"
            aria-label="Pose"
            value={posture}
            onChange={(e) => {
              const selected = Object.values(MechPosture).find(
                (p) => p === e.currentTarget.value,
              );
              if (selected) setPosture(selected);
            }}
          >
            {Object.values(MechPosture).map((p) => (
              <option key={p} value={p}>
                {poseName(p)}
              </option>
            ))}
          </Select>
        </div>
        <Button
          type="button"
          className={pressedTint}
          aria-pressed={tabletop}
          onClick={() => setTabletop(!tabletop)}
        >
          Map Angle
        </Button>
        <Button
          type="button"
          className={pressedTint}
          aria-pressed={side === GameSide.Opponent}
          onClick={() =>
            setSide(
              side === GameSide.Player ? GameSide.Opponent : GameSide.Player,
            )
          }
        >
          Opposing Colors
        </Button>
        <Button
          type="button"
          className={pressedTint}
          aria-pressed={silhouette}
          title="Flat shapes without paint, with a map-size sample. Esc exits."
          onClick={() => setSilhouette(!silhouette)}
        >
          <AppIcon name="silhouette" size="inline" />
          Silhouette
        </Button>
        <Button type="button" className="col-span-2" onClick={onReset}>
          Reset View
        </Button>
      </div>
    </Disclosure>
  );
}
