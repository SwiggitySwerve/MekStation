/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { battleGoal } from '@/utils/gameplay/objectives/crippleVictory';

import type { IBattlePanelControls } from './useBattlePanels';

import {
  FoldedMapIcon,
  TerrainIcon,
} from '../HexMapDisplay/HexMapDisplay.controlIcons';
import { turnStage, turnInstruction } from '../turnSequence/turnPresentation';
import { COMPACT_MAP_GROUPS, useBattleSurface } from './BattleSurface';
import styles from './CompactBattle.module.css';
import mapStyles from './MapTools.module.css';
import { battlePanelTrigger } from './useBattlePanels';

const toolIcons = {
  View: <FoldedMapIcon />,
  Terrain: <TerrainIcon />,
  Targeting: <AppIcon name="encounter" className="size-5" />,
};

/** Each mobile group owns the same row of actions until its next tap. */
function BattleTools({
  view,
  panel,
  show,
  history,
}: IBattlePanelControls & { readonly history: React.ReactNode }) {
  const section = useBattleSurface()?.mapSection;
  const menu = React.useRef<HTMLButtonElement>(null);
  const reading = view.layout?.eventLogCollapsed === false;
  const wasReading = React.useRef(reading);
  React.useEffect(() => {
    // The native dialog restores the list button first. Its containing row
    // has folded away, so focus the still-visible menu once it closes.
    if (wasReading.current && !reading && !panel && !view.serverBattle?.paused)
      menu.current?.focus({ preventScroll: true });
    wasReading.current = reading;
  }, [panel, reading, view.serverBattle?.paused]);
  return (
    <div
      className={`${mapStyles.parents} ${styles.roundTools}`}
      role="group"
      aria-label="Battle tools"
      data-minimap-avoid
    >
      <button
        type="button"
        ref={menu}
        data-map-fit-inset
        data-testid="compact-menu"
        {...battlePanelTrigger(panel, show)('menu')}
        title="Battle menu"
        aria-label="Battle menu"
      >
        <AppIcon name="menu" className="size-5" />
      </button>
      <div className={mapStyles.history} hidden={panel !== 'menu' && !reading}>
        {history}
      </div>
      {COMPACT_MAP_GROUPS.map(
        (name) =>
          (!view.controls.view3d.active || name === 'View') && (
            <button
              key={name}
              type="button"
              data-map-fit-inset
              data-testid={
                name === 'View'
                  ? 'compact-map'
                  : 'compact-' + name.toLowerCase()
              }
              data-map-panel-trigger={name === 'View' ? true : undefined}
              title={name === 'View' ? 'Map' : name}
              aria-label={name === 'View' ? 'Map' : name}
              aria-expanded={panel === 'map' && section === name}
              aria-controls="compact-battle-panel"
              onClick={(event) => show('map', event.currentTarget, name)}
            >
              {toolIcons[name]}
            </button>
          ),
      )}
    </div>
  );
}

/** One phase pill and right-edge tool column for all player battles. */
export function BattleTopControls({
  view,
  panel,
  show,
  history,
}: IBattlePanelControls & {
  readonly history: React.ReactNode;
}): React.ReactElement {
  const { session, phaseQueueProjection: queue, playerSide } = view;
  const state = session.currentState;
  const descriptionId = React.useId();
  const instruction = turnInstruction(state, playerSide);
  const stage = turnStage(state);
  const goal = battleGoal(state, session.config.turnLimit);
  const pending = queue.unresolvedUnits.length;
  const round = `Round ${state.turn}${pending > 0 ? ` · ${pending} left` : ''}`;
  const trigger = battlePanelTrigger(panel, show);
  return (
    <div className={styles.row}>
      <button
        type="button"
        data-testid="compact-status"
        data-map-fit-inset
        {...trigger('roster')}
        className={styles.status}
        data-minimap-avoid
        title={instruction}
        aria-describedby={descriptionId}
      >
        <span>
          <small data-testid="turn-number">{round}</small>{' '}
          <strong data-testid="phase-name" title={instruction}>
            {stage}
          </strong>{' '}
          <small data-testid="battle-goal" title={goal.detail}>
            {goal.label}
          </small>
          <span className="sr-only"> Turn order</span>
        </span>
        <AppIcon
          name={panel === 'roster' ? 'chevron-up' : 'chevron-down'}
          size="inline"
        />
      </button>
      <span id={descriptionId} hidden>
        {view.phaseAdvanceControl?.disabledReason || instruction} {goal.detail}
      </span>
      <BattleTools view={view} panel={panel} show={show} history={history} />
    </div>
  );
}
