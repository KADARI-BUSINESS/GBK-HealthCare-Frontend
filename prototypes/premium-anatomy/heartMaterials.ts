import * as T from 'three';
import type { HeartLook, RenderMode } from './catalog';
import { candidateMaterial } from './tissueMaterials';

const heartTissues = {
  left: { color: 0x8c4541, teaching: 0xb85c60, roughness: .61, specular: .39, grain: .9, scatter: .75, muscle: 1 },
  right: { color: 0x824245, teaching: 0x9e5c77, roughness: .62, specular: .38, grain: .9, scatter: .75, muscle: 1 },
  muscle: { color: 0x8d4844, teaching: 0xaa6861, roughness: .64, specular: .36, grain: .88, scatter: .72, muscle: 1 },
  coronary: { color: 0xa26857, teaching: 0xcf8755, roughness: .57, specular: .40, grain: .42, scatter: .67, muscle: 0 },
  arteries: { color: 0x97604f, teaching: 0xa54853, roughness: .62, specular: .39, grain: .46, scatter: .67, muscle: 0 },
  pulmonary: { color: 0x906260, teaching: 0x7770a4, roughness: .64, specular: .37, grain: .43, scatter: .62, muscle: 0 },
  veins: { color: 0x6f464e, teaching: 0x536e9c, roughness: .64, specular: .37, grain: .36, scatter: .58, muscle: 0 },
  valves: { color: 0xd0ad99, teaching: 0xe0bc83, roughness: .59, specular: .35, grain: .38, scatter: .95, muscle: 0 },
} as const;

const coronaryBranch = /coronary|anterior_descending|posterior_descending|marginal|cardiac_vein|diagonal_branch|interventricular_branch/;

export function heartTissue(name: string): keyof typeof heartTissues {
  const id = name.toLowerCase();
  if (/valve/.test(id)) return 'valves';
  if (/vein|vena|sinus/.test(id)) return 'veins';
  if (coronaryBranch.test(id)) return 'coronary';
  if (/pulmonary_(?:artery|trunk)/.test(id)) return 'pulmonary';
  if (/artery|aort|trunk/.test(id)) return 'arteries';
  if (/(?:left.*(?:ventricle|atrium))/.test(id)) return 'left';
  if (/(?:right.*(?:ventricle|atrium))/.test(id)) return 'right';
  return 'muscle';
}

export function createCoronaryTint(meshes: readonly T.Mesh[], bounds: T.Box3) {
  const size = 64;
  const field = new Uint8Array(size ** 3);
  const origin = bounds.min.clone().addScalar(-.04);
  const span = bounds.max.clone().addScalar(.04).sub(origin);
  const radius = .017;
  const point = new T.Vector3(), uv = new T.Vector3();
  const steps = new T.Vector3().set(radius, radius, radius).divide(span).multiplyScalar(size).ceil();
  for (const mesh of meshes) {
    if (!coronaryBranch.test(mesh.name.toLowerCase())) continue;
    const positions = mesh.geometry.getAttribute('position');
    const step = Math.max(1, Math.floor(positions.count / 1800));
    for (let vertex = 0; vertex < positions.count; vertex += step) {
      point.fromBufferAttribute(positions, vertex).applyMatrix4(mesh.matrixWorld);
      uv.copy(point).sub(origin).divide(span).multiplyScalar(size).subScalar(.5);
      for (let z = Math.max(0, Math.floor(uv.z - steps.z)); z <= Math.min(size - 1, Math.ceil(uv.z + steps.z)); z++) {
        for (let y = Math.max(0, Math.floor(uv.y - steps.y)); y <= Math.min(size - 1, Math.ceil(uv.y + steps.y)); y++) {
          for (let x = Math.max(0, Math.floor(uv.x - steps.x)); x <= Math.min(size - 1, Math.ceil(uv.x + steps.x)); x++) {
            const distance = Math.hypot((x - uv.x) * span.x, (y - uv.y) * span.y, (z - uv.z) * span.z) / size;
            if (distance >= radius) continue;
            const index = x + size * (y + size * z);
            field[index] = Math.max(field[index], Math.round(255 * Math.pow(1 - distance / radius, .8)));
          }
        }
      }
    }
  }
  const texture = new T.Data3DTexture(field, size, size, size);
  texture.format = T.RedFormat;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return { texture, origin, span };
}

