import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { candidateMaterial, materialKey } from './tissueMaterials';
import { heartMaterial, heartTissue } from './heartMaterials';
import type { createCoronaryTint } from './heartMaterials';
import type { HeartLook, Organ, RenderMode, Version } from './catalog';

type TissueMaterial = ReturnType<typeof candidateMaterial>;
type Materials = { base: TissueMaterial; focus: TissueMaterial; hover: TissueMaterial; faded?: TissueMaterial };
type Bucket = { ids: number[]; materials: Map<HeartLook, Materials>; batch?: T.Mesh };

export function createRenderGroups(
  scene: T.Scene, meshes: T.Mesh[], organ: Organ, version: Version,
  volume: T.Data3DTexture | null, mode: RenderMode, shadows: boolean,
  heartTint: ReturnType<typeof createCoronaryTint> | null,
) {
  const heartReview = organ === 'heart' && version === 'Phase 4';
  const groups = new Map<ReturnType<typeof materialKey> | string, Bucket>();
  const legacyKeys = new Map<ReturnType<typeof materialKey>, number>();
  const batches = new T.Group();
  scene.add(batches);
  function material(name: string, look: HeartLook) {
    return heartReview ? heartMaterial(name, look, mode, volume, heartTint) : candidateMaterial(organ, name, version, volume, mode);
  }
  function materials(bucket: Bucket, look: HeartLook) {
    let palette = bucket.materials.get(look);
    if (!palette) {
      const name = meshes[bucket.ids[0]].name;
      const focus = material(name, look);
      focus.emissive.setHex(0x8e65a1);
      focus.emissiveIntensity = .33;
      const hover = material(name, look);
      hover.emissive.setHex(0x8e65a1);
      hover.emissiveIntensity = .18;
      palette = { base: material(name, look), focus, hover };
      bucket.materials.set(look, palette);
    }
    return palette;
  }
  for (const [id, mesh] of meshes.entries()) {
    const legacy = materialKey(organ, mesh.name, heartReview ? 'Phase 3' : version);
    if (!legacyKeys.has(legacy)) legacyKeys.set(legacy, legacyKeys.size);
    const key = heartReview ? `${heartTissue(mesh.name)}-${legacyKeys.get(legacy)}` : legacy;
    let group = groups.get(key);
    if (!group) {
      group = { ids: [], materials: new Map() };
      groups.set(key, group);
    }
    group.ids.push(id);
    mesh.material = materials(group, 'realistic').base;
  }
  for (const bucket of groups.values()) {
    const { ids } = bucket;
    if (ids.length < 2) continue;
    // Keep the original meshes, names and indices for selection. The ordinary
    // opaque view uses one draw per tissue class with transforms baked in.
    const pieces = ids.map(id => {
      const mesh = meshes[id];
      const piece = new T.BufferGeometry();
      for (const name of ['position', 'normal']) {
        const attribute = mesh.geometry.getAttribute(name);
        const values = new Float32Array(attribute.count * 3);
        for (let index = 0; index < attribute.count; index++) {
          values[index * 3] = attribute.getX(index);
          values[index * 3 + 1] = attribute.getY(index);
          values[index * 3 + 2] = attribute.getZ(index);
        }
        piece.setAttribute(name, new T.BufferAttribute(values, 3));
      }
      piece.setIndex(mesh.geometry.index);
      piece.applyMatrix4(mesh.matrixWorld);
      return piece;
    });
    const geometry = mergeGeometries(pieces);
    for (const piece of pieces) piece.dispose();
    if (!geometry) continue;
    const batch = new T.Mesh(geometry, materials(bucket, 'realistic').base);
    batch.castShadow = shadows;
    batch.receiveShadow = shadows;
    bucket.batch = batch;
    batches.add(batch);
  }
  const overlay = new T.Mesh();
  // Mesh owns initial empty geometry and material until assigned a surface.
  overlay.geometry.dispose();
  (overlay.material as T.Material).dispose();
  overlay.matrixAutoUpdate = false;
  overlay.visible = false;
  scene.add(overlay);

  return {
    apply(visible: ReadonlySet<number>, selected: number | null, hovered: number | null, opacity: number, look: HeartLook) {
      overlay.visible = false;
      const highlighted = hovered ?? selected;
      for (const bucket of groups.values()) {
        const { batch, ids } = bucket;
        const palette = materials(bucket, heartReview ? look : 'realistic');
        const { base, focus, hover } = palette;
        const merged = !!batch && opacity === 1 && ids.every(id => visible.has(id));
        if (batch) {
          batch.visible = merged;
          batch.material = base;
        }
        if (opacity < 1 && !palette.faded) {
          palette.faded = material(meshes[ids[0]].name, look);
          palette.faded.transparent = true;
          palette.faded.depthWrite = false;
        }
        if (palette.faded) palette.faded.opacity = opacity;
        for (const id of ids) {
          const mesh = meshes[id];
          mesh.visible = !merged && visible.has(id);
          mesh.castShadow = shadows && opacity === 1;
          mesh.material = id === selected ? focus : id === hovered && opacity === 1 ? hover : opacity < 1 ? palette.faded! : base;
        }
        if (merged && highlighted !== null && ids.includes(highlighted)) {
          const mesh = meshes[highlighted];
          overlay.geometry = mesh.geometry;
          overlay.material = highlighted === selected ? focus : hover;
          overlay.material.polygonOffset = true;
          overlay.material.polygonOffsetFactor = -1;
          overlay.material.polygonOffsetUnits = -1;
          overlay.matrix.copy(mesh.matrixWorld);
          overlay.matrixWorldNeedsUpdate = true;
          overlay.visible = true;
        }
      }
    },
    stats: () => ({
      tissueGroups: groups.size,
      consolidatedMeshes: batches.children.length,
      mergedBufferBytes: batches.children.reduce((sum, object) => {
        const { geometry } = object as T.Mesh;
        return sum + (geometry.index?.array.byteLength ?? 0) +
          Object.values(geometry.attributes).reduce((bytes, attribute) => bytes + attribute.array.byteLength, 0);
      }, 0),
      allocatedMaterials: [...groups.values()].reduce((sum, bucket) =>
        sum + [...bucket.materials.values()].reduce((count, palette) => count + 3 + Number(!!palette.faded), 0), 0),
    }),
    dispose() {
      for (const bucket of groups.values()) {
        for (const { base, focus, hover, faded } of bucket.materials.values()) {
          for (const material of [base, focus, hover, faded]) material?.dispose();
        }
        bucket.batch?.geometry.dispose();
      }
      scene.remove(batches, overlay);
    },
  };
}

