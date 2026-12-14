/**
 * Pilot identity on the in-game record sheet and the unit inspector.
 *
 * Both surfaces show a pilot name only when one reached the session's
 * `pilotNames` map, and otherwise the same "Unknown Pilot" label. The raw
 * `pilotRef` is a vault or builder id (`pilot-<uuid>`, `synthetic-pilot-*`,
 * the quick-game 'Unknown' marker), never a display name, so neither surface
 * may print it.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import {
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoUnitSpas,
  createDemoWeapons,
} from '@/__fixtures__/gameplay';
import { RecordSheetBody } from '@/components/gameplay/GameplayLayout.sections';
import { useUnitInspectorProjection } from '@/hooks/gameplay/useUnitInspectorProjection';
import { GameSide } from '@/types/gameplay';

import { createDemoSession } from './addInteractiveCombatCoreUI.smoke.test-helpers';

const OWN = 'unit-player-1';
const RAW_PILOT_REF = 'pilot-ab355cd3-raw-vault-id';

function sessionWithPilotRef(pilotRef: string) {
  const base = createDemoSession();
  return {
    ...base,
    units: base.units.map((unit: IGameUnit) =>
      unit.id === OWN ? { ...unit, pilotRef } : unit,
    ),
  };
}

function inspect(
  session: ReturnType<typeof sessionWithPilotRef>,
  pilotNames: Record<string, string>,
  viewer: 'friendly' | 'gm',
) {
  const own = session.units.find((unit: IGameUnit) => unit.id === OWN)!;
  const ownerOf = (side: GameSide): string => `owner-${side}`;
  return useUnitInspectorProjection({
    unitId: OWN,
    session: {
      ...session,
      sideOwners: {
        [GameSide.Player]: ownerOf(GameSide.Player),
        [GameSide.Opponent]: ownerOf(GameSide.Opponent),
      },
    },
    viewerPlayerId: viewer === 'friendly' ? ownerOf(own.side) : 'gm-viewer',
    viewerSide:
      viewer === 'friendly'
        ? own.side
        : own.side === GameSide.Player
          ? GameSide.Opponent
          : GameSide.Player,
    fogContact: null,
    opponentVisibilityScopes:
      viewer === 'gm' ? { [ownerOf(own.side)]: 'gm' } : {},
    supplemental: { pilotNames },
  });
}

function renderSheet(
  session: ReturnType<typeof sessionWithPilotRef>,
  pilotNames: Record<string, string>,
) {
  const unit = session.units.find(
    (candidate: IGameUnit) => candidate.id === OWN,
  )!;
  return render(
    <RecordSheetBody
      selectedUnitId={OWN}
      selectedUnit={session.currentState.units[OWN] as IUnitGameState}
      selectedUnitInfo={{ name: unit.name, side: unit.side }}
      selectedUnitFromSession={unit}
      selectedUnitFogContact={null}
      maxArmor={createDemoMaxArmor()}
      maxStructure={createDemoMaxStructure()}
      unitWeapons={createDemoWeapons()}
      pilotNames={pilotNames}
      heatSinks={{}}
      unitSpas={createDemoUnitSpas()}
      visibleEvents={[]}
    />,
  );
}

describe('unresolved pilot identity on the sheet and the inspector', () => {
  it.each(['friendly', 'gm'] as const)(
    'the %s inspector shows Unknown Pilot, never the raw pilot ref',
    (viewer) => {
      const projection = inspect(
        sessionWithPilotRef(RAW_PILOT_REF),
        {},
        viewer,
      );
      expect(projection?.kind).toBe(viewer);
      expect(projection).toMatchObject({ pilotName: 'Unknown Pilot' });
      expect(JSON.stringify(projection)).not.toContain(RAW_PILOT_REF);
    },
  );

  it('does not print the quick-game Unknown marker as a pilot', () => {
    const projection = inspect(sessionWithPilotRef('Unknown'), {}, 'friendly');
    expect(projection).toMatchObject({ pilotName: 'Unknown Pilot' });
  });

  it('the record sheet shows the same label for the same unit', () => {
    const session = sessionWithPilotRef(RAW_PILOT_REF);
    renderSheet(session, {});
    expect(screen.getByText('Unknown Pilot')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(RAW_PILOT_REF);
  });

  it('an unnamed pilot keeps its recorded skills on both surfaces', () => {
    const base = sessionWithPilotRef('Unknown');
    const session = {
      ...base,
      units: base.units.map((unit: IGameUnit) =>
        unit.id === OWN ? { ...unit, gunnery: 3, piloting: 6 } : unit,
      ),
    };
    for (const viewer of ['friendly', 'gm'] as const) {
      expect(inspect(session, {}, viewer)).toMatchObject({
        pilotName: 'Unknown Pilot',
        gunnery: 3,
        piloting: 6,
      });
    }
    renderSheet(session, {});
    expect(screen.getByText('Unknown Pilot')).toBeInTheDocument();
    expect(screen.getByTestId('pilot-gunnery')).toHaveTextContent('Gunnery: 3');
    expect(screen.getByTestId('pilot-piloting')).toHaveTextContent(
      'Piloting: 6',
    );
  });

  it('both surfaces keep a resolved pilot name', () => {
    const session = sessionWithPilotRef(RAW_PILOT_REF);
    const names = { [OWN]: 'Natasha Kerensky' };
    expect(inspect(session, names, 'friendly')).toMatchObject({
      pilotName: 'Natasha Kerensky',
    });
    renderSheet(session, names);
    expect(screen.getByText('Natasha Kerensky')).toBeInTheDocument();
  });
});
