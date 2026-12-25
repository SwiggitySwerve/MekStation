import { hasActiveDNI } from '@/lib/spa/neuralInterface';
import { CockpitType } from '@/types/construction/CockpitType';
import { hasSPA } from '@/utils/gameplay/spaModifiers';

/** Every sensor slot a torso-mounted cockpit has: two head, one torso. */
const ALL_SENSOR_HITS = 3;
const HEAD_SENSOR_HITS = 2;

interface ICockpitPilotingInput {
  /** Recorded only for the cockpits that change a piloting roll. */
  readonly cockpitType?: string;
  /** Destroyed sensor slots in the whole unit. */
  readonly sensorHits: number;
  /** Destroyed sensor slots in the head. */
  readonly headSensorHits?: number;
  readonly pilotAbilities: readonly string[];
  readonly neuralInterfaceMode?: string | null;
  readonly hasDNICockpitMod?: boolean;
  readonly isTripodMek?: boolean;
  /** What the pilot's seat of a crew adds (`pilotSeatModifier`). */
  readonly pilotSeatModifier?: number;
}

/**
 * What the cockpit adds to every piloting roll. MegaMek 48fcb2f64
 * `Mek.addEntityBonuses` (Mek.java:4166-4188): +1 for a small cockpit, which
 * Small Pilot or an active buffered VDNI cancels; +1 for a torso-mounted one,
 * which nothing cancels, and +4 more once its head sensors, or all three of
 * its sensors, are gone. A crew of several counts its pilot's seat instead; a tripod
 * recorded without its crew has its dedicated pilot (TripodMek.java:274-281).
 */
export function cockpitPilotingModifiers(
  input: ICockpitPilotingInput,
): readonly { readonly name: string; readonly value: number }[] {
  if (input.pilotSeatModifier)
    return [
      input.pilotSeatModifier < 0
        ? { name: 'Dedicated pilot', value: input.pilotSeatModifier }
        : { name: 'Pilot out', value: input.pilotSeatModifier },
    ];
  if (input.isTripodMek) return [{ name: 'Dedicated pilot', value: -1 }];
  switch (input.cockpitType) {
    case CockpitType.SMALL:
    case CockpitType.SMALL_COMMAND_CONSOLE:
      return cancelsSmallCockpit(input)
        ? []
        : [{ name: 'Small cockpit', value: 1 }];
    case CockpitType.TORSO_MOUNTED: {
      const blind =
        input.sensorHits >= ALL_SENSOR_HITS ||
        (input.headSensorHits ?? 0) >= HEAD_SENSOR_HITS;
      return [
        { name: 'Torso-mounted cockpit', value: 1 },
        ...(blind ? [{ name: 'Cockpit sensors destroyed', value: 4 }] : []),
      ];
    }
    default:
      return [];
  }
}

function cancelsSmallCockpit(input: ICockpitPilotingInput): boolean {
  const { pilotAbilities } = input;
  return (
    hasSPA(pilotAbilities, 'small_pilot') ||
    (hasSPA(pilotAbilities, 'bvdni') &&
      hasActiveDNI(pilotAbilities, {
        mode: input.neuralInterfaceMode,
        hasDNICockpitMod: input.hasDNICockpitMod,
      }))
  );
}
