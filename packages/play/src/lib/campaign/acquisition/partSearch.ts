/**
 * One day's search for the ordered parts that are due. MekHQ e7adc2c6f
 * Campaign.java:2151-2330 (goShoppingStandard, goShoppingByPlanet) and
 * 4840-4920 (checkAcquisition). Each part of an order has its own roll, and on
 * planets a roll to find a seller comes first (Campaign.java:2275-2320). An
 * order of an older save keeps one roll for the whole of it.
 */
import type {
  IAcquisitionRequest,
  IAcquisitionResult,
  IShoppingList,
} from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { isSuit, isSuitArmor } from '@/lib/unit-cost/smallUnitParts';
import { getAmmunitionEntry } from '@/utils/construction/equipmentBV/resolution';

import type { ISupplyPlanet } from './supplyPlanets';

import { addCampaignDays } from '../campaignCalendar';
import { type IDayEvent } from '../dayPipeline';
import { ammoIdOf, partIdFor } from '../partIdentity';
import { displayPartNames } from '../repair/partDisplayName';
import { supplyKindOf } from '../repair/supplyPrice';
import {
  performAcquisitionRoll,
  type IAcquisitionModifier,
  type RandomFn,
} from './acquisitionRoll';
import { deliveryDateFrom, rollTransitUnits } from './deliveryTime';
import { noSearcherAdvice, partSearchers } from './partSearchers';
import { IMPOSSIBLE } from './planetaryModifiers';
import { searchModifiers, searchPlaces } from './searchPlaces';
import {
  batchId,
  findRequest,
  takeFromRequest,
  updateRequest,
} from './shoppingList';

/** Points of standard armor in a ton, as `SUPPLY_RATES.armor` prices them. */
const ARMOR_POINTS_PER_TON = 16;

/**
 * How many of an order's units one roll gets. A part or a suit is one. Armor
 * and ammunition go by the ton, as MekHQ buys them. Anything else counted in
 * points or heads (structure, troopers, suit armor, rounds of no catalog
 * ammunition) takes one roll for all of it.
 */
function unitsPerRoll({ partId, quantity }: IAcquisitionRequest): number {
  const id = partIdFor(partId);
  const kind = supplyKindOf(id);
  if (kind === 'component' || isSuit(id)) return 1;
  if (kind === 'armor' && !isSuitArmor(id)) return ARMOR_POINTS_PER_TON;
  const ammo = kind === 'ammo' ? ammoIdOf(id) : undefined;
  return (ammo && getAmmunitionEntry(ammo)?.shotsPerTon) || quantity;
}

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
    acquisition_success: `Acquisition successful: ${what}${deliveryDate ? `, arrives ${deliveryDate.slice(0, 10)}` : ''}`,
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
 *
 * A search is spent on each roll for units (`unitsPerRoll`), not on finding a
 * seller. Units found together share one delivery time. `diceFor` gives the stream of an
 * order that is rolled unit by unit; `random` serves the orders of older saves.
 */
export function searchForParts(
  campaign: ICampaign,
  list: IShoppingList,
  due: readonly IAcquisitionRequest[],
  date: Date,
  random: RandomFn,
  roster: readonly ICampaignRosterEntry[],
  diceFor: (requestId: string) => RandomFn,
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
  const streams = new Map<string, RandomFn>();
  const diceOf = ({ id, rollPerItem }: IAcquisitionRequest): RandomFn => {
    if (!rollPerItem) return random;
    const stream = streams.get(id) ?? diceFor(id);
    streams.set(id, stream);
    return stream;
  };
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
        const dice = diceOf(request);
        const roll = () =>
          performAcquisitionRoll(
            request.id,
            request.availability,
            request.isConsumable,
            modifiers,
            dice,
            person?.target,
          );
        const nowhereLater = () =>
          places
            .slice(index + 1)
            .every((other) => impossible(modifiersAt(other, request)));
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
        tried.add(request.id);
        const report = (result: IAcquisitionResult) => {
          if (place && options.reportEveryPlanetSearched)
            events.push(
              createAcquisitionEvent(
                'acquisition_search',
                request,
                undefined,
                `${place.name}: ${person?.name ?? 'The roll'} rolled ${result.roll}, needed ${result.targetNumber}.`,
              ),
            );
        };
        const rolled = (...results: readonly IAcquisitionResult[]) =>
          person
            ? `${person.name} rolled ${results.map((one) => one.roll).join(', ')}, needed ${results[0]?.targetNumber}.`
            : undefined;

        const bought: IAcquisitionResult[] = [];
        let missed: IAcquisitionResult | undefined;
        let found = 0;
        const buy = (): IAcquisitionResult => {
          left -= 1;
          const result = roll();
          if (result.success) bought.push(result);
          else missed = result;
          return result;
        };
        if (!request.rollPerItem) {
          const result = buy();
          report(result);
          if (result.success) found = request.quantity;
        } else {
          const seller = options.planetAffectsParts ? roll() : undefined;
          if (seller) report(seller);
          if (seller && !seller.success) missed = seller;
          else
            while (left > 0 && found < request.quantity && buy().success)
              found = Math.min(request.quantity, found + unitsPerRoll(request));
        }

        let rest: IAcquisitionRequest | undefined = request;
        if (found > 0) {
          const from = byDistance(place);
          const deliveryDate = (
            from
              ? addCampaignDays(date, from.deliveryDays(dice))
              : deliveryDateFrom(
                  date,
                  rollTransitUnits(request.availability, dice),
                  options.acquisitionTransitUnit,
                )
          ).toISOString();
          updatedList = takeFromRequest(
            updatedList,
            request,
            found,
            batchId(request.id, date, turn, index),
            {
              status: 'in_transit',
              deliveryDate,
              orderedDate: date.toISOString(),
              attempts: (request.attempts || 0) + 1,
              lastAttemptDate: date.toISOString(),
            },
          );
          rest =
            found < request.quantity
              ? findRequest(updatedList, request.id)
              : undefined;
          if (rest) open.set(request.id, rest);
          else open.delete(request.id);
          const where = from ? `Found on ${from.name}.` : undefined;
          events.push(
            createAcquisitionEvent(
              'acquisition_success',
              { ...request, quantity: found },
              deliveryDate,
              [where, rolled(...bought)].filter(Boolean).join(' '),
            ),
          );
        }
        if (
          rest &&
          missed &&
          (!options.planetAffectsParts ||
            (turn === searchers.length - 1 && nowhereLater()))
        ) {
          // Nobody else will try it today.
          fail(rest, rolled(missed));
        } else if (rest && !missed && !options.planetAffectsParts) {
          // Only the searches ran out, so it starts no wait
          // (Campaign.java:2167-2178).
          tried.delete(request.id);
        }
      }
    });
  });
  for (const request of Array.from(open.values()))
    if (tried.has(request.id)) fail(request);

  return { updatedList, events };
}
