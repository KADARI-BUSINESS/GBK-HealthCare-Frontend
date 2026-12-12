# Phase 3 performance and visual review

[Open the standalone prototype](http://127.0.0.1:4177/prototypes/premium-anatomy/?organ=heart&open=1). The default is Phase 3 High quality. The phase selector preserves the existing, Phase 1 and Phase 2 looks. Use **Performance** for a diffuse preview without surface relief or shadows. Search structures by name, then select, isolate, hide, show or adjust surrounding opacity. Drag to rotate, scroll or pinch to zoom, and right-drag or use two fingers to pan. Reset and fullscreen controls sit on the viewport. WebGL failure shows the local illustration and a retry control.

| Organ | High-resolution comparison | Mobile viewport |
| --- | --- | --- |
| Heart | [Existing, Phase 2, Phase 3](heart-comparison.png) · [Mitral valve isolation](heart-mitral-isolation.png) | [Capture](mobile-heart-phase3.png) |
| Brain | [Existing, Phase 2, Phase 3](brain-comparison.png) | [Capture](mobile-brain-phase3.png) |
| Lungs | [Existing, Phase 2, Phase 3](lungs-comparison.png) | [Capture](mobile-lungs-phase3.png) |
| Right knee | [Existing, Phase 2, Phase 3](knee-comparison.png) | [Capture](mobile-knee-phase3.png) |

## Hardware acceleration and actual FPS

The Phase 2 software results used forced SwiftShader. This phase reran the original Phase 2 build with Chrome's default graphics settings and confirmed an actual **AMD Radeon Graphics GPU** through ANGLE Direct3D 11, driver 31.0.12044.3, in Chrome 158 on Windows. Chrome enumerated a GTX 1650 but selected the Radeon. Desktop was 1600 × 1000 at DPR 1. The mobile profile was 390 × 844, DPR 2, touch emulation, on the **same Windows GPU**. Physical mobile testing remains pending.

| Organ | Hardware desktop FPS, Phase 2 → 3 quality → 3 performance | Emulated mobile FPS, Phase 2 → 3 quality → 3 performance | Desktop first frame, Phase 2 → 3 quality | Phase 3 desktop GLB decode | Model download, Phase 2 → 3 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Heart | 60.4 → 60.1 → 60.2 | 60.2 → 60.3 → 60.1 | 646 → 593 ms | 26 ms | 3.42 → 3.42 MB |
| Brain | 59.4 → 47.1 → 50.7 | 60.2 → 60.2 → 60.4 | 399 → 238 ms | 59 ms | 10.11 → 10.11 MB |
| Lungs | 60.4 → 60.2 → 60.3 | 60.2 → 60.4 → 60.3 | 146 → 223 ms | 31 ms | 3.87 → 3.87 MB |
| Knee | 60.4 → 60.3 → 59.9 | 60.3 → 60.4 → 60.2 | 92 → 105 ms | 7 ms | 0.35 → 0.35 MB |

Values are individual 2.2-second auto-rotation samples, rounded as recorded. First frame includes view setup, local fetch, decode, CPU preparation and initial submission, with uncached HTTP responses. Desktop Phase 3 quality decode took 7–59 ms. The GLB transfer bytes are identical between phases. The same texture data is generated locally. First-frame timings fluctuate across cold shader work and scheduling. Phase 2 did not have internal parse instrumentation. Raw measurements include resource fetch timing, Phase 3 decode and preparation intervals, and frame-time percentiles. [Phase 2 hardware baseline](hardware-phase2.json) · [Phase 3 quality](hardware-phase3-quality.json) · [Phase 3 performance](hardware-phase3-performance.json)

**Software rendering explains the extreme Phase 2 slowdown.** With the same assets the Phase 2 heart moved from 1.6 FPS on forced software WebGL to roughly 60 FPS on hardware. Mesh complexity still matters. Brain retains 656k triangles and slowed to 47.1 FPS in Phase 3 quality on the measured run. Phase 3 started at a higher motion DPR cap than Phase 2, and batching trades per-mesh culling for much lower submission overhead. These runs cannot isolate their contribution to the brain result. No FPS improvement is claimed there. Performance mode has a simpler shader and lighter resource footprint, but it did not reliably increase FPS for all four models on this adapter. The measured Phase 3 desktop runs reached the 45–60 FPS target range. A supported phone still needs to demonstrate the 30 FPS target.

## Geometry, materials and rendering cost

| Organ | Vertices | Triangles | Source meshes | Opaque draw calls, Phase 2 → 3 | Material instances, Phase 2 → 3 | Phase 3 quality GPU resource estimate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Heart | 159,617 | 317,624 | 51 | 51 → 4 | 51 → 12 | 20.57 MB |
| Brain | 324,855 | 656,268 | 283 | 283 → 2 | 283 → 6 | 29.44 MB |
| Lungs | 149,523 | 288,463 | 67 | 67 → 2 | 67 → 6 | 20.93 MB |
| Knee | 14,339 | 27,866 | 26 | 26 → 3 | 26 → 9 | 14.54 MB |

Phase 3 material counts include the base and two highlight variants per tissue class. Translucent variants allocate only when used. Full opaque views consolidate by tissue in normalized scene space. Mesh IDs and original geometry remain available for raycasting and labels. Affected groups can return to individual draws for hide, isolate or opacity changes. Source triangle counts and source GLB bytes are preserved. There is no mesh decimation or geometry LOD. The performance tradeoff is render resolution and material treatment. The merged groups retain Three.js object-level frustum culling, with larger group bounds than the original meshes.

The main scene links two WebGL programs in quality with the shadow pass and one in performance. In quality, the custom surface adds three trilinear samples of one generated 64³ R8 volume and derivative-driven normal perturbation. Performance removes the volume sampling, PBR specular term, and shadow path. The volume is 0.30 MB including mipmaps. Three.js reported four textures in quality, including render targets, and zero in performance. Opaque-view GPU estimates use geometry buffers, procedural texels, and color/depth storage estimates for the main and shadow targets. WebGL does not expose authoritative per-scene VRAM. Estimates exclude driver padding, MSAA overhead and buffers uploaded later for individual visibility states.

A lighting or visibility change refreshes the 1024² desktop or 512² narrow shadow map. The settled heart costs four extra draws on refresh and no shadow-map draw during ordinary rotation. The desktop timed probe observed 0.4 ms off, 0.3 ms cached, and 0.2 ms refresh using the median of five synchronized JavaScript wall samples. Those near-resolution, non-monotonic timings do not resolve actual GPU milliseconds. The draw-count delta is directly observable. The mode switch provides a shadow-free path.

Phase 2 submitted no stationary frames but still ran 9–12 animation callbacks in the sampled 180 ms. Phase 3 recorded zero callbacks and zero renders after settling, and zero React commits during rotation. Controls, resize and state changes invalidate the frame on demand. Adaptive motion DPR lowers resolution under measured frame pressure and restores resting resolution when motion ends. Switching releases the renderer, geometry, materials, procedural volume and shadow target. Browser tests confirmed that opening the page does not prefetch the WebGL chunk or GLBs.

## Visual and anatomical review

The heart is the visual benchmark. Phase 3 lowers specular response, softens vascular tones and keeps the named coronary branches, chambers, papillary muscles and valves from the source. The inspection color for pulmonary arteries distinguishes meshes. It is not a physiological oxygenation color map. Brain, lungs and knee receive the renderer changes and keep their Phase 2 tissue palettes pending heart visual approval. The prototype's microrelief remains procedural. No specimen-derived normal or color map has been applied. The NLM public-domain Visible Human cryosections are a viable future registration source, with preservation color and coordinate limitations. The reviewed Visible Heart Laboratories CAD/DICOM/photogrammetric resources include noncommercial assets that were excluded. [NLM Visible Human Project](https://www.nlm.nih.gov/research/visible/visible_human.html) · [Visible Heart Laboratories example](https://sketchfab.com/3d-models/fixed-healthy-adult-human-heart-6002abd038ff4248916772f04339b659) · [Asset attribution and modifications](../../prototypes/premium-anatomy/ATTRIBUTION.md)

The [kidney and digestive continuity report](ANATOMICAL_COMPLETENESS.md) covers both source-coordinate studies. The renal collecting-system meshes align closely by the sampled check, but both renal artery surfaces end well short of the hilar mesh. The same-source digestive study includes all eight structures and shows close sampled adjacency at the four tested junctions. Neither study establishes clinical lumen continuity. Clinician review of orientation, source geometry, label mapping, colors and internal views remains required.

## Verification and files

- Standalone browser regression passed lazy loading, mobile touch rotation, structure search and isolation, labels and visibility, transparency, zoom/reset, fullscreen, switching, and failed-download recovery. An independent run with WebGL disabled verified the static illustration. [Graphics fallback result](unsupported-webgl.json)
- Prototype TypeScript, ESLint, 47 existing Node tests, standalone build and normal production build passed. Vite retains its renderer bundle-size advisories. The application build used a localhost API override and contains no prototype entry.
- Updated prototype files: `catalog.ts`, `Review.tsx`, `Viewer.tsx`, `scene.ts`, `tissueMaterials.ts`, `review.css`, `browser-check.mjs`, and `ATTRIBUTION.md`. Added `renderGroups.ts`.
- Added `reports/premium-anatomy-phase-3/` with the visual plates, individual desktop and mobile captures, anatomical review and measurement JSON. Appended `DEVELOPMENT_STATUS.md`.

The prototype remains isolated. The application viewer, shipped assets, backend, database and OPD workflows were untouched.
