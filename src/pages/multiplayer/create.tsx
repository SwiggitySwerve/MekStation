/**
 * `/multiplayer/create`: the units and pilots of the match described on the
 * Multiplayer page, then Create Match opens its lobby. Without a sign-in, so
 * also after a reload, it goes back there; the settings are kept. So does a
 * match with hidden information, whose players choose their units in the lobby.
 */
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import type { IMatchRosterSeatRow } from '@/lib/multiplayer/matchRoster';
import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import type { UnitFamily } from '@/types/unit/UnitIndex';

import { isAvailableForAssignment } from '@/components/force/PilotSelector';
import { BattleViewer } from '@/components/gameplay/battleSidesContext';
import { comparePilotsByGunnery } from '@/components/gameplay/PilotPicker';
import { MatchActionBar } from '@/components/multiplayer/MatchActionBar';
import { MatchFacts } from '@/components/multiplayer/MatchFacts';
import {
  objectiveLabel,
  playedObjective,
} from '@/components/multiplayer/matchObjective';
import { MechPickerDialog } from '@/components/multiplayer/MechPickerDialog';
import { SeatPilotDialog } from '@/components/multiplayer/SeatPilotDialog';
import {
  seatName,
  SideRoster,
  sumOfKnown,
} from '@/components/multiplayer/SideRoster';
import { teamSize } from '@/components/multiplayer/teamSize';
import { useMechCatalog } from '@/components/multiplayer/useMechCatalog';
import { Button, LoadingState, Notice } from '@/components/ui';
import { describeBattleConditions } from '@/constants/scenario/battleConditions';
import { changedRuleLabels } from '@/constants/scenario/battleSetupRules';
import {
  type MatchDraftSeat,
  playedUnits,
  seatLayout,
  seatPlayer,
  unitsFit,
  updateMatchDraft,
  useMatchDraft,
} from '@/lib/multiplayer/client/matchDraft';
import {
  buildMatchRoster,
  buildRosterSeatRows,
} from '@/lib/multiplayer/matchRoster';
import { PilotsNotLoadedNotice } from '@/pages-modules/gameplay/encounters/PilotsNotLoadedNotice';
import {
  createMatch,
  matchConfigOf,
} from '@/pages-modules/multiplayer/createMatch';
import { MatchPageHeader } from '@/pages-modules/multiplayer/LobbyMatchFrame';
import { storeMultiplayerToken } from '@/pages-modules/multiplayer/multiplayerAuthTokenStore';
import { usePlayerSession } from '@/pages-modules/multiplayer/usePlayerSession';
import { usePilotSelector } from '@/stores/usePilotStore';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { hexesText, sizeOf } from '@/utils/gameplay/boardShape';
import {
  BV_IMBALANCE_WARNING_THRESHOLD,
  bvImbalance,
} from '@/utils/gameplay/bvImbalance';
import { hidesInformation } from '@/utils/gameplay/hiddenInformation';
import { minefieldSummary } from '@/utils/gameplay/minefields/minefieldSetting';
import { terrainSummary } from '@/utils/gameplay/terrainSummary';

/** The seats side by side, each side in seat order. */
function bySide(
  rows: readonly IMatchRosterSeatRow[],
): (readonly [IMatchRosterSeatRow, ...IMatchRosterSeatRow[]])[] {
  const sides = new Map<
    string,
    [IMatchRosterSeatRow, ...IMatchRosterSeatRow[]]
  >();
  for (const row of rows) {
    const side = sides.get(row.sideLabel);
    if (side) side.push(row);
    else sides.set(row.sideLabel, [row]);
  }
  return Array.from(sides.values());
}

