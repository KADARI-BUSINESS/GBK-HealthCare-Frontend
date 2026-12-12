import { Data3DTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshLambertMaterial, MeshPhysicalMaterial, MeshStandardMaterial, RedFormat, RepeatWrapping, Vector3 } from 'three';
import type { Organ, RenderMode, Version } from './catalog';

type Surface = { color: number; roughness: number; specular: number; relief: number; variation: number; stretch: number };
const surfaces = {
  myocardium: { color: 0x8e3e48, roughness: .65, specular: .29, relief: .078, variation: .23, stretch: 2.3 },
  artery: { color: 0xae655d, roughness: .59, specular: .35, relief: .055, variation: .16, stretch: 1.7 },
  vein: { color: 0x73576c, roughness: .64, specular: .31, relief: .046, variation: .17, stretch: 1.7 },
  valve: { color: 0xd4ac98, roughness: .55, specular: .34, relief: .04, variation: .16, stretch: 2 },
  cortex: { color: 0xba8c83, roughness: .66, specular: .29, relief: .052, variation: .13, stretch: 1.15 },
  cerebellum: { color: 0xa97772, roughness: .67, specular: .29, relief: .057, variation: .16, stretch: 1.25 },
  lung: { color: 0xb97f86, roughness: .71, specular: .28, relief: .075, variation: .24, stretch: 1 },
  airway: { color: 0xc6a695, roughness: .64, specular: .32, relief: .051, variation: .14, stretch: 1.4 },
  bone: { color: 0xcbb69b, roughness: .78, specular: .23, relief: .075, variation: .2, stretch: 1.6 },
  cartilage: { color: 0xc0b7a9, roughness: .56, specular: .35, relief: .042, variation: .14, stretch: 1.25 },
  ligament: { color: 0xcbb898, roughness: .7, specular: .27, relief: .075, variation: .2, stretch: 3.5 },
} satisfies Record<string, Surface>;

const revisedHeart = {
  myocardium: { color: 0x8b474d, roughness: .71, specular: .23, relief: .065, variation: .26, stretch: 2.8 },
  artery: { color: 0x9c5d54, roughness: .65, specular: .29, relief: .044, variation: .13, stretch: 1.8 },
  vein: { color: 0x755761, roughness: .69, specular: .27, relief: .038, variation: .14, stretch: 1.8 },
  valve: { color: 0xc8ab91, roughness: .62, specular: .29, relief: .038, variation: .17, stretch: 2.1 },
} satisfies Record<string, Surface>;

function surfaceFor(organ: Organ, name: string, refined = false) {
  if (organ === 'heart') {
    const heart = refined ? revisedHeart : surfaces;
    if (/valve/.test(name)) return heart.valve;
    if (/vein|vena|sinus/.test(name) || refined && /pulmonary_(?:artery|trunk)/.test(name)) return heart.vein;
    if (/artery|aorta|trunk/.test(name)) return heart.artery;
    return heart.myocardium;
  }
  if (organ === 'brain') return /cerebell/.test(name) ? surfaces.cerebellum : surfaces.cortex;
  if (organ === 'lungs') return /trache|bronch|carina|cartilage/.test(name) && !/segment/.test(name) ? surfaces.airway : surfaces.lung;
  if (/ligament/.test(name)) return surfaces.ligament;
  if (/cartilage|meniscus/.test(name)) return surfaces.cartilage;
  return surfaces.bone;
}

function phaseOneColor(organ: Organ, name: string) {
  if (organ === 'heart') return /valve/.test(name) ? 0xe3c5ad : /artery|aorta/.test(name) ? 0xab454d : /vein|vena|sinus/.test(name) ? 0x73608c : 0x9e5159;
  if (organ === 'brain') return /cerebell/.test(name) ? 0xa46e65 : /stem|pons|medulla/.test(name) ? 0xc78e7d : 0xcba498;
  if (organ === 'lungs') return surfaceFor(organ, name) === surfaces.airway ? 0xd6bdab : 0xb17178;
  return /ligament|meniscus|cartilage/.test(name) ? 0xc2b2a5 : 0xd8c9b1;
}

