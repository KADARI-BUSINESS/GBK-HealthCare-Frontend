import { organStructures } from "./organStructures";

export type AnatomyStructure = {
  id: string;
  title: string;
  description: string;
  view: "exterior" | "cavities";
  position: string;
  normal: string;
};

export type AnatomyModel = {
  id: string;
  title: string;
  label: string;
  specialty: string;
  model: string;
  illustration: string;
  credit: string;
  provenance: string;
  reference: string;
  structures: readonly AnatomyStructure[];
  cavityMaterials?: readonly string[];
  cameraOrbit?: string;
  cameraTarget?: string;
  fieldOfView?: string;
  coverage?: string;
};

const bodyPartsCredit = "BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International.";

const assets = `${import.meta.env.BASE_URL}anatomy/`;

export const anatomyCatalog = {
  heart: {
    id: "heart",
    title: "Human Heart",
    label: "Heart",
    specialty: "Cardiology",
    model: `${assets}heart.glb`,
    illustration: `${assets}heart-preview.webp`,
    credit: bodyPartsCredit,
    provenance: "https://github.com/organui/heart-3d/blob/main/docs/MODEL_PROVENANCE.md",
    reference: "https://www.nhlbi.nih.gov/health/heart/anatomy",
    cavityMaterials: ["left-ventricle", "right-ventricle"],
    structures: [
      // Each anchor is a sampled POSITION/NORMAL vertex from the named source mesh.
      {
        id: "aortic-arch", title: "Aortic arch", view: "exterior",
        position: "-0.306097m 1.105800m 0.345601m", normal: "-0.045442 0.536047 0.842965",
        description: "The arch is the curved part of the aorta. The aorta carries oxygen-rich blood from the left ventricle to the body.",
      },
      {
        id: "left-coronary", title: "Left coronary arteries", view: "exterior",
        position: "0.622482m -0.495000m 1.042681m", normal: "-0.199974 0.345770 0.916762",
        description: "These branches carry oxygen-rich blood to parts of the heart muscle.",
      },
      {
        id: "right-coronary", title: "Right coronary arteries", view: "exterior",
        position: "-0.600173m -0.366000m 0.954721m", normal: "0.820165 -0.348685 0.453596",
        description: "The right coronary artery and its branches supply parts of the heart muscle.",
      },
      {
        id: "left-ventricle", title: "Left ventricular cavity", view: "cavities",
        position: "0.614644m -0.773200m 0.813221m", normal: "-0.559783 -0.059090 0.826530",
        description: "This shape shows the space inside the left ventricle, which pumps blood into the aorta.",
      },
      {
        id: "right-ventricle", title: "Right ventricular cavity", view: "cavities",
        position: "-0.362525m -0.384200m 1.071021m", normal: "-0.468290 0.186239 0.863724",
        description: "This shape shows the space inside the right ventricle, which pumps blood toward the lungs.",
      },
    ],
  },
  brain: {
    id: "brain", title: "Human Brain", label: "Brain", specialty: "Neurology",
    model: `${assets}brain.glb`, illustration: `${assets}brain-preview.webp`,
    credit: bodyPartsCredit,
    provenance: "https://github.com/organui/brain-3d/blob/e2f8c172716d8f4e8db6080b7d23f38fabe3add8/docs/MODEL_PROVENANCE.md",
    reference: "https://www.ninds.nih.gov/health-information/public-education/brain-basics",
    cameraOrbit: "58deg 74deg auto",
    structures: organStructures.brain,
  },
  lungs: {
    id: "lungs", title: "Human Lungs", label: "Lungs", specialty: "Pulmonology",
    model: `${assets}lungs.glb`, illustration: `${assets}lungs-preview.webp`,
    credit: "BodyParts3D / Anatomography, © The Database Center for Life Science. Adapted by OrganUI. CC BY-SA 2.1 Japan.",
    provenance: "https://github.com/organui/lungs-3d/blob/5815084f43efe438ebfae3fd889ee2baf343dfbf/docs/MODEL_PROVENANCE.md",
    reference: "https://www.nhlbi.nih.gov/health/lungs/respiratory-system",
    structures: organStructures.lungs,
  },
  kidneys: {
    id: "kidneys", title: "Human Kidneys", label: "Kidneys", specialty: "Nephrology",
    model: `${assets}kidneys.glb`, illustration: `${assets}kidneys-preview.webp`,
    credit: bodyPartsCredit,
    provenance: "https://github.com/organui/kidneys-3d/blob/880b7c9cdf9f2272eee7741b01ccb34454adb30c/docs/MODEL_PROVENANCE.md",
    reference: "https://www.niddk.nih.gov/health-information/kidney-disease/kidneys-how-they-work",
    structures: organStructures.kidneys,
  },
  knee: {
    id: "knee", title: "Right Knee Joint", label: "Knee joint", specialty: "Orthopedics",
    model: `${assets}knee.glb`, illustration: `${assets}knee-preview.webp`,
    credit: "Kristen Browne and Heidi Schlehlein, HuBMAP Human Reference Atlas, HBM262.NWXL.436. CC BY 4.0.",
    provenance: "https://doi.org/10.48539/HBM262.NWXL.436",
    reference: "https://orthoinfo.aaos.org/en/diseases--conditions/common-knee-injuries/",
    cameraOrbit: "-12deg 84deg auto",
    cameraTarget: "-0.144m -0.405m 0.005m",
    fieldOfView: "16deg",
    structures: organStructures.knee,
  },
  digestive: {
    id: "digestive", title: "Digestive System", label: "Digestive system", specialty: "Gastroenterology",
    model: `${assets}digestive.glb`, illustration: `${assets}digestive-preview.webp`,
    credit: `${bodyPartsCredit} Adapted by PathoAtlas and GBK HealthCare.`,
    provenance: "https://pathoatlas.org/body/",
    reference: "https://www.niddk.nih.gov/health-information/digestive-diseases/digestive-system-how-it-works",
    coverage: "Abdominal overview with the stomach, intestines, liver and pancreas.",
    structures: organStructures.digestive,
  },
  teeth: {
    id: "teeth", title: "Adult Teeth and Jaw", label: "Teeth & jaw", specialty: "Dentistry",
    model: `${assets}teeth.glb`, illustration: `${assets}teeth-preview.webp`,
    credit: "BodyParts3D / Anatomography, © The Database Center for Life Science. Adapted by OrganUI. CC BY-SA 2.1 Japan. GBK preview cropped and resized.",
    provenance: `${assets}credits/teeth/ATTRIBUTION.md`,
    reference: "https://github.com/organui/teeth-3d/blob/main/docs/MODEL_PROVENANCE.md",
    coverage: "28 permanent teeth, gums and jaw bones. Wisdom teeth, primary teeth and internal tooth layers are not modelled.",
    structures: organStructures.teeth,
  },
  ear: {
    id: "ear", title: "Right Ear and Auditory System", label: "Ear & hearing", specialty: "Audiology",
    model: `${assets}ear.glb`, illustration: `${assets}ear-preview.webp`,
    credit: "Z-Anatomy, Gauthier Kervyn, Lluís Vinent Juanico and contributors; based in part on BodyParts3D / DBCLS. Adapted by OrganUI. CC BY-SA 4.0. GBK preview cropped and resized.",
    provenance: `${assets}credits/ear/ATTRIBUTION.md`,
    reference: "https://www.nidcd.nih.gov/health/how-do-we-hear",
    coverage: "Right ear reference. Ear canal, middle-ear air space and internal cochlear ducts are not modelled; source gaps are intentional limitations.",
    structures: organStructures.ear,
  },
} as const satisfies Record<string, AnatomyModel>;

export type AnatomyId = keyof typeof anatomyCatalog;
export const anatomyModels = Object.values(anatomyCatalog);
