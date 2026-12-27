import {
  CampaignType,
  CAMPAIGN_TYPE_DISPLAY,
  CAMPAIGN_TYPE_DESCRIPTIONS,
  isCampaignType,
} from '../CampaignType';

describe('CampaignType', () => {
  describe('enum values', () => {
    it('should have all expected types', () => {
      expect(CampaignType.MERCENARY).toBe('mercenary');
      expect(CampaignType.HOUSE_COMMAND).toBe('house_command');
      expect(CampaignType.CLAN).toBe('clan');
      expect(CampaignType.PIRATE).toBe('pirate');
      expect(CampaignType.COMSTAR).toBe('comstar');
    });
  });

  it('should have a display name and a description for every type', () => {
    for (const type of Object.values(CampaignType)) {
      expect(CAMPAIGN_TYPE_DISPLAY[type]).toBeTruthy();
      expect(CAMPAIGN_TYPE_DESCRIPTIONS[type]).toBeTruthy();
    }
  });

  describe('isCampaignType', () => {
    it('should return true for valid campaign types', () => {
      for (const type of Object.values(CampaignType)) {
        expect(isCampaignType(type)).toBe(true);
      }
    });

    it('should return false for invalid strings', () => {
      expect(isCampaignType('invalid')).toBe(false);
      expect(isCampaignType('')).toBe(false);
      expect(isCampaignType('MERCENARY')).toBe(false);
    });

    it('should return false for non-string values', () => {
      expect(isCampaignType(null)).toBe(false);
      expect(isCampaignType(undefined)).toBe(false);
      expect(isCampaignType(42)).toBe(false);
      expect(isCampaignType({})).toBe(false);
    });
  });
});
