import { anatomyCatalog } from '../../src/components/anatomy/anatomyCatalog';

export const organs = ['heart', 'brain', 'lungs', 'knee'] as const;
export type Organ = typeof organs[number];
export const versions = ['Existing', 'Phase 1', 'Phase 2', 'Phase 3', 'Phase 4'] as const;
export type Version = typeof versions[number];
export type RenderMode = 'quality' | 'performance';
export const heartLooks = ['realistic', 'educational', 'phase3'] as const;
export type HeartLook = typeof heartLooks[number];
export type HeartView = 'front' | 'side' | 'rear';

const modelFiles = import.meta.glob<string>('./models/*.glb', {
  eager: true, query: '?url', import: 'default',
});
const assets = {
  heart: ['VH_M_Heart', 'VH_M_Blood_Vasculature_Heart'],
  brain: ['Allen_M_Brain'],
  lungs: ['VH_M_Lung'],
  knee: ['VH_M_Knee_R', 'VH_M_Ligaments_Knee_R'],
};
export const directions: Record<Organ, [number, number, number]> = {
  heart: [0.19, 0.10, 1], brain: [1, 0.32, 0.7], lungs: [0.16, 0.05, 1], knee: [0.7, 0.18, 1],
};

export function modelUrls(organ: Organ, version: Version) {
  return version === 'Existing'
    ? [anatomyCatalog[organ].model]
    : assets[organ].map(name => modelFiles[`./models/${name}.glb`]);
}

export function structureName(source: string) {
  const normalized = source.replace(/^(?:VH_M_|Allen_)/i, '');
  const side = /_([LR])(?:_[a-z])?$/.exec(normalized)?.[1];
  const clean = normalized.replace(/_([LR])(?=_|$)/g, '').replace(/[_-]+/g, ' ');
  if (/^FMA\d+$/i.test(clean)) return `Atlas structure ${clean.toUpperCase()}`;
  const label = `${side && !/\b(left|right)\b/i.test(clean) ? (side === 'L' ? 'Left ' : 'Right ') : ''}${clean}`;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

