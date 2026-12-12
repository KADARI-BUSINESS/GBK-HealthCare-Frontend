# Premium anatomy Phase 2 review

## Interactive prototype and screenshots

Open [the local review](http://127.0.0.1:4177/prototypes/premium-anatomy/?organ=heart&open=1). Choose an organ and switch among **Existing**, **Phase 1** and **Phase 2**. The atlas variants use identical geometry and initial framing. One WebGL scene is mounted at a time. The standalone entry has no sign-in, patient data or OPD dependencies.

| Organ | Desktop comparison, 3267 × 788 PNG | Mobile viewport capture |
| --- | --- | --- |
| Heart | [Three-way comparison](heart-comparison.png) | [Phase 2](mobile-heart-phase2.png) |
| Brain | [Three-way comparison](brain-comparison.png) | [Phase 2](mobile-brain-phase2.png) |
| Lungs | [Three-way comparison](lungs-comparison.png) | [Phase 2](mobile-lungs-phase2.png) |
| Right knee | [Three-way comparison](knee-comparison.png) | [Phase 2](mobile-knee-phase2.png) |

Use the structure list for a hidden part such as the mitral valve, then isolate it or fade surrounding meshes. Drag to rotate, right-drag to pan and scroll to zoom. On a touch screen, drag to rotate and use two fingers to pan or zoom. The camera can reset or enter fullscreen. The prototype follows the production anatomy viewer's lazy loading, keyed model switching, local asset and static fallback patterns. It uses a separate Three.js scene for per-mesh raycasting and custom shading.

## Appearance and clinical review

Phase 2 uses matte, nonmetallic PBR profiles. Heart muscle, arterial and venous walls, valves, brain surfaces, airways, lung surfaces, bone, cartilage and ligament have separate albedo, roughness and specular settings. A single procedural 64³ single-channel mipmapped volume adds multiscale color, roughness and subtle derivative-based normal relief with no external texture downloads. Soft self-shadowing separates folds and adjacent structures. Heart and lung changes are most visible at the default distance. Brain and knee differences are subtler.

These are educational material studies. The surface detail is illustrative and has no specimen-derived texture maps. HRA brain symmetry, source-mesh joins and representative tissue colors limit clinical interpretation. A clinician should review the intended display, mesh labels, internal isolation, and teaching claims before clinical release.

See [anatomical completeness](ANATOMICAL_COMPLETENESS.md) for the investigated kidney and digestive candidates and [attribution](../../prototypes/premium-anatomy/ATTRIBUTION.md) for commercial redistribution terms, sources and modifications.

## Model download size

Sizes are decimal MB. Phase 1 raw was measured from the downloaded HRA source. In the interactive preview, Phase 1 and Phase 2 both use the smaller Meshopt files. Draco is a separate test encode and is excluded from the prototype.

| Organ | Shipped | HRA raw | Meshopt | Raw → Meshopt reduction | Draco trial | Meshopt served with Brotli estimate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Heart | 2.524 | 6.905 | 3.418 | 50.5% | 1.081 | 2.995 |
| Brain | 5.865 | 11.977 | 10.105 | 15.6% | 3.012 | 8.711 |
| Lungs | 3.901 | 6.356 | 3.872 | 39.1% | 1.170 | 3.398 |
| Knee | 0.440 | 0.536 | 0.346 | 35.5% | 0.126 | 0.283 |

The Meshopt encode preserves decoded position and normal bytes and triangle winding. The Draco trial used 16-bit scene-wide position quantization and 14-bit normal quantization. A switch to Draco needs bounds and landmark error measurements and load profiling. HTTP Brotli values were measured offline at quality 5. Browser runs served uncompressed HTTP responses so GLB decode could be compared directly. [Per-file size and hash manifest](../../prototypes/premium-anatomy/asset-manifest.json) · [Meshoptimizer](https://github.com/zeux/meshoptimizer) · [Draco](https://github.com/google/draco)

The detail volume adds about 0.30 MB of single-channel texels at runtime including mipmaps. KTX2/Basis is a good trial candidate for future sourced 2D texture maps. The glTF Basis extension operates on 2D material maps, so this generated 3D volume does not use it. When validated source maps become available, compare 1K and 2K captures on mobile, and measure transcoding time and GPU format and memory for the actual device. Prefer quality-preserving UASTC as a starting point for normal maps. [Khronos KTX artist guide](https://github.com/KhronosGroup/3D-Formats-Guidelines/blob/main/KTXArtistGuide.md) · [KHR_texture_basisu](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_texture_basisu)

## Reproduce locally

From the repository root with the root dependencies installed:

```powershell
npm ci --prefix prototypes/premium-anatomy
node node_modules/vite/bin/vite.js build --config prototypes/premium-anatomy/vite.config.ts
node node_modules/vite/bin/vite.js preview --config prototypes/premium-anatomy/vite.config.ts --host 127.0.0.1 --port 4177
```

The review path is `/prototypes/premium-anatomy/?organ=heart&open=1`. The independent Chrome regression is `node prototypes/premium-anatomy/browser-check.mjs`. Set `GBK_ANATOMY_CHROME` to a Chrome executable if needed. The script starts its own loopback-only static server and uses no clinical fixtures, data or services.

## Files changed

- `DEVELOPMENT_STATUS.md` received a Phase 2 entry.
- `prototypes/premium-anatomy/` contains `index.html`, `main.tsx`, `Review.tsx`, `Viewer.tsx`, `catalog.ts`, `scene.ts`, `tissueMaterials.ts`, `review.css`, `vite.config.ts`, `tsconfig.json`, `package.json`, `package-lock.json`, `browser-check.mjs`, `ATTRIBUTION.md`, `asset-manifest.json` and six GLBs in `models/`.
- `reports/premium-anatomy-phase-2/` contains this report, the completeness report, four comparison plates, source desktop and mobile captures, and browser benchmark data.

No production routes, shipped models, Java, databases or OPD workflows were changed.

## Browser measurements

Chrome 158 headless used SwiftShader software WebGL on Windows. Desktop was 1600 × 1000 at DPR 1. Mobile was the same host emulating a 390 × 844 touch viewport at DPR 2. Viewport backing resolution was capped at 1.25 DPR on mobile when still and at 0.76 desktop and 0.80 mobile while moving. First frame measures scene setup, GLB fetch, parse, materials and initial render submission from viewer mount. FPS measures submitted frames over a nominal 2.2-second auto-rotation sample. Each viewport and encoding was sampled once over no-cache loopback. Chrome's first cold shader compilation and software scheduling affected results. Frame times and decoded buffer estimates are in the JSON. Physical GPU performance and real mobile hardware were not measured.

| Organ | Desktop first frame, raw → Meshopt | Mobile first frame, raw → Meshopt | Desktop rotation FPS, raw → Meshopt | Mobile rotation FPS, raw → Meshopt |
| --- | ---: | ---: | ---: | ---: |
| Heart | 1,987 → 1,406 ms | 540 → 315 ms | 1.4 → 1.6 | 2.7 → 2.1 |
| Brain | 796 → 607 ms | 1,145 → 540 ms | 0.4 → 0.5 | 0.3 → 1.2 |
| Lungs | 296 → 490 ms | 830 → 307 ms | 2.4 → 2.0 | 1.8 → 2.2 |
| Knee | 271 → 400 ms | 250 → 285 ms | 10.7 → 10.4 | 15.8 → 15.2 |

The compressed files lower transfer size, while decoded memory and draw work are effectively unchanged. Brain alone draws 656,268 triangles across 283 meshes and allocates about 11.73 MB of decoded geometry arrays before GPU upload. This is a JavaScript buffer estimate. Software rotation was below a smooth interaction target. Hardware profiling with the same scene and a tissue-detail performance budget is necessary before integration. [Raw geometry measurements](performance-raw.json) · [Meshopt measurements and interaction checks](performance.json)

## Verification

- Standalone browser regression passed with lazy loading, desktop and mobile widths, touch drag, structure selection and labels, isolate/hide/show, opacity, zoom and reset, fullscreen entry and exit, organ switching, and static fallback and retry. The test blocked candidate GLB delivery to exercise recovery. No patient data was used.
- Prototype TypeScript, frontend ESLint, all 47 existing Node tests and both Vite builds passed. The standalone Three.js viewer is 648.76 kB minified and 166.13 kB gzip, loaded on demand. The production application's existing model-viewer chunk size advisory also remains. The app build used a localhost API override.
