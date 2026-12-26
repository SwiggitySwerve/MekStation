/**
 * Tells a player for a moment that their side found a unit, or knows more of
 * one in sight. What the game master shows has `RevealNotice`.
 */
import React, { useEffect, useRef, useState } from 'react';

import type { IGameEvent, IUnitToken } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { findsBetween } from '@/lib/battle-session/fogView/finds';
import {
  FOG_DETAILS,
  type FogDetail,
  type IFogViewState,
} from '@/types/gameplay/FogView';

import { BattleOutlet } from './compactBattle/BattleSurface';
import { isTokenVisibleToViewer } from './fogVisibility';
import { gameMasterReveals } from './gameMasterReveals';
import { deriveLabelNames } from './tabletop/labelNames';
import { tabletopSideColor } from './tabletop/TabletopLabels.headingTag';

/** Map labels and notice share the same five-second lifetime. */
const EMPTY: ReadonlySet<string> = new Set();
export const NewlyFound = React.createContext(EMPTY);

export const FOUND_NOTICE_MS = 5000;

/** Units named for one step before the rest are only counted. */
const NAMED = 2;

type Contacts = IFogViewState['contacts'];

/**
 * What was found since, the best known first. A step the game master told is no
 * find, also of a unit in sight.
 */
function stepsBetween(
  before: Contacts,
  now: Contacts,
  events: readonly IGameEvent[],
): readonly (readonly [FogDetail, readonly string[]])[] {
  const told = gameMasterReveals(events);
  const found = findsBetween(before, now).filter(
    (find) =>
      !told.some(
        ({ unitId, detail }) =>
          unitId === find.unitId &&
          FOG_DETAILS.indexOf(detail) >= FOG_DETAILS.indexOf(find.detail),
      ),
  );
  return FOG_DETAILS.toReversed().flatMap((step) => {
    const ids = found.flatMap(({ unitId, detail }) =>
      detail === step ? [unitId] : [],
    );
    return ids.length > 0 ? [[step, ids] as const] : [];
  });
}

/** One step in words. A unit that is only a contact has no name to give. */
function stepLine(
  detail: FogDetail,
  unitIds: readonly string[],
  tokens: readonly IUnitToken[],
): string {
  if (detail === 'contact')
    return unitIds.length === 1
      ? 'New Contact'
      : `${unitIds.length} New Contacts`;
  const labels = deriveLabelNames(tokens);
  const names = unitIds
    .slice(0, NAMED)
    .map((id) => labels.get(id)?.full ?? 'Unit');
  const more = unitIds.length - names.length;
  return `${detail === 'exact' ? 'Fully Known' : 'Identified'}: ${names.join(', ')}${more > 0 ? ` +${more}` : ''}`;
}

export function FoundNotice({
  contacts,
  events,
  tokens,
  children,
}: {
  readonly children?: React.ReactNode;
  readonly contacts: Contacts | undefined;
  /** The log of the side, as it stands with these contacts. */
  readonly events: readonly IGameEvent[];
  readonly tokens: readonly IUnitToken[];
}): React.ReactElement {
  // What the screen opened with is not news.
  const before = useRef(contacts);
  const latestTokens = useRef(tokens);
  latestTokens.current = tokens;
  const latestEvents = useRef(events);
  latestEvents.current = events;
  const [news, setNews] = useState<{
    readonly ids: ReadonlySet<string>;
    readonly text: string;
    readonly color?: string;
  }>();

  useEffect(() => {
    const previous = before.current;
    before.current = contacts;
    if (!previous || !contacts) {
      setNews(undefined);
      return;
    }
    const steps = stepsBetween(previous, contacts, latestEvents.current);
    if (!steps.length) return;
    const ids = new Set(steps.flatMap(([, units]) => units));
    const visible = latestTokens.current.filter(isTokenVisibleToViewer);
    const sides = new Set(
      visible.filter((t) => ids.has(t.unitId)).map((t) => t.side),
    );
    const [side] = sides;
    setNews({
      ids,
      text: steps
        .map(([detail, units]) => stepLine(detail, units, visible))
        .join(' · '),
      color: sides.size === 1 ? tabletopSideColor(side) : undefined,
    });
  }, [contacts]);

  useEffect(() => {
    if (!news) return undefined;
    const gone = setTimeout(() => setNews(undefined), FOUND_NOTICE_MS);
    return () => clearTimeout(gone);
  }, [news]);

  return (
    <NewlyFound.Provider value={contacts && news ? news.ids : EMPTY}>
      {children}
      {contacts && (
        <BattleOutlet into="news">
          <div
            role="status"
            className="pointer-events-none absolute inset-x-0 top-[10.25rem] z-20 flex justify-center empty:hidden"
          >
            {news && (
              <div
                data-testid="found-notice"
                style={{ borderColor: news.color }}
                className="bg-surface-deep text-text-theme-primary flex max-w-full items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold shadow"
              >
                <AppIcon
                  name="eye"
                  size="control"
                  style={{ color: news.color }}
                />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {news.text}
                </span>
              </div>
            )}
          </div>
        </BattleOutlet>
      )}
    </NewlyFound.Provider>
  );
}
