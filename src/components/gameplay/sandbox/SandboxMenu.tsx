/**
 * The sandbox battle's button in its menu, which opens its panel. It stays for
 * the whole battle, so the automatic resets are watched from here and what they
 * say is said here.
 */
import React, { useEffect } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { useSandboxResets } from '@/lib/sandbox/useSandboxResets';
import { useSandboxUnits } from '@/lib/sandbox/useSandboxUnits';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { GameStatus } from '@/types/gameplay';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

import type { IBattlePanelControls } from '../compactBattle/useBattlePanels';

import { BattleMessage } from '../compactBattle/BattleWindow';
import { BATTLE_MENU_ITEM } from '../compactBattle/GmToolsLink';
import { useResetsForm } from './useResetsForm';

/** Said while a side has nobody on the map. */
const NOBODY = [
  ['player', 'You have no units left. Bring one back or reset.'],
  ['opponent', 'The enemy has no units left. Bring one back or reset.'],
] as const;

/** Draws nothing outside the sandbox battle, or once it has ended. */
export function SandboxMenu({
  panel,
  show,
}: Pick<IBattlePanelControls, 'panel' | 'show'>): React.ReactElement | null {
  const sandbox = useGameplaySelector(
    (state) =>
      state.session?.id === SANDBOX_BATTLE_ID &&
      state.session.currentState.status !== GameStatus.Completed,
  );
  const restarted = useSandboxResets();
  const places = useSandboxUnits()?.places;
  const setShown = useResetsForm((state) => state.setShown);
  const open = panel === 'sandbox';
  // The resets form is asked for anew each time the panel is opened.
  useEffect(() => {
    if (!open) setShown(false);
  }, [open, setShown]);
  // The next battle's panel starts without the form.
  useEffect(() => () => setShown(false), [setShown]);
  if (!sandbox) return null;
  return (
    <>
      <button
        type="button"
        // Before the history, which the menu's sheet also moves to the front.
        className={`${BATTLE_MENU_ITEM} -order-2`}
        title="Sandbox"
        aria-label="Sandbox"
        onClick={(event) => show('sandbox', event.currentTarget)}
      >
        <AppIcon name="flask" className="inline-block size-4" />
      </button>
      {restarted.message && (
        <BattleMessage priority="waiting" onDismiss={restarted.dismiss}>
          {/* Room above and below when it takes several lines. */}
          <span className="py-1">{restarted.message}</span>
        </BattleMessage>
      )}
      {!open &&
        NOBODY.map(
          ([side, says]) =>
            places?.some((place) => place.side === side) &&
            places.every((place) => place.side !== side || place.state) && (
              <BattleMessage key={side} priority="waiting">
                <span>{says}</span>
              </BattleMessage>
            ),
        )}
    </>
  );
}