export function createTissueVolume() {
  const size = 64;
  const cells = 8;
  const values = new Uint8Array(cells ** 3);
  let seed = 0x82677295;
  for (let index = 0; index < values.length; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    values[index] = seed >>> 24;
  }
  const field = new Uint8Array(size ** 3);
  const grid = (x: number, y: number, z: number) => values[(z % cells) * cells * cells + (y % cells) * cells + x % cells];
  const mix = (a: number, b: number, weight: number) => a + (b - a) * weight;
  const smooth = (value: number) => value * value * (3 - 2 * value);
  const slices = Array.from({ length: size }, (_, index) => {
    const position = index * cells / size;
    return { cell: Math.floor(position), weight: smooth(position % 1) };
  });
  let index = 0;
  for (const { cell: z, weight: dz } of slices) {
    for (const { cell: y, weight: dy } of slices) {
      for (const { cell: x, weight: dx } of slices) {
        const low = mix(mix(grid(x, y, z), grid(x + 1, y, z), dx), mix(grid(x, y + 1, z), grid(x + 1, y + 1, z), dx), dy);
        const high = mix(mix(grid(x, y, z + 1), grid(x + 1, y, z + 1), dx), mix(grid(x, y + 1, z + 1), grid(x + 1, y + 1, z + 1), dx), dy);
        field[index++] = Math.round(mix(low, high, dz));
      }
    }
  }
  const texture = new Data3DTexture(field, size, size, size);
  texture.format = RedFormat;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
export function materialKey(organ: Organ, name: string, version: Version) {
  return version === 'Phase 1' ? phaseOneColor(organ, name.toLowerCase()) : surfaceFor(organ, name.toLowerCase(), version === 'Phase 3');
}

export function candidateMaterial(organ: Organ, sourceName: string, version: Version, volume: Data3DTexture | null, mode: RenderMode) {
  const name = sourceName.toLowerCase();
  if (version === 'Phase 1') {
    return new MeshStandardMaterial({ color: phaseOneColor(organ, name), roughness: .65, side: DoubleSide });
  }

  const tissue = surfaceFor(organ, name, version === 'Phase 3');
  if (version === 'Phase 3' && mode === 'performance') {
    return new MeshLambertMaterial({ color: tissue.color, side: DoubleSide });
  }
  const material = new MeshPhysicalMaterial({
    color: tissue.color, metalness: 0, roughness: tissue.roughness,
    specularIntensity: tissue.specular, side: DoubleSide,
  });
  material.customProgramCacheKey = () => 'gbk-illustrative-tissue-pbr-v2';
  material.onBeforeCompile = shader => {
    shader.uniforms.tissueSettings = { value: new Vector3(tissue.variation, tissue.relief, tissue.stretch) };
    shader.uniforms.tissueVolume = { value: volume };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 tissuePosition;')
      .replace('#include <project_vertex>', '#include <project_vertex>\ntissuePosition = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 tissuePosition;\nuniform vec3 tissueSettings;\nuniform highp sampler3D tissueVolume;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 tissueP = tissuePosition * vec3(1.0, 1.0 / tissueSettings.z, 1.0);
        float mottling = texture(tissueVolume, tissueP * .63).r;
        float grain = texture(tissueVolume, tissueP * 2.88 + .27).r;
        float fine = texture(tissueVolume, tissueP * 6.5 + .56).r;
        float fineFade = 1.0 - smoothstep(.24, .75, length(fwidth(tissueP * 52.0)));
        diffuseColor.rgb *= 1.0 + tissueSettings.x * (mottling - .5 + .44 * (grain - .5) + .18 * fineFade * (fine - .5));
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + .16 * (grain - .5), .48, .94);
      `)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float relief = tissueSettings.y * (.68 * grain + .32 * fineFade * fine) / 23.0;
        vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
        vec3 rx = cross(dy, normal), ry = cross(normal, dx);
        float det = dot(dx, rx);
        normal = normalize(max(abs(det), 1e-8) * normal - sign(det) *
          (dFdx(relief) * rx + dFdy(relief) * ry));
      `);
  };
  return material;
}


