import React from 'react';

import { ViewerSideLabel } from '@/components/multiplayer/SideMark';
import { AppIcon } from '@/components/ui/AppIcon';

import type { IBattlePanelControls } from './useBattlePanels';

import { useBattleSides } from '../battleSidesContext';
import { withholdUnmarkedFogTokens } from '../fogVisibility';
import { viewerSideOf } from '../GameplayLayout.types';
import { sideLook, spokenSide } from '../sideLook';
import { deriveLabelNames } from '../tabletop/labelNames';
import { labelledTokens } from '../tabletop/TabletopLabels';
import {
  shortUnitLabels,
  splitShortLabel,
} from '../TacticalTurnRail/TacticalTurnRail.labels';
import { pilotInName } from '../unitDesignNames';
import { battleStyles as styles } from './battleStyles';
import { useBattleSurface } from './BattleSurface';
import { BattleWindow } from './BattleWindow';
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
  // A focused unit may belong to somebody else. Identify the viewer by
  // their own lobby side, even before there is a unit to inspect.
  const ownSide =
    viewer && view.serverBattle?.mode === 'hosted'
      ? view.serverBattle.sideNames?.[viewer]
      : undefined;
  // Follow the visible camera subject, even when the other side is acting.
  const enemy = ownSide && unit && unit.side !== viewer;
  const twoLines = surface?.phone && ownSide;
  const compactViewing = twoLines && (viewing || enemy);
  const markedSide = token?.side ?? (compactViewing ? unit?.side : undefined);
  // The map puts the computer mark last, after any distinguishing number.
  const stem = twoLines
    ? splitShortLabel(
        token?.playedBy
          ? visibleName.slice(0, visibleName.lastIndexOf(' '))
          : visibleName,
      ).stem
    : visibleName;
  const suffix = visibleName.slice(stem.length);
  const rosterName =
    name && !name.includes(visibleName)
      ? `${visibleName}, ${name}`
      : (name ?? visibleName);
  const subject = markedSide ?? unit?.side;
  const look = subject && sideLook(subject, viewer);
  const sideId = React.useId();
  // Camera focus only. Cycling never selects another actor in the command store.
  const cycle = useUnitCycle(allies, known, surface?.focusUnit);
  return (
    <>
      <div className={styles.captions}>
        {viewer && ownSide && (
          <div
            data-map-fit-inset
            hidden={wide && panel === 'team'}
            className={styles.viewerSide}
          >
            <BattleWindow at="unit" data-map-label-inset>
              <ViewerSideLabel id={sideId} side={viewer} name={ownSide} />
            </BattleWindow>
          </div>
        )}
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
            {compactViewing ? (
              <AppIcon name="eye" size="inline" style={{ color: look?.ink }} />
            ) : (
              (viewing || enemy) && (
                <small className={styles.viewing} style={{ color: look?.ink }}>
                  {viewing && 'Viewing'}
                  {viewing && enemy && ' '}
                  {enemy && 'Enemy'}
                </small>
              )
            )}
            {!label && !tag ? (
              <AppIcon name="force" size="control" />
            ) : (
              <strong
                data-side={markedSide}
                className={look?.varClass}
                data-tone={markedSide && look?.tone}
              >
                {suffix ? <span>{stem}</span> : stem}
                {suffix}
              </strong>
            )}
          </span>
        </button>
      </div>
    </>
  );
}
