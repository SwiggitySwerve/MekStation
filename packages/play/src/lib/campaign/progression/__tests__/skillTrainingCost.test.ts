import { skillTrainingPrice, skillTrainingRefusal } from '../skillTrainingCost';

const ON = { trainingCostsMoney: true, trainingCostMultiplier: 1 };

describe('skillTrainingPrice', () => {
  it('charges nothing while off or absent', () => {
    expect(skillTrainingPrice('gunnery', 4, {})).toBe(0);
    expect(
      skillTrainingPrice('gunnery', 4, { ...ON, trainingCostsMoney: false }),
    ).toBe(0);
  });

  it('charges a step that reaches Regular or better', () => {
    // Gunnery 6 to 5 stays Green; 5 to 4 is Regular; 4 to 3 is Veteran.
    expect(skillTrainingPrice('gunnery', 6, ON)).toBe(0);
    expect(skillTrainingPrice('gunnery', 5, ON)).toBe(1_000_000);
    expect(skillTrainingPrice('gunnery', 4, ON)).toBe(2_000_000);
    expect(skillTrainingPrice('gunnery', 3, ON)).toBe(7_000_000);
    // Piloting is Regular at 5.
    expect(skillTrainingPrice('piloting', 6, ON)).toBe(1_000_000);
    expect(
      skillTrainingPrice('piloting', 5, {
        ...ON,
        trainingCostMultiplier: 0.5,
      }),
    ).toBe(1_000_000);
  });

  it('charges nothing for a step within one level', () => {
    // Gunnery 1 and 0 are both Heroic.
    expect(skillTrainingPrice('gunnery', 1, ON)).toBe(0);
  });

  it('refuses in words when the campaign is short', () => {
    expect(skillTrainingRefusal(1_000_000, 999_999)).toMatch(
      /^Training costs .*1,000,000.* and the campaign has /,
    );
    expect(skillTrainingRefusal(1_000_000, 1_000_000)).toBeUndefined();
    expect(skillTrainingRefusal(0, -5)).toBeUndefined();
  });
});
