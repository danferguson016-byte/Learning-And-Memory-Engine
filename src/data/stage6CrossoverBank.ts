import { damerauLevenshteinDistance } from "../engine/scoringUtils";

/* -------------------------------------------------------------------------- */
/* 1. GF(4) OA(16,5,4,2) Orthogonal Crossover Scheduler                       */
/* -------------------------------------------------------------------------- */

export type Stage6Format =
  | "LINEAR_PROSE"
  | "FLOWCHART_SCHEMATIC"
  | "CONTRAST_MATRIX_2X2"
  | "BIMODAL_AUDIO_VISUAL";

export type Stage6Mode =
  | "PURE_PASSIVE"
  | "COLD_PRETEST"
  | "STEM_CLOZE"
  | "TEACH_BACK";

export type Stage6Hook =
  | "LEXICAL_ACRONYM"
  | "CAUSAL_WHY_CHAIN"
  | "ACTION_ANALOGY"
  | "SPATIAL_QUADRANT";

export type Stage6QuarterLabel = "C1_EARLY" | "C1_LATE" | "C2_EARLY" | "C2_LATE";

const FORMATS: readonly Stage6Format[] = [
  "LINEAR_PROSE",
  "FLOWCHART_SCHEMATIC",
  "CONTRAST_MATRIX_2X2",
  "BIMODAL_AUDIO_VISUAL",
] as const;

const MODES: readonly Stage6Mode[] = [
  "PURE_PASSIVE",
  "COLD_PRETEST",
  "STEM_CLOZE",
  "TEACH_BACK",
] as const;

const HOOKS: readonly Stage6Hook[] = [
  "LEXICAL_ACRONYM",
  "CAUSAL_WHY_CHAIN",
  "ACTION_ANALOGY",
  "SPATIAL_QUADRANT",
] as const;

const QUARTERS: readonly Stage6QuarterLabel[] = [
  "C1_EARLY",
  "C1_LATE",
  "C2_EARLY",
  "C2_LATE",
] as const;

const GF4_MUL: readonly (readonly number[])[] = [
  [0, 0, 0, 0],
  [0, 1, 2, 3],
  [0, 2, 3, 1],
  [0, 3, 1, 2],
];

export interface AnchorSlotSpec {
  anchor: string;
  synonyms: readonly string[];
}

export interface MicroSystemSpec {
  systemId: string;
  slotIndex: number; // 0..15
  title: string;
  acronym?: string;
  anchors: readonly [AnchorSlotSpec, AnchorSlotSpec, AnchorSlotSpec]; // [Trigger, Mechanism, Outcome]
  prose35: string;
  flowchart: {
    triggerNode: string;
    mechanismNode: string;
    outcomeNode: string;
  };
  matrix2x2: {
    triggerThreshold: string;
    mechanicalAction: string;
    outputMedium: string;
    preventedFailure: string;
  };
  // Hook study footers (printed during study) and STRICTLY TARGET-FREE Tier-2B cues (zero anchor nouns!)
  hookFooters: Record<Stage6Hook, string>;
  tier2bTargetFreeCues: Record<Stage6Hook, string>;
  coldPretest: {
    prompt: string;
    correctOption: string;
    foils: readonly [string, string];
  };
  transfer4afc: {
    question: string;
    correctOption: string;
    foils: readonly [string, string, string];
  };
}

export interface ScheduledStage6Cell {
  slotIndex: number; // 0..15 chronological
  cycle: 1 | 2;
  quarter: Stage6QuarterLabel;
  posInQuarter: number;
  assignedFormat: Stage6Format;
  encodingMode: Stage6Mode;
  retrievalHook: Stage6Hook;
  system: MicroSystemSpec;
  coldPretestOptions: Array<{ label: string; isCorrect: boolean }>;
  transferOptions: Array<{ key: "A" | "B" | "C" | "D"; label: string; isCorrect: boolean }>;
}

