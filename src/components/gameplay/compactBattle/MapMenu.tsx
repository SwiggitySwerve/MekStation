/**
 * The orders menu of a hex or unit on the live battle map. It owns no order:
 * a move or target goes through the map's own click handlers, melee targets
 * through the melee panel's, and the other orders are placed here by the dock
 * and the composers (`MapMenuOrders`), so a new dock order appears by itself.
 * Orders that end a unit's battle stay in the battle menu.
 */
import React, {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { resolveMovementBandMode } from '@/lib/battle-session/planning/movementBands';
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.combatFlows';
import {
  GamePhase,
  type ITacticalCommand,
  type IUnitToken,
} from '@/types/gameplay';
import { hexEquals } from '@/utils/gameplay/hexMath';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';
import type { IMapPin, IMapPins } from '../HexMapDisplay/MapPins';
import type { IMapMenuRequest } from '../HexMapDisplay/useMapMenuTrigger';
import type { TacticalCommandDispatcher } from '../TacticalActionDock/TacticalActionDock.dispatch';
import type { IBattlePanels } from './useBattlePanels';

import { isTokenVisibleToViewer } from '../fogVisibility';
import {
  MAP_PIN_NAME_LENGTH,
  MapPinsContext,
  useMapPins,
} from '../HexMapDisplay/MapPins';
import { isAmmoDumpCommand } from '../TacticalActionDock/commands/facingCommands';
import { MOVEMENT_CANCEL_COMMAND } from '../TacticalActionDock/commands/movementCommands';
import { useBattleSurface } from './BattleSurface';
import styles from './MapMenu.module.css';

export interface IMapMenuItem {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  readonly run: () => void;
  /** The item opens a question in the menu's place. */
  readonly keepOpen?: boolean;
}

interface IMapMenu {
  readonly open: (request: IMapMenuRequest) => void;
  readonly close: () => void;
  /** The unit whose menu is open; null for bare ground and a contact. */
  readonly unitId: string | null;
  /** Whether that unit is the player's and may act now. */
  readonly acting: boolean;
  /** Where the orders placed by `MapMenuOrders` go. */
  readonly orders: HTMLElement | null;
}

export const MapMenuContext = createContext<IMapMenu | null>(null);
/** Null outside the live battle: other boards keep the browser's menu. */
export const useMapMenu = (): IMapMenu | null => useContext(MapMenuContext);

function MenuItem({
  item,
  close,
}: {
  readonly item: IMapMenuItem;
  readonly close: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      data-menu-order={item.id}
      onClick={() => {
        item.run();
        if (!item.keepOpen) close();
      }}
    >
      <span>{item.label}</span>
      {item.detail && <small>{item.detail}</small>}
    </button>
  );
}

/**
 * Orders in the open menu, from whoever owns them: the acting unit's, or with
 * `about` those that concern that other unit.
 */
export function MapMenuOrders({
  items,
  about,
}: {
  readonly items: readonly IMapMenuItem[];
  readonly about?: string;
}): React.ReactNode {
  const menu = useMapMenu();
  if (!menu?.orders) return null;
  if (about ? menu.unitId !== about : !menu.acting) return null;
  return createPortal(
    items.map((item) => (
      <MenuItem key={item.id} item={item} close={menu.close} />
    )),
    menu.orders,
  );
}

/**
 * Dock commands as menu items, one line for each ammunition bin last. Clearing
 * the draft is left to the board: here "Cancel" would read as "close". Each
 * passes on the dock's own button: an order that asks first is confirmed
 * beside it, and it outlives this menu.
 */
export function commandMenuItems(
  commands: readonly ITacticalCommand[],
  dispatch: TacticalCommandDispatcher,
): readonly IMapMenuItem[] {
  const orders = commands.filter(({ id }) => id !== MOVEMENT_CANCEL_COMMAND);
  return [
    ...orders.filter((command) => !isAmmoDumpCommand(command)),
    ...orders.filter(isAmmoDumpCommand),
  ].map((command) => ({
    id: command.id,
    label: command.label,
    run: () =>
      dispatch(
        command,
        Array.from(
          document.querySelectorAll<HTMLButtonElement>(
            'button[data-command-id]',
          ),
        ).find((button) => button.dataset.commandId === command.id),
      ),
  }));
}

function useBoardItems(
  view: IGameplayLayoutViewProps,
  show: IBattlePanels['show'],
  request: IMapMenuRequest | null,
  token: IUnitToken | undefined,
): { readonly orders: IMapMenuItem[]; readonly look: IMapMenuItem[] } {
  const surface = useBattleSurface();
  const orders: IMapMenuItem[] = [];
  const look: IMapMenuItem[] = [];
  if (!request) return { orders, look };
  const { controls, intentComposer, serverBattle, session } = view;
  const { hex } = request;
  const phase = session.currentState.phase;
  const mayAct = view.isPlayerTurn && view.commandGate?.available !== false;
  const enemy =
    token &&
    isTokenVisibleToViewer(token) &&
    !token.isDestroyed &&
    token.side !== view.playerSide
      ? token
      : null;

  if (mayAct && intentComposer?.composerActive) {
    const last = intentComposer.lastWaypointHex;
    const cell = view.movementRange.find((each) => hexEquals(each.hex, hex));
    if (last && hexEquals(last, hex))
      orders.push({
        id: 'remove-waypoint',
        label: 'Remove Last Waypoint',
        run: () => controls.handleHexClick(hex),
      });
    else if (cell && resolveMovementBandMode(cell))
      orders.push({
        id: 'move',
        label: last ? 'Add Waypoint' : 'Move Here',
        detail: `${cell.mpCost} MP`,
        run: () => controls.handleHexClick(hex),
      });
  }
  const shooting = surface?.shooting;
  if (
    enemy &&
    mayAct &&
    phase === GamePhase.WeaponAttack &&
    shooting?.targets.some((target) => target.unitId === enemy.unitId) &&
    view.activeTargetId !== enemy.unitId
  )
    orders.push({
      id: 'target',
      label: 'Choose as Target',
      detail: enemy.attackInfeasibleReason,
      run: () => shooting.selectTarget(enemy.unitId),
    });
  if (
    enemy?.isValidTarget &&
    mayAct &&
    phase === GamePhase.PhysicalAttack &&
    surface?.activeId
  )
    orders.push({
      id: 'melee-target',
      label: 'Choose Melee Target',
      run: () => {
        if (serverBattle) serverBattle.melee?.selectTarget(enemy.unitId);
        else {
          const plan = usePhysicalAttackPlanStore.getState();
          plan.setPhysicalAttackTarget(enemy.unitId);
          plan.setPhysicalAttackType(null);
          plan.setPhysicalAttackINarcPod(undefined);
        }
        const button = document.querySelector<HTMLButtonElement>(
          '[data-testid="compact-orders"]',
        );
        if (button && surface.panel !== 'orders') show('orders', button);
      },
    });
  if (token && surface)
    look.push({
      id: 'inspect',
      label: isTokenVisibleToViewer(token) ? 'Inspect Unit' : 'Inspect Contact',
      run: () => surface.inspect(token.unitId),
    });
  look.push({
    id: 'center',
    label: 'Center Here',
    run: () => controls.camera.centerOn(hex),
  });
  return { orders, look };
}

/** What the menu offers for the player's own pin on its hex. */
function pinItems(
  pins: IMapPins,
  pin: IMapPin | undefined,
  request: IMapMenuRequest,
  name: () => void,
): readonly IMapMenuItem[] {
  const naming = { id: 'pin', keepOpen: true, run: name };
  if (!pin) return [{ ...naming, label: 'Pin This Hex' }];
  return [
    { ...naming, label: pin.name ? 'Rename Pin' : 'Name Pin' },
    {
      id: 'remove-pin',
      label: 'Remove Pin',
      detail: pin.name,
      run: () => pins.remove(request.hex),
    },
  ];
}

/** Asks for the pin's name in the menu's place; an empty one is fine. */
function PinForm({
  pin,
  onPlace,
  close,
}: {
  readonly pin: IMapPin | undefined;
  readonly onPlace: (name: string) => void;
  readonly close: () => void;
}): React.ReactElement {
  const [name, setName] = useState(pin?.name ?? '');
  return (
    <form
      className={styles.naming}
      onSubmit={(event) => {
        event.preventDefault();
        onPlace(name);
        close();
      }}
    >
      <label>
        Pin Name (Optional)
        <input
          autoFocus
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={MAP_PIN_NAME_LENGTH}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <button type="button" onClick={close}>
        Cancel
      </button>
      <button type="submit">{pin ? 'Save Pin' : 'Place Pin'}</button>
    </form>
  );
}

const itemsOf = (menu: HTMLElement): HTMLButtonElement[] =>
  Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));

