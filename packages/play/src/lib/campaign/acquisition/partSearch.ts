/**
 * One day's search for the ordered parts that are due. MekHQ e7adc2c6f
 * Campaign.java:2151-2330 (goShoppingStandard, goShoppingByPlanet) and
 * 4840-4920 (checkAcquisition). One request is one roll whatever its quantity;
 * MekHQ rolls once for each item. On a planet MekHQ also rolls twice, to find a
 * contact and then to buy; here it is one roll.
 */
import type {
  IAcquisitionRequest,
  IShoppingList,
} from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import type { ISupplyPlanet } from './supplyPlanets';

import { addCampaignDays } from '../campaignCalendar';
import { type IDayEvent } from '../dayPipeline';
import { displayPartNames } from '../repair/partDisplayName';
import {
  performAcquisitionRoll,
  type IAcquisitionModifier,
  type RandomFn,
} from './acquisitionRoll';
import { deliveryDateFrom, rollTransitUnits } from './deliveryTime';
import { noSearcherAdvice, partSearchers } from './partSearchers';
import { IMPOSSIBLE } from './planetaryModifiers';
import { searchModifiers, searchPlaces } from './searchPlaces';
import { updateRequest } from './shoppingList';

export function createAcquisitionEvent(
  eventType:
    | 'acquisition_success'
    | 'acquisition_failure'
    | 'acquisition_search'
    | 'delivery',
  request: IAcquisitionRequest,
  deliveryDate?: string,
  detail?: string,
): IDayEvent {
  const what = `${displayPartNames(request.partName)} (${request.quantity}x)`;
  const headline = {
    acquisition_success: `Acquisition successful: ${what}`,
    acquisition_failure: `Acquisition failed: ${what}`,
    acquisition_search: `Searched for ${what}`,
    delivery: `Delivery arrived: ${what}`,
  }[eventType];

  return {
    type: 'acquisition',
    description: detail ? `${headline}. ${detail}` : headline,
    severity: eventType === 'acquisition_failure' ? 'warning' : 'info',
    data: {
      eventType,
      requestId: request.id,
      partName: request.partName,
      quantity: request.quantity,
      availability: request.availability,
      deliveryDate,
    },
  };
}

const impossible = (modifiers: readonly IAcquisitionModifier[]) =>
  modifiers.find((m) => m.value >= IMPOSSIBLE);

/**
 * Look for `due`, the pending requests whose wait is over. Each searcher in
 * turn tries each planet, nearest first, for every part still not found, until
 * out of searches; only a planet where the part can be had costs one. Without
 * planetary acquisition a part that was not found is not tried again that day.
 * A request that was tried and not found starts its wait once; one nobody got
 * to is left unmarked for the next day.
 */
export function searchForParts(
  campaign: ICampaign,
  list: IShoppingList,
  due: readonly IAcquisitionRequest[],
  date: Date,
  random: RandomFn,
  roster: readonly ICampaignRosterEntry[],
): { updatedList: IShoppingList; events: IDayEvent[] } {
  const events: IDayEvent[] = [];
  let updatedList = list;
  if (due.length === 0) return { updatedList, events };

  const { options } = campaign;
  const searchers = partSearchers(options, roster);
  if (searchers.length === 0) {
    events.push({
      type: 'acquisition',
      description: noSearcherAdvice(options),
      severity: 'warning',
      data: { eventType: 'acquisition_no_searcher' },
    });
    return { updatedList, events };
  }

  const places = searchPlaces(campaign);
  const modifiersAt = (
    place: ISupplyPlanet | undefined,
    request: IAcquisitionRequest,
  ) => searchModifiers(campaign, place, request, date);
  // A planet is named, and sends by its own distance, once the campaign
  // searches by jumps; an older save keeps its delivery rule and report.
  const byDistance = (place: ISupplyPlanet | undefined) =>
    place && (place.jumps > 0 || options.partSearchJumps !== undefined)
      ? place
      : undefined;

  const open = new Map(due.map((request) => [request.id, request]));
  const tried = new Set<string>();
  const fail = (request: IAcquisitionRequest, detail?: string): void => {
    open.delete(request.id);
    updatedList = updateRequest(updatedList, request.id, {
      status: 'pending',
      attempts: (request.attempts || 0) + 1,
      lastAttemptDate: date.toISOString(),
    });
    events.push(
      createAcquisitionEvent('acquisition_failure', request, undefined, detail),
    );
  };

  searchers.forEach(({ person, searches }, turn) => {
    let left = searches;
    places.forEach((place, index) => {
      for (const request of Array.from(open.values())) {
        const modifiers = modifiersAt(place, request);
        const roll = () =>
          performAcquisitionRoll(
            request.id,
            request.availability,
            request.isConsumable,
            modifiers,
            random,
            person?.target,
          );
        const barred = impossible(modifiers);
        if (barred) {
          const nowhere =
            turn === 0 &&
            index === 0 &&
            places.every((other) => impossible(modifiersAt(other, request)));
          if (!nowhere) continue;
          // The fixed tables have always rolled for such a part; a person
          // does not, and is told why.
          if (!person) roll();
          fail(request, person ? `${barred.name}.` : undefined);
          continue;
        }
        if (left <= 0) continue;
        left -= 1;
        tried.add(request.id);
        const result = roll();
        const rolled = person
          ? `${person.name} rolled ${result.roll}, needed ${result.targetNumber}.`
          : undefined;
        if (place && options.reportEveryPlanetSearched) {
          events.push(
            createAcquisitionEvent(
              'acquisition_search',
              request,
              undefined,
              `${place.name}: ${person?.name ?? 'The roll'} rolled ${result.roll}, needed ${result.targetNumber}.`,
            ),
          );
        }
        if (result.success) {
          const from = byDistance(place);
          const deliveryDate = (
            from
              ? addCampaignDays(date, from.deliveryDays(random))
              : deliveryDateFrom(
                  date,
                  rollTransitUnits(request.availability, random),
                  options.acquisitionTransitUnit,
                )
          ).toISOString();
          open.delete(request.id);
          updatedList = updateRequest(updatedList, request.id, {
            status: 'in_transit',
            deliveryDate,
            orderedDate: date.toISOString(),
            attempts: (request.attempts || 0) + 1,
            lastAttemptDate: date.toISOString(),
          });
          const found = from ? `Found on ${from.name}.` : undefined;
          events.push(
            createAcquisitionEvent(
              'acquisition_success',
              request,
              deliveryDate,
              [found, rolled].filter(Boolean).join(' '),
            ),
          );
        } else if (
          !options.planetAffectsParts ||
          (turn === searchers.length - 1 &&
            places
              .slice(index + 1)
              .every((other) => impossible(modifiersAt(other, request))))
        ) {
          // Nobody else will try it today.
          fail(request, rolled);
        }
      }
    });
  });
  for (const request of Array.from(open.values()))
    if (tried.has(request.id)) fail(request);

  return { updatedList, events };
}
