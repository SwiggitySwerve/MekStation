/**
 * Weighted random selection table adapted from MekHQ
 * @see E:\Projects\mekhq\MekHQ\src\mekhq\campaign\againstTheBot\WeightedTable.java
 */
export class WeightedTable<T> {
  private readonly entries: { weight: number; value: T }[] = [];

  add(weight: number, value: T): void {
    this.entries.push({ weight, value });
  }

  select(random: () => number, rollMod: number = 0): T | null {
    const total = this.entries.reduce((sum, entry) => sum + entry.weight, 0);

    if (total <= 0) {
      return null;
    }

    const rawRoll = Math.floor(random() * total);
    const modifiedRoll = Math.min(
      rawRoll + Math.floor(total * rollMod + 0.5),
      total - 1,
    );

    let roll = Math.max(0, modifiedRoll);

    for (const { weight, value } of this.entries) {
      if (roll < weight) {
        return value;
      }
      roll -= weight;
    }

    return null;
  }
}