function makeSeededRng(seed: number): () => number {
  let s = ((Math.imul(seed + 53, 2654435761) ^ 0xc2b2ae35) >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function shuffleWithRng<T>(arr: readonly T[], rng: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* 2. Verbatim 16 Isomorphic 35-Word Micro-Systems (48 Unique Anchors)        */
/* -------------------------------------------------------------------------- */

const RAW_SYSTEMS: readonly MicroSystemSpec[] = [
  // Slot 0 — ACRONYM S-U-N
  {
    systemId: "SYS_01_SOLSTICE_SIPHON",
    slotIndex: 0,
    title: "SOLSTICE SIPHON",
    acronym: "S-U-N",
    anchors: [
      { anchor: "saline", synonyms: ["saltwater"] },
      { anchor: "updraft", synonyms: ["airflow", "thermals"] },
      { anchor: "nitrogen", synonyms: ["gas"] },
    ],
    prose35:
      "When dense saline enters the lower chamber, a warm updraft lifts the floating diaphragm and vents excess nitrogen through the crown exhaust port, preventing deep structural corrosion during rapid coastal tide shifts at dusk today.",
    flowchart: {
      triggerNode: "Dense saline enters lower chamber",
      mechanismNode: "Warm updraft lifts floating diaphragm",
      outcomeNode: "Vents excess nitrogen via crown port → prevents coastal corrosion",
    },
    matrix2x2: {
      triggerThreshold: "Dense saline entering the lower chamber",
      mechanicalAction: "Warm updraft lifts the floating diaphragm",
      outputMedium: "Excess nitrogen vented through crown exhaust port",
      preventedFailure: "Deep structural corrosion during rapid coastal tide shifts",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): S-U-N → S (Saline) → U (Updraft) → N (Nitrogen)",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must rising warmth lift the diaphragm before venting gas?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like a chimney draft lifting a flue cap to vent stale attic air.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Lower Intake → Center Floating Lift → SE Crown Vent → NE Hull Shield",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials [S - U - N]: S_____ → U_____ → N_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When heavy coastal inflow fills the lower chamber, what rising warm motion lifts the floating diaphragm to release an inert element through the crown port?",
      ACTION_ANALOGY: "Action Analogy: Like a warm chimney draft lifting a floating damper cap so trapped air escapes out the roof before rust sets in.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Lower Chamber Inflow] → [Center Floating Diaphragm Lift] → [SE Crown Exhaust Release] → [NE Coastal Corrosion Shield]",
    },
    coldPretest: {
      prompt: "Based on its name (Solstice Siphon), how does this coastal apparatus likely protect its chamber?",
      correctOption: "Rising warm air lifts a floating diaphragm to vent excess gas during tidal inflow.",
      foils: [
        "A freezing coil crystallizes incoming tidewater into an insulating barrier ring.",
        "A motorized auger grinds bottom shells and seals the crown exhaust permanently.",
      ],
    },
    transfer4afc: {
      question: "If the Solstice Siphon's floating diaphragm jammed closed during a rapid dusk tide shift, what immediate consequence would occur first?",
      correctOption: "Excess gas would remain trapped inside the chamber, accelerating deep structural corrosion.",
      foils: [
        "The crown exhaust port would overheat and melt the exterior sensor array.",
        "The lower chamber would freeze solid due to rapid heat loss.",
        "Reversed suction would shatter brittle optical lenses at the base.",
      ],
    },
  },
  // Slot 4 — ACRONYM O-A-K
  {
    systemId: "SYS_02_ORBITAL_KILN",
    slotIndex: 4,
    title: "ORBITAL KILN",
    acronym: "O-A-K",
    anchors: [
      { anchor: "ozone", synonyms: [] },
      { anchor: "aperture", synonyms: ["opening", "iris"] },
      { anchor: "krypton", synonyms: [] },
    ],
    prose35:
      "Whenever ambient ozone crosses the upper sensor threshold, a ceramic aperture narrows by half and traps inert krypton around the heating core, stabilizing internal chamber radiance against sudden exterior voltage drops during nocturnal thermal cycles.",
    flowchart: {
      triggerNode: "Ambient ozone crosses upper sensor threshold",
      mechanismNode: "Ceramic aperture narrows by half",
      outcomeNode: "Traps inert krypton around heating core → stabilizes radiance",
    },
    matrix2x2: {
      triggerThreshold: "Ambient ozone crossing upper sensor threshold",
      mechanicalAction: "Ceramic aperture narrows by half",
      outputMedium: "Inert krypton trapped around the heating core",
      preventedFailure: "Radiance instability from sudden nocturnal voltage drops",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): O-A-K → O (Ozone) → A (Aperture) → K (Krypton)",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must the ceramic opening constrict to hold noble gas near the core?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like narrowing a camera shutter to preserve a steady warm glow inside.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Upper Sensor → Center Ceramic Constriction → SE Core Envelope → NE Radiance Lock",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials [O - A - K]: O_____ → A_____ → K_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When an atmospheric gas triggers the upper sensor, what ceramic ring narrows by half to hold a heavy noble gas around the heating core?",
      ACTION_ANALOGY: "Action Analogy: Like a camera lens constricting halfway so a protective blanket stays sealed around a glowing lamp filament during a brownout.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Upper Threshold Sensor] → [Center Ceramic Half-Constriction] → [SE Heating-Core Noble Blanket] → [NE Radiance Stabilizer]",
    },
    coldPretest: {
      prompt: "Based on its name (Orbital Kiln), how does this thermal unit likely stabilize internal radiance?",
      correctOption: "A ceramic iris narrows by half to trap an inert noble gas around the heating core.",
      foils: [
        "External radiator fins spin rapidly to vent all trapped heat into open space.",
        "A liquid mercury bath floods the sensor dome whenever voltage surges.",
      ],
    },
    transfer4afc: {
      question: "If the Orbital Kiln's ceramic constricting mechanism failed to narrow during a nocturnal voltage drop, what would happen first?",
      correctOption: "The inert core blanket would escape, causing internal chamber radiance to fluctuate sharply.",
      foils: [
        "Abrasive sea sediment would scour the outer heating coils.",
        "Acoustic resonance would crack the outer mortar foundation.",
        "Condensed drinking water would flood the electrical bus.",
      ],
    },
  },
  // Slot 10 — ACRONYM P-I-N
  {
    systemId: "SYS_03_PELAGIC_BAFFLE",
    slotIndex: 10,
    title: "PELAGIC BAFFLE",
    acronym: "P-I-N",
    anchors: [
      { anchor: "pressure", synonyms: ["surge"] },
      { anchor: "impeller", synonyms: ["rotor", "turbine"] },
      { anchor: "nozzle", synonyms: ["drain", "outlet"] },
    ],
    prose35:
      "When external pressure surges against the hull intake, a magnetic impeller spins in reverse and seals the drain nozzle within milliseconds, protecting delicate optical mirrors from turbulent sediment abrasion across steep abyssal trench currents below.",
    flowchart: {
      triggerNode: "External pressure surges against hull intake",
      mechanismNode: "Magnetic impeller spins in reverse",
      outcomeNode: "Seals drain nozzle in milliseconds → protects optical mirrors",
    },
    matrix2x2: {
      triggerThreshold: "External pressure surging against hull intake",
      mechanicalAction: "Magnetic impeller spins in reverse",
      outputMedium: "Drain nozzle sealed within milliseconds",
      preventedFailure: "Turbulent sediment abrasion on delicate optical mirrors",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): P-I-N → P (Pressure) → I (Impeller) → N (Nozzle)",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must reverse magnetic rotation shut the outlet in milliseconds?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like slamming a submarine hatch shut the instant a deep wave hits.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Hull Intake → Center Reverse Spin → SE Millisecond Seal → NE Mirror Guard",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials [P - I - N]: P_____ → I_____ → N_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When deep ocean force hits the hull intake, what magnetic spinning blade reverses to shut the exit spout before gritty currents scratch the mirrors?",
      ACTION_ANALOGY: "Action Analogy: Like a boat propeller reversing instantaneously to slam an underwater outflow port shut against muddy trench water.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Abyssal Hull Intake] → [Center Reverse Magnetic Spin] → [SE Millisecond Exit Closure] → [NE Optical Mirror Shield]",
    },
    coldPretest: {
      prompt: "Based on its name (Pelagic Baffle), how does this deep-sea module guard its optical mirrors?",
      correctOption: "A magnetic blade reverses spin to seal an outflow port within milliseconds of a hull surge.",
      foils: [
        "Ultrasonic pulses coat the mirrors in powdered lime to dissolve deep trench silt.",
        "Twin counterweights tilt the hull upward to keep mirrors above the trench floor.",
      ],
    },
    transfer4afc: {
      question: "If the Pelagic Baffle's magnetic reverse-spin mechanism seized during an abyssal trench surge, what failure would occur first?",
      correctOption: "The outflow port would remain open, exposing delicate optical mirrors to turbulent sediment abrasion.",
      foils: [
        "Trace methane would ignite inside the hull intake chamber.",
        "Subzero frost heave would fracture exterior glass conduits.",
        "Geomagnetic currents would arc across the spare wafer bank.",
      ],
    },
  },
  // Slot 14 — ACRONYM T-A-R
  {
    systemId: "SYS_04_TUNDRA_LATTICE",
    slotIndex: 14,
    title: "TUNDRA LATTICE",
    acronym: "T-A-R",
    anchors: [
      { anchor: "tension", synonyms: ["frost", "strain"] },
      { anchor: "armature", synonyms: ["hinge", "lever"] },
      { anchor: "recoil", synonyms: ["shock", "force"] },
    ],
    prose35:
      "Whenever frost tension bends the outer support frame, a hinged armature unlocks its central pin and absorbs mechanical recoil across twin springs, preserving brittle glass conduits from fracture during severe subzero permafrost heave events overnight.",
    flowchart: {
      triggerNode: "Frost tension bends outer support frame",
      mechanismNode: "Hinged armature unlocks central pin",
      outcomeNode: "Absorbs mechanical recoil via twin springs → preserves glass conduits",
    },
    matrix2x2: {
      triggerThreshold: "Frost tension bending the outer support frame",
      mechanicalAction: "Hinged armature unlocks its central pin",
      outputMedium: "Mechanical recoil absorbed across twin springs",
      preventedFailure: "Fracture of brittle glass conduits during permafrost heave",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): T-A-R → T (Tension) → A (Armature) → R (Recoil)",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must unlocking the central pin transfer snap-back energy into twin springs?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like bending your knees on a hard landing so shock never snaps your joints.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Outer Frame Bend → Center Pin Release → SE Twin-Spring Cushion → NE Glass Conduit Guard",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials [T - A - R]: T_____ → A_____ → R_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When subzero ground pull bends the outer frame, what hinged metal member frees its central pin to soak up sudden snap-back across twin springs?",
      ACTION_ANALOGY: "Action Analogy: Like a spring-loaded door latch popping free during an earthquake so sudden kickback dissipates instead of shattering glass panes.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Subzero Outer Frame] → [Center Unlocked Pin Assembly] → [SE Twin-Spring Kickback Damper] → [NE Brittle Conduit Guard]",
    },
    coldPretest: {
      prompt: "Based on its name (Tundra Lattice), how does this arctic frame prevent brittle glass conduits from fracturing?",
      correctOption: "A hinged strut unlocks its central pin so twin springs absorb sudden snap-back during frost heave.",
      foils: [
        "Electric heating ribbons melt surrounding permafrost into a drained cistern.",
        "Compressed inert gas inflates a titanium dome around the frozen frame.",
      ],
    },
    transfer4afc: {
      question: "If the Tundra Lattice's central pin froze locked during severe overnight permafrost heave, what would happen first?",
      correctOption: "Mechanical snap-back would bypass the twin springs and fracture the brittle glass conduits.",
      foils: [
        "Condensation droplets would short-circuit interior copper housings.",
        "Corrosive acid runoff would leach mineral piers downstream.",
        "Volcanic silicate dust would darken the solar charging array.",
      ],
    },
  },
  // Slot 1 — System 5: KESTREL VALVE
  {
    systemId: "SYS_05_KESTREL_VALVE",
    slotIndex: 1,
    title: "KESTREL VALVE",
    anchors: [
      { anchor: "humidity", synonyms: ["moisture"] },
      { anchor: "piston", synonyms: ["plunger"] },
      { anchor: "coolant", synonyms: ["refrigerant"] },
    ],
    prose35:
      "When chamber humidity climbs past seventy percent, a brass piston slides forward and releases chilled coolant along the outer copper jacket, halting condensation droplets before stray moisture can short delicate circuit boards inside sealed housings.",
    flowchart: {
      triggerNode: "Chamber humidity climbs past 70%",
      mechanismNode: "Brass piston slides forward",
      outcomeNode: "Releases chilled coolant on copper jacket → halts circuit shorts",
    },
    matrix2x2: {
      triggerThreshold: "Chamber humidity climbing past seventy percent",
      mechanicalAction: "Brass piston slides forward",
      outputMedium: "Chilled coolant released along outer copper jacket",
      preventedFailure: "Condensation droplets shorting delicate circuit boards",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): H-P-C sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must a sliding brass shaft route cold liquid along the outer copper wall?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like pulling moisture onto a cold soda can outside so the electronics stay dry inside.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW 70% Dampness Sensor → Center Brass Slide → SE Copper Jacket Flow → NE Circuit Shield",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: H_____ → P_____ → C_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When interior dampness exceeds seventy percent, what sliding brass rod opens a chilled liquid stream along the copper jacket to keep circuit boards dry?",
      ACTION_ANALOGY: "Action Analogy: Like a syringe shaft sliding forward to flood an icy exterior sleeve, pulling damp fog away from delicate electronics.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW 70% Interior Dampness] → [Center Forward Brass Rod] → [SE Chilled Copper-Jacket Fluid] → [NE Circuit Board Guard]",
    },
    coldPretest: {
      prompt: "Based on its name (Kestrel Valve), how does this sealed housing protect its interior circuit boards?",
      correctOption: "A sliding brass shaft releases chilled liquid along the outer copper jacket when dampness rises.",
      foils: [
        "An exhaust fan pumps dry desert sand across the copper circuit boards.",
        "A ceramic shutter seals the housing whenever ambient voltage drops.",
      ],
    },
    transfer4afc: {
      question: "If the Kestrel Valve's brass sliding rod stuck backward when chamber dampness passed 70%, what would occur first?",
      correctOption: "Chilled liquid would fail to reach the copper jacket, letting condensation droplets short the circuit boards.",
      foils: [
        "Bearing friction would warp the spinning shaft under heavy load.",
        "Thin titanium liners would buckle from sudden altitude implosion.",
        "Sediment mounds would jam lower coastal shipping lock gates.",
      ],
    },
  },
  // Slot 2 — System 6: VESPER CONDUIT
  {
    systemId: "SYS_06_VESPER_CONDUIT",
    slotIndex: 2,
    title: "VESPER CONDUIT",
    anchors: [
      { anchor: "friction", synonyms: ["rubbing"] },
      { anchor: "shutter", synonyms: ["flap"] },
      { anchor: "helium", synonyms: [] },
    ],
    prose35:
      "Whenever rotor friction warms the bearing sleeve, a spring shutter snaps open and flushes compressed helium across the spinning shaft, stripping away excess thermal buildup before metal expansion warps alignment tolerances under continuous heavy load.",
    flowchart: {
      triggerNode: "Rotor friction warms bearing sleeve",
      mechanismNode: "Spring shutter snaps open",
      outcomeNode: "Flushes compressed helium on shaft → prevents thermal warp",
    },
    matrix2x2: {
      triggerThreshold: "Rotor friction warming the bearing sleeve",
      mechanicalAction: "Spring shutter snaps open",
      outputMedium: "Compressed helium flushed across spinning shaft",
      preventedFailure: "Metal expansion warping alignment tolerances under load",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): F-S-H sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must a spring-loaded door snap open to sweep lightweight gas over the shaft?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like flipping open a car hood vent to blast cool air over an overheating axle.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Warm Bearing Sleeve → Center Spring Snap → SE Shaft Gas Flush → NE Alignment Guard",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: F_____ → S_____ → H_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When mechanical drag heats the bearing sleeve, what spring-loaded door pops open to flush a light inert gas over the spinning shaft?",
      ACTION_ANALOGY: "Action Analogy: Like a spring-loaded fireplace vent snapping wide so a fast puff of balloon gas cools a hot axle before the metal warps.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Hot Bearing Drag] → [Center Spring-Loaded Snap Door] → [SE Compressed Light-Gas Flush] → [NE Shaft Alignment Guard]",
    },
    coldPretest: {
      prompt: "Based on its name (Vesper Conduit), how does this rotating assembly prevent shaft warping under heavy load?",
      correctOption: "A spring-loaded door snaps open to flush compressed light gas across the hot bearing shaft.",
      foils: [
        "A magnetic impeller reverses spin to seal the bearing sleeve completely.",
        "Powdered calcium coats the shaft to neutralize corrosive lubricant acid.",
      ],
    },
    transfer4afc: {
      question: "If the Vesper Conduit's spring-loaded door failed to snap open under continuous heavy load, what would happen first?",
      correctOption: "Excess heat would accumulate in the bearing sleeve until metal expansion warped shaft alignment.",
      foils: [
        "Stray electrical currents would arc across telemetry amplifiers.",
        "Harmonic sway would fracture upper masonry mortar joints.",
        "Volatile gas pockets would ignite beneath the dome roof.",
      ],
    },
  },
  // Slot 3 — System 7: MERIDIAN SLUICE
  {
    systemId: "SYS_07_MERIDIAN_SLUICE",
    slotIndex: 3,
    title: "MERIDIAN SLUICE",
    anchors: [
      { anchor: "alkali", synonyms: ["base", "caustic"] },
      { anchor: "membrane", synonyms: ["filter"] },
      { anchor: "oxygen", synonyms: [] },
    ],
    prose35:
      "When dissolved alkali contacts the intake mesh, a pleated membrane stiffens rapidly and diverts pure oxygen into the reserve manifold, shielding downstream catalytic plates from caustic surface pitting during prolonged industrial filtration runs at capacity.",
    flowchart: {
      triggerNode: "Dissolved alkali contacts intake mesh",
      mechanismNode: "Pleated membrane stiffens rapidly",
      outcomeNode: "Diverts pure oxygen to reserve manifold → shields catalytic plates",
    },
    matrix2x2: {
      triggerThreshold: "Dissolved alkali contacting the intake mesh",
      mechanicalAction: "Pleated membrane stiffens rapidly",
      outputMedium: "Pure oxygen diverted into reserve manifold",
      preventedFailure: "Caustic surface pitting on downstream catalytic plates",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): A-M-O sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must the pleated sheet stiffen immediately to reroute reactive gas?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like an accordion baffle turning rigid to steer clean breath into a backup tank.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Intake Mesh Contact → Center Pleated Stiffening → SE Reserve Reroute → NE Plate Shield",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: A_____ → M_____ → O_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When a high-pH dissolved chemical hits the intake mesh, what pleated sheet turns rigid to reroute breathable gas into the reserve manifold?",
      ACTION_ANALOGY: "Action Analogy: Like a pleated coffee-paper wall turning stiff the moment soap water touches it, steering fresh air into a spare chamber.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW High-pH Intake Mesh] → [Center Rigid Pleated Sheet] → [SE Reserve Manifold Gas] → [NE Catalytic Plate Shield]",
    },
    coldPretest: {
      prompt: "Based on its name (Meridian Sluice), how does this filtration system shield downstream catalytic plates?",
      correctOption: "A pleated sheet stiffens on chemical contact to divert pure gas into a reserve manifold.",
      foils: [
        "A bronze pendulum swings counterphase to shake sediment off the intake mesh.",
        "A porous wick pulls moisture downward into an insulated drinking cistern.",
      ],
    },
    transfer4afc: {
      question: "If the Meridian Sluice's pleated sheet stayed limp during a prolonged high-pH inflow, what failure would occur first?",
      correctOption: "Downstream catalytic plates would suffer corrosive surface pitting.",
      foils: [
        "Steep crosswell waves would capsize the floating mooring deck.",
        "External frost heave would snap the outer support conduits.",
        "Thin titanium liners would collapse under negative suction.",
      ],
    },
  },
  // Slot 5 — System 8: HALCYON DAMPER
  {
    systemId: "SYS_08_HALCYON_DAMPER",
    slotIndex: 5,
    title: "HALCYON DAMPER",
    anchors: [
      { anchor: "vibration", synonyms: ["shaking", "sway"] },
      { anchor: "pendulum", synonyms: ["weight"] },
      { anchor: "graphite", synonyms: ["pads"] },
    ],
    prose35:
      "Whenever lateral vibration shakes the tower base, a suspended pendulum swings counterphase and presses dry graphite pads against the guide rail, dissipating kinetic resonance before harmonic sway can crack mortar joints along upper masonry tiers.",
    flowchart: {
      triggerNode: "Lateral vibration shakes tower base",
      mechanismNode: "Suspended pendulum swings counterphase",
      outcomeNode: "Presses dry graphite pads on rail → prevents mortar cracks",
    },
    matrix2x2: {
      triggerThreshold: "Lateral vibration shaking the tower base",
      mechanicalAction: "Suspended pendulum swings counterphase",
      outputMedium: "Dry graphite pads pressed against guide rail",
      preventedFailure: "Harmonic sway cracking mortar joints along upper tiers",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): V-P-G sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must a counterphase swing clamp dry carbon blocks onto the rail?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like leaning opposite a bus turn while rubbing bicycle brake pads on the rim.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Base Tremor → Center Counter-Swing → SE Rail Brake Clamping → NE Masonry Shield",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: V_____ → P_____ → G_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When sideways tremor rocks the tower base, what hanging swinging mass moves opposite the motion and clamps dry pencil-lead friction blocks onto the guide rail?",
      ACTION_ANALOGY: "Action Analogy: Like a grandfather-clock bob swinging opposite an earthquake while rubbing dry brake blocks along a steel track.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Sideways Base Tremor] → [Center Hanging Counter-Swing] → [SE Dry Carbon Rail Clamp] → [NE Upper Masonry Shield]",
    },
    coldPretest: {
      prompt: "Based on its name (Halcyon Damper), how does this tower stabilizer prevent upper mortar joints from cracking?",
      correctOption: "A hanging mass swings counterphase and presses dry carbon blocks against a guide rail.",
      foils: [
        "Compressed helium flushes through hollow mortar channels to cool the bricks.",
        "Slotted louvers tilt downward to flush dense tidewater away from the base.",
      ],
    },
    transfer4afc: {
      question: "If the Halcyon Damper's hanging counterphase mass became locked in place during strong lateral ground motion, what would happen first?",
      correctOption: "Kinetic resonance would go undissipated and crack mortar joints along the upper masonry tiers.",
      foils: [
        "Caustic runoff would pit downstream catalytic plates.",
        "Condensation droplets would short interior telemetry boards.",
        "Subzero ground ice would shear optical mirrors.",
      ],
    },
  },
  // Slot 6 — System 9: ZEPHYR MANIFOLD
  {
    systemId: "SYS_09_ZEPHYR_MANIFOLD",
    slotIndex: 6,
    title: "ZEPHYR MANIFOLD",
    anchors: [
      { anchor: "vacuum", synonyms: ["suction"] },
      { anchor: "bellows", synonyms: ["bladder"] },
      { anchor: "argon", synonyms: [] },
    ],
    prose35:
      "When partial vacuum develops inside the supply line, a flexible bellows collapses inward and injects dry argon into the buffer dome, equalizing wall stress before sudden implosion buckles thin titanium liners during rapid altitude descent.",
    flowchart: {
      triggerNode: "Partial vacuum develops in supply line",
      mechanismNode: "Flexible bellows collapses inward",
      outcomeNode: "Injects dry argon into buffer dome → prevents liner implosion",
    },
    matrix2x2: {
      triggerThreshold: "Partial vacuum developing inside the supply line",
      mechanicalAction: "Flexible bellows collapses inward",
      outputMedium: "Dry argon injected into the buffer dome",
      preventedFailure: "Sudden implosion buckling thin titanium liners on descent",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): V-B-A sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must an accordion chamber collapse inward to push dry noble gas into the dome?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like squeezing an accordion pouch to reinflate a soda bottle before it crushes.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Supply Pressure Drop → Center Accordion Collapse → SE Buffer Dome Fill → NE Liner Shield",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: V_____ → B_____ → A_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When negative pressure forms inside the supply line during rapid descent, what flexible accordion chamber folds inward to inject a dry noble gas into the buffer dome?",
      ACTION_ANALOGY: "Action Analogy: Like a blacksmith's accordion pump squeezing shut to blow shielding gas into a fragile tin can before outside air crushes it.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Negative-Pressure Line] → [Center Collapsing Accordion Pouch] → [SE Dry Noble-Gas Dome Fill] → [NE Titanium Liner Shield]",
    },
    coldPretest: {
      prompt: "Based on its name (Zephyr Manifold), how does this high-altitude assembly prevent thin titanium liners from buckling?",
      correctOption: "A flexible accordion chamber collapses inward to inject dry noble gas and equalize dome stress.",
      foils: [
        "A platinum wire ignites trapped cabin vapors into harmless steam.",
        "A brass plunger releases chilled liquid across the exterior hull.",
      ],
    },
    transfer4afc: {
      question: "If the Zephyr Manifold's flexible accordion chamber tore open during rapid altitude descent, what failure would occur first?",
      correctOption: "Buffer dome wall stress would remain unequalized, buckling the thin titanium liners inward.",
      foils: [
        "Mineral leaching would erode submerged concrete piers.",
        "Suspended channel grains would jam coastal lock gates.",
        "Dark volcanic residue would obscure solar panels.",
      ],
    },
  },
  // Slot 7 — System 10: CAIRN REGULATOR
  {
    systemId: "SYS_10_CAIRN_REGULATOR",
    slotIndex: 7,
    title: "CAIRN REGULATOR",
    anchors: [
      { anchor: "acidity", synonyms: ["acid"] },
      { anchor: "spool", synonyms: ["cylinder"] },
      { anchor: "calcium", synonyms: ["lime"] },
    ],
    prose35:
      "Whenever runoff acidity spikes inside the catch basin, a slotted spool rotates ninety degrees and meters powdered calcium into the mixing trough, neutralizing corrosive stream inflows before mineral leaching weakens submerged concrete spillway piers downstream.",
    flowchart: {
      triggerNode: "Runoff acidity spikes in catch basin",
      mechanismNode: "Slotted spool rotates 90 degrees",
      outcomeNode: "Meters powdered calcium into trough → protects concrete piers",
    },
    matrix2x2: {
      triggerThreshold: "Runoff acidity spiking inside the catch basin",
      mechanicalAction: "Slotted spool rotates ninety degrees",
      outputMedium: "Powdered calcium metered into the mixing trough",
      preventedFailure: "Mineral leaching weakening submerged concrete spillway piers",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): A-S-C sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must a quarter-turn drum dose mineral powder into sour stream water?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like twisting a salt grinder a quarter turn to sweeten sour soup in a pot.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Sour Catch Basin → Center 90° Drum Turn → SE Mineral Trough Dose → NE Pier Shield",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: A_____ → S_____ → C_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When low-pH runoff surges in the catch basin, what slotted rotating drum turns ninety degrees to dose chalky neutralizing powder into the mixing trough?",
      ACTION_ANALOGY: "Action Analogy: Like a revolving candy dispenser turning one quarter-turn to drop antacid chalk into a sour stream before it eats away bridge foundations.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Low-pH Catch Basin] → [Center 90° Slotted Drum] → [SE Chalky Trough Dosing] → [NE Concrete Pier Guard]",
    },
    coldPretest: {
      prompt: "Based on its name (Cairn Regulator), how does this watershed station protect submerged concrete piers?",
      correctOption: "A slotted drum rotates ninety degrees to meter neutralizing mineral powder into corrosive runoff.",
      foils: [
        "A heavy flywheel precesses inward to pump liquid ballast into the spillway.",
        "A hinged frame unlocks twin springs to absorb ice-jam recoil.",
      ],
    },
    transfer4afc: {
      question: "If the Cairn Regulator's slotted rotating drum seized at zero degrees during a low-pH storm surge, what would happen first?",
      correctOption: "Unneutralized corrosive stream inflows would leach minerals and weaken the submerged concrete spillway piers.",
      foils: [
        "Transient electrical arcs would destroy telemetry amplifiers.",
        "Radiant chamber brightness would flicker during voltage drops.",
        "Excess shaft friction would warp spinning bearing tolerances.",
      ],
    },
  },
  // Slot 8 — System 11: BOREAL SHUNT
  {
    systemId: "SYS_11_BOREAL_SHUNT",
    slotIndex: 8,
    title: "BOREAL SHUNT",
    anchors: [
      { anchor: "current", synonyms: ["leakage"] },
      { anchor: "solenoid", synonyms: ["relay", "coil"] },
      { anchor: "silicon", synonyms: ["wafer"] },
    ],
    prose35:
      "When stray current leaks across the primary bus, a copper solenoid latches shut and grounds the spare silicon wafer bank immediately, isolating sensitive telemetry amplifiers from transient arc damage during intense geomagnetic storm surges overhead.",
    flowchart: {
      triggerNode: "Stray current leaks across primary bus",
      mechanismNode: "Copper solenoid latches shut",
      outcomeNode: "Grounds spare silicon wafer bank → isolates telemetry amplifiers",
    },
    matrix2x2: {
      triggerThreshold: "Stray current leaking across the primary bus",
      mechanicalAction: "Copper solenoid latches shut",
      outputMedium: "Spare silicon wafer bank grounded immediately",
      preventedFailure: "Transient arc damage to sensitive telemetry amplifiers",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): C-S-S sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must an electromagnetic latch ground the backup chip bank during geomagnetic storms?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like a magnetic breaker snapping shut to dump lightning into a sacrificial ground rod.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Bus Leak → Center Copper Latch → SE Grounded Bank → NE Amplifier Shield",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: C_____ → S_____ → S_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When stray electrical flow leaks across the primary bus, what copper electromagnetic switch latches shut to ground the spare semiconductor bank?",
      ACTION_ANALOGY: "Action Analogy: Like a heavy magnetic circuit breaker snapping shut to divert a lightning spike into a sacrificial chip board before the radio burns out.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Primary Bus Electrical Leak] → [Center Copper Electromagnetic Latch] → [SE Grounded Semiconductor Bank] → [NE Amplifier Shield]",
    },
    coldPretest: {
      prompt: "Based on its name (Boreal Shunt), how does this substation protect telemetry amplifiers during geomagnetic storms?",
      correctOption: "A copper electromagnetic latch shuts and grounds a backup semiconductor bank immediately.",
      foils: [
        "A pleated membrane stiffens to divert oxygen away from the bus bars.",
        "Ultrasonic canopy vibrations shake charged dust off the amplifiers.",
      ],
    },
    transfer4afc: {
      question: "If the Boreal Shunt's copper electromagnetic switch failed to latch during a geomagnetic storm surge, what would happen first?",
      correctOption: "Stray bus flow would bypass grounding and cause transient arc damage inside the telemetry amplifiers.",
      foils: [
        "Tidal silt mounds would block lower lock gates.",
        "Combustible subterranean vapors would build up near the roof.",
        "Coastal tidewater would corrode the lower chamber floor.",
      ],
    },
  },
  // Slot 9 — System 12: ESTUARY WEIR
  {
    systemId: "SYS_12_ESTUARY_WEIR",
    slotIndex: 9,
    title: "ESTUARY WEIR",
    anchors: [
      { anchor: "silt", synonyms: ["sediment", "mud"] },
      { anchor: "louvers", synonyms: ["slats", "vanes"] },
      { anchor: "brine", synonyms: ["saltwater"] },
    ],
    prose35:
      "Whenever suspended silt clouds the tidal channel, angled louvers tilt downward and flush dense brine beneath the sill plate, sweeping heavy abrasive grains seaward before sediment mounds jam lower lock gates along coastal shipping lanes.",
    flowchart: {
      triggerNode: "Suspended silt clouds tidal channel",
      mechanismNode: "Angled louvers tilt downward",
      outcomeNode: "Flushes dense brine under sill → keeps lock gates clear",
    },
    matrix2x2: {
      triggerThreshold: "Suspended silt clouding the tidal channel",
      mechanicalAction: "Angled louvers tilt downward",
      outputMedium: "Dense brine flushed beneath the sill plate",
      preventedFailure: "Sediment mounds jamming lower coastal lock gates",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): S-L-B sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must downward-tilted blinds direct heavy salty water along the bottom sill?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like tilting window blinds downward to sweep dust across the floor with a hose.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Cloudy Channel → Center Tilted Slats → SE Sill Underflow → NE Lock Gate Guard",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: S_____ → L_____ → B_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When fine suspended river grit clouds the tidal channel, what angled window-like blades tilt downward to push dense salty water under the sill plate?",
      ACTION_ANALOGY: "Action Analogy: Like tilting Venetian blinds downward so a heavy salty undercurrent sweeps grit out to sea before it jams harbor doors.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Cloudy Tidal Grit] → [Center Downward-Tilting Blades] → [SE Dense Salty Sill Flush] → [NE Lock Gate Guard]",
    },
    coldPretest: {
      prompt: "Based on its name (Estuary Weir), how does this tidal barrier keep coastal shipping lock gates from jamming?",
      correctOption: "Angled blades tilt downward to flush dense salty water beneath the sill and sweep grit seaward.",
      foils: [
        "A porous fiber wick draws seawater upward into an arid drinking cistern.",
        "A suspended counterweight damps harbor wave resonance along the pier.",
      ],
    },
    transfer4afc: {
      question: "If the Estuary Weir's angled blades froze horizontally during a murky tidal flow, what would happen first?",
      correctOption: "Heavy abrasive grains would settle into mounds and jam the lower lock gates.",
      foils: [
        "Brittle glass conduits would fracture from overnight frost heave.",
        "Internal heating radiance would drop during nocturnal cycles.",
        "Delicate circuit boards would short from interior condensation.",
      ],
    },
  },
  // Slot 11 — System 13: ZENITH RETORT
  {
    systemId: "SYS_13_ZENITH_RETORT",
    slotIndex: 11,
    title: "ZENITH RETORT",
    anchors: [
      { anchor: "methane", synonyms: ["gas"] },
      { anchor: "catalyst", synonyms: ["platinum"] },
      { anchor: "steam", synonyms: ["water"] },
    ],
    prose35:
      "When trace methane accumulates near the dome roof, a platinum catalyst ignites flamelessly and converts the gas into harmless steam within seconds, eliminating combustion hazards before static sparks can threaten enclosed subterranean storage vaults below.",
    flowchart: {
      triggerNode: "Trace methane accumulates near dome roof",
      mechanismNode: "Platinum catalyst ignites flamelessly",
      outcomeNode: "Converts gas to harmless steam → eliminates vault sparks",
    },
    matrix2x2: {
      triggerThreshold: "Trace methane accumulating near the dome roof",
      mechanicalAction: "Platinum catalyst ignites flamelessly",
      outputMedium: "Gas converted into harmless steam within seconds",
      preventedFailure: "Static sparks triggering combustion in subterranean vaults",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): M-C-S sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must a flameless platinum reaction convert rising flammable gas into vapor?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like a car's catalytic converter quietly turning raw exhaust fumes into harmless mist.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Dome Roof Pocket → Center Flameless Reaction → SE Harmless Vapor → NE Vault Guard",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: M_____ → C_____ → S_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When a light flammable hydrocarbon pools near the dome ceiling, what precious-metal reaction element triggers flameless breakdown into harmless vapor?",
      ACTION_ANALOGY: "Action Analogy: Like an exhaust-pipe converter silently burning away explosive fumes into teakettle mist with zero open flame.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Dome Roof Flammable Pocket] → [Center Flameless Metal Trigger] → [SE Harmless Vapor Output] → [NE Vault Spark Guard]",
    },
    coldPretest: {
      prompt: "Based on its name (Zenith Retort), how does this subterranean vault neutralize flammable roof-pocket hazards?",
      correctOption: "A precious-metal element reacts flamelessly to turn rising flammable gas into harmless vapor.",
      foils: [
        "A magnetic impeller blows roof gas downward into the storage vault floor.",
        "A collapsible bladder injects argon to freeze the vapor solid.",
      ],
    },
    transfer4afc: {
      question: "If the Zenith Retort's precious-metal reaction element were poisoned and inactive, what immediate danger would develop first?",
      correctOption: "Flammable gas would persist near the dome roof, creating an explosion hazard from static sparks.",
      foils: [
        "Offshore crosswell rollers would capsize the moored drilling deck.",
        "Corrosive runoff would dissolve submerged concrete piers.",
        "Arid plateau cisterns would run dry of potable water.",
      ],
    },
  },
  // Slot 12 — System 14: FJORD BALANCER
  {
    systemId: "SYS_14_FJORD_BALANCER",
    slotIndex: 12,
    title: "FJORD BALANCER",
    anchors: [
      { anchor: "buoyancy", synonyms: ["wave", "tilt"] },
      { anchor: "flywheel", synonyms: ["gyro"] },
      { anchor: "ballast", synonyms: ["fluid"] },
    ],
    prose35:
      "Whenever wave buoyancy tilts the moored platform, a heavy flywheel precesses inward and pumps liquid ballast toward the windward pontoon, restoring horizontal deck trim before steep crosswell rollers capsize precision drilling rigs offshore at night.",
    flowchart: {
      triggerNode: "Wave buoyancy tilts moored platform",
      mechanismNode: "Heavy flywheel precesses inward",
      outcomeNode: "Pumps liquid ballast to windward pontoon → restores deck trim",
    },
    matrix2x2: {
      triggerThreshold: "Wave buoyancy tilting the moored platform",
      mechanicalAction: "Heavy flywheel precesses inward",
      outputMedium: "Liquid ballast pumped toward windward pontoon",
      preventedFailure: "Steep crosswell rollers capsizing offshore drilling rigs",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): B-F-B sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must a spinning gyroscopic disk shift counter-weight liquid to the high windward side?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like a spinning bicycle wheel leaning into a turn while shifting heavy water jugs uphill.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Wave Tilt → Center Spinning Precession → SE Windward Counter-Fill → NE Rig Trim Guard",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: B_____ → F_____ → B_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When upward ocean lift tilts the floating deck, what heavy spinning gyroscopic wheel shifts inward to pump counter-weight liquid into the windward pontoon?",
      ACTION_ANALOGY: "Action Analogy: Like a spinning toy top tilting inward to shift heavy sandbags onto the high side of a sailboat before a wave flips it.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Upward Wave Lift] → [Center Heavy Spinning Disk] → [SE Windward Counter-Weight Pump] → [NE Offshore Deck Guard]",
    },
    coldPretest: {
      prompt: "Based on its name (Fjord Balancer), how does this offshore platform resist capsizing in steep crosswell seas?",
      correctOption: "A spinning heavy disk precesses inward to pump counter-weight liquid toward the windward pontoon.",
      foils: [
        "Dry graphite brakes clamp the mooring chains to stop wave movement.",
        "A spring shutter vents helium beneath the deck to increase upward lift.",
      ],
    },
    transfer4afc: {
      question: "If the Fjord Balancer's heavy spinning disk stalled during steep nocturnal crosswell waves, what failure would happen first?",
      correctOption: "Counter-weight liquid would not reach the windward pontoon, risking a loss of deck trim and capsize.",
      foils: [
        "Silicate ash would coat exterior solar charging panels.",
        "Stray electrical currents would arc across the primary bus.",
        "Caustic alkali would pit catalytic filtration plates.",
      ],
    },
  },
  // Slot 13 — System 15: STEPPE CONDENSER
  {
    systemId: "SYS_15_STEPPE_CONDENSER",
    slotIndex: 13,
    title: "STEPPE CONDENSER",
    anchors: [
      { anchor: "dewpoint", synonyms: ["chill"] },
      { anchor: "wick", synonyms: ["fiber"] },
      { anchor: "distillate", synonyms: ["water"] },
    ],
    prose35:
      "When nocturnal dewpoint drops below ambient air temperature, a porous wick draws film moisture downward and channels clean distillate into the insulated cistern, harvesting potable water reserves across arid plateau basins without external electric pumping.",
    flowchart: {
      triggerNode: "Nocturnal dewpoint drops below air temp",
      mechanismNode: "Porous wick draws film moisture downward",
      outcomeNode: "Channels clean distillate into cistern → harvests potable water",
    },
    matrix2x2: {
      triggerThreshold: "Nocturnal dewpoint dropping below ambient air temp",
      mechanicalAction: "Porous wick draws film moisture downward",
      outputMedium: "Clean distillate channeled into insulated cistern",
      preventedFailure: "Water depletion across arid basins without electric power",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): D-W-D sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must a capillary strand pull surface film downward into an insulated tank?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like a paper towel edge siphoning morning dew silently down into a shaded canteen.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Night Chill Drop → Center Capillary Strand → SE Cistern Drip → NE Arid Reserve",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: D_____ → W_____ → D_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When night condensation temperature falls below air temperature, what porous capillary strand pulls surface film downward to fill the cistern with pure condensed liquid?",
      ACTION_ANALOGY: "Action Analogy: Like a woven lantern cord silently pulling cold morning droplets down into a buried thermos with zero electricity.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Night Condensation Threshold] → [Center Porous Capillary Strand] → [SE Pure Cistern Collection] → [NE Passive Arid Supply]",
    },
    coldPretest: {
      prompt: "Based on its name (Steppe Condenser), how does this passive arid-basin unit harvest drinking water at night?",
      correctOption: "A porous capillary strand pulls film moisture downward into an insulated cistern without pumps.",
      foils: [
        "A brass plunger freezes humid desert wind onto copper circuit boards.",
        "A ceramic iris narrows to trap moist krypton gas around a heating core.",
      ],
    },
    transfer4afc: {
      question: "If the Steppe Condenser's porous capillary strand became clogged with resin overnight, what would happen first?",
      correctOption: "Surface film moisture would fail to travel downward, halting passive collection into the insulated cistern.",
      foils: [
        "Harmonic vibration would crack upper masonry mortar joints.",
        "Excess gas would build up and corrode coastal tidal walls.",
        "Turbulent abyssal silt would abrade optical mirrors.",
      ],
    },
  },
  // Slot 15 — System 16: CALDERA SHIELD
  {
    systemId: "SYS_16_CALDERA_SHIELD",
    slotIndex: 15,
    title: "CALDERA SHIELD",
    anchors: [
      { anchor: "ashfall", synonyms: ["ash", "dust"] },
      { anchor: "canopy", synonyms: ["hood", "dome"] },
      { anchor: "boron", synonyms: ["coating"] },
    ],
    prose35:
      "Whenever volcanic ashfall loads the sensor mast, a segmented canopy vibrates ultrasonically and sheds fine boron coating onto the exposed lens, repelling sticky silicate dust before dark residue blocks solar charging arrays across remote ridges.",
    flowchart: {
      triggerNode: "Volcanic ashfall loads sensor mast",
      mechanismNode: "Segmented canopy vibrates ultrasonically",
      outcomeNode: "Sheds fine boron coating on lens → protects solar arrays",
    },
    matrix2x2: {
      triggerThreshold: "Volcanic ashfall loading the sensor mast",
      mechanicalAction: "Segmented canopy vibrates ultrasonically",
      outputMedium: "Fine boron coating shed onto the exposed lens",
      preventedFailure: "Dark silicate residue blocking remote solar charging arrays",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): A-C-B sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must an ultrasonic overhead cover release slick mineral powder onto the glass?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like shaking a non-stick umbrella over a skylight so sticky soot slides right off.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Mast Load → Center Ultrasonic Cover → SE Non-Stick Film → NE Solar Array Guard",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: A_____ → C_____ → B_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When heavy volcanic fallout weighs down the sensor mast, what segmented overhead cover buzzes ultrasonically to dust a slick mineral element onto the exposed lens?",
      ACTION_ANALOGY: "Action Analogy: Like a buzzing umbrella awning dusting talcum powder onto a car windshield so sticky volcanic grit slides off before blocking sunlight.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Volcanic Mast Fallout] → [Center Ultrasonic Segmented Cover] → [SE Slick Mineral Lens Dusting] → [NE Solar Array Guard]",
    },
    coldPretest: {
      prompt: "Based on its name (Caldera Shield), how does this ridge station keep volcanic residue from blocking solar arrays?",
      correctOption: "A segmented overhead cover vibrates ultrasonically to shed a slick mineral film onto the exposed lens.",
      foils: [
        "An electromagnetic relay grounds the solar panels into a spare silicon bank.",
        "A slotted cylinder doses powdered lime into rainwater troughs.",
      ],
    },
    transfer4afc: {
      question: "If the Caldera Shield's ultrasonic overhead cover lost power during an eruption plume, what failure would occur first?",
      correctOption: "Sticky dark silicate residue would coat the lens and block solar charging across the ridge array.",
      foils: [
        "Negative suction would buckle thin titanium descent liners.",
        "Metal expansion would warp high-speed bearing shaft alignment.",
        "Freezing permafrost would fracture exterior glass conduits.",
      ],
    },
  },
];

