import { useEffect, useMemo, useState } from 'react';

import type { ISoloUnitDesign } from '@/components/gameplay/soloUnitDisplay';
import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameUnit,
} from '@/types/gameplay';

import { soloUnitPresentation } from '@/components/gameplay/soloUnitDisplay';
import { representativeUnitByRef } from '@/lib/campaign/wizard/representativeUnits';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { GameEventType } from '@/types/gameplay';
import { composeUnitName } from '@/utils/unit/composeUnitName';

type Designs = ReadonlyMap<string, ISoloUnitDesign>;

const NO_DESIGNS: Designs = new Map();

/** The units of a campaign battle's opening. Every other battle records its
 * units under their design's name already. */
function campaignUnits(event: IGameEvent | undefined): readonly IGameUnit[] {
  const opening = event?.payload as Partial<IGameCreatedPayload> | undefined;
  return opening?.config?.contractId && Array.isArray(opening.units)
    ? opening.units
    : [];
}

/** A stock design's file says "model" where others say "variant". */
const designName = (design: {
  readonly chassis?: string;
  readonly variant?: string;
  readonly model?: unknown;
}): string =>
  design.chassis
    ? composeUnitName(
        design.chassis,
        String(design.variant ?? design.model ?? ''),
      )
    : '';

/** The design a unit was launched with, when the recording holds it. */
function recordedDesign(unit: IGameUnit): ISoloUnitDesign | undefined {
  const own = unit.customUnitDefinition;
  if (!own) return representativeUnitByRef(unit.unitRef);
  const unitName = designName(own);
  return unitName
    ? { unitName, tonnage: own.tonnage ?? unit.tonnage }
    : undefined;
}

/** The recorded name, led by the design's name when only the pilot or the
 * design's file name was recorded. */
function shownName(unit: IGameUnit, designs: Designs): string {
  // A unit recorded under its own id is one the recording does not name.
  if (unit.name === unit.id) return unit.name;
  const design = recordedDesign(unit) ?? designs.get(unit.unitRef);
  if (!design || unit.name.startsWith(design.unitName.split(' ')[0]))
    return unit.name;
  return soloUnitPresentation(unit, undefined, design).name;
}

/**
 * The events with their opening naming each unit by its design. Campaign
 * battles record the pilot ("MechWarrior 1") or the design's file name
 * ("hunchback-hbk-4g"). The recording itself stays as it is.
 */
export function withDesignNames(
  events: readonly IGameEvent[],
  designs: Designs = NO_DESIGNS,
): readonly IGameEvent[] {
  const at = events.findIndex((e) => e.type === GameEventType.GameCreated);
  const units = campaignUnits(events[at]);
  const named = units.map((unit) => ({
    ...unit,
    name: shownName(unit, designs),
  }));
  if (named.every(({ name }, index) => name === units[index].name))
    return events;
  const opening = {
    ...events[at],
    payload: { ...events[at].payload, units: named },
  } as IGameEvent;
  return events.map((event, index) => (index === at ? opening : event));
}

/** Events to show, which name a design from the catalog once it has loaded. */
export function useReplayDesignNames(
  events: readonly IGameEvent[],
): readonly IGameEvent[] {
  const [designs, setDesigns] = useState(NO_DESIGNS);
  useEffect(() => {
    let stale = false;
    const opening = events.find((e) => e.type === GameEventType.GameCreated);
    const refs = new Set(
      campaignUnits(opening)
        .filter((unit) => unit.unitRef && !recordedDesign(unit))
        .map((unit) => unit.unitRef),
    );
    if (refs.size === 0) return;
    void Promise.all(
      [...refs].map(async (ref) => {
        const unit = await getCanonicalUnitService().getById(ref);
        return (
          unit &&
          ([
            ref,
            {
              unitName: designName(unit),
              tonnage: unit.tonnage,
            },
          ] as const)
        );
      }),
    ).then((found) => {
      if (!stale) setDesigns(new Map(found.filter((entry) => entry !== null)));
    });
    return () => {
      stale = true;
    };
  }, [events]);
  return useMemo(() => withDesignNames(events, designs), [events, designs]);
}