export default function ChooseUnitsPage(): React.ReactElement {
  const router = useRouter();
  const [session] = usePlayerSession();
  const draft = useMatchDraft();
  const { turnLimit, optionalRules, seats } = draft;
  const layout = seatLayout(draft);
  const unitsPerPlayer = playedUnits(draft);
  const {
    mapRadius,
    terrain,
    board,
    minefields,
    environmentalConditions: conditions,
    customObjective,
  } = matchConfigOf(draft);
  const [editing, setEditing] = useState<string | null>(null);
  const [picking, setPicking] = useState<{
    readonly slotIds: readonly string[];
    readonly title: string;
    readonly side: IMatchRosterSeatRow['side'];
  } | null>(null);
  const [refusals, setRefusals] = useState<Readonly<Record<string, string>>>(
    {},
  );
  // The family the picker lists; it stays for the next seat.
  const [family, setFamily] = useState<UnitFamily>('battlemechs');
  const units = useMechCatalog(
    picking ? family : null,
    buildRosterSeatRows(layout, seats).map((row) => row.unitRef),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pilots = usePilotSelector((state) => state.pilots);
  const loadPilots = usePilotSelector((state) => state.loadPilots);
  const pilotsError = usePilotSelector((state) => state.error);
  const vaultLoaded = usePilotSelector((state) => state.vaultLoaded);
  // Until then nobody knows the skills of the saved pilots in the seats.
  const awaitsPilots =
    !vaultLoaded && Object.values(seats).some((seat) => seat.savedPilotId);
  const choosesHere =
    session !== null && !hidesInformation(draft) && unitsFit(draft);
  useEffect(() => {
    if (choosesHere) void loadPilots();
    else void router.replace('/multiplayer');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choosesHere, loadPilots]);

  if (!session || !choosesHere)
    return <LoadingState message="Opening Multiplayer..." />;

  const savedPilots = pilots
    .filter(isAvailableForAssignment)
    .sort(comparePilotsByGunnery);
  // A pilot who is no longer offered leaves the seat with its typed one.
  const inputs = Object.fromEntries(
    Object.entries(seats).map(([slotId, { savedPilotId, ...typed }]) => [
      slotId,
      {
        ...typed,
        savedPilot: savedPilots.find((pilot) => pilot.id === savedPilotId),
      },
    ]),
  );
  const rows = buildRosterSeatRows(layout, inputs);
  const sides = bySide(rows);
  const values = sides.map((side) =>
    sumOfKnown(side.map((row) => units.unitOf(row.unitRef)?.bv)),
  );
  const [first, second] = values;
  const uneven =
    values.length === 2 &&
    first !== undefined &&
    second !== undefined &&
    bvImbalance(first, second) > BV_IMBALANCE_WARNING_THRESHOLD;
  const edited = rows.find((row) => row.slotId === editing);
  const playerOf = (slotId: string) => seatPlayer(draft, slotId);
  // Until a shared battle starts there is no active seat to break a tie.
  const local = sides.filter((team) =>
    team.some(({ slotId }) => playerOf(slotId) === 'here'),
  );
  const viewer = local.length === 1 ? (local[0][0].side as GameSide) : null;
  const nobodyPlays = rows.every(
    ({ slotId }) => playerOf(slotId) === 'computer',
  );

  /** Changes these seats, keeping what else was set for them. */
  const changeSeats = (
    slotIds: readonly string[],
    patch: MatchDraftSeat,
  ): void =>
    updateMatchDraft({
      seats: {
        ...seats,
        ...Object.fromEntries(
          slotIds.map((slotId) => [slotId, { ...seats[slotId], ...patch }]),
        ),
      },
    });

  /** Creates the match and opens its lobby; a refusal stays on this page. */
  const create = async (): Promise<void> => {
    setError(null);
    setRefusals({});
    setBusy(true);
    const roster = buildMatchRoster(layout, inputs, mapRadius);
    try {
      const result = await createMatch(draft, session, roster);
      if ('refused' in result) {
        // One unit per seat, in seat order.
        const seatOf = new Map(
          roster.map(({ unitId }, index) => [unitId, rows[index]?.slotId]),
        );
        setRefusals(
          Object.fromEntries(
            result.refused.map((unit) => [
              seatOf.get(unit.unitId) ?? unit.unitId,
              unit.error,
            ]),
          ),
        );
        setBusy(false);
        return;
      }
      // A match without invitations has begun, so its code finds no lobby.
      storeMultiplayerToken(result.roomCode, session, result.matchId);
      await router.push(
        `/multiplayer/lobby/${encodeURIComponent(result.roomCode)}`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unknown error');
      setBusy(false);
    }
  };

  return (
    <div className="text-text-theme-primary page-edges flex min-h-full flex-col pt-4 *:max-w-4xl md:min-h-0 md:py-6">
      <MatchPageHeader title="Choose Units" />
      <div className="flex flex-1 flex-col gap-4">
        <MatchFacts
          facts={[
            ...(unitsPerPlayer > 1
              ? [
                  `${teamSize(defaultSeats(layout))} Units`,
                  `Up to ${unitsPerPlayer} Units per Player`,
                ]
              : [teamSize(defaultSeats(layout))]),
            board?.halfWidth === undefined
              ? `Map Radius ${mapRadius} Hexes`
              : `Map ${hexesText(sizeOf(board))} Hexes`,
            ...[terrainSummary({ terrain, board }) ?? []].flat(),
            `${turnLimit} Turns`,
            objectiveLabel(playedObjective(draft)),
            ...(customObjective ? [customObjective] : []),
            ...changedRuleLabels(optionalRules),
            ...(minefields ? [minefieldSummary(minefields) ?? ''] : []),
            ...(conditions ? [describeBattleConditions(conditions)] : []),
          ]}
        />
        <BattleViewer.Provider value={viewer}>
          <div className="grid gap-4 md:grid-cols-2">
            {sides.map((side) => (
              <SideRoster
                key={side[0].sideLabel}
                rows={side}
                unitOf={units.unitOf}
                unitName={units.unitName}
                refusals={refusals}
                onPickUnit={(slotIds, title) =>
                  setPicking({ slotIds, title, side: side[0].side })
                }
                onEditPilot={setEditing}
                playerOf={playerOf}
                onChoosePlayer={(slotId, playedBy) =>
                  changeSeats([slotId], { playedBy })
                }
              />
            ))}
          </div>
        </BattleViewer.Provider>
        {uneven && (
          <Notice tone="warning">
            {`${sides[first > second ? 0 : 1]?.[0].sideLabel} is stronger: the Battle Values of the sides differ by more than ${BV_IMBALANCE_WARNING_THRESHOLD * 100}%.`}
          </Notice>
        )}
        {nobodyPlays && (
          <Notice tone="info">
            AI plays every seat. Give at least one to a person.
          </Notice>
        )}
        <Notice>{error}</Notice>
        {awaitsPilots && pilotsError && <PilotsNotLoadedNotice />}
        <MatchActionBar bare>
          <Button
            variant="primary"
            className="flex-1 md:ml-auto md:flex-none"
            disabled={busy || awaitsPilots || nobodyPlays}
            onClick={() => void create()}
          >
            {busy ? 'Creating…' : 'Create Match'}
          </Button>
        </MatchActionBar>
      </div>
      {picking && (
        <MechPickerDialog
          title={picking.title}
          side={picking.side === 'player' ? 'player' : 'opponent'}
          family={family}
          setFamily={setFamily}
          mechs={units}
          onPick={(unitRef) => {
            changeSeats(picking.slotIds, { unitRef });
            setRefusals((now) =>
              Object.fromEntries(
                Object.entries(now).filter(
                  ([slotId]) => !picking.slotIds.includes(slotId),
                ),
              ),
            );
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      )}
      {edited && (
        <SeatPilotDialog
          key={edited.slotId}
          seat={seatName(edited)}
          row={edited}
          savedPilots={savedPilots}
          taken={
            new Set(
              rows.flatMap(({ slotId, savedPilot }) =>
                savedPilot && slotId !== edited.slotId ? [savedPilot.id] : [],
              ),
            )
          }
          pilotsError={pilotsError !== null}
          onSave={(patch) => {
            changeSeats([edited.slotId], patch);
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