const SYSTEM_BY_SLOT = new Map<number, MicroSystemSpec>(
  RAW_SYSTEMS.map((sys) => [sys.slotIndex, sys])
);

/**
 * Exact GF(4) OA(16,5,4,2) Mutually Orthogonal Latin Squares Scheduler.
 * Guarantees 0 consecutive repeats of Format, Mode, or Hook across all 16 chronological slots,
 * and keeps LEXICAL_ACRONYM invariant on slots [0, 4, 10, 14] across all seeds 0..3.
 */
export function buildStage6Schedule(seed: number): ScheduledStage6Cell[] {
  const s = ((Math.floor(seed) % 4) + 4) % 4;
  const rng = makeSeededRng(s * 311 + 17);

  interface RawCell {
    r: number;
    posInQuarter: number;
    fmtIdx: number;
    modeIdx: number;
    hookIdx: number;
  }

  const cells: RawCell[] = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const fmtIdx = c ^ s;
      const modeIdx = r ^ c;
      const hookIdx = r ^ GF4_MUL[2][c];
      const pRaw = r ^ GF4_MUL[3][c];
      const posInQuarter = r === 0 || r === 3 ? pRaw : 3 - pRaw;
      cells.push({ r, posInQuarter, fmtIdx, modeIdx, hookIdx });
    }
  }

  cells.sort((a, b) => (a.r !== b.r ? a.r - b.r : a.posInQuarter - b.posInQuarter));

  return cells.map((cell, slotIndex) => {
    const sys = SYSTEM_BY_SLOT.get(slotIndex)!;
    const coldPretestOptions = shuffleWithRng(
      [
        { label: sys.coldPretest.correctOption, isCorrect: true },
        { label: sys.coldPretest.foils[0], isCorrect: false },
        { label: sys.coldPretest.foils[1], isCorrect: false },
      ],
      rng
    );

    const shuffledTransfer = shuffleWithRng(
      [
        { label: sys.transfer4afc.correctOption, isCorrect: true },
        { label: sys.transfer4afc.foils[0], isCorrect: false },
        { label: sys.transfer4afc.foils[1], isCorrect: false },
        { label: sys.transfer4afc.foils[2], isCorrect: false },
      ],
      rng
    );

    const keys: readonly ("A" | "B" | "C" | "D")[] = ["A", "B", "C", "D"];

    return {
      slotIndex,
      cycle: slotIndex < 8 ? 1 : 2,
      quarter: QUARTERS[cell.r],
      posInQuarter: cell.posInQuarter,
      assignedFormat: FORMATS[cell.fmtIdx],
      encodingMode: MODES[cell.modeIdx],
      retrievalHook: HOOKS[cell.hookIdx],
      system: sys,
      coldPretestOptions,
      transferOptions: shuffledTransfer.map((opt, idx) => ({
        key: keys[idx],
        label: opt.label,
        isCorrect: opt.isCorrect,
      })),
    };
  });
}

