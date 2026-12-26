/**
 * Tells a player for a moment that their side found a unit, or knows more of
 * one in sight. What the game master shows has `RevealNotice`.
 */
import React, { useEffect, useRef, useState } from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import {
  FOG_DETAILS,
  type FogDetail,
  type IFogViewState,
} from '@/types/gameplay/FogView';

import { deriveLabelNames } from './tabletop/labelNames';

export const FOUND_NOTICE_MS = 5000;

/** Units named for one step before the rest are only counted. */
const NAMED = 2;

type Contacts = IFogViewState['contacts'];

/** The units in sight known better than before, the best known first. */
function stepsBetween(
  before: Contacts,
  now: Contacts,
): readonly (readonly [FogDetail, readonly string[]])[] {
  const rank = (detail?: FogDetail) =>
    detail ? FOG_DETAILS.indexOf(detail) : -1;
  const found = Object.entries(now).filter(
    ([unitId, { seen, detail }]) =>
      seen && rank(detail) > rank(before[unitId]?.detail),
  );
  return FOG_DETAILS.toReversed().flatMap((step) => {
    const ids = found.flatMap(([id, { detail }]) =>
      detail === step ? [id] : [],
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
  tokens,
}: {
  readonly contacts: Contacts;
  readonly tokens: readonly IUnitToken[];
}): React.ReactElement {
  // What the screen opened with is not news.
  const before = useRef(contacts);
  const latestTokens = useRef(tokens);
  latestTokens.current = tokens;
  const [lines, setLines] = useState<readonly string[]>([]);

  useEffect(() => {
    const steps = stepsBetween(before.current, contacts);
    before.current = contacts;
    if (steps.length > 0)
      setLines(
        steps.map(([detail, ids]) =>
          stepLine(detail, ids, latestTokens.current),
        ),
      );
  }, [contacts]);

  useEffect(() => {
    if (lines.length === 0) return undefined;
    const gone = setTimeout(() => setLines([]), FOUND_NOTICE_MS);
    return () => clearTimeout(gone);
  }, [lines]);

  return (
    // Below the round, the chosen target and the weapon, beside the map buttons.
    <div
      role="status"
      className="pointer-events-none absolute inset-x-0 top-[10.25rem] z-20 flex justify-center px-14"
    >
      {lines.length > 0 && (
        <div
          data-testid="found-notice"
          className="bg-surface-deep/90 text-text-theme-primary flex max-w-full items-center gap-2 rounded-xl px-3 py-0.5 text-xs leading-5 shadow ring-1 ring-white/30"
        >
          <AppIcon name="eye" size="inline" />
          <span className="min-w-0">{lines.join(' · ')}</span>
        </div>
      )}
    </div>
  );
}
