import React from 'react';

import {
  GM_TACTICAL_COMMAND_IDS,
  isGmTacticalCommandId,
} from '@/lib/interventions';

import type { TacticalCommandDispatcher } from './TacticalActionDock.dispatch';
/**
 * The command deck's row: available orders by category, then the phase
 * advance when the dock hosts it, then the locked-orders disclosure and the
 * irreversible cluster.
 *
 * Categories are labelled groups for assistive technology. On screen,
 * hairline dividers separate them; text headings would take up the row.
 */
import type {
  IDockCommandEntry,
  IDockCommandPlan,
} from './TacticalActionDock.model';

import {
  BattleOutlet,
  GmOrderScope,
  useBattleSurface,
} from '../compactBattle/BattleSurface';
import { BattleSection, BattleRow } from '../compactBattle/BattleWindow';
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
import { GM_COMMAND_DISPLAY } from './commands/gmReferralCommands';
import { MOVEMENT_CANCEL_COMMAND } from './commands/movementCommands';
import { PhysicalVibroClawCommand } from './commands/physicalAttackCommands';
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

function entryGroups(entries: readonly IDockCommandEntry[]) {
  const byId = new Map(entries.map((entry) => [entry.command.id, entry]));
  const groups = groupCommandsByCategory(entries.map((e) => e.command)).map(
    (group) => ({
      category: group.category,
      entries: group.commands.map((command) => byId.get(command.id)!),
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
  sessionOrders,
  emptyCorrection,
  spotTargetRefused = false,
  onDispatch,
}: {
  readonly plan: IDockCommandPlan;
  readonly sessionOrders?: React.ReactNode;
  readonly emptyCorrection?: (id: string) => boolean;
  /** Keep Request Spot at the unit with its reason, not among the locked. */
  readonly spotTargetRefused?: boolean;
  readonly onDispatch: TacticalCommandDispatcher;
}): React.ReactElement {
  const surface = useBattleSurface();
  const gmScope = React.useContext(GmOrderScope);
  const onBoard = surface !== null;
  const moving = !!surface?.movementActor;
  const dumps = onBoard
    ? plan.orders.filter(
        ({ command, availability }) =>
          availability.available && isAmmoDumpCommand(command),
      )
    : [];
  const refusedSpot =
    onBoard && spotTargetRefused
      ? plan.locked.filter(({ command }) => command.id === REQUEST_SPOT)
      : [];
  const systems = plan.orders.filter(
    ({ command }) =>
      onBoard &&
      command.id !== MOVEMENT_CANCEL_COMMAND &&
      !isAmmoDumpCommand(command) &&
      ((moving && command.category !== 'gm') ||
        UNIT_SYSTEM_ORDERS.has(command.id) ||
        command.id.startsWith(CLEAR_WEAPON_JAM_COMMAND) ||
        command.id.startsWith(SWITCH_EQUIPMENT_COMMAND) ||
        command.id.startsWith(UNIT_ORDER_COMMAND)),
  );
  // Availability must never move an order out from under a finger.
  const gmOrders = [...plan.orders, ...plan.locked]
    .filter(({ command }) => command.category === 'gm')
    .sort(
      (a, b) =>
        GM_TACTICAL_COMMAND_IDS.findIndex((id) => id === a.command.id) -
        GM_TACTICAL_COMMAND_IDS.findIndex((id) => id === b.command.id),
    );
  const inAttackList = ({ command }: IDockCommandEntry) =>
    surface?.melee &&
    command.category === 'physical' &&
    command.id !== PhysicalVibroClawCommand.id;
  const groups = entryGroups(
    plan.orders.filter(
      (entry) =>
        entry.command.category !== 'gm' &&
        !systems.includes(entry) &&
        !inAttackList(entry) &&
        !dumps.includes(entry) &&
        // The board has a button that takes back one order at a time.
        !(moving && entry.command.id === MOVEMENT_CANCEL_COMMAND),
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
  const orderRow = (entry: (typeof systems)[number]) => (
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
          <ChargeList>{charges.map(orderRow)}</ChargeList>
          {[...systems, ...refusedSpot]
            .filter((entry) => !charges.includes(entry))
            .map(orderRow)}
          {dumps.length > 0 && (
            <AmmoDumpShelf commands={dumps.map(({ command }) => command)}>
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
      {gmOrders.length > 0 && (
        <div
          data-testid="command-group-gm"
          data-command-category="gm"
          role="group"
          aria-label="Game Master orders"
          className="w-full"
        >
          {(['unit', 'battle'] as const).map((scope) => {
            if (gmScope && scope !== gmScope) return null;
            const entries = gmOrders.filter(
              ({ command }) =>
                isGmTacticalCommandId(command.id) &&
                GM_COMMAND_DISPLAY[command.id].scope === scope,
            );
            const reasons = new Set(
              entries.flatMap(({ availability }) =>
                availability.available ? [] : [availability.reason],
              ),
            );
            // A missing unit locks its commands in the registry. A shared
            // gate refusal leaves selected-unit commands in their places.
            const needsUnit =
              !gmScope &&
              scope === 'unit' &&
              reasons.size === 1 &&
              entries.every((entry) => plan.locked.includes(entry));
            return (
              <BattleSection
                key={scope}
                data-gm-scope={scope}
                role="group"
                aria-label={scope === 'unit' ? 'Unit orders' : 'Battle orders'}
              >
                {!needsUnit && (
                  <div className="flex flex-wrap justify-evenly">
                    {entries.map(({ command, availability }) => (
                      <CommandButton
                        key={command.id}
                        command={command}
                        availability={availability}
                        emptyCorrection={emptyCorrection?.(command.id)}
                        showReason={!availability.available && reasons.size > 1}
                        onActivate={(trigger) => onDispatch(command, trigger)}
                      />
                    ))}
                  </div>
                )}
                {reasons.size === 1 && (
                  <BattleRow data-refusal>{[...reasons][0]}</BattleRow>
                )}
              </BattleSection>
            );
          })}
        </div>
      )}
      {groups.length > 0 && (
        <div
          role="group"
          aria-label="Available orders"
          className="flex min-w-0 flex-wrap items-center gap-1 has-[[data-command-category=gm]]:w-full"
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
                className="flex flex-wrap items-center gap-2"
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
      {!moving && (
        <LockedOrdersDisclosure
          entries={plan.locked.filter(
            (entry) =>
              entry.command.category !== 'gm' &&
              !inAttackList(entry) &&
              !refusedSpot.includes(entry),
          )}
        />
      )}
      {/* One portal fixes both tab and reading order across phase changes. */}
      <BattleOutlet into="menu">
        {plan.risky.length > 0 && (
          <div
            role="group"
            aria-label="Irreversible orders, each asks for confirmation"
            className="border-tactical-border flex items-center gap-1 border-l pl-3"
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
        )}
        {sessionOrders}
      </BattleOutlet>
    </>
  );
}
