/**
 * The command deck's row: available orders by category, then the phase
 * advance when the dock hosts it, then the locked-orders disclosure and the
 * irreversible cluster.
 *
 * Categories are labelled groups for assistive technology. On screen,
 * hairline dividers separate them; text headings would take up the row.
 */

import React from 'react';

import type { ITacticalCommand } from '@/types/gameplay';

import type {
  IDockCommandEntry,
  IDockCommandPlan,
} from './TacticalActionDock.model';

import { BattleOutlet, useBattleSurface } from '../compactBattle/BattleSurface';
import { commandMenuItems, MapMenuOrders } from '../compactBattle/MapMenu';
import { AmmoDumpShelf } from './AmmoDumpShelf';
import { ChargeList } from './ChargeList';
import {
  CLEAR_WEAPON_JAM_COMMAND,
  isAmmoDumpCommand,
  isChargeCommand,
  SWITCH_EQUIPMENT_COMMAND,
  UNIT_ORDER_COMMAND,
} from './commands/facingCommands';
import { CommandButton } from './TacticalActionDock.commandButton';
import {
  DOCK_CATEGORY_LABELS,
  LockedOrdersDisclosure,
} from './TacticalActionDock.lockedOrders';
import { isPhaseAdvanceCommand } from './TacticalActionDock.model';
import { DIVIDER } from './TacticalActionDock.theme';
import {
  filterCommandsForFriendlyToken,
  groupCommandsByCategory,
} from './useCommandRegistry';

/** The game master orders in even columns, as the corner panel shows them. */
const GM_PANEL_ORDERS =
  'order-first grid w-full grid-cols-3 items-stretch gap-1.5 [&_button]:h-full [&_button]:w-full [&_button]:justify-center [&_button]:px-1 [&_button]:text-xs [&_button]:wrap-anywhere [&_button]:whitespace-normal';

/** The older layout: the same columns on a phone, a row on a wide screen. */
const GM_ORDERS =
  'flex flex-wrap items-center gap-1.5 max-sm:order-first max-sm:grid max-sm:w-full max-sm:grid-cols-3 max-sm:items-stretch max-sm:[&_button]:h-full max-sm:[&_button]:w-full max-sm:[&_button]:justify-center max-sm:[&_button]:px-1 max-sm:[&_button]:text-xs max-sm:[&_button]:wrap-anywhere max-sm:[&_button]:whitespace-normal';

type Dispatch = (
  command: ITacticalCommand,
  trigger?: HTMLButtonElement,
) => void;

function entryGroups(entries: readonly IDockCommandEntry[]) {
  const byId = new Map(entries.map((entry) => [entry.command.id, entry]));
  const groups = groupCommandsByCategory(entries.map((e) => e.command)).map(
    (group) => ({
      category: group.category,
      entries: group.commands
        .map((command) => byId.get(command.id))
        .filter((entry): entry is IDockCommandEntry => Boolean(entry)),
    }),
  );
  // The advance is the row's closing action, so it renders last.
  return [
    ...groups.filter((group) => group.category !== 'heat-end'),
    ...groups.filter((group) => group.category === 'heat-end'),
  ];
}

const REQUEST_SPOT = 'utility.request-spot';

/** On the live board these stay in view beside the unit, in every phase. */
const UNIT_SYSTEM_ORDERS: ReadonlySet<string> = new Set([
  'facing.clear-turret-jam',
  'facing.stealth-armor',
  REQUEST_SPOT,
]);

