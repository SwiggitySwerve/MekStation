/**
 * Which stored ammunition can load a bin when the campaign's
 * `compatibleAmmunition` option is on (MekHQ USE_AMMO_BY_TYPE). Stores hold
 * rounds under `ammo-<location>-<index>-<ammo id>`; one round is one MekHQ shot.
 * The kind of an ammunition is read from its id. An id this does not read is
 * shared only with bins of the same id.
 */
import { BIN_PART, partIdFor } from './partIdentity';

interface IAmmoKind {
  readonly family: string;
  /** Which missiles an MML loads. */
  readonly side?: 'lrm' | 'srm';
  readonly rack: number;
  readonly munition: string;
}

const MUNITION =
  /-(?:clan-)?(artemis-capable|artemis-v-capable|narc-capable|fragmentation|inferno|swarm|tandem-charge|thunder)$|-(er|he|iiw|imp)$/;

/** Ids by MegaMek ammunition type. The number is the rack size. */
const FAMILIES: readonly (readonly [RegExp, string])[] = [
  [/^(lrm|srm)-(\d+)$/, ''],
  [/^(mrm)-(\d+)$/, ''],
  [/^(streak-(?:lrm|srm))-(\d+)$/, ''],
  [/^((?:lr|sr)torpedo)-(\d+)$/, ''],
  [/^(extended-lrm)-(\d+)$/, ''],
  [/^(?:is)?(enhancedlrm)(\d+)$/, ''],
  [/^((?:lrm|srm))-(\d+)-primitive$/, '-primitive'],
  [/^(i?atm)-(\d+)$/, ''],
];

/** Machine gun ammunition by weight of gun: MG rack 2, light 1, heavy 3. */
const MACHINE_GUNS: readonly (readonly [RegExp, string, number])[] = [
  [/^(?:mg-full|machine-gun-ammo-half|mg(?:-ammo-half)?)$/, 'mg', 2],
  [/^light-(?:machine-gun-ammo-(?:full|half)|mg)$/, 'mg-light', 1],
  [/^heavy-(?:machine-gun-ammo-(?:full|half)|mg)$/, 'mg-heavy', 3],
  [/^nail-rivet-(?:full|half)$/, 'nail-rivet', 1],
];

/** The kind of one ammunition id, if its name says it. */
function ammoKind(ammoId: string): IAmmoKind | undefined {
  // Some saved names repeat the ammunition, and catalog entries end `-registry`.
  let name = ammoId.replace(/^(.+)-\1$/, '$1').replace(/-registry$/, '');
  let munition = 'standard';
  const marked = MUNITION.exec(name);
  if (marked) {
    munition = marked[1] ?? marked[2] ?? munition;
    name = name.slice(0, marked.index);
  }
  name = name
    .replace(/^(?:is-|clan-)?(?:ammo-)?/, '')
    .replace(/(?:-ammo)?$/, '');
  for (const [pattern, family, rack] of MACHINE_GUNS)
    if (pattern.test(name)) return { family, rack, munition };
  const mml = /^mml-(\d+)-(lrm|srm)$/.exec(name);
  if (mml)
    return {
      family: 'mml',
      side: mml[2] as 'lrm' | 'srm',
      rack: Number(mml[1]),
      munition,
    };
  for (const [pattern, suffix] of FAMILIES) {
    const found = pattern.exec(name);
    if (found)
      return {
        family: `${found[1]}${suffix}`,
        rack: Number(found[2]),
        munition,
      };
  }
  return undefined;
}

/**
 * MegaMek `AmmoType.isCompatibleWith` (AmmoType.java:2128-2166): same type and
 * munition at any rack size; MML with its LRM or SRM; ATM with iATM. As there,
 * two MML ammunitions match whichever missiles they hold.
 */
function compatible(a: IAmmoKind, b: IAmmoKind): boolean {
  if (a.munition !== b.munition) return false;
  const [one, other] = [a.family, b.family];
  if (one === other) return true;
  if (one === 'mml') return a.side === other;
  if (other === 'mml') return b.side === one;
  return `${one} ${other}` === 'atm iatm' || `${one} ${other}` === 'iatm atm';
}

/** The ammunition a stored or needed part is for, if it is a bin's rounds. */
const ammoOf = (partId: string): string | undefined => {
  const bin = BIN_PART.exec(partId)?.[1];
  return bin === undefined ? undefined : partIdFor(bin);
};

/**
 * Takes rounds that can stand in for `partId` out of `counts` and returns how
 * many of `quantity` are still short. The same ammunition held for other bins
 * goes first, then compatible ammunition converted by rack size and rounded
 * down (ForceQuartermaster.java:309-343, 451-471). Only the source rounds the
 * conversion uses are taken; rounds converted past the need go back under
 * `partId` (java:338-341). With `otherKinds` false only the same ammunition is
 * taken, so nothing is converted.
 */
export function takeCompatibleAmmo(
  counts: Map<string, number>,
  partId: string,
  quantity: number,
  otherKinds = true,
): number {
  const wanted = ammoOf(partId);
  if (wanted === undefined || quantity <= 0) return quantity;
  const kind = ammoKind(wanted);
  let short = quantity;

  // Lots of one ammunition and rack size convert together.
  const sameRack: string[] = [];
  const otherRacks = new Map<number, string[]>();
  for (const id of Array.from(counts.keys())) {
    const held = id === partId ? undefined : ammoOf(id);
    if (held === undefined) continue;
    const from = ammoKind(held);
    if (held === wanted) sameRack.push(id);
    else if (otherKinds && kind && from && compatible(from, kind)) {
      if (from.rack === kind.rack) sameRack.push(id);
      else
        otherRacks.set(from.rack, [...(otherRacks.get(from.rack) ?? []), id]);
    }
  }
  const take = (ids: readonly string[], rounds: number): void => {
    let left = rounds;
    for (const id of ids) {
      const taken = Math.max(0, Math.min(left, counts.get(id) ?? 0));
      counts.set(id, (counts.get(id) ?? 0) - taken);
      left -= taken;
    }
  };
  const held = (ids: readonly string[]): number =>
    ids.reduce((sum, id) => sum + Math.max(0, counts.get(id) ?? 0), 0);

  const direct = Math.min(short, held(sameRack));
  take(sameRack, direct);
  short -= direct;

  for (const [rack, ids] of Array.from(otherRacks)) {
    if (short <= 0 || !kind) break;
    const enough = Math.ceil((short * kind.rack) / rack);
    const got = Math.floor((Math.min(held(ids), enough) * rack) / kind.rack);
    if (got <= 0) continue;
    take(ids, Math.ceil((got * kind.rack) / rack));
    if (got > short)
      counts.set(partId, (counts.get(partId) ?? 0) + got - short);
    short = Math.max(0, short - got);
  }
  return short;
}
