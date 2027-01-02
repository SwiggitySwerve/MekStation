/**
 * The order of a platoon or squad in a tunnel entrance: `Enter Tunnel`, greyed
 * out with its reason where the rules refuse it, then the exits with the turns
 * each takes below and over the ground. Going in is the unit's whole turn.
 */
import React, { useEffect, useMemo } from 'react';

import type {
  IGameSession,
  IHexCoordinate,
  IMovementCapability,
} from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { tunnelOffer, tunnelsOf } from '@/utils/gameplay/tunnels';

import { roundWording } from './battleLog/roundLabel';
import { BoardButton } from './BoardButton';
import { BattleOutlet, useBattleSurface } from './compactBattle/BattleSurface';
import {
  BattleAction,
  BattleRow,
  BattleSection,
  battleWindowClass,
} from './compactBattle/BattleWindow';
import { MapMenuOrders } from './compactBattle/MapMenu';
import {
  isPicked,
  leaveTunnelChoice,
  openTunnelChoice,
  pickListedExit,
  useTunnelChoiceIn,
} from './tunnelChoice';
import styles from './TunnelOrder.module.css';

const turns = (count: number): string =>
  `${count} ${count === 1 ? 'Turn' : 'Turns'}`;

interface ITunnelOrderProps {
  readonly session: IGameSession;
  readonly unitId: string;
  readonly capability: IMovementCapability | null;
  readonly disabled?: boolean;
  readonly onEnter: (exit: IHexCoordinate) => void;
}

/** Nothing for a unit that is no infantry or stands in no entrance. */
export function TunnelOrder({
  session,
  unitId,
  capability,
  disabled = false,
  onEnter,
}: ITunnelOrderProps): React.ReactElement | null {
  const entry = session.units.find(({ id }) => id === unitId);
  const infantry = Boolean(entry?.infantryInit ?? entry?.battleArmorInit);
  const concerned = infantry && tunnelsOf(session).length > 0;
  const grid = useMemo(
    () => (concerned ? createRecoveredGridFromSession(session) : null),
    [concerned, session],
  );
  const offer = useMemo(
    () => (grid ? tunnelOffer(session, grid, unitId) : undefined),
    [grid, session, unitId],
  );
  const held = useTunnelChoiceIn(session.id);
  const choice = held?.unitId === unitId && !disabled ? held : null;
  const asking = choice !== null;
  const surface = useBattleSurface();
  const setAsking = surface?.setAsking;
  // On a phone the order sheet makes room for the map while an exit is chosen.
  useEffect(() => {
    if (!asking || !setAsking) return undefined;
    setAsking(true);
    return () => setAsking(false);
  }, [asking, setAsking]);
  useEffect(() => leaveTunnelChoice, [unitId]);
  if (!offer || !grid) return null;
  const { refusal } = offer;
  const open = () => openTunnelChoice(session, grid, unitId, capability);
  const reason = refusal && roundWording(refusal);
  const exit = choice?.exits.find((each) => isPicked(choice, each));
  // On a phone the order is in a menu. While it can be given it stands beside
  // the unit as well, and opens the menu at the exits.
  const shortcut = surface?.shortcut && !disabled && !refusal && (
    <BattleOutlet into="shortcut">
      <BoardButton
        id="enter-tunnel"
        label="Enter Tunnel"
        disabled={false}
        onClick={(event) => {
          if (!choice) open();
          surface.showPanel?.('equipment', event.currentTarget);
        }}
      />
    </BattleOutlet>
  );
  return (
    <>
      {shortcut}
      <BattleOutlet into="systems">
        {!disabled && !refusal && (
          <MapMenuOrders
            items={[{ id: 'enter-tunnel', label: 'Enter Tunnel', run: open }]}
          />
        )}
        {!choice ? (
          <div className={styles.order} title={reason}>
            <BoardButton
              id="enter-tunnel"
              label="Enter Tunnel"
              disabled={disabled || refusal !== undefined}
              onClick={open}
            />
            {reason && (
              <span data-testid="tunnel-refusal" className={styles.reason}>
                {reason}
              </span>
            )}
          </div>
        ) : (
          <BattleSection
            role="group"
            data-order-confirmation
            aria-label={`${offer.tunnel.name}: Exits`}
            data-testid="tunnel-exits"
            className={`${battleWindowClass} ${styles.exits}`}
          >
            <BattleRow>
              <AppIcon name="tunnel-in" size="inline" />
              <strong>{offer.tunnel.name}</strong>
              <span
                className={styles.help}
                title={
                  offer.tunnel.entrances.length === 2
                    ? 'Going in takes the whole turn. The tunnel has only two entrances: whoever sees the unit go in knows where it comes up.'
                    : 'Going in takes the whole turn. Whoever sees it learns the entrance, not the exit.'
                }
              >
                <AppIcon name="help" size="inline" label="About the Tunnel" />
              </span>
            </BattleRow>
            <div role="radiogroup" aria-label="Exit" className={styles.list}>
              {choice.exits.map((each) => (
                <button
                  key={each.number}
                  type="button"
                  role="radio"
                  aria-checked={isPicked(choice, each)}
                  disabled={each.refusal !== undefined}
                  data-testid={`tunnel-exit-${each.number}`}
                  onClick={() => pickListedExit(each.hex)}
                >
                  <span>Entrance {each.number}</span>
                  <small>
                    {each.refusal
                      ? roundWording(each.refusal)
                      : `${turns(each.turns)} · ${each.above ? `${each.above} above ground` : 'No way above ground'}`}
                  </small>
                </button>
              ))}
            </div>
            <BattleRow>
              <span data-testid="tunnel-due" role="status">
                {exit
                  ? `Up at the End of Round ${exit.due}`
                  : 'Choose an exit.'}
              </span>
              <BattleAction
                icon="close"
                label="Cancel"
                onClick={leaveTunnelChoice}
              />
              <BattleAction
                icon="tunnel-in"
                tone="primary"
                label="Enter Tunnel"
                disabled={!exit}
                onClick={() => exit && onEnter(exit.hex)}
              />
            </BattleRow>
          </BattleSection>
        )}
      </BattleOutlet>
    </>
  );
}