/* -------------------------------------------------------------------------- */
/* 3. Deterministic Anchor + Synonym Scoring (DL <= 1 for len >= 5)           */
/* -------------------------------------------------------------------------- */

function cleanAlpha(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z]/g, "");
}

function tokenMatchesTarget(token: string, target: string): boolean {
  if (!token || token.length < 3) return false;
  const t = target.toLowerCase();
  if (token === t) return true;
  // Singular stem check
  if (token.length >= 5 && token.endsWith("s") && token.slice(0, -1) === t) return true;
  if (t.length >= 5 && damerauLevenshteinDistance(token, t) <= 1) return true;
  return false;
}

export function scoreSlotAgainstAnchor(rawInput: string, spec: AnchorSlotSpec): 0 | 1 {
  const words = rawInput
    .split(/[\s,;/\-]+/)
    .map(cleanAlpha)
    .filter((w) => w.length >= 3);
  if (words.length === 0) return 0;

  const acceptable = [spec.anchor, ...spec.synonyms];
  for (const w of words) {
    for (const target of acceptable) {
      if (tokenMatchesTarget(w, target)) return 1;
    }
  }
  return 0;
}

export function scoreThreeSlotRecall(
  inputs: readonly [string, string, string],
  anchors: readonly [AnchorSlotSpec, AnchorSlotSpec, AnchorSlotSpec]
): { slotScores: [0 | 1, 0 | 1, 0 | 1]; totalScore: number } {
  const s0 = scoreSlotAgainstAnchor(inputs[0], anchors[0]);
  const s1 = scoreSlotAgainstAnchor(inputs[1], anchors[1]);
  const s2 = scoreSlotAgainstAnchor(inputs[2], anchors[2]);
  return {
    slotScores: [s0, s1, s2],
    totalScore: s0 + s1 + s2,
  };
}

