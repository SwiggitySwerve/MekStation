/**
 * The wheel at the right rim shows one enemy and opens the full list. Choosing
 * one, here or on the map, turns it over to the weapons, one row for each type,
 * with that enemy at the top. Pressing the enemy turns it back.
 */
import React, { useLayoutEffect, useRef } from 'react';

import type { IWeaponStatus } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { plural } from '@/utils/formatting/plural';
import { INFANTRY_PROTECTED } from '@/utils/gameplay/attackRefusal';

import type { IWeaponMenu } from './useWeaponMenu';
import type { IMenuEnemy, IWeaponType } from './weaponMenu';

import { BattleScrollRim } from '../compactBattle/BattleScrollRim';
import { useMapSideLook } from '../compactBattle/BattleSurface';
import { BattleAction, BattleWindow } from '../compactBattle/BattleWindow';
import { EXTRA_SIDE_LOOKS, isExtraSide } from '../sideLook';
import { weaponDisplayName } from '../weaponDisplayName';
import { weaponStamp } from './compactShotFlow';
import { ShotReading } from './ShotSymbols';
import { spread } from './weaponMenu';
import styles from './WeaponWheel.module.css';

interface IWheelProps {
  /** Keep the wheel's place and selection while a panel is open. */
  readonly hidden?: boolean;
  readonly menu: IWeaponMenu;
  /** The chosen enemy; null lists the enemies. */
  readonly target: string | null;
  readonly primary: string | undefined;
  readonly numbers?: ReadonlyMap<string, number>;
  readonly names: ReadonlyMap<string, string>;
  readonly weapons: readonly IWeaponStatus[];
  /** The mount that the shot details and the map describe. */
  readonly selectedId?: string;
  readonly quad: boolean;
  /** Opens the details of the shot, where they have no place of their own. */
  readonly look?: React.ReactNode;
  readonly onEnemy: (id: string) => void;
  readonly onBack: () => void;
  readonly onSelect: (weaponId: string) => void;
  readonly onBrowse?: (id?: string) => void;
  readonly onPreview?: (weaponId: string | null) => void;
}

/** The part of a test id that says which type a row is about. */
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

function forecast({ forecast }: IMenuEnemy): string {
  return forecast ? ' ' + forecast.need + '+ ' + forecast.chance + '%' : '';
}

function EnemyReading({
  enemy,
  name,
  number,
  children,
}: {
  readonly enemy: IMenuEnemy;
  readonly name: string;
  readonly number?: number;
  readonly children?: React.ReactNode;
}): React.ReactElement {
  const look = useMapSideLook()(enemy.id);
  return (
    <>
      {number !== undefined && (
        <span
          className={`${styles.number} ${enemy.aimed && look ? look.fillClass : ''}`}
          style={{ '--side-color': look?.ink } as React.CSSProperties}
          data-aimed={!!enemy.aimed || undefined}
        >
          {number}
        </span>
      )}
      <span className={styles.about}>
        <span className={styles.name}>{name}</span>
        <span className={styles.readings}>
          {enemy.distance !== undefined && (
            <span className={styles.reading}>
              <AppIcon name="range" size="inline" />
              {enemy.distance}
            </span>
          )}
          {children}
        </span>
      </span>
    </>
  );
}

/** The map keeps clear of the weapons before they are there: neither locking
 * the facing nor choosing an enemy may move it. */
export function MapReserve({
  weapons,
}: Pick<IWheelProps, 'weapons'>): React.ReactElement {
  const types = new Set(weapons.map(({ name }) => name)).size;
  return (
    <span
      className={styles.reserve}
      style={{ '--types': types } as React.CSSProperties}
      data-map-fit-inset="wheel"
      aria-hidden="true"
    />
  );
}

