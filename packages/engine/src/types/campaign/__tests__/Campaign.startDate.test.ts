/** The date a new campaign begins on: the player's choice, else 1 January 3025. */
import { createCampaign } from '../Campaign';
import { campaignStartProblem, COMMON_CAMPAIGN_STARTS } from '../campaignStart';
import { CampaignType } from '../CampaignType';

const MERCENARY = CampaignType.MERCENARY;

it('is 1 January 3025, or the date asked for', () => {
  const usual = createCampaign('Usual', 'mercenary');
  expect(usual.currentDate).toEqual(new Date('3025-01-01T00:00:00Z'));
  expect(usual.campaignStartDate).toEqual(usual.currentDate);

  const date = new Date('3050-03-07T00:00:00Z');
  const chosen = createCampaign('Later', 'mercenary', {}, MERCENARY, date);
  expect(chosen.currentDate).toEqual(date);
  expect(chosen.campaignStartDate).toEqual(date);
});

it.each([
  ['2755-01-01', MERCENARY],
  ['3152-12-31', MERCENARY],
  ['2807-01-01', CampaignType.CLAN],
  ['2784-01-01', CampaignType.COMSTAR],
])('can be %s for a %s campaign', (date, type) => {
  expect(campaignStartProblem(date, type)).toBeNull();
});

it.each([
  ['', MERCENARY, 'Choose a start date.'],
  ['3025-02-30', MERCENARY, 'Choose a start date.'],
  ['2754-12-31', MERCENARY, /from 2755 to 3152/],
  ['3153-01-01', MERCENARY, /from 2755 to 3152/],
  ['2806-12-31', CampaignType.CLAN, /Clans .* 2807/],
  ['2783-12-31', CampaignType.COMSTAR, /ComStar .* 2784/],
  ['3082-01-01', CampaignType.COMSTAR, /ComStar .* 3081/],
])('cannot be "%s" for a %s campaign', (date, type, reason) => {
  expect(campaignStartProblem(date, type)).toMatch(reason);
});

it('offers common years by the name of their era', () => {
  expect(COMMON_CAMPAIGN_STARTS).toContainEqual({
    date: '3050-01-01',
    label: '3050 Clan Invasion',
  });
  for (const { date } of COMMON_CAMPAIGN_STARTS)
    expect(campaignStartProblem(date, MERCENARY)).toBeNull();
});