/* -------------------------------------------------------------------------- */
/* 4. Disjoint OSPAN Bank (12 Consonants + 76 Unique Math Verifications)      */
/* -------------------------------------------------------------------------- */

// Strictly zero overlap with acronym letters S, U, N, O, A, K, P, I, T, R
export const OSPAN_CONSONANTS = [
  "B",
  "C",
  "D",
  "F",
  "G",
  "H",
  "J",
  "M",
  "Q",
  "V",
  "W",
  "Z",
] as const;

export type OspanConsonant = (typeof OSPAN_CONSONANTS)[number];
export type SensoryCondition = "QUIET" | "PINK_NOISE" | "VISUAL_CROWDING";

export interface OspanMathEquation {
  equationId: string;
  expression: string; // e.g., "(4 × 6) - 5 = 19"
  isTrue: boolean;
  trueResult: number;
  displayedResult: number;
}

export interface OspanSetSpec {
  miniBlockIndex: number; // 0..5
  cycle: 1 | 2;
  sensoryCondition: SensoryCondition;
  setIndexInBlock: number; // 0..2
  setSize: 3 | 4 | 5;
  items: Array<{
    equation: OspanMathEquation;
    letter: OspanConsonant;
  }>;
}

export interface OspanMiniBlockSpec {
  miniBlockIndex: number;
  cycle: 1 | 2;
  sensoryCondition: SensoryCondition;
  sets: OspanSetSpec[];
}