export function MapMenuProvider({
  view,
  show,
  children,
}: {
  readonly view: IGameplayLayoutViewProps;
  readonly show: IBattlePanels['show'];
  readonly children: React.ReactNode;
}): React.ReactElement {
  const surface = useBattleSurface();
  const { session, phaseQueueProjection: queue, playerSide } = view;
  const { turn, phase } = session.currentState;
  const [shown, setShown] = useState<{
    readonly request: IMapMenuRequest;
    readonly moment: string;
    /** The menu asks for the name of the hex's pin instead. */
    readonly naming?: boolean;
  } | null>(null);
  const [orders, setOrders] = useState<HTMLDivElement | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  // The menu belongs to one activation, and to a board that can be seen.
  const moment = [session.id, turn, phase, queue.activeUnitId].join('/');
  const request =
    shown &&
    // A name being typed outlasts another unit's turn.
    (shown.moment === moment || shown.naming) &&
    !view.serverBattle?.paused &&
    !view.controls.view3d.active
      ? shown.request
      : null;
  const naming = request !== null && shown?.naming === true;
  const pins = useMapPins(
    session.id,
    view.serverBattle?.viewerId ?? playerSide,
  );
  const pin =
    request && pins.pins.find(({ hex }) => hexEquals(hex, request.hex));
  const token = request?.unitId
    ? view.tokens.find(({ unitId }) => unitId === request.unitId)
    : undefined;
  const { orders: boardOrders, look } = useBoardItems(
    view,
    show,
    request,
    token,
  );
  const acting =
    !!token &&
    token.unitId === queue.activeUnitId &&
    queue.activeSide === playerSide &&
    view.isPlayerTurn;

  const visible = token && isTokenVisibleToViewer(token);
  const known = visible ? token.unitId : null;

  const close = React.useCallback(() => {
    setShown(null);
    // An order may have moved focus to its own panel or question.
    requestAnimationFrame(() => {
      const held = document.activeElement;
      if (!held || held === document.body)
        document
          .querySelector<SVGSVGElement>('[data-testid="hex-grid"]')
          ?.focus({ preventScroll: true });
    });
  }, []);
  const menu = useMemo<IMapMenu>(
    () => ({
      open: (next) => setShown({ request: next, moment }),
      close,
      unitId: known,
      acting,
      orders: request ? orders : null,
    }),
    [moment, close, request, known, acting, orders],
  );

  // Keep the whole menu on the screen, beside the pointer.
  useLayoutEffect(() => {
    const node = root.current;
    if (!node || !request) return;
    const { width, height } = node.getBoundingClientRect();
    const fit = (at: number, size: number, room: number): number =>
      Math.max(8, Math.min(at, room - size - 8));
    node.style.left = `${fit(request.x, width, window.innerWidth)}px`;
    node.style.top = `${fit(request.y, height, window.innerHeight)}px`;
  }, [request, orders, naming]);
  useEffect(() => {
    if (request && root.current)
      itemsOf(root.current)[0]?.focus({ preventScroll: true });
  }, [request, orders]);
  useEffect(() => {
    if (!request) return;
    const dismiss = (event: Event): void => {
      if (
        !(event.target instanceof Node && root.current?.contains(event.target))
      )
        setShown(null);
    };
    // A phone's keyboard resizes the window under the name being typed.
    const drop = (): void => {
      if (!naming) setShown(null);
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('wheel', dismiss, true);
    window.addEventListener('resize', drop);
    window.addEventListener('blur', drop);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('wheel', dismiss, true);
      window.removeEventListener('resize', drop);
      window.removeEventListener('blur', drop);
    };
  }, [request, naming]);

  // A DOM listener: the orders placed here by `MapMenuOrders` send their React
  // events to the composer that owns them, not to this menu.
  useEffect(() => {
    const node = root.current;
    if (!node || !request) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (naming) {
        // Typing must not reach the board's shortcuts.
        event.stopPropagation();
        if (event.key === 'Escape') close();
        return;
      }
      const items = itemsOf(node);
      const at = items.findIndex((item) => item === document.activeElement);
      const to: Record<string, number> = {
        ArrowDown: (at + 1) % items.length,
        ArrowUp: (at - 1 + items.length) % items.length,
        Home: 0,
        End: items.length - 1,
      };
      if (event.key === 'Escape' || event.key === 'Tab') close();
      else if (event.key in to) items[to[event.key]]?.focus();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    node.addEventListener('keydown', onKeyDown);
    return () => node.removeEventListener('keydown', onKeyDown);
  }, [request, naming, close]);

  const title = token
    ? visible
      ? (view.eventActorLookup[token.unitId] ?? token.name)
      : 'Unknown Contact'
    : request
      ? `Hex ${request.hex.q}, ${request.hex.r}`
      : '';
  return (
    <MapMenuContext.Provider value={surface ? menu : null}>
      <MapPinsContext.Provider value={pins}>{children}</MapPinsContext.Provider>
      {request && (
        <div
          ref={root}
          role={naming ? 'dialog' : 'menu'}
          aria-label={`${naming ? 'Pin on' : 'Orders for'} ${title}`}
          className={styles.menu}
          data-testid="map-menu"
          data-map-menu=""
          data-side={
            visible ? (token.side === playerSide ? 'own' : 'enemy') : undefined
          }
          onContextMenu={(event) => event.preventDefault()}
        >
          <p role="presentation">{title}</p>
          {naming ? (
            <PinForm
              pin={pin ?? undefined}
              close={close}
              onPlace={(name) => pins.place(request.hex, name)}
            />
          ) : (
            <>
              {boardOrders.map((item) => (
                <MenuItem key={item.id} item={item} close={close} />
              ))}
              <div role="presentation" ref={setOrders} />
              <hr />
              {[
                ...look,
                ...pinItems(pins, pin ?? undefined, request, () =>
                  setShown((now) => now && { ...now, naming: true }),
                ),
              ].map((item) => (
                <MenuItem key={item.id} item={item} close={close} />
              ))}
            </>
          )}
        </div>
      )}
    </MapMenuContext.Provider>
  );
}
