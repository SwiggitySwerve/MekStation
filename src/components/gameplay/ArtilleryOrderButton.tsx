/**
 * The way to fire artillery at an enemy: a click on the enemy's hex picks the
 * enemy, so this button opens the hex order there. Any other hex is clicked on
 * the map (`useHexAttackPick`).
 */
import React, { useState } from 'react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';

import { artilleryWeapon } from '@/utils/gameplay/artillery/artilleryWeapons';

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
  if (
    !session ||
    !grid ||
    !attackerId ||
    !weapons.some(({ id, name }) => artilleryWeapon(id, name))
  )
    return null;
  const target = targetId ? session.currentState.units[targetId] : undefined;
  return (
    <>
      <button
        type="button"
        data-testid="artillery-order-button"
        className={className}
        disabled={!target}
        title={
          target
            ? 'Fire artillery at the hex of this target'
            : 'Click any hex on the map to fire artillery at it'
        }
        onClick={() => setOpen(true)}
      >
        {target ? 'Fire Artillery' : 'Artillery: Click a Hex'}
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
