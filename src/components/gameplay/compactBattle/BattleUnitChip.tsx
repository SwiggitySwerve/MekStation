import React from 'react';

import { ViewerSideLabel } from '@/components/multiplayer/SidePanel';
import { AppIcon } from '@/components/ui/AppIcon';

import type { IBattlePanelControls } from './useBattlePanels';

import { useBattleSides } from '../battleSidesContext';
import { withholdUnmarkedFogTokens } from '../fogVisibility';
import { viewerSideOf } from '../GameplayLayout.types';
import { spokenSide } from '../sideLook';
import { deriveLabelNames } from '../tabletop/labelNames';
import { labelledTokens } from '../tabletop/TabletopLabels';
import { shortUnitLabels } from '../TacticalTurnRail/TacticalTurnRail.labels';
import { pilotInName } from '../unitDesignNames';
import { battleStyles as styles } from './battleStyles';
import { useBattleSurface } from './BattleSurface';
import { BattleWindow } from './BattleWindow';
import { BesideUnit } from './BesideUnit';
import { RecordButton } from './RecordButton';
import { battlePanelTrigger } from './useBattlePanels';
import { useUnitCycle } from './useUnitCycle';

/** Tap to open the roster. Phone users can swipe the name to cycle allies. */
export function BattleUnitChip({
  view,
  panel,
  show,
}: IBattlePanelControls): React.ReactElement {
  const { session, phaseQueueProjection: queue } = view;
  const surface = useBattleSurface();
  const wide = surface?.desktop === true;
  const trigger = battlePanelTrigger(panel, show);
  const unitId =
    surface?.focusedId ?? queue.activeUnitId ?? view.selectedUnitId;
  const known = unitId && !view.isHiddenFromViewer(unitId) ? unitId : null;
  const focusable = !!known && !!surface?.canFocus(known);
  const allies = session.units.filter(({ id }) => surface?.canFocus(id));
  const name = known ? view.eventActorLookup[known] : undefined;
  const unit = session.units.find(({ id }) => id === known);
  const label = known
    ? // With the pilot the full name is too long for the pill.
      wide && name && !(unit && pilotInName(unit))
      ? name
      : shortUnitLabels(
          focusable
            ? allies
            : session.units.filter(({ id }) => !view.isHiddenFromViewer(id)),
          'pill',
        ).get(known)
    : undefined;
  const viewing =
    known && surface?.serverMode === 'hosted' && known !== view.selectedUnitId;
  const viewer = viewerSideOf(view);
  const sides = useBattleSides();
  // The map numbers duplicate designs per side, among visible tokens only.
  const visible =
    viewing && surface?.phone
      ? labelledTokens(
          withholdUnmarkedFogTokens(
            view.tokens,
            session.config.fogOfWar === true,
          ),
        )
      : [];
  const token = visible.find((item) => item.unitId === known);
  const tag = token && deriveLabelNames(visible).get(token.unitId);
  const visibleName = tag
    ? tag.full.length <= 12
      ? tag.full
      : tag.short
    : (label ?? 'Forces');
  const side = token ? ', ' + spokenSide(token.side, viewer, sides) : '';
  const neighbour = viewer ? 'ally' : 'unit';
  // A focused unit may belong to somebody else. Identify the viewer by
  // their own lobby side, even before there is a unit to inspect.
  const ownSide =
    viewer && view.serverBattle?.mode === 'hosted'
      ? view.serverBattle.sideNames?.[viewer]
      : undefined;
  // Follow the visible camera subject, even when the other side is acting.
  const enemy = ownSide && unit && unit.side !== viewer;
  const rosterName =
    name && !name.includes(visibleName)
      ? `${visibleName}, ${name}`
      : (name ?? visibleName);
  const sideId = React.useId();
  // Camera focus only. Cycling never selects another actor in the command store.
  const cycle = useUnitCycle(allies, known, surface?.focusUnit);
  return (
    <>
      <div className={styles.captions}>
        {viewer && ownSide && (
          <div
            data-map-fit-inset
            // On a narrow battle these two sheets cover it.
            data-shown={
              wide || (panel !== 'details' && panel !== 'unit') || undefined
            }
            className={styles.viewerSide}
          >
            <BattleWindow at="unit" data-map-label-inset>
              <ViewerSideLabel id={sideId} side={viewer} name={ownSide} />
            </BattleWindow>
          </div>
        )}
        <BesideUnit>
          <div
            ref={surface?.setMarks}
            className={styles.marks}
            data-map-label-inset={ownSide ? 'group' : undefined}
          />
        </BesideUnit>
      </div>
      <div
        data-map-fit-inset="group"
        data-unit-chip={wide ? 'wide' : 'compact'}
        className={styles.unit}
      >
        {known && !surface?.phone && (
          <RecordButton unitName={name ?? visibleName} open={trigger('unit')} />
        )}
        <button
          type="button"
          data-testid="compact-focus"
          className={styles.unitFocus}
          data-force-icon={(!label && !tag) || undefined}
          {...cycle?.swipe}
          {...trigger('team')}
          data-camera-focused={!!known && surface?.focusedId === known}
          title={panel === 'team' ? 'Close team roster' : 'Open team roster'}
          aria-describedby={ownSide ? sideId : undefined}
          aria-label={`${viewing ? 'Viewing ' : ''}${enemy && !side ? 'Enemy ' : ''}${rosterName}${side}, team roster`}
        >
          <span>
            {(viewing || enemy) && (
              <small className={styles.viewing}>
                {viewing && 'Viewing'}
                {viewing && enemy && ' '}
                {enemy && 'Enemy'}
              </small>
            )}
            {!label && !tag ? (
              <AppIcon name="force" size="control" />
            ) : (
              <strong data-side={token?.side}>{visibleName}</strong>
            )}
          </span>
        </button>
        {cycle &&
          !surface?.phone &&
          (
            [
              ['previous', 'Previous', 'chevron-left'],
              ['next', 'Next', 'chevron-right'],
            ] as const
          ).map(([side, word, icon]) => (
            <button
              key={side}
              type="button"
              className={styles.cycle}
              data-ally-cycle={side}
              aria-label={`${word} ${neighbour}`}
              title={`${word} ${neighbour}`}
              onClick={cycle[side]}
            >
              <AppIcon name={icon} size="inline" />
            </button>
          ))}
      </div>
    </>
  );
}
