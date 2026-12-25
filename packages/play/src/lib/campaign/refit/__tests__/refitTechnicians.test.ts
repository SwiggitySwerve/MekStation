/** Which technician works on which refit. */
import type { IRefitOrder } from '@/types/campaign/Refit';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { makeRosterPilot } from '../../processors/__tests__/campaignDays.test-helpers';
import { freeRefitTechnician, refitTechnicians } from '../refitTechnicians';

const tech = (
  id: string,
  experienceLevel: MarketExperienceLevel,
  status = CampaignPilotStatus.Active,
) =>
  makeRosterPilot(id, {
    primaryRole: CampaignPersonnelRole.MEK_TECH,
    experienceLevel,
    status,
  });
const elite = tech('elite', MarketExperienceLevel.ELITE);
const regular = tech('regular', MarketExperienceLevel.REGULAR);
const green = tech('green', MarketExperienceLevel.GREEN);
const away = tech(
  'elite',
  MarketExperienceLevel.ELITE,
  CampaignPilotStatus.Wounded,
);
const pilot = makeRosterPilot('pilot');

const order = (
  id: string,
  technicianId?: string | null,
  status: IRefitOrder['status'] = 'in-progress',
) =>
  ({
    id,
    status,
    ...(technicianId !== undefined && { technicianId }),
  }) as IRefitOrder;
const who = (...args: Parameters<typeof refitTechnicians>) =>
  Object.fromEntries(
    Array.from(refitTechnicians(...args), ([id, entry]) => [id, entry.pilotId]),
  );

it('gives a new refit the best technician who has none yet', () => {
  const roster = [pilot, green, elite, regular];
  const free = (...orders: IRefitOrder[]) =>
    freeRefitTechnician(orders, roster)?.pilotId;
  expect(free()).toBe('elite');
  expect(free(order('a', 'elite'))).toBe('regular');
  expect(free(order('a', 'elite', 'completed'))).toBe('elite');
  expect(free(order('a', 'elite', 'cancelled'))).toBe('elite');
  expect(
    free(order('a', 'elite'), order('b', 'regular'), order('c', 'green')),
  ).toBeUndefined();
});

it('keeps each refit with its own technician, whoever is better', () => {
  expect(
    who([order('a', 'green'), order('b', 'regular')], [elite, regular, green]),
  ).toEqual({ a: 'green', b: 'regular' });
});

it('replaces one who left duty by the best one free, until they are back', () => {
  const orders = [order('a', 'elite'), order('b', 'regular')];
  expect(who(orders, [away, regular, green])).toEqual({
    a: 'green',
    b: 'regular',
  });
  expect(who(orders, [away, regular])).toEqual({ b: 'regular' });
  expect(who(orders, [elite, regular, green])).toEqual({
    a: 'elite',
    b: 'regular',
  });
});

it('gives a refit without a technician the next one who is free', () => {
  const orders = [order('a', 'elite'), order('b', null), order('c', null)];
  expect(who(orders, [elite])).toEqual({ a: 'elite' });
  expect(who(orders, [elite, green])).toEqual({ a: 'elite', b: 'green' });
});

it('finishes an older order with the best on duty, and keeps nobody for it', () => {
  const orders = [order('old'), order('new', 'elite')];
  expect(who(orders, [elite, green])).toEqual({ old: 'elite', new: 'elite' });
  expect(freeRefitTechnician([order('old')], [elite, green])).toBe(elite);
});