export function WeaponWheel(props: IWheelProps): React.ReactElement {
  const { menu, target, primary, numbers, names, look, onEnemy, onBack } =
    props;
  const wheel = useRef<HTMLDivElement>(null);
  const [expanded, expand] = React.useState(false);
  const [cursor, browse] = React.useState<string>();
  const toggle = useRef<HTMLButtonElement>(null);
  const current = menu.enemies.find((e) => e.id === cursor) ?? menu.enemies[0];
  const open = expanded || !current;
  const { onBrowse } = props;
  const shownId = !target && !open ? current?.id : undefined;
  useLayoutEffect(() => {
    onBrowse?.(shownId);
    return () => onBrowse?.();
  }, [shownId, onBrowse]);
  const cycle = (by: number) => {
    const list = menu.enemies;
    browse(list[(list.indexOf(current) + by + list.length) % list.length].id);
  };
  const collapse = () => {
    expand(false);
    setShowExcluded(false);
  };
  const [showExcluded, setShowExcluded] = React.useState(false);
  const enemies = showExcluded
    ? [...menu.enemies, ...menu.excluded]
    : menu.enemies;
  // The pressed button goes away as the wheel turns: the keyboard moves on to
  // the enemy at the top, and back to that enemy in the list.
  const turned = useRef<string | null>(null);
  useLayoutEffect(() => {
    const from = turned.current;
    turned.current = null;
    if (from === null) return;
    const next = wheel.current?.querySelector<HTMLElement>(
      target ? '[data-target-id]' : `[data-target-unit="${from}"]`,
    );
    next?.focus({ preventScroll: true });
    if (!target) next?.scrollIntoView?.({ block: 'nearest' });
  }, [target, open]);
  const wasOpen = useRef(open);
  useLayoutEffect(() => {
    if (wasOpen.current && !open && !target)
      toggle.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open, target]);

  const chosen = target
    ? (menu.enemies.find(({ id }) => id === target) ?? {
        id: target,
        reach: 0,
        aimed: 0,
      })
    : undefined;
  const label = (id: string) => {
    const number = numbers?.get(id);
    return (number ? `Target ${number}, ` : '') + (names.get(id) ?? 'Target');
  };
  const penalty = menu.types
    .flatMap(({ mounts }) => mounts)
    .find(({ here, row }) => here && row.secondaryPenalty)
    ?.row.secondaryPenalty;
  const keys = (event: React.KeyboardEvent) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
    const held = (event.target as Element).closest('[data-wheel-part]');
    const part = held?.getAttribute('data-wheel-part');
    const parts = Array.from(
      wheel.current?.querySelectorAll<HTMLElement>(
        `[data-wheel-part="${part}"]`,
      ) ?? [],
    );
    if (parts.length < 2) return;
    event.preventDefault();
    event.stopPropagation();
    const at = parts.indexOf(held as HTMLElement);
    const next = parts[(at + step + parts.length) % parts.length];
    next.focus();
    next.scrollIntoView?.({ block: 'nearest' });
  };

  return (
    <div
      ref={wheel}
      hidden={props.hidden}
      className={styles.wheel}
      role="group"
      aria-label={chosen ? 'Weapons' : 'Targets'}
      data-testid="attack-weapon-palette"
      data-wheel-side={chosen ? 'weapons' : 'enemies'}
      onKeyDown={(event) => {
        if (!target && open && current && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          collapse();
        } else keys(event);
      }}
    >
      <MapReserve weapons={props.weapons} />
      {chosen && (
        <div className={styles.top} data-map-fit-inset>
          {look}
          <button
            type="button"
            className={styles.enemy}
            data-testid="attack-focused-target"
            data-target-id={chosen.id}
            data-target-number={numbers?.get(chosen.id)}
            data-volley-primary={chosen.id === primary || undefined}
            title={`${label(chosen.id)}. Back to the targets; the orders stay.`}
            aria-label={`${label(chosen.id)}, back to the targets`}
            onClick={() => {
              browse(chosen.id);
              expand(true);
              setShowExcluded(menu.excluded.some((e) => e.id === chosen.id));
              turned.current = chosen.id;
              onBack();
            }}
          >
            <AppIcon name="chevron-left" size="inline" />
            <EnemyReading
              enemy={chosen}
              name={names.get(chosen.id) ?? 'Target'}
              number={numbers?.get(chosen.id)}
            >
              {!!penalty && (
                <ShotReading symbol="secondary_target" value={`+${penalty}`} />
              )}
            </EnemyReading>
          </button>
        </div>
      )}
      {!chosen && !open && current ? (
        <BattleWindow at="orders" data-map-fit-inset className={styles.picker}>
          <span
            role="status"
            className="sr-only"
            data-testid="target-browse-status"
          >
            {label(current.id) + forecast(current)}
          </span>
          {menu.enemies.length > 1 && (
            <BattleAction
              label="Previous target"
              icon="chevron-left"
              data-testid="target-previous"
              onClick={() => cycle(-1)}
            />
          )}
          <button
            type="button"
            ref={toggle}
            className={styles.browse}
            data-testid="target-list-toggle"
            aria-expanded={false}
            aria-label={
              'Show targets, ' + label(current.id) + forecast(current)
            }
            title={'Show targets · ' + label(current.id) + forecast(current)}
            onClick={() => {
              turned.current = current.id;
              expand(true);
            }}
          >
            <span className={styles.name}>
              {names.get(current.id) ?? 'Target'}
            </span>
            <strong>{forecast(current).trim()}</strong>
            <AppIcon name="chevron-up" size="inline" />
          </button>
          {menu.enemies.length > 1 && (
            <BattleAction
              label="Next target"
              icon="chevron-right"
              data-testid="target-next"
              onClick={() => cycle(1)}
            />
          )}
        </BattleWindow>
      ) : (
        <div className={styles.arc} data-map-fit-inset>
          {!chosen && current && (
            <BattleAction
              label="Close targets"
              icon="close"
              className={styles.close}
              data-testid="target-list-close"
              onClick={collapse}
            />
          )}
          <BattleScrollRim
            className={styles.line}
            count={chosen ? menu.types.length : enemies.length}
          />
          {chosen ? (
            <div className={styles.rows} data-testid="weapon-types">
              {menu.types.map((type) => (
                <TypeRow
                  key={type.name}
                  {...props}
                  type={type}
                  enemy={names.get(chosen.id) ?? 'the target'}
                />
              ))}
            </div>
          ) : (
            <div className={styles.rows} data-testid="compact-targets">
              {enemies.map((enemy) => (
                <button
                  key={enemy.id}
                  type="button"
                  className={styles.enemy}
                  data-wheel-part="enemy"
                  data-target-unit={enemy.id}
                  data-target-number={numbers?.get(enemy.id)}
                  data-reach={enemy.reach}
                  data-aimed={enemy.aimed || undefined}
                  data-volley-primary={
                    (enemy.aimed > 0 && enemy.id === primary) || undefined
                  }
                  aria-label={[
                    label(enemy.id),
                    enemy.distance !== undefined &&
                      plural(enemy.distance, 'hex', 'hexes'),
                    plural(enemy.reach, 'weapon') +
                      ' can reach' +
                      forecast(enemy),
                    enemy.aimed > 0 && `${enemy.aimed} aimed`,
                    enemy.inBuilding && INFANTRY_PROTECTED,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  title={
                    `${label(enemy.id)}: ${plural(enemy.reach, 'weapon')} can reach` +
                    forecast(enemy) +
                    (enemy.aimed
                      ? `, ${enemy.aimed} aimed as the ${enemy.id === primary ? 'primary' : 'secondary'} target`
                      : '') +
                    (enemy.inBuilding ? `. ${INFANTRY_PROTECTED}` : '')
                  }
                  onClick={() => {
                    browse(enemy.id);
                    turned.current = enemy.id;
                    onEnemy(enemy.id);
                  }}
                >
                  <EnemyReading
                    enemy={enemy}
                    name={names.get(enemy.id) ?? 'Target'}
                    number={numbers?.get(enemy.id)}
                  >
                    {enemy.inBuilding && (
                      <span className={styles.reading}>Inside a Building</span>
                    )}
                    {enemy.forecast && (
                      <strong>{forecast(enemy).trim()}</strong>
                    )}
                    <span className={styles.reading}>
                      <AppIcon name="weapon" size="inline" />
                      {enemy.aimed > 0 ? (
                        <>
                          <b>{enemy.aimed}</b>/{enemy.reach}
                        </>
                      ) : (
                        enemy.reach
                      )}
                    </span>
                  </EnemyReading>
                  <AppIcon name="chevron-right" className="size-4 shrink-0" />
                </button>
              ))}
              {menu.excluded.length > 0 && (
                <button
                  type="button"
                  className={styles.enemy}
                  data-wheel-part="enemy"
                  aria-expanded={showExcluded}
                  onClick={() => setShowExcluded(!showExcluded)}
                >
                  {menu.excluded.length} without a shot
                  <AppIcon
                    name={showExcluded ? 'chevron-up' : 'chevron-down'}
                    size="inline"
                  />
                </button>
              )}
              {!menu.enemies.length && (
                <span
                  className={menu.excluded.length ? 'sr-only' : styles.none}
                  role="status"
                >
                  No Valid Targets
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TypeRow({
  type,
  enemy,
  menu,
  numbers,
  names,
  weapons,
  selectedId,
  quad,
  onSelect,
  onPreview,
}: IWheelProps & {
  readonly type: IWeaponType;
  readonly enemy: string;
}): React.ReactElement {
  const sideLookFor = useMapSideLook();
  const { name, mounts, here, inReach, elsewhere } = type;
  const id = slug(name);
  const rows = mounts.map(({ row }) => row);
  // What is aimed here is what the player pays for. Until something is, the
  // row says what the weapons in reach would do.
  const counted = mounts.filter((mount) =>
    here ? mount.here : mount.chance > 0,
  );
  const chance = counted.some((mount) => mount.chance > 0)
    ? spread(counted.map((mount) => mount.chance))
    : undefined;
  const rounds = spread(
    mounts.flatMap(({ row }) => {
      const left = weapons.find((w) => w.id === row.weaponId)?.ammoRemaining;
      return left == null ? [] : [left];
    }),
  );
  const blocked = mounts.find((mount) => mount.here && !mount.chance);
  const reason = blocked
    ? (blocked.row.assignmentBlockedReason ?? 'Cannot hit this target now')
    : inReach
      ? undefined
      : (rows[0].toggleDisabledReason ?? 'Cannot reach this target');
  const shown =
    mounts.find(({ row }) => row.weaponId === selectedId) ??
    counted[0] ??
    mounts[0];
  const canAdd = here < inReach && mounts.some((m) => !m.here && m.chance > 0);
  // Every mount with its own chance, for the tooltip and assistive technology.
  const each = (place: 'part' | 'full') =>
    mounts
      .map((own) => {
        const { row } = own;
        const at = row.assignedTargetId;
        return (
          weaponStamp(row, rows, quad)[place] +
          (own.chance ? ` ${own.chance}%` : ' cannot hit') +
          (at && !own.here ? ` → ${names.get(at) ?? 'hidden target'}` : '')
        );
      })
      .join(', ');
  const press = (action: IWeaponMenu['more']) => {
    const changed = action(type);
    if (changed) onSelect(changed);
  };
  return (
    <div
      className={styles.type}
      role="group"
      aria-label={name}
      data-testid={`weapon-type-${id}`}
      data-weapon-type={name}
      data-here={here || undefined}
      data-aimed-weapons={
        mounts
          .flatMap((mount) => (mount.here ? [mount.row.weaponId] : []))
          .join(' ') || undefined
      }
      data-out-of-reach={(!inReach && !here) || undefined}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') onPreview?.(shown.row.weaponId);
      }}
      onPointerLeave={() => onPreview?.(null)}
    >
      <button
        type="button"
        data-wheel-part="less"
        data-testid={`weapon-less-${id}`}
        aria-label={`One ${name} fewer at ${enemy}`}
        title="One fewer. Takes the lowest chance first."
        aria-disabled={!here || undefined}
        onClick={() => press(menu.less)}
      >
        <AppIcon name="remove" size="inline" />
      </button>
      <button
        type="button"
        className={styles.weapon}
        data-wheel-part="weapon"
        data-testid={`weapon-pick-${id}`}
        data-weapon-id={shown.row.weaponId}
        aria-current={shown.row.weaponId === selectedId || undefined}
        aria-label={
          `${name}, ${here} of ${inReach} at ${enemy}, ${each('full')}` +
          (rounds ? `, ammunition ${rounds}` : '') +
          (reason ? `, ${reason}` : '')
        }
        title={reason ? `${name}: ${reason}` : `${name}: ${each('part')}`}
        onClick={() => onSelect(shown.row.weaponId)}
      >
        <span className={styles.name}>{weaponDisplayName(name)}</span>
        {rounds && (
          <span className={styles.reading}>
            <AppIcon name="ammo" size="inline" />
            {rounds}
          </span>
        )}
        <span className={styles.figures}>
          {elsewhere.map(({ targetId, count }) => {
            const number = numbers?.get(targetId);
            const look = names.has(targetId)
              ? sideLookFor(targetId)
              : undefined;
            // An extra side's own colour can be too dark for small text.
            const ink =
              look && isExtraSide(look.paint)
                ? EXTRA_SIDE_LOOKS[look.paint].pale
                : look?.ink;
            return (
              <small
                key={targetId}
                style={{ '--side-color': ink } as React.CSSProperties}
                data-elsewhere={names.has(targetId) ? targetId : ''}
                title={`${count} aimed at ${names.get(targetId) ?? 'a hidden target'}`}
              >
                {number !== undefined ? (
                  `#${number}`
                ) : (
                  <AppIcon name="aim" size="inline" />
                )}
                ×{count}
              </small>
            );
          })}
          {reason && (
            <AppIcon
              name="warning"
              size="inline"
              data-testid={`weapon-blocked-${id}`}
            />
          )}
          <span data-testid={`weapon-count-${id}`}>
            <b>{here}</b>/{inReach}
          </span>
          <strong data-testid={`weapon-chance-${id}`}>
            {chance ? `${chance}%` : '–'}
          </strong>
        </span>
      </button>
      <button
        type="button"
        data-wheel-part="more"
        data-testid={`weapon-more-${id}`}
        aria-label={`One ${name} more at ${enemy}`}
        title="One more. Takes a free one with the best chance, then one aimed elsewhere."
        aria-disabled={!canAdd || undefined}
        onClick={() => press(menu.more)}
      >
        <AppIcon name="add" size="inline" />
      </button>
    </div>
  );
}
