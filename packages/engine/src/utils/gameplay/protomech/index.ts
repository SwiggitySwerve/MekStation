/**
 * ProtoMech Combat — barrel export
 *
 * Weapon-hit damage has one owner: `../gameSessionProtoMechAttackResolution.ts`
 * resolves a hit with the rules in `hitLocation`, `damage` and
 * `criticalHits`; callers gate it with `isSupportedProtoMechDamageState`
 * (`structure`).
 */

export * from './state';
export * from './events';
export * from './hitLocation';
export * from './damage';
export * from './criticalHits';
export * from './structure';
export * from './physicalAttacks';
export * from './glider';
export * from './pointFire';
export * from './heat';
export * from './aiBehavior';