export function CommandDeck({
  plan,
  spotTargetRefused = false,
  onDispatch,
}: {
  readonly plan: IDockCommandPlan;
  /** Keep Request Spot at the unit with its reason, not among the locked. */
  readonly spotTargetRefused?: boolean;
  readonly onDispatch: Dispatch;
}): React.ReactElement {
  const surface = useBattleSurface();
  const onBoard = surface !== null;
  // While shots are chosen there is no Orders panel to hold the dumps.
  const dumps = surface?.shooting
    ? plan.orders.filter(({ command }) => isAmmoDumpCommand(command))
    : [];
  const refusedSpot =
    onBoard && spotTargetRefused
      ? plan.locked.filter(({ command }) => command.id === REQUEST_SPOT)
      : [];
  const systems = plan.orders.filter(
    ({ command }) =>
      onBoard &&
      !isAmmoDumpCommand(command) &&
      (UNIT_SYSTEM_ORDERS.has(command.id) ||
        command.id.startsWith(CLEAR_WEAPON_JAM_COMMAND) ||
        command.id.startsWith(SWITCH_EQUIPMENT_COMMAND) ||
        command.id.startsWith(UNIT_ORDER_COMMAND)),
  );
  const groups = entryGroups(
    plan.orders.filter(
      (entry) => !systems.includes(entry) && !dumps.includes(entry),
    ),
  );
  const unitOrders = filterCommandsForFriendlyToken(
    plan.orders
      .filter(({ availability }) => availability.available)
      .map(({ command }) => command),
  ).filter(
    (command) => command.category !== 'gm' && !isPhaseAdvanceCommand(command),
  );
  const charges = systems.filter(({ command }) => isChargeCommand(command));
  const systemButton = (entry: (typeof systems)[number]) => (
    <CommandButton
      key={entry.command.id}
      command={entry.command}
      availability={entry.availability}
      showReason={refusedSpot.includes(entry)}
      onActivate={(trigger) => onDispatch(entry.command, trigger)}
    />
  );
  return (
    <>
      <MapMenuOrders items={commandMenuItems(unitOrders, onDispatch)} />
      {systems.length + refusedSpot.length + dumps.length > 0 && (
        <BattleOutlet into="systems">
          <ChargeList>{charges.map(systemButton)}</ChargeList>
          {[...systems, ...refusedSpot]
            .filter((entry) => !charges.includes(entry))
            .map(systemButton)}
          {dumps.length > 0 && (
            <AmmoDumpShelf>
              {dumps.map(({ command, availability }) => (
                <CommandButton
                  key={command.id}
                  command={command}
                  availability={availability}
                  onActivate={(trigger) => onDispatch(command, trigger)}
                />
              ))}
            </AmmoDumpShelf>
          )}
        </BattleOutlet>
      )}
      {groups.length > 0 && (
        <div
          role="group"
          aria-label="Available orders"
          className="flex min-w-0 flex-wrap items-center gap-1.5 has-[[data-command-category=gm]]:w-full"
          data-testid="tactical-action-dock-orders"
        >
          {groups.map((group, index) => (
            <React.Fragment key={group.category}>
              {index > 0 && <span aria-hidden="true" className={DIVIDER} />}
              <div
                role="group"
                aria-label={`${DOCK_CATEGORY_LABELS[group.category]} orders`}
                data-testid={`command-group-${group.category}`}
                data-command-category={group.category}
                className={
                  group.category === 'gm'
                    ? surface?.gmTools
                      ? GM_PANEL_ORDERS
                      : GM_ORDERS
                    : 'flex flex-wrap items-center gap-1.5'
                }
              >
                {group.entries.map((entry) => (
                  <CommandButton
                    key={entry.command.id}
                    command={entry.command}
                    availability={entry.availability}
                    variant={
                      isPhaseAdvanceCommand(entry.command) ? 'advance' : 'order'
                    }
                    onActivate={(trigger) => onDispatch(entry.command, trigger)}
                  />
                ))}
              </div>
            </React.Fragment>
          ))}
        </div>
      )}
      <LockedOrdersDisclosure
        entries={plan.locked.filter((entry) => !refusedSpot.includes(entry))}
      />
      {plan.risky.length > 0 && (
        <BattleOutlet into="menu">
          <div
            role="group"
            aria-label="Irreversible orders, each asks for confirmation"
            className="border-tactical-border flex items-center gap-1.5 border-l pl-3"
            data-testid="command-group-utility-danger"
          >
            {plan.risky.map((entry) => (
              <CommandButton
                key={entry.command.id}
                command={entry.command}
                availability={entry.availability}
                variant="risky"
                onActivate={(trigger) => onDispatch(entry.command, trigger)}
              />
            ))}
          </div>
        </BattleOutlet>
      )}
    </>
  );
}
