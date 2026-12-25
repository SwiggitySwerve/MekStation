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

    // The roll is not floored, so weights that total less than 1 still work.
    // Whole-number weights pick the same entry either way.
    let roll = Math.max(
      0,
      random() * total + Math.floor(total * rollMod + 0.5),
    );

    for (const { weight, value } of this.entries) {
      if (roll < weight) {
        return value;
      }
      roll -= weight;
    }

    // A modifier that pushes the roll past the end picks the last entry.
    return (
      this.entries.filter(({ weight }) => weight > 0).at(-1)?.value ?? null
    );
  }
}