type CoronaryTint = ReturnType<typeof createCoronaryTint>;

export function heartMaterial(
  sourceName: string, look: HeartLook, mode: RenderMode, volume: T.Data3DTexture | null, tint: CoronaryTint | null,
) {
  if (look === 'phase3') return candidateMaterial('heart', sourceName, 'Phase 3', volume, mode);
  const tissue = heartTissues[heartTissue(sourceName)];
  const color = look === 'educational' ? tissue.teaching : tissue.color;
  if (mode === 'performance') return new T.MeshLambertMaterial({ color, side: T.DoubleSide });

  const material = new T.MeshPhysicalMaterial({
    color, side: T.DoubleSide, metalness: 0,
    roughness: look === 'educational' ? .68 : tissue.roughness,
    specularIntensity: look === 'educational' ? .29 : tissue.specular,
    clearcoat: look === 'realistic' ? .13 : 0,
    clearcoatRoughness: .57,
  });
  if (look === 'educational' || !volume || !tint) return material;
  material.customProgramCacheKey = () => 'gbk-heart-surface-v4';
  material.onBeforeCompile = shader => {
    shader.uniforms.heartNoise = { value: volume };
    shader.uniforms.coronaryTint = { value: tint.texture };
    shader.uniforms.tintOrigin = { value: tint.origin };
    shader.uniforms.tintSpan = { value: tint.span };
    shader.uniforms.tissue = { value: new T.Vector3(tissue.grain, tissue.scatter, tissue.muscle) };
    shader.uniforms.tanTissue = { value: new T.Color(0xb88970) };
    shader.uniforms.deepTissue = { value: new T.Color(0x72302f) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 heartPosition;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nheartPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 heartPosition;
        uniform highp sampler3D heartNoise;
        uniform highp sampler3D coronaryTint;
        uniform vec3 tintOrigin, tintSpan, tissue, tanTissue, deepTissue;
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 p = heartPosition * vec3(1.0, .67, 1.0);
        float marbling = texture(heartNoise, p * 1.29 + .18).r;
        float grain = texture(heartNoise, p * vec3(7.5, 2.9, 7.5) + .43).r;
        float fib = dot(p, vec3(89., 38., 61.)) + 4.3 * marbling + 1.8 * grain;
        float fiber = sin(fib) * (1.0 - smoothstep(.35, 2.3, fwidth(fib)));
        float tissueMottle = tissue.x * (marbling - .5);
        diffuseColor.rgb *= 1.0 + .49 * tissueMottle + .20 * tissue.x * (grain - .5)
          + .040 * tissue.z * fiber;
        diffuseColor.rgb = mix(diffuseColor.rgb, deepTissue, .26 * tissue.z * smoothstep(.5, .86, marbling));
        float adjacent = texture(coronaryTint, (heartPosition - tintOrigin) / tintSpan).r;
        float fatTint = tissue.z * smoothstep(.10, .72, adjacent) * (.24 + .21 * grain);
        diffuseColor.rgb = mix(diffuseColor.rgb, tanTissue, fatTint);
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + .18 * (grain - .5) + .08 * fatTint, .51, .86);
      `)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float height = tissue.x * .0021 * grain + tissue.z * .00030 * fiber;
        vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
        vec3 rx = cross(dy, normal), ry = cross(normal, dx);
        float det = dot(dx, rx);
        normal = normalize(max(abs(det), 1e-8) * normal - sign(det) * (dFdx(height) * rx + dFdy(height) * ry));
      `)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        float warmEdge = pow(1.0 - facing, 2.5) * tissue.y;
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(.19, .061, .038) * warmEdge;
      `);
  };
  return material;
}
