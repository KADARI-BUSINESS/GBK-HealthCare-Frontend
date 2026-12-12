# Human heart assets

BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International.

- [Official licence and required credit](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html)
- [OrganUI source and transformations](https://github.com/organui/heart-3d/blob/main/docs/MODEL_PROVENANCE.md)
- The redistributed heart.glb is byte-identical to the OrganUI export. SHA-256 is b80a727d022a4ab07ccfcf15caccc228eaccb6d69ec0e72923324946ac35a946. Its original source manifest is bundled as heart-source.json.
- heart-preview.webp is a static render of that GLB made for GBK HealthCare. The image retains CC BY 4.0 attribution. Runtime changes affect only display, including visibility of the cavity meshes.
- Hotspot anchors are sampled position and normal vertices from the actual GLB meshes, indexed from zero. Aortic arch 251, left coronary 549, right coronary 7952, left ventricular cavity 194, right ventricular cavity 754. The model omits valves. Cavity surfaces depict chamber spaces.
- Educational descriptions summarize the [NHLBI heart anatomy reference](https://www.nhlbi.nih.gov/health/heart/anatomy). GBK clinician review is pending.

## Phase 2 organ assets

The original heart asset and its source manifest remain in this directory. The exact local SHA-256 hashes, upstream URLs and mesh-to-anchor mappings for the five new assets are in [phase2-sources.json](./phase2-sources.json).

| Asset | Source and credits | License | GBK adaptation |
| --- | --- | --- | --- |
| Brain | [OrganUI Brain, BodyParts3D 4.0](https://github.com/organui/brain-3d/blob/e2f8c172716d8f4e8db6080b7d23f38fabe3add8/docs/MODEL_PROVENANCE.md) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | GLB redistributed byte-for-byte. |
| Lungs | [OrganUI Lungs, BodyParts3D / Anatomography 4.3](https://github.com/organui/lungs-3d/blob/5815084f43efe438ebfae3fd889ee2baf343dfbf/docs/MODEL_PROVENANCE.md). Copyright The Database Center for Life Science. | [CC BY-SA 2.1 Japan](https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en) | GLB redistributed byte-for-byte. The lung thumbnail and lung-model render in the approval screenshots use the same share-alike terms. |
| Kidneys | [OrganUI Kidneys, BodyParts3D 4.0](https://github.com/organui/kidneys-3d/blob/880b7c9cdf9f2272eee7741b01ccb34454adb30c/docs/MODEL_PROVENANCE.md) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | GLB redistributed byte-for-byte. |
| Right knee | [Kristen Browne and Heidi Schlehlein, HuBMAP Human Reference Atlas, HBM262.NWXL.436](https://doi.org/10.48539/HBM262.NWXL.436). Visible Human Male data from the National Library of Medicine. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Pinned v1.1 GLB redistributed byte-for-byte. |
| Digestive system | [PathoAtlas web adaptation](https://pathoatlas.org/body/) of BodyParts3D 4.0 PART-OF geometry. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Combined the published stomach, small intestine, colon, liver and pancreas meshes in their supplied shared coordinates. Retained positions, normals and topology. Added illustrative materials. |

Required credit for the CC BY BodyParts3D assets: BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International. [Official license notice](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html).

The five preview WebPs were rendered from the distributed local GLBs, cropped, and downsampled. They inherit the applicable asset attribution and license. The model scales, colors, and geometry are educational references. The digestive asset covers selected abdominal structures. The linked clinical reference sources do not imply review or endorsement of this viewer. GBK clinical review is pending.