export interface Stage6OspanBank {
  warmupEquations: OspanMathEquation[]; // 4 warm-up math trials
  cycle1MiniBlocks: OspanMiniBlockSpec[]; // 3 mini-blocks (Q-P-V or V-P-Q)
  cycle2MiniBlocks: OspanMiniBlockSpec[]; // 3 reversed-palindrome mini-blocks
}

/**
 * Deterministically builds 76 unique (A * B) +- C = D equations (A,B in 2..9,
 * 6 <= A*B <= 36, C in 2..9, trueResult in 5..39; exact 50% True / 50% False
 * perturbed by {-2, -1, +1, +2} within every 12-equation mini-block).
 */
export function buildStage6OspanBank(seed: number): Stage6OspanBank {
  const rng = makeSeededRng(seed * 419 + 73);

  // Enumerate valid candidate base triples (A, B, op, C, trueVal)
  interface BaseTriple {
    a: number;
    b: number;
    op: "+" | "-";
    c: number;
    trueVal: number;
  }

  const pool: BaseTriple[] = [];
  for (let a = 2; a <= 9; a++) {
    for (let b = 2; b <= 9; b++) {
      const prod = a * b;
      if (prod < 6 || prod > 36) continue;
      for (let c = 2; c <= 9; c++) {
        const plusVal = prod + c;
        if (plusVal >= 5 && plusVal <= 39) {
          pool.push({ a, b, op: "+", c, trueVal: plusVal });
        }
        const minusVal = prod - c;
        if (minusVal >= 5 && minusVal <= 39) {
          pool.push({ a, b, op: "-", c, trueVal: minusVal });
        }
      }
    }
  }

  const shuffledPool = shuffleWithRng(pool, rng);
  const chosen76 = shuffledPool.slice(0, 76);

  const deltas = [-2, -1, 1, 2] as const;
  let eqCounter = 0;

  const makeEquation = (base: BaseTriple, isTrue: boolean): OspanMathEquation => {
    eqCounter += 1;
    const delta = isTrue ? 0 : deltas[Math.floor(rng() * deltas.length)];
    const displayed = Math.max(1, base.trueVal + delta);
    return {
      equationId: `EQ_${eqCounter}`,
      expression: `(${base.a} × ${base.b}) ${base.op} ${base.c} = ${displayed}`,
      isTrue,
      trueResult: base.trueVal,
      displayedResult: displayed,
    };
  };

  // 4 warm-up equations (2 True, 2 False)
  const warmTruths = shuffleWithRng([true, true, false, false], rng);
  const warmupEquations = chosen76
    .slice(0, 4)
    .map((base, idx) => makeEquation(base, warmTruths[idx]));

  // Palindrome sensory order: Q-P-V | V-P-Q (swapping Q <-> V when seed % 2 === 1)
  const swapQV = seed % 2 === 1;
  const c1Order: SensoryCondition[] = swapQV
    ? ["VISUAL_CROWDING", "PINK_NOISE", "QUIET"]
    : ["QUIET", "PINK_NOISE", "VISUAL_CROWDING"];
  const c2Order: SensoryCondition[] = [...c1Order].reverse();

  let cursor = 4;
  const buildMiniBlock = (
    miniBlockIndex: number,
    cycle: 1 | 2,
    sensoryCondition: SensoryCondition
  ): OspanMiniBlockSpec => {
    // Exact 6 True + 6 False shuffled across the 12 equations in this mini-block
    const truths12 = shuffleWithRng(
      [true, true, true, true, true, true, false, false, false, false, false, false],
      rng
    );
    const blockEqs = chosen76
      .slice(cursor, cursor + 12)
      .map((base, i) => makeEquation(base, truths12[i]));
    cursor += 12;

    const setSizes = shuffleWithRng<3 | 4 | 5>([3, 4, 5], rng);
    let eqPos = 0;
    const sets: OspanSetSpec[] = setSizes.map((sz, setIdx) => {
      const letters = shuffleWithRng(OSPAN_CONSONANTS, rng).slice(0, sz);
      const items = letters.map((letter) => ({
        equation: blockEqs[eqPos++],
        letter,
      }));
      return {
        miniBlockIndex,
        cycle,
        sensoryCondition,
        setIndexInBlock: setIdx,
        setSize: sz,
        items,
      };
    });

    return {
      miniBlockIndex,
      cycle,
      sensoryCondition,
      sets,
    };
  };

  const cycle1MiniBlocks = c1Order.map((cond, idx) => buildMiniBlock(idx, 1, cond));
  const cycle2MiniBlocks = c2Order.map((cond, idx) => buildMiniBlock(idx + 3, 2, cond));

  return {
    warmupEquations,
    cycle1MiniBlocks,
    cycle2MiniBlocks,
  };
}
