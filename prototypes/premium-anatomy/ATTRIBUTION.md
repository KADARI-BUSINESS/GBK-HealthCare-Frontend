# Model and texture attribution

This standalone comparison is an educational prototype. GBK clinician review is required before making clinical accuracy claims about its labels, rendered tissue appearance or isolated views.

## Human Reference Atlas candidates

Credit Kristen Browne and Heidi Schlehlein for the Visible Human reference-organ models. Acknowledge Bruce W. Herr II, Ellen Quardokus, Andreas Bueckle and Katy Börner for the broader HuBMAP library, and the National Library of Medicine Visible Human Project for source data. The brain also credits the Allen Institute for Brain Science and its Allen Human Reference Atlas – 3D, 2020, with mirrored anatomy adapted by HuBMAP. The assets are available under Creative Commons Attribution 4.0 International. The license permits commercial use, adaptation and redistribution and requires retention of credit, license and modification notices. [HuBMAP license and provenance](https://hubmapconsortium.github.io/ccf/pages/ccf-3d-reference-library.html) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [Allen source terms](https://download.alleninstitute.org/informatics-archive/allen_human_reference_atlas_3d_2020/version_1/README.pdf)

| Organ | Exact source assets |
| --- | --- |
| Heart | [VH_M_Heart.glb](https://github.com/hubmapconsortium/ccf-3d-reference-object-library/blob/main/VH_Male/v1.2/VH_M_Heart.glb), [VH_M_Blood_Vasculature_Heart.glb](https://github.com/hubmapconsortium/ccf-3d-reference-object-library/blob/main/VH_Male/v1.2/VH_M_Blood_Vasculature_Heart.glb) |
| Brain | [Allen_M_Brain.glb](https://github.com/hubmapconsortium/ccf-3d-reference-object-library/blob/main/VH_Male/v1.2/Allen_M_Brain.glb) |
| Lungs | [VH_M_Lung.glb](https://github.com/hubmapconsortium/ccf-3d-reference-object-library/blob/main/VH_Male/v1.2/VH_M_Lung.glb) |
| Knee | [VH_M_Knee_R.glb](https://github.com/hubmapconsortium/ccf-3d-reference-object-library/blob/main/VH_Male/v1.2/VH_M_Knee_R.glb), [VH_M_Ligaments_Knee_R.glb](https://github.com/hubmapconsortium/ccf-3d-reference-object-library/blob/main/VH_Male/v1.2/VH_M_Ligaments_Knee_R.glb) |

## Changes

- Encoded the six reference GLBs with EXT_meshopt_compression and no quantization transform. Decoded non-index accessor values matched byte for byte. Index triplets matched after accounting for cyclic rotation and ordering, with winding preserved. No modeling, decimation or anatomical mesh editing was applied. Both atlas tabs use the same compressed geometry and matching initial framing.
- Phase 1 recreates the flat review materials. Phase 2 assigns nonmetallic PBR profiles for myocardium, arteries, veins, valves, brain, lung, airway, bone, cartilage and ligaments. It uses organ-specific albedo, roughness and specular response, procedural mottling and derivative-based microrelief, plus soft self-shadowing. No external albedo, normal or scan maps were sourced. The original procedural volume is generated from a fixed seed in code. It contains no specimen pixels, AI-generated data or third-party texture.
- Overall model scale and centering are changed at runtime for display. The heart and knee home cameras crop long vessels and bone shafts. Selection and opacity controls change only the rendered view. Mesh labels derive from source names. The model remains static and does not simulate motion, circulation, inflation or deformation.
- Existing model samples retain the terms and credits in [the shipped asset attribution](../../public/anatomy/ATTRIBUTION.md). The left panel in the lungs plate includes the OrganUI adaptation under CC BY-SA 2.1 Japan. Keep that credit and share-alike notice with redistributed copies of that panel.

See [asset-manifest.json](asset-manifest.json) for source and compressed SHA-256 checksums and per-file size measurements.

## Phase 3 renderer and tissue modifications

Phase 3 reuses the same GLB bytes and source meshes. Opaque display groups copy source positions and normals into tissue-specific buffers with the world transforms applied. Original mesh IDs, pickable geometry, visibility, and isolation remain available. Meshes were neither decimated nor reauthored. The heart has subdued tissue-specific color and specular adjustments, with separate visual treatment for the pulmonary arterial structures. Colors are an illustrative teaching treatment and do not represent measured oxygenation. High-quality mode uses the locally generated procedural volume. Performance mode uses diffuse materials without procedural texture sampling or dynamic shadows.

The National Library of Medicine describes Visible Human color cryosections as public-domain reference data. They are a specimen-derived source for future color and registration research, with no integration in this prototype. The images depict sectioned tissue and require registration and review before texture baking. The Visible Heart Laboratories models reviewed for possible high-quality surface texture explicitly use CC Attribution-NonCommercial and were excluded. [National Library of Medicine Visible Human Project](https://www.nlm.nih.gov/research/visible/visible_human.html) · [Visible Heart Laboratories license example](https://sketchfab.com/3d-models/fixed-healthy-adult-human-heart-6002abd038ff4248916772f04339b659)

## Phase 4 heart appearance

The Phase 4 heart uses the same HRA heart and vasculature GLBs, with the original mesh names and anatomy. New material appearance is created in code. A seeded noise field drives base-color variation, roughness and derivative-based normal relief. A second volume encodes proximity to the existing named coronary meshes and tints nearby surfaces in muted warm tones. This is an illustrative suggestion of surface fat. The model contains no new fat geometry, segmentation or specimen map. The high-quality shader uses a restrained clearcoat and a view-dependent warm edge fill as a visual scattering approximation. Soft shadows come from the existing cached shadow pass under shared studio lighting. Educational colors indicate mesh categories and are not measured tissue or blood colors. The third look reuses Phase 3 material coefficients for comparison under the same Phase 4 lights and camera.

We reviewed NLM Visible Human color cryosections, author-released textured educational models, and photogrammetric heart scans. No source offered clinically reviewed specimen maps registered to the exact HRA geometry. No third-party map pixels or external reference images are bundled. [NLM photographic sections](https://www.nlm.nih.gov/research/visible/photos.html) · [Textured heart illustration study](https://www.tandfonline.com/doi/full/10.1080/17453054.2025.2600961) · [Noncommercial Visible Heart Labs example](https://sketchfab.com/3d-models/perfusion-fixed-human-heart-0475-c2e68b1f0713469095cd449726f70216)
