import React, { useEffect, useMemo, useRef, useState } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import {
  BattleAction,
  BattleDialog,
  BattleHeading,
  BattleSection,
} from '@/components/gameplay/compactBattle/BattleWindow';

import { keyMoments, type IKeyMoment } from './keyMoments';

interface IKeyMomentListProps {
  readonly events: readonly IGameEvent[];
  readonly currentIndex: number;
  readonly onSelect: (index: number) => void;
}

/** The button beside the timeline that lists every key moment of the recording. */
export function KeyMomentList({
  events,
  currentIndex,
  onSelect,
}: IKeyMomentListProps): React.ReactElement | null {
  const [open, setOpen] = useState(false);
  const moments = useMemo(() => keyMoments(events), [events]);
  if (moments.length === 0) return null;
  const close = () => setOpen(false);
  return (
    <>
      <BattleAction
        icon="list"
        iconSize="toolbar"
        label="Key Moments"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      />
      {open && (
        <BattleDialog at="playback" label="Key Moments" onCancel={close}>
          <BattleHeading icon="list" label="Key Moments">
            <BattleAction
              icon="close"
              label="Close Key Moments"
              onClick={close}
            />
          </BattleHeading>
          <Moments
            moments={moments}
            currentIndex={currentIndex}
            onSelect={(index) => {
              close();
              onSelect(index);
            }}
          />
        </BattleDialog>
      )}
    </>
  );
}

function Moments({
  moments,
  currentIndex,
  onSelect,
}: Pick<IKeyMomentListProps, 'currentIndex' | 'onSelect'> & {
  readonly moments: readonly IKeyMoment[];
}): React.ReactElement {
  // A long battle has hundreds. Start at the last one the replay has passed.
  const near = useRef<HTMLButtonElement>(null);
  const passed = moments.findLastIndex(({ index }) => index <= currentIndex);
  useEffect(() => near.current?.focus(), []);
  return (
    <div data-battle-scroll>
      {moments.map((moment, place) => (
        <BattleSection key={moment.id}>
          <button
            ref={place === Math.max(0, passed) ? near : undefined}
            type="button"
            className="flex min-h-11 w-full items-center gap-2 text-left text-sm"
            aria-current={moment.index === currentIndex || undefined}
            onClick={() => onSelect(moment.index)}
          >
            <span
              aria-hidden="true"
              className={`size-2 shrink-0 rounded-full bg-current ${moment.color}`}
            />
            {moment.label} · Event {moment.index + 1}
          </button>
        </BattleSection>
      ))}
    </div>
  );
}
