/**
 * Column checks shared by the schema migrations. They are part of the SQL of
 * migrations that databases have already applied, so what they render is frozen.
 */
export const MAX_SAFE_INTEGER = 9007199254740991;

/** A TEXT column that is not blank. */
export const nonempty = (column: string): string =>
  `length(trim(${column})) > 0`;

export const safeIntegerRange = (column: string, minimum: number): string =>
  `typeof(${column}) = 'integer' AND ${column} BETWEEN ${minimum} AND ${MAX_SAFE_INTEGER}`;
export const safeNonnegative = (column: string): string =>
  safeIntegerRange(column, 0);
export const safePositive = (column: string): string =>
  safeIntegerRange(column, 1);

/** Exactly 64 lowercase hex characters: the journal digest shape. */
export const digest = (column: string): string =>
  `length(${column}) = 64 AND ${column} NOT GLOB '*[^0-9a-f]*'`;

/**
 * Server-minted handles (grant, lease and delivery-epoch ids): 32 lowercase hex
 * characters, random and never derived from what they name, so a caller cannot
 * name one it does not hold.
 */
export const hex32 = (column: string): string =>
  `length(${column}) = 32 AND ${column} NOT GLOB '*[^0-9a-f]*'`;
