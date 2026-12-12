# Kidney and digestive anatomical continuity

These are isolated comparison plates. The studies preserve the source coordinates within each candidate and apply only one model-wide viewing transformation. Plate framing fits each asset independently, so the panels should not be used as a common physical scale. No segment was arbitrarily moved, stretched, welded or bridged.

## Kidneys

[Existing versus HRA comparison](kidney-continuity.png) · [Measured source coordinates](continuity-measurements.json)

The five Visible Human Male v1.2 GLBs contain both kidneys, ureters, renal arteries and veins, renal cortex, medullary pyramids and both renal pelvises. The combined extent is 206.4 × 319.1 × 100.1 mm in atlas X/Y/Z. Both ureters descend from their collecting systems. The plate includes whole and layer-hidden candidate views with illustrative colors.

| Surface pair | Left | Right |
| --- | ---: | ---: |
| Ureter ↔ renal pelvis | 0.0 mm | 0.1 mm |
| Renal vein ↔ hilum | 8.9 mm | 1.6 mm |
| Renal artery ↔ hilum | 57.2 mm | 60.1 mm |

These are approximate nearest sampled vertex distances in atlas source coordinates. They do not certify lumen continuity, determine flow, or locate a precise ostium. The large bilateral arterial offsets are a coverage concern. The separate full vasculature GLB lists the same named arterial meshes with the same vertex counts and bounds, so it does not supply evidence of missing hilar branches. The vascular center also lacks full aortic and caval teaching context in the five-file assembly. Retain the current model pending an aligned arterial solution and clinician review of the hilum and collecting-system cutaway. [HRA v1.2 source assets](https://github.com/hubmapconsortium/ccf-3d-reference-object-library/tree/main/VH_Male/v1.2) · [HRA library and CC BY 4.0 notice](https://hubmapconsortium.github.io/ccf/pages/ccf-3d-reference-library.html)

## Digestive system

[Existing versus BodyParts3D comparison](digestive-continuity.png) · [Assembly element IDs and source measurements](continuity-measurements.json)

All eight requested structures were rendered from the BodyParts3D 4.0 PART-OF OBJ archive in its original adult male atlas space. The official element map resolves the esophagus, stomach, liver, gallbladder, pancreas, small intestine, large intestine and rectum. Rectal element FJ2571 is shared by the large-intestine and rectum records and was drawn once. The same rest of the colon assembly was retained. The global render rotates the source Z-up assembly to Y-up. The atlas esophagus sits superior to the stomach and the rectum inferior to both. The combined source extent is 244.3 × 191.1 × 633.1 mm.

| Surface pair | Approximate closest sampled vertices |
| --- | ---: |
| Esophagus ↔ stomach | 0.84 mm |
| Stomach ↔ duodenum | 0.31 mm |
| Ileum ↔ cecum | 0.00 mm |
| Large intestine ↔ rectum | 0.35 mm |

These samples demonstrate alignment at the scale reviewed. They do not establish continuous lumens, show whether the junctions are anatomically patent, or prove the specific sigmoid-to-rectum junction. The PART-OF export did not provide a separately named sigmoid colon element, so the latter check used the other large-intestine meshes. The accessory-organ-hidden view helps evaluate the upper tract. BodyParts3D has the strongest coverage path and needs clinician review of tract continuity, organ orientation, and labels before serving as a replacement. [Official source downloads and element map](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html) · [BodyParts3D license notice](https://dbarchive.biosciencedbc.jp/update_histories/180)

## Credits

Kidney study meshes are credited to Kristen Browne and Heidi Schlehlein, HuBMAP Human Reference Atlas, with National Library of Medicine Visible Human Project source data, under CC BY 4.0. Digestive study meshes are BodyParts3D, © The Database Center for Life Science, licensed under CC Attribution 4.0 International. The comparison plates retain the original OrganUI and PathoAtlas credits for existing assets. Procedural display colors and viewpoints are GBK prototype adaptations. [Shipped asset attribution](../../public/anatomy/ATTRIBUTION.md)
