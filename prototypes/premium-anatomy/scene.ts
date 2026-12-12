import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { directions, modelUrls, structureName } from './catalog';
import type { HeartLook, HeartView, Organ, RenderMode, Version } from './catalog';
import { candidateMaterial, createTissueVolume } from './tissueMaterials';
import { createRenderGroups } from './renderGroups';
import { createCoronaryTint } from './heartMaterials';

export type Structure = { id: number; label: string };
export type FirstFrame = {
  ms: number; fetchMs: number; decodeMs: number; prepareMs: number; bytes: number; geometryBytes: number;
  vertices: number; meshes: number; sourceTriangles: number; triangles: number; calls: number; pixelRatio: number;
  materials: number; programs: number; textures: number; textureBytes: number; shadowSize: number; shadowCalls: number;
  mergedBufferBytes: number; gpuResourceEstimateBytes: number; webglRenderer: string;
};
export type ViewState = { selected: number | null; hidden: readonly number[]; isolated: boolean; opacity: number; labels: boolean; rotate: boolean; look: HeartLook };
type Events = {
  progress: (value: number | null) => void;
  loaded: (structures: Structure[], metrics: FirstFrame) => void;
  selected: (id: number | null) => void;
  failed: (error: unknown) => void;
};

function meshBounds(mesh: T.Mesh) {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
}

async function download(url: string, signal: AbortSignal, progress: (loaded: number, total: number) => void) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error(`GLB download failed (${response.status})`);
  const total = Number(response.headers.get('Content-Length'));
  if (!response.body || !total || response.headers.has('Content-Encoding')) {
    const bytes = await response.arrayBuffer();
    progress(bytes.byteLength, bytes.byteLength);
    return bytes;
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes.set(value, offset);
    offset += value.byteLength;
    progress(offset, total);
  }
  if (offset !== total) throw Error('Incomplete GLB download');
  return bytes.buffer;
}

function modelMeshes(object: T.Object3D) {
  const meshes: T.Mesh[] = [];
  object.traverse(child => { if (child instanceof T.Mesh) meshes.push(child); });
  return meshes;
}

