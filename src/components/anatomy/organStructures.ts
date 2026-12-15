import type { AnatomyStructure } from "./anatomyCatalog";

// Anchors use POSITION and NORMAL samples from the listed meshes in phase2-sources.json.
export const organStructures = {
  "brain": [
    {
      "id": "left-frontal",
      "title": "Left frontal lobe",
      "description": "The frontal lobe helps with planning, decision-making and voluntary movement.",
      "view": "exterior",
      "position": "0.5763760m 0.9974000m 1.3855031m",
      "normal": "0.6576887 0.5597095 0.5041535"
    },
    {
      "id": "left-temporal",
      "title": "Left temporal lobe",
      "description": "The temporal lobe helps process sound and supports memory.",
      "view": "exterior",
      "position": "1.2097239m -0.2482000m 0.3756830m",
      "normal": "0.9016216 -0.2760364 0.3329901"
    },
    {
      "id": "left-parietal",
      "title": "Left parietal lobe",
      "description": "The parietal lobe helps process touch and spatial information.",
      "view": "exterior",
      "position": "1.1370660m 1.1174001m -0.4344670m",
      "normal": "0.8510363 0.4739679 -0.2260348"
    }
  ],
  "lungs": [
    {
      "id": "FMA7394",
      "title": "Trachea",
      "description": "The windpipe carries air toward the two main bronchial tubes.",
      "view": "exterior",
      "position": "0.0241306m 1.9966500m 0.0054675m",
      "normal": "0.1041983 -0.0743297 0.9917751"
    },
    {
      "id": "FMA7359",
      "title": "Right anterior segment",
      "description": "This segment sits toward the front of the right upper lobe.",
      "view": "exterior",
      "position": "-1.0144386m 0.1446300m 0.9663975m",
      "normal": "-0.3679324 0.3603768 0.8571781"
    },
    {
      "id": "FMA7374",
      "title": "Left superior lingular segment",
      "description": "The lingula is part of the left upper lobe.",
      "view": "exterior",
      "position": "1.3096530m -0.5809500m 1.1917396m",
      "normal": "0.5837935 0.3174212 0.7472810"
    }
  ],
  "kidneys": [
    {
      "id": "right-kidney",
      "title": "Right kidney",
      "description": "The kidneys filter blood and remove waste and extra water to make urine.",
      "view": "exterior",
      "position": "-1.4263450m 2.0244625m 0.3206950m",
      "normal": "-0.1214613 0.4472301 0.8861334"
    },
    {
      "id": "left-kidney",
      "title": "Left kidney",
      "description": "The kidneys help balance water and minerals in the blood.",
      "view": "exterior",
      "position": "1.5346675m 2.3974626m 0.1689425m",
      "normal": "0.1082800 0.2680727 0.9572943"
    },
    {
      "id": "left-ureter",
      "title": "Left ureter",
      "description": "This muscular tube carries urine from the left kidney toward the bladder.",
      "view": "exterior",
      "position": "0.7703275m -1.4041375m 0.4587450m",
      "normal": "0.6825324 -0.3613245 0.6352906"
    }
  ],
  "knee": [
    {
      "id": "VH_M_femur_R",
      "title": "Femur",
      "description": "The thigh bone meets the shinbone at the knee joint.",
      "view": "exterior",
      "position": "-0.1203910m -0.2915888m 0.0140999m",
      "normal": "0.3366219 -0.0485300 0.9403886"
    },
    {
      "id": "VH_M_patella_R",
      "title": "Patella",
      "description": "The kneecap sits at the front of the joint and helps the thigh muscles straighten the knee.",
      "view": "exterior",
      "position": "-0.1477034m -0.3793428m 0.0541604m",
      "normal": "-0.0783443 -0.1366742 0.9875133"
    },
    {
      "id": "VH_M_tibia_R",
      "title": "Tibia",
      "description": "The shinbone carries weight from the knee down toward the ankle.",
      "view": "exterior",
      "position": "-0.1630143m -0.5337827m -0.0037454m",
      "normal": "0.2273240 -0.2566558 0.9393891"
    }
  ],
  "digestive": [
    {
      "id": "liver",
      "title": "Liver",
      "description": "The liver makes bile, which helps digest fat.",
      "view": "exterior",
      "position": "-0.0474763m 1.1149800m 0.1982990m",
      "normal": "-0.2823520 0.0197642 0.9591070"
    },
    {
      "id": "stomach",
      "title": "Stomach",
      "description": "The stomach mixes food with acid and enzymes before it passes into the small intestine.",
      "view": "exterior",
      "position": "0.0552902m 1.0984700m 0.1897340m",
      "normal": "0.0013777 0.3837360 0.9234420"
    },
    {
      "id": "small-intestine",
      "title": "Small intestine",
      "description": "The small intestine absorbs most of the nutrients from digested food.",
      "view": "exterior",
      "position": "0.0194187m 0.9632030m 0.1831590m",
      "normal": "-0.1735780 -0.1661110 0.9707100"
    },
    {
      "id": "colon",
      "title": "Colon",
      "description": "The colon absorbs water and helps form stool.",
      "view": "exterior",
      "position": "-0.0862942m 0.8966340m 0.1371980m",
      "normal": "-0.1548370 0.0856745 0.9842180"
    }
  ],
  "teeth": [
  {
    "id": "upper-right-central-incisor",
    "title": "Upper right central incisor",
    "description": "Incisors cut food.",
    "view": "exterior",
    "position": "-0.0823100m -0.3800000m 1.1314162m",
    "normal": "-0.1061878 0.2689238 0.9572900"
  },
  {
    "id": "upper-left-canine",
    "title": "Upper left canine",
    "description": "Canines help tear food.",
    "view": "exterior",
    "position": "0.4620650m -0.3152500m 0.9532412m",
    "normal": "0.0210539 0.1567702 0.9874107"
  },
  {
    "id": "upper-right-first-premolar",
    "title": "Upper right first premolar",
    "description": "Premolars help crush food.",
    "view": "exterior",
    "position": "-0.5123600m -0.2290000m 0.7562413m",
    "normal": "-0.0747255 0.0176701 0.9970476"
  },
  {
    "id": "lower-left-first-molar",
    "title": "Lower left first molar",
    "description": "Molars grind food.",
    "view": "exterior",
    "position": "0.5723300m -0.5690000m 0.4257413m",
    "normal": "-0.0008632 -0.2062021 0.9785091"
  },
  {
    "id": "upper-gum",
    "title": "Upper gum",
    "description": "Gingiva surrounds and supports the teeth.",
    "view": "exterior",
    "position": "-0.0231113m -0.1515000m 1.0709412m",
    "normal": "-0.1947903 0.1137105 0.9742313"
  },
  {
    "id": "mandible",
    "title": "Mandible",
    "description": "The lower jaw supports the lower teeth.",
    "view": "exterior",
    "position": "0.0025762m -0.8195000m 0.9153162m",
    "normal": "-0.0864320 0.0414313 0.9953959"
  }
],
  "ear": [
  {
    "id": "helix",
    "title": "Helix",
    "description": "The curved outer rim of the auricle.",
    "view": "exterior",
    "position": "-1.1290921m 0.5808144m 0.3642274m",
    "normal": "-0.2607950 0.0960568 0.9606035"
  },
  {
    "id": "concha",
    "title": "Concha",
    "description": "The bowl of the auricle directs sound toward the ear canal.",
    "view": "exterior",
    "position": "-0.7159675m -0.2210732m 0.1127316m",
    "normal": "-0.9924063 0.0259319 0.1202385"
  },
  {
    "id": "tympanic-membrane",
    "title": "Eardrum",
    "description": "The membrane vibrates in response to sound.",
    "view": "exterior",
    "position": "0.0793189m -0.0123024m 0.1321476m",
    "normal": "0.5809674 0.5489766 0.6009172"
  },
  {
    "id": "malleus",
    "title": "Malleus",
    "description": "The first middle-ear ossicle transmits vibration.",
    "view": "exterior",
    "position": "0.0836300m 0.2078362m -0.0469861m",
    "normal": "-0.0609839 0.1080243 0.9922760"
  },
  {
    "id": "incus",
    "title": "Incus",
    "description": "The middle ossicle links the malleus and stapes.",
    "view": "exterior",
    "position": "0.1802493m 0.2649040m -0.1252265m",
    "normal": "0.3092560 0.0096593 0.9509298"
  },
  {
    "id": "stapes",
    "title": "Stapes",
    "description": "The stapes transmits vibration toward the inner ear.",
    "view": "exterior",
    "position": "0.4222885m 0.1142464m -0.0329701m",
    "normal": "-0.1029785 0.0700273 0.9922155"
  },
  {
    "id": "cochlea",
    "title": "Cochlea",
    "description": "The cochlea contains the sensory apparatus for hearing.",
    "view": "exterior",
    "position": "0.6378889m 0.0824394m 0.2261597m",
    "normal": "0.0350165 -0.0066182 0.9993649"
  },
  {
    "id": "vestibule",
    "title": "Vestibule and semicircular canals",
    "description": "These inner-ear structures support balance.",
    "view": "exterior",
    "position": "0.4578513m 0.2955437m -0.1919528m",
    "normal": "-0.1269402 -0.1775239 0.9758952"
  },
  {
    "id": "vestibulocochlear-nerve",
    "title": "Vestibulocochlear nerve",
    "description": "Carries hearing and balance signals toward the brain.",
    "view": "exterior",
    "position": "1.2174450m 0.0861778m 0.0892339m",
    "normal": "0.1605033 -0.0088052 0.9869961"
  }
]
} satisfies Record<string, readonly AnatomyStructure[]>;
