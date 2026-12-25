/**
 * The way to fire artillery at an enemy, or to drop a squad's bomb on the hex
 * it flies over: a click on a unit's hex picks the unit, so this button opens
 * the hex order there. Any other hex is clicked on the map
 * (`useHexAttackPick`).
 */
import React, { useState } from 'react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';

import { mayOrderArtillery } from '@/utils/gameplay/artillery/artillerySupport';
import { mayDropMicroBomb } from '@/utils/gameplay/battlearmor/microBombs';

import { HexAttackDialog } from './HexAttackDialog';

export function ArtilleryOrderButton({
  context,
  targetId,
  className,
}: {
  readonly context: IAttackComposerContext;
  /** The enemy picked on the map, if any. */
  readonly targetId: string | null;
  readonly className?: string;
}): React.ReactElement | null {
  const { attackerId, grid, session, weapons } = context;
  const [open, setOpen] = useState(false);
  if (!session || !grid || !attackerId) return null;
  const { units } = session.currentState;
  const own = units[attackerId];
  const bombs = own && mayDropMicroBomb(own, weapons, own.position);
  if (!bombs && !mayOrderArtillery(session, attackerId, weapons)) return null;
  const target = bombs ? own : targetId ? units[targetId] : undefined;
  return (
    <>
      <button
        type="button"
        data-testid="artillery-order-button"
        className={className}
        disabled={!target}
        title={
          bombs
            ? 'Drop the bomb on the hex below the squad'
            : target
              ? 'Fire artillery at the hex of this target'
              : 'Click any hex on the map to fire artillery at it'
        }
        onClick={() => setOpen(true)}
      >
        {bombs
          ? 'Drop Bomb'
          : target
            ? 'Fire Artillery'
            : 'Artillery: Click a Hex'}
      </button>
      {open && target && (
        <HexAttackDialog
          session={session}
          grid={grid}
          attackerId={attackerId}
          hex={target.position}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
