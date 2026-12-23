/** MegaMek 48fcb2f64 Mek.java:4166-4188, 4142-4155. */
import { CockpitType } from '@/types/construction/CockpitType';

import { cockpitPilotingModifiers } from '../cockpitModifier';

function total(input: Partial<Parameters<typeof cockpitPilotingModifiers>[0]>) {
  return cockpitPilotingModifiers({
    sensorHits: 0,
    pilotAbilities: [],
    ...input,
  }).reduce((sum, modifier) => sum + modifier.value, 0);
}

it.each([
  ['nothing recorded', {}, 0],
  ['small', { cockpitType: CockpitType.SMALL }, 1],
  ['small command', { cockpitType: CockpitType.SMALL_COMMAND_CONSOLE }, 1],
  [
    'small with an active buffered VDNI',
    {
      cockpitType: CockpitType.SMALL,
      pilotAbilities: ['bvdni'],
      neuralInterfaceMode: 'Pilot Abilities Only',
    },
    0,
  ],
  [
    'small with a buffered VDNI while the game option is off',
    { cockpitType: CockpitType.SMALL, pilotAbilities: ['bvdni'] },
    1,
  ],
  [
    'small with an active prototype DNI',
    {
      cockpitType: CockpitType.SMALL,
      pilotAbilities: ['proto_dni'],
      neuralInterfaceMode: 'Pilot Abilities Only',
    },
    1,
  ],
  [
    'torso with two sensor hits, one in the head',
    {
      cockpitType: CockpitType.TORSO_MOUNTED,
      sensorHits: 2,
      headSensorHits: 1,
    },
    1,
  ],
  [
    'torso with all three sensors gone',
    { cockpitType: CockpitType.TORSO_MOUNTED, sensorHits: 3 },
    5,
  ],
])('%s', (_name, input, expected) => {
  expect(total(input)).toBe(expected);
});
