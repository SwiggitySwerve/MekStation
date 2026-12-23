import jenner from '../../../../../../../public/data/units/battlemechs/3-succession-wars/standard/Jenner JR7-K (Grace).json';

export const prototypeJenner = {
  ...jenner,
  armor: { ...jenner.armor, type: 'FERRO_FIBROUS_PROTO' },
};
