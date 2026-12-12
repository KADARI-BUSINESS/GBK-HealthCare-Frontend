# Kidney and digestive completeness research

Neither organ was added to the prototype. The production educational viewer continues to use the shipped assets.

## Kidneys

The Visible Human Male v1.2 library offers a same-reference set that covers the requested gross structures. I checked the decoded mesh names of all five source GLBs.

| Required structure | Source evidence |
| --- | --- |
| Both kidneys and renal cortex | Left and right kidney GLBs contain capsules, outer cortices and hila |
| Medulla | Both kidney GLBs include named renal pyramids and papillae. The medulla is represented by these component meshes |
| Both ureters | Left and right ureter GLBs each contain the named ipsilateral ureter |
| Both renal pelvises | Each v1.2 ureter asset contains its side's renal pelvis and major and minor calyces |
| Both renal arteries and veins | Kidney vasculature GLB contains the left and right renal arteries and veins |

The five uncompressed GLBs total 4,404,380 bytes. This is a **candidate set pending assembly review**. Inspect both ureter-to-pelvis and pelvis-to-calyx junctions and check each vessel at the hilum in the source coordinate frame before approving an educational cutaway. Avoid mixing kidney and ureter revisions because structure ownership has changed across HRA revisions. The model still needs a clinician-approved cutaway presentation and lacks verified tissue texture maps. [HRA v1.2 source files](https://github.com/hubmapconsortium/ccf-3d-reference-object-library/tree/main/VH_Male/v1.2) · [Right ureter record](https://3d.nih.gov/entries/3DPX-021024?version=1.01) · [Right renal pelvis record](https://3d.nih.gov/entries/21624)

## Digestive system

| Coverage | HRA v1.2 abdominal set | BodyParts3D PART-OF 4.0 catalog |
| --- | --- | --- |
| Esophagus and stomach | Missing from Phase 1 assembly | Esophagus BP10206 and stomach BP9480 |
| Liver, gallbladder and pancreas | Named meshes, with a separate biliary-tree asset | Liver BP9334, gallbladder BP10105 and pancreas BP9653 |
| Small and large intestine | Named segments in separate HRA and Stony Brook assets | Small intestine BP9352 and large intestine BP9747, with individual segments |
| Rectum | Named mesh in SBU large intestine | Rectum BP10203 |

BodyParts3D is the strongest same-coordinate lead for completeness. The primary source confirms all eight names in its catalog and offers OBJ data under CC BY 4.0. Catalog coverage still needs mesh-level and clinical checks at the gastroesophageal junction, gastric outlet, ileocecal junction and rectosigmoid transition. Its surface geometry also shares the lineage of the existing digestive model, so an appearance upgrade remains separate work. [BodyParts3D PART-OF index](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/partof_parts_list_e.txt) · [BodyParts3D data and attribution](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/README_e.html)

The NIH 3D standalone stomach entry lacks a verified compatibility and commercial redistribution path for this assembly. The Education Resource Fund's CC Attribution adult digestive model is another lead for tract continuity. Its listing alone does not establish a mesh-by-mesh audit of accessory structures or clinical review. I did not splice HRA with a stomach or esophagus from an unrelated coordinate system. [NIH 3D stomach](https://3d.nih.gov/entries/3DPX-021124) · [Education Resource Fund source](https://sketchfab.com/3d-models/adult-digestive-system-bfe2c671298947f8bcf0f69c06e74ed8)
