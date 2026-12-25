/**
 * `/multiplayer/create`: the units and pilots of the match described on the
 * Multiplayer page, then Create Match opens its lobby. Without a sign-in, so
 * also after a reload, it goes back there; the settings are kept.
 */
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import type { MatchDraftSeat } from '@/lib/multiplayer/client/matchDraft';
import type { IMatchRosterSeatRow } from '@/lib/multiplayer/matchRoster';
import type { IMatchConfig } from '@/lib/multiplayer/server/IMatchStore';
import type { UnitFamily } from '@/types/unit/UnitIndex';

import { isAvailableForAssignment } from '@/components/force/PilotSelector';
import { comparePilotsByGunnery } from '@/components/gameplay/PilotPicker';
import { MatchActionBar } from '@/components/multiplayer/MatchActionBar';
import { MatchFacts } from '@/components/multiplayer/MatchFacts';
import {
  objectiveConfig,
  objectiveLabel,
  playedObjective,
} from '@/components/multiplayer/matchObjective';
import { MechPickerDialog } from '@/components/multiplayer/MechPickerDialog';
import { SeatPilotDialog } from '@/components/multiplayer/SeatPilotDialog';
import { seatName, SideRoster } from '@/components/multiplayer/SideRoster';
import { teamSize } from '@/components/multiplayer/teamSize';
import { useMechCatalog } from '@/components/multiplayer/useMechCatalog';
import { Button, LoadingState, Notice } from '@/components/ui';
import {
  battleConditions,
  describeBattleConditions,
} from '@/constants/scenario/battleConditions';
import { changedRuleLabels } from '@/constants/scenario/battleSetupRules';
import {
  updateMatchDraft,
  useMatchDraft,
} from '@/lib/multiplayer/client/matchDraft';
import {
  buildMatchRoster,
  buildRosterSeatRows,
} from '@/lib/multiplayer/matchRoster';
import { PilotsNotLoadedNotice } from '@/pages-modules/gameplay/encounters/PilotsNotLoadedNotice';
import { MatchPageHeader } from '@/pages-modules/multiplayer/LobbyMatchFrame';
import { usePlayerSession } from '@/pages-modules/multiplayer/usePlayerSession';
import { usePilotSelector } from '@/stores/usePilotStore';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import {
  canHideInformation,
  hiddenInformationOf,
  hiddenInformationSummary,
} from '@/utils/gameplay/hiddenInformation';
import {
  minefieldSettingOf,
  minefieldSummary,
} from '@/utils/gameplay/minefields/minefieldSetting';

interface ICreateMatchResponse {
  readonly matchId: string;
  readonly roomCode?: string;
  readonly meta: { readonly roomCode?: string; readonly matchId: string };
}

/** Why the server will not start this match, and at which units. */
interface IRefusedMatch {
  readonly error?: string;
  readonly units?: readonly {
    readonly unitId: string;
    readonly error: string;
  }[];
}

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
  const { layout, mapRadius, turnLimit, optionalRules, seats } = draft;
  const minefields = minefieldSettingOf(draft.minefields ?? '');
  // Nothing is sent when the host chose nothing.
  const conditions =
    Object.keys(draft.conditions ?? {}).length > 0
      ? battleConditions(draft.conditions ?? {})
      : undefined;
  const hidden = hiddenInformationOf(
    canHideInformation(layout) ? (draft.hiddenInformation ?? '') : '',
  );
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
  const signedIn = session !== null;
  useEffect(() => {
    if (signedIn) void loadPilots();
    else void router.replace('/multiplayer');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, loadPilots]);

  if (!session) return <LoadingState message="Opening Multiplayer..." />;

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
  const edited = rows.find((row) => row.slotId === editing);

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
      const config: IMatchConfig = {
        mapRadius,
        turnLimit,
        ...hidden,
        ...(optionalRules.length > 0 ? { optionalRules } : {}),
        ...objectiveConfig(draft),
        ...(minefields ? { minefields } : {}),
        ...(conditions ? { environmentalConditions: conditions } : {}),
      };
      const res = await fetch('/api/multiplayer/matches', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.wireToken}`,
        },
        body: JSON.stringify({
          config,
          layout,
          displayName: draft.displayName ?? session.displayName,
          unitBootstrap: roster,
        }),
      });
      if (!res.ok) {
        const data = (await res.json()) as IRefusedMatch;
        if (data.units) {
          // One unit per seat, in seat order.
          const seatOf = new Map(
            roster.map(({ unitId }, index) => [unitId, rows[index]?.slotId]),
          );
          setRefusals(
            Object.fromEntries(
              data.units.map((unit) => [
                seatOf.get(unit.unitId) ?? unit.unitId,
                unit.error,
              ]),
            ),
          );
          setBusy(false);
          return;
        }
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as ICreateMatchResponse;
      const code = data.roomCode ?? data.meta.roomCode;
      if (!code) throw new Error("Server didn't return a room code");
      await router.push(`/multiplayer/lobby/${encodeURIComponent(code)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unknown error');
      setBusy(false);
    }
  };

  const { customObjective } = objectiveConfig(draft);
  return (
    <div className="text-text-theme-primary mx-auto flex min-h-full max-w-4xl flex-col px-4 pt-4 md:min-h-0 md:py-8">
      <MatchPageHeader title="Choose Units" />
      <div className="flex flex-1 flex-col gap-4">
        <MatchFacts
          facts={[
            teamSize(defaultSeats(layout)),
            `Map Radius ${mapRadius} Hexes`,
            `${turnLimit} Turns`,
            objectiveLabel(playedObjective(draft)),
            ...(customObjective ? [customObjective] : []),
            ...changedRuleLabels(optionalRules),
            ...(minefields ? [minefieldSummary(minefields) ?? ''] : []),
            ...(conditions ? [describeBattleConditions(conditions)] : []),
            ...(hidden.fogOfWar
              ? [hiddenInformationSummary(hidden) ?? '']
              : []),
          ]}
        />
        <div className="grid gap-4 md:grid-cols-2">
          {bySide(rows).map((side) => (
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
            />
          ))}
        </div>
        <Notice>{error}</Notice>
        {awaitsPilots && pilotsError && <PilotsNotLoadedNotice />}
        <MatchActionBar bare>
          <Button
            variant="primary"
            className="flex-1 md:ml-auto md:flex-none"
            disabled={busy || awaitsPilots}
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