function disposeModel(model: T.Object3D) {
  const geometries = new Set<T.BufferGeometry>();
  const materials = new Set<T.Material>();
  for (const mesh of modelMeshes(model)) {
    geometries.add(mesh.geometry);
    for (const material of [mesh.material].flat()) materials.add(material);
  }
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

function geometryBytes(meshes: T.Mesh[]) {
  const buffers = new Set<ArrayBufferLike>();
  for (const { geometry } of meshes) {
    for (const attr of [...Object.values(geometry.attributes), geometry.index]) {
      if (attr) buffers.add(attr.array.buffer);
    }
  }
  return [...buffers].reduce((sum, buffer) => sum + buffer.byteLength, 0);
}

function frameModel(model: T.Group, organ: Organ, version: Version) {
  const bounds = new T.Box3().setFromObject(model);
  const center = bounds.getCenter(new T.Vector3());
  const size = bounds.getSize(new T.Vector3());
  let height = Math.max(size.x, size.y, size.z);
  if (organ === 'heart' && version !== 'Existing' && version !== 'Phase 4') {
    const heart = new T.Box3().setFromObject(model.children[0]);
    const heartSize = heart.getSize(new T.Vector3());
    heart.getCenter(center);
    center.y += heartSize.y * .16;
    height = Math.max(heartSize.x, heartSize.y, heartSize.z) * 1.44;
  }
  if (organ === 'knee') {
    const patella = modelMeshes(model).find(mesh => /_patella_R$/i.test(mesh.name));
    if (patella) meshBounds(patella).getCenter(center);
    height = size.y * .28;
  }
  if (!(height > 0)) throw Error('Model geometry is empty');
  model.scale.setScalar(2 / height);
  model.position.copy(center).multiplyScalar(-2 / height);
  model.updateMatrixWorld(true);
}

export function createAnatomyScene(
  host: HTMLDivElement, label: HTMLDivElement, organ: Organ, version: Version, mode: RenderMode, events: Events,
) {
  const start = performance.now();
  const abort = new AbortController();
  const scene = new T.Scene();
  const model = new T.Group();
  scene.add(model);
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  let restingRatio = Math.min(devicePixelRatio, host.clientWidth < 650 ? 1.25 : 1.75);
  renderer.setPixelRatio(restingRatio);
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label', 'Interactive anatomy model. Drag to rotate, right-drag to pan, and scroll to zoom.');
  canvas.tabIndex = 0;
  host.append(canvas);
  const heartReview = organ === 'heart' && version === 'Phase 4';
  const refined = version === 'Phase 3' || heartReview;
  const realistic = version === 'Phase 2' || refined && mode === 'quality';
  const tissueVolume = realistic ? createTissueVolume() : null;
  renderer.shadowMap.enabled = realistic;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = realistic ? T.ACESFilmicToneMapping : T.NoToneMapping;
  renderer.toneMappingExposure = realistic ? 1.15 : 1;

  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .01, 80);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = .13;
  controls.minZoom = .45;
  controls.maxZoom = 5;
  controls.autoRotateSpeed = 1.1;
  controls.listenToKeyEvents(canvas);
  camera.position.set(...directions[organ]).normalize().multiplyScalar(12);
  controls.update();
  controls.saveState();

  const ambient = new T.HemisphereLight(0xfffaf6, heartReview ? 0xa8a8b0 : 0xbba9a9, heartReview ? 1.75 : realistic ? 1.4 : 2);
  if (!heartReview) ambient.color.setHex(0xfff8f3);
  const key = new T.DirectionalLight(heartReview ? 0xfff6ed : 0xfff0e4, heartReview ? 2.45 : realistic ? 2.35 : 2.1);
  key.position.set(-3, 5, 5);
  key.castShadow = realistic;
  const shadowSize = realistic ? refined && host.clientWidth < 650 ? 512 : 1024 : 0;
  if (shadowSize) key.shadow.mapSize.set(shadowSize, shadowSize);
  key.shadow.camera.left = key.shadow.camera.bottom = -3;
  key.shadow.camera.right = key.shadow.camera.top = 3;
  key.shadow.camera.far = 18;
  key.shadow.normalBias = .016;
  key.shadow.bias = -.00012;
  key.shadow.radius = 3;
  key.shadow.intensity = heartReview ? .31 : .38;
  const fill = new T.DirectionalLight(heartReview ? 0xf1f4ff : 0xe9e4ff, heartReview ? 1.28 : realistic ? 1.15 : .8);
  fill.position.set(3, 1, -4);
  scene.add(ambient, key, fill);
  if (heartReview) {
    const bounce = new T.DirectionalLight(0xfff3e8, .44);
    bounce.position.set(4, -1, 3);
    scene.add(bounce);
  }

  const raycaster = new T.Raycaster();
  const pointer = new T.Vector2();
  const selectionAnchor = new T.Vector3();
  let selectedAnchorId: number | null = null;
  let meshes: T.Mesh[] = [];
  let structureLabels: Structure[] = [];
  let state: ViewState = { selected: null, hidden: [], isolated: false, opacity: 1, labels: true, rotate: false, look: 'realistic' };
  let hovered: number | null = null;
  let press: [number, number] | null = null;
  let frame = 0;
  let count = 0;
  let disposed = false;
  let previousTick: number | null = null;
  let groups: ReturnType<typeof createRenderGroups> | null = null;
  let coronaryTint: ReturnType<typeof createCoronaryTint> | null = null;
  const heartCorners: T.Vector3[] = [];
  const heartBody = new T.Box3();
  let visible = new Set<number>();
  const anchors: T.Vector3[] = [];
  let motionRatio = Math.min(.9, restingRatio);
  let slowFrames = 0;
  let lastDprChange = -Infinity;

  function draw() {
    renderer.render(scene, camera);
    count++;
    host.dataset.frames = String(count);
    const current = hovered ?? state.selected;
    label.hidden = !state.labels || current === null || !visible.has(current);
    if (label.hidden || current === null) return;
    const anchor = (current === selectedAnchorId ? selectionAnchor : anchors[current]).clone();
    const projected = anchor.project(camera);
    if (Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) {
      label.hidden = true;
      return;
    }
    label.textContent = structureLabels[current].label;
    label.style.left = `${Math.min(78, Math.max(22, (projected.x + 1) * 50))}%`;
    label.style.top = `${Math.max(10, (1 - projected.y) * 50)}%`;
  }

  function schedule() {
    if (!frame && !disposed) frame = requestAnimationFrame(tick);
  }

  function tick(now: number) {
    frame = 0;
    const elapsed = previousTick === null ? 16 : now - previousTick;
    const moved = controls.update(Math.min(.1, elapsed / 1000));
    previousTick = now;
    const moving = moved || state.rotate;
    if (refined && moving) {
      slowFrames = elapsed > 38 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
      if (slowFrames >= 5 && now - lastDprChange > 600) {
        motionRatio = Math.max(.55, motionRatio - .1);
        lastDprChange = now;
        slowFrames = 0;
      }
    }
    const ratio = moving ? refined ? motionRatio : realistic ? Math.min(.8, restingRatio * .76) : restingRatio : restingRatio;
    if (renderer.getPixelRatio() !== ratio) {
      renderer.setPixelRatio(ratio);
    }
    host.dataset.activePixelRatio = String(ratio);
    draw();
    if (moving) schedule();
    else {
      previousTick = null;
      slowFrames = 0;
    }
  }

  function resize() {
    const width = host.clientWidth, height = host.clientHeight;
    if (!width || !height) return;
    const ratio = width / height;
    let vertical = 1.13 * Math.max(1, 1 / ratio);
    if (heartCorners.length) {
      restingRatio = Math.min(devicePixelRatio, width < 650 ? 1.25 : 2);
      const orientation = camera.quaternion.clone().invert();
      const size = new T.Vector2();
      for (const corner of heartCorners) {
        const projected = corner.clone().applyQuaternion(orientation);
        size.x = Math.max(size.x, Math.abs(projected.x));
        size.y = Math.max(size.y, Math.abs(projected.y));
      }
      vertical = Math.max(size.y, size.x / ratio) * 1.13;
      host.dataset.homeCoverage = String(Math.max(size.x / (vertical * ratio), size.y / vertical));
    }
    camera.left = -vertical * ratio;
    camera.right = vertical * ratio;
    camera.top = vertical;
    camera.bottom = -vertical;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    schedule();
  }
  controls.addEventListener('change', schedule);
  controls.addEventListener('end', schedule);
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  function heartView(view: HeartView) {
    if (!heartReview) return;
    const direction = { front: [.23, .09, 1], side: [1, .045, .07], rear: [-.05, .065, -1] } as const;
    controls.reset();
    const [x, y, z] = direction[view];
    camera.position.set(x, y, z).normalize().multiplyScalar(12);
    camera.zoom = 1;
    controls.target.set(0, 0, 0);
    camera.lookAt(controls.target);
    controls.update(0);
    resize();
  }

  function heartDetail() {
    if (!heartReview || heartBody.isEmpty()) return;
    heartView('front');
    const focus = heartBody.getCenter(new T.Vector3());
    const extent = heartBody.getSize(new T.Vector3());
    const halfSpan = Math.max(extent.y, extent.x * host.clientHeight / host.clientWidth) * .58;
    camera.position.add(focus);
    controls.target.copy(focus);
    camera.zoom = T.MathUtils.clamp(camera.top / halfSpan, 1, controls.maxZoom);
    camera.updateProjectionMatrix();
    controls.update(0);
    schedule();
  }

  function apply(next: ViewState) {
    const visibilityChanged = state.hidden !== next.hidden || state.isolated !== next.isolated ||
      (next.isolated && state.selected !== next.selected) || state.opacity !== next.opacity;
    state = next;
    controls.autoRotate = next.rotate;
    const hidden = new Set(next.hidden);
    visible = new Set(meshes.keys());
    for (const id of visible) if (hidden.has(id) || next.isolated && id !== next.selected) visible.delete(id);
    groups?.apply(visible, next.selected, hovered, next.opacity, next.look);
    if (heartReview) host.dataset.heartLook = next.look;
    if (!groups) for (const [id, mesh] of meshes.entries()) {
      mesh.visible = visible.has(id);
      mesh.castShadow = realistic && next.opacity === 1;
      const highlighted = id === hovered || id === next.selected;
      for (const material of [mesh.material].flat()) {
        if (!(material instanceof T.MeshStandardMaterial)) continue;
        const alpha = id === next.selected ? 1 : next.opacity;
        const transparent = alpha < 1;
        if (material.transparent !== transparent) {
          material.transparent = transparent;
          material.depthWrite = !transparent;
          material.needsUpdate = true;
        }
        material.opacity = alpha;
        material.emissive.setHex(highlighted ? 0x9067a7 : 0x000000);
        material.emissiveIntensity = id === next.selected ? .40 : .24;
      }
    }
    if (realistic && visibilityChanged) renderer.shadowMap.needsUpdate = true;
    schedule();
  }

  function hit(event: PointerEvent) {
    if (!meshes.length) return null;
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    raycaster.setFromCamera(pointer, camera);
    return raycaster.intersectObjects(meshes.filter((_mesh, id) => visible.has(id)), false)[0] ?? null;
  }

  function move(event: PointerEvent) {
    if (event.pointerType === 'touch' || event.buttons || state.rotate) return;
    const result = hit(event);
    const next = result ? meshes.indexOf(result.object as T.Mesh) : null;
    if (hovered !== next) {
      hovered = next;
      apply(state);
    }
  }
  function leave() {
    hovered = null;
    apply(state);
  }
  function down(event: PointerEvent) {
    press = event.button === 0 && event.isPrimary ? [event.clientX, event.clientY] : null;
  }
  function up(event: PointerEvent) {
    if (!press) return;
    const [x, y] = press;
    press = null;
    if (Math.hypot(x - event.clientX, y - event.clientY) > 5) return;
    const result = hit(event);
    selectedAnchorId = result ? meshes.indexOf(result.object as T.Mesh) : null;
    if (result) selectionAnchor.copy(result.point);
    events.selected(selectedAnchorId);
  }
  const listeners = { pointermove: move, pointerleave: leave, pointerdown: down, pointerup: up };
  for (const [name, handler] of Object.entries(listeners)) canvas.addEventListener(name, handler as EventListener);
  function contextLost(event: Event) {
    event.preventDefault();
    events.failed(Error('WebGL context lost'));
  }
  canvas.addEventListener('webglcontextlost', contextLost);
  function profileShadows() {
    if (!realistic || !meshes.length) return;
    const gl = renderer.getContext();
    const profiles = [false, true, true].map((shadows, index) => {
      const refresh = index === 2;
      key.castShadow = shadows;
      renderer.shadowMap.enabled = shadows;
      const submit = () => {
        renderer.shadowMap.needsUpdate = refresh;
        renderer.render(scene, camera);
        gl.finish();
      };
      submit();
      const times = Array.from({ length: 5 }, () => {
        const start = performance.now();
        submit();
        return performance.now() - start;
      }).sort((a, b) => a - b);
      return { pass: !shadows ? 'off' : refresh ? 'refresh' : 'cached', synchronizedWallMs: +times[2].toFixed(2) };
    });
    key.castShadow = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.needsUpdate = true;
    host.dataset.shadowProfile = JSON.stringify(profiles);
    schedule();
  }
  if (new URLSearchParams(location.search).has('profile')) host.addEventListener('anatomy-profile-shadows', profileShadows);

  async function load() {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const urls = modelUrls(organ, version);
    const progress = urls.map(() => ({ loaded: 0, total: 0 }));
    let lastProgress = -1;
    const buffers = await Promise.all(urls.map((url, index) => download(url, abort.signal, (loaded, total) => {
      progress[index] = { loaded, total };
      if (progress.every(item => item.total)) {
        const fraction = progress.reduce((sum, item) => sum + item.loaded, 0) /
          progress.reduce((sum, item) => sum + item.total, 0);
        const step = Math.floor(fraction * 20);
        if (step !== lastProgress) {
          lastProgress = step;
          events.progress(fraction);
        }
      }
    })));
    const fetched = performance.now();
    const results = await Promise.allSettled(buffers.map(buffer => loader.parseAsync(buffer, '')));
    const decoded = performance.now();
    const loaded = results.flatMap(result => result.status === 'fulfilled' ? [result.value.scene] : []);
    if (disposed || loaded.length !== urls.length) {
      for (const object of loaded) disposeModel(object);
      if (!disposed) throw Error('One or more GLBs could not be decoded');
      return;
    }
    model.add(...loaded);
    meshes = modelMeshes(model);
    const sourceMaterials = new Set<T.Material>();
    for (const mesh of meshes) {
      const original = [mesh.material].flat();
      for (const material of original) sourceMaterials.add(material);
      const name = mesh.name || mesh.geometry.name || 'Structure';
      mesh.name = name;
      if (!refined) mesh.material = version !== 'Existing' ? candidateMaterial(organ, name, version, tissueVolume, mode)
        : Array.isArray(mesh.material) ? original.map(material => material.clone()) : original[0].clone();
      mesh.receiveShadow = realistic;
      mesh.castShadow = realistic;
    }
    frameModel(model, organ, version);
    if (heartReview) {
      const bounds = new T.Box3().setFromObject(model);
      heartBody.setFromObject(model.children[0]);
      for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) heartCorners.push(new T.Vector3(x, y, z));
      }
      if (realistic) coronaryTint = createCoronaryTint(meshes, bounds);
      heartView('front');
    }
    if (refined) groups = createRenderGroups(scene, meshes, organ, version, tissueVolume, mode, realistic, coronaryTint);
    for (const source of sourceMaterials) source.dispose();
    for (const mesh of meshes) anchors.push(meshBounds(mesh).getCenter(new T.Vector3()));
    structureLabels = meshes.map((mesh, id) => ({ id, label: structureName(mesh.name) }));
    apply(state);
    const prepared = performance.now();
    renderer.info.autoReset = false;
    renderer.info.reset();
    renderer.shadowMap.needsUpdate = realistic;
    draw();
    const firstMs = performance.now() - start;
    const totalCalls = renderer.info.render.calls;
    renderer.info.reset();
    draw();
    const { calls, triangles } = renderer.info.render;
    renderer.info.autoReset = true;
    const textureBytes = realistic ? 299593 * (coronaryTint ? 2 : 1) : 0;
    const mergedBufferBytes = groups?.stats().mergedBufferBytes ?? 0;
    const sourceGeometryBytes = geometryBytes(meshes);
    const gl = renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const shadowBytes = shadowSize ** 2 * 8;
    const framebufferBytes = canvas.width * canvas.height * 8;
    events.loaded(structureLabels, {
      ms: Math.round(firstMs),
      fetchMs: Math.round(fetched - start),
      decodeMs: Math.round(decoded - fetched),
      prepareMs: Math.round(prepared - decoded),
      bytes: buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0),
      vertices: meshes.reduce((sum, mesh) => sum + mesh.geometry.getAttribute('position').count, 0),
      meshes: meshes.length,
      sourceTriangles: meshes.reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3, 0),
      triangles,
      calls,
      geometryBytes: sourceGeometryBytes,
      materials: groups?.stats().allocatedMaterials ?? new Set(meshes.flatMap(mesh => [mesh.material].flat())).size,
      programs: renderer.info.programs?.length ?? 0,
      textures: renderer.info.memory.textures,
      textureBytes,
      shadowSize,
      shadowCalls: Math.max(0, totalCalls - calls),
      mergedBufferBytes,
      gpuResourceEstimateBytes: (mergedBufferBytes || sourceGeometryBytes) + textureBytes + shadowBytes + framebufferBytes,
      webglRenderer: debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER)),
      pixelRatio: renderer.getPixelRatio(),
    });
  }

  void load().catch(error => { if (!disposed) events.failed(error); });
  return {
    apply,
    reset: () => { if (heartReview) heartView('front'); else controls.reset(); motionRatio = Math.min(.9, restingRatio); schedule(); },
    heartView,
    heartDetail,
    zoom: (factor: number) => {
      camera.zoom = T.MathUtils.clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom);
      camera.updateProjectionMatrix();
      schedule();
    },
    dispose: () => {
      disposed = true;
      abort.abort();
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      canvas.removeEventListener('webglcontextlost', contextLost);
      host.removeEventListener('anatomy-profile-shadows', profileShadows);
      for (const [name, handler] of Object.entries(listeners)) canvas.removeEventListener(name, handler as EventListener);
      if (groups) {
        groups.dispose();
        for (const geometry of new Set(meshes.map(mesh => mesh.geometry))) geometry.dispose();
      } else disposeModel(model);
      key.shadow.dispose();
      tissueVolume?.dispose();
      coronaryTint?.texture.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}

