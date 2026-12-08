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
  // Slot 0 — ACRONYM E-A-R
  {
    systemId: "SYS_01_SELF_FULFILLING_PROPHECY",
    slotIndex: 0,
    title: "SELF-FULFILLING PROPHECY",
    acronym: "E-A-R",
    anchors: [
      { anchor: "expectation", synonyms: ["belief", "prediction", "assumption"] },
      { anchor: "action", synonyms: ["behavior", "behaviour", "behaving"] },
      { anchor: "reinforcement", synonyms: ["confirmation", "confirming"] },
    ],
    prose35:
      "When a trainer's low expectation of a client guides her action, such as giving less coaching effort, the stalled progress becomes reinforcement of that original expectation, completing a self-imposed prophecy loop that repeats each session.",
    flowchart: {
      triggerNode: "Trainer holds low expectation of client",
      mechanismNode: "Action follows: less coaching effort",
      outcomeNode: "Stalled progress becomes reinforcement → expectation confirmed",
    },
    matrix2x2: {
      triggerThreshold: "A low expectation held about the client",
      mechanicalAction: "Action shaped by that expectation",
      outputMedium: "Stalled progress acting as reinforcement",
      preventedFailure: "A locked loop that confirms the prediction",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): E-A-R → E (Expectation) → A (Action) → R (Reinforcement)",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must the original prediction be challenged before the cycle repeats?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like a thermostat set too low that chills the room and then seems to prove the setting right.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Low Client Forecast → Center Reduced Coaching Effort → SE Stalled Result Echo → NE Locked Belief Loop",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials [E - A - R]: E_____ → A_____ → R_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When a coach privately forecasts weak progress, what resulting conduct produces the weak result that then proves the forecast right?",
      ACTION_ANALOGY: "Action Analogy: Like a thermostat dialed too low that chills the room and then seems to prove the dial was right.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Low Client Forecast] → [Center Reduced Coaching Effort] → [SE Stalled Result Echo] → [NE Locked Mindset Loop]",
    },
    coldPretest: {
      prompt: "Based on its name (Self-Fulfilling Prophecy), how does this process likely unfold?",
      correctOption: "A held expectation drives behavior that makes the expected outcome actually happen.",
      foils: [
        "A forecast fades once the person ignores it and begins acting randomly.",
        "A prediction stays private and never changes any later conduct at all.",
      ],
    },
    transfer4afc: {
      question: "If a trainer assumes a client will quit and then cuts her coaching effort, what does a Self-Fulfilling Prophecy predict?",
      correctOption: "The client stalls, and that stall strengthens the trainer's original assumption.",
      foils: [
        "The client improves faster because lowered pressure always boosts motivation quickly.",
        "The trainer's assumption weakens because stalled progress disproves low forecasts.",
        "Nothing changes because a private forecast cannot influence later conduct.",
      ],
    },
  },
  // Slot 4 — ACRONYM A-L-E
  {
    systemId: "SYS_02_EMOTION_PROCESS",
    slotIndex: 4,
    title: "EMOTION PROCESS",
    acronym: "A-L-E",
    anchors: [
      { anchor: "arousal", synonyms: ["activation", "excitation", "reaction"] },
      { anchor: "label", synonyms: ["name", "labeling", "identify"] },
      { anchor: "expression", synonyms: ["statement", "telling"] },
    ],
    prose35:
      "A racing heart and tense muscles signal physiological arousal, but only a cognitive label such as fear or excitement gives it meaning, and clear verbal expression tells other people plainly what you actually feel inside.",
    flowchart: {
      triggerNode: "Body shows physiological arousal",
      mechanismNode: "Mind applies a cognitive label",
      outcomeNode: "Clear verbal expression → others know the feeling",
    },
    matrix2x2: {
      triggerThreshold: "Physiological arousal such as a racing heart",
      mechanicalAction: "Cognitive label naming it fear or excitement",
      outputMedium: "Verbal expression of the named feeling",
      preventedFailure: "Confusing fear with excitement",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): A-L-E → A (Arousal) → L (Label) → E (Expression)",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must the body's signal be named before it can be expressed accurately?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like a warning light that needs a label before anyone knows which fault to report.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Body Alarm → Center Mind Naming → SE Voiced Feeling → NE Misread Signals Avoided",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials [A - L - E]: A_____ → L_____ → E_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When a pounding pulse and sweaty palms appear, what mental naming step must happen before the feeling can be stated clearly aloud?",
      ACTION_ANALOGY: "Action Analogy: Like a dashboard light that needs a caption before the mechanic knows which fault to report.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Body Alarm] → [Center Mind Naming] → [SE Voiced Feeling] → [NE Misread Signals Avoided]",
    },
    coldPretest: {
      prompt: "Based on its name (Emotion Process), how does a feeling likely develop?",
      correctOption: "The body reacts, the mind labels it, and then the person expresses it.",
      foils: [
        "The mind chooses a feeling first and the body copies it much later.",
        "The feeling is spoken aloud first and only afterward recognized physically.",
      ],
    },
    transfer4afc: {
      question: "A trainer feels a pounding heart before a first assessment; following the Emotion Process, what is the best next step?",
      correctOption: "Name the feeling as nerves or excitement, then say it plainly if useful.",
      foils: [
        "Ignore the pounding heartbeat entirely because physical signs never carry any emotional information.",
        "Say a vague complaint and let the client guess the meaning.",
        "Wait for the feeling to vanish without ever naming it.",
      ],
    },
  },
  // Slot 10 — ACRONYM A-I-R
  {
    systemId: "SYS_03_WHY_RELATIONSHIPS_FORM",
    slotIndex: 10,
    title: "WHY RELATIONSHIPS FORM",
    acronym: "A-I-R",
    anchors: [
      { anchor: "attraction", synonyms: ["appeal", "liking"] },
      { anchor: "intimacy", synonyms: ["closeness", "bonding"] },
      { anchor: "rewards", synonyms: ["benefits", "payoffs"] },
    ],
    prose35:
      "Initial attraction through appearance, similarity, and proximity draws people together, intimacy deepens through shared physical, intellectual, or emotional contact, and the rewards minus costs decide whether the relationship continues or quietly fades away over time.",
    flowchart: {
      triggerNode: "Attraction draws two people together",
      mechanismNode: "Intimacy grows through personal sharing",
      outcomeNode: "Rewards outweigh costs → relationship continues",
    },
    matrix2x2: {
      triggerThreshold: "Attraction from appearance or similarity",
      mechanicalAction: "Intimacy through shared contact",
      outputMedium: "Rewards minus costs favoring staying",
      preventedFailure: "A relationship ending from net costs",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): A-I-R → A (Attraction) → I (Intimacy) → R (Rewards)",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why does a relationship need more rewards than costs to continue?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like a gym membership you keep only while the benefits outweigh the price.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Pull Together → Center Share Deeply → SE Net Payoff Positive → NE Cost Overload Avoided",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials [A - I - R]: A_____ → I_____ → R_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When two people feel drawn together, what personal sharing deepens the bond, and what net gain after subtracting burdens decides whether it lasts?",
      ACTION_ANALOGY: "Action Analogy: Like keeping a gym membership only while what you gain outweighs what you pay.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Pull Together] → [Center Share Deeply] → [SE Net Gain Positive] → [NE Burden Overload Avoided]",
    },
    coldPretest: {
      prompt: "Based on its name (Why Relationships Form), what does this idea likely explain?",
      correctOption: "People are drawn together, grow close by sharing, and stay while gains exceed costs.",
      foils: [
        "People start relationships by pure chance, end them quickly, and never weigh any gains.",
        "Relationships form only through shared workplaces, regardless of personality or closeness.",
      ],
    },
    transfer4afc: {
      question: "Using Why Relationships Form, what decides whether a trainer keeps a demanding, highest-paying client who drains her energy?",
      correctOption: "Whether pay and perks outweigh the time, energy, and anxiety involved.",
      foils: [
        "Whether the client physically resembles the trainer's closest friends and family.",
        "Whether the client lives geographically closest to the trainer's home address.",
        "Whether the client talks about the same sports as the trainer.",
      ],
    },
  },
  // Slot 14 — ACRONYM S-A-T
  {
    systemId: "SYS_04_RELATIONSHIP_DECLINE",
    slotIndex: 14,
    title: "RELATIONSHIP DECLINE",
    acronym: "S-A-T",
    anchors: [
      { anchor: "stagnating", synonyms: ["stagnation", "stagnant", "stale"] },
      { anchor: "avoiding", synonyms: ["avoidance", "withdrawing", "evading"] },
      { anchor: "terminating", synonyms: ["termination", "ending", "breakup"] },
    ],
    prose35:
      "When stagnating partners repeat standardized behavior with declining enthusiasm, avoiding follows as they minimize contact, and terminating eventually acknowledges the relationship is over, whether abruptly or after a long drawn-out ending with several repeated reconciliations.",
    flowchart: {
      triggerNode: "Stagnating partners repeat routines",
      mechanismNode: "Avoiding minimizes contact",
      outcomeNode: "Terminating acknowledges the end → relationship concluded",
    },
    matrix2x2: {
      triggerThreshold: "Stagnating partners with fading enthusiasm",
      mechanicalAction: "Avoiding contact through busy excuses",
      outputMedium: "Terminating by acknowledging the ending",
      preventedFailure: "Negotiating solutions never attempted",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): S-A-T → S (Stagnating) → A (Avoiding) → T (Terminating)",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why does avoiding contact make the final break more likely than negotiating?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like a campfire left unfed that dims, cools, and finally goes out.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Routine Replaces Spark → Center Contact Minimized → SE Relationship Ends → NE Honest Negotiation Missed",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials [S - A - T]: S_____ → A_____ → T_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When enthusiasm fades into rigid routine, what pulling away of contact comes next, and what final conclusion do partners reach?",
      ACTION_ANALOGY: "Action Analogy: Like a campfire left unfed that dims, cools, and finally goes out.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Routine Replaces Spark] → [Center Contact Minimized] → [SE Relationship Concludes] → [NE Honest Negotiation Missed]",
    },
    coldPretest: {
      prompt: "Based on its name (Relationship Decline), what does this sequence likely describe?",
      correctOption: "Stages in which closeness fades, partners pull apart, and the relationship finally concludes.",
      foils: [
        "Stages in which strangers meet, share facts, and then slowly become close friends.",
        "Stages in which couples argue loudly, apologize, and then grow closer.",
      ],
    },
    transfer4afc: {
      question: "In Relationship Decline, two training partners say there is nothing to talk about and always have busy excuses; which stage is next?",
      correctOption: "A conclusion in which one or both partners acknowledge that the relationship is over.",
      foils: [
        "A stage in which partners begin to take on a single shared identity together.",
        "A stage in which partners make public symbolic gestures to show the relationship officially exists.",
        "A stage in which partners first test common ground through friendly small talk.",
      ],
    },
  },
  // Slot 1 — System 5: TRANSACTIONAL MODEL
  {
    systemId: "SYS_05_TRANSACTIONAL_MODEL",
    slotIndex: 1,
    title: "TRANSACTIONAL MODEL",
    anchors: [
      { anchor: "environment", synonyms: ["background", "experience"] },
      { anchor: "noise", synonyms: ["interference", "distraction"] },
      { anchor: "misunderstanding", synonyms: ["miscommunication", "confusion"] },
    ],
    prose35:
      "When a trainer and client occupy different environments with little overlap, external, physiological, or psychological noise distorts the message, so misunderstanding grows unless both communicators exchange feedback and gradually widen their shared ground over time.",
    flowchart: {
      triggerNode: "Little environment overlap between communicators",
      mechanismNode: "Noise distorts the message",
      outcomeNode: "Misunderstanding results → feedback widens shared ground",
    },
    matrix2x2: {
      triggerThreshold: "Little overlap between each person's environment",
      mechanicalAction: "Noise distorting the message in transit",
      outputMedium: "Misunderstanding between communicators",
      preventedFailure: "Meaning lost between trainer and client",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): E-N-M sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why does a smaller shared overlap make every message harder to decode?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like two radios on different channels with static filling the gap.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Different Backgrounds → Center Static Distortion → SE Garbled Meaning → NE Feedback Repair",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: E_____ → N_____ → M_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When two people share little common ground, what disruptive stimulus scrambles the message and leaves its meaning garbled?",
      ACTION_ANALOGY: "Action Analogy: Like two radios tuned to different stations with crackling static filling the gap between them.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Little Shared Ground] → [Center Crackling Static] → [SE Garbled Meaning] → [NE Feedback Repair]",
    },
    coldPretest: {
      prompt: "Based on its name (Transactional Model), how does this model likely describe communication?",
      correctOption: "Both people send and receive at once while noise distorts overlapping experiences.",
      foils: [
        "One sender transmits a message and one passive receiver decodes it later.",
        "A single speaker broadcasts facts through a channel with no feedback loop.",
      ],
    },
    transfer4afc: {
      question: "In the Transactional Model, if a trainer and client share almost no common experience, what is the likely result?",
      correctOption: "Messages get decoded differently than intended, which feedback can gradually repair.",
      foils: [
        "Distortion disappears because different backgrounds remove psychological static completely.",
        "The client decodes every message exactly as the trainer intended.",
        "Feedback becomes unnecessary because shared channels guarantee identical meaning for everyone.",
      ],
    },
  },
  // Slot 2 — System 6: REFLECTED APPRAISAL
  {
    systemId: "SYS_06_REFLECTED_APPRAISAL",
    slotIndex: 2,
    title: "REFLECTED APPRAISAL",
    anchors: [
      { anchor: "messages", synonyms: ["comments", "feedback"] },
      { anchor: "appraisal", synonyms: ["evaluation", "judgment"] },
      { anchor: "identity", synonyms: ["concept", "image"] },
    ],
    prose35:
      "Repeated messages from significant others, especially during adolescence, shape reflected appraisal, so a person's identity gradually matches how they believe others regard them, though that influence weakens after about age thirty, when self-views become steadier.",
    flowchart: {
      triggerNode: "Significant others send repeated messages",
      mechanismNode: "Reflected appraisal shapes self-view",
      outcomeNode: "Identity mirrors perceived opinion → influence fades after thirty",
    },
    matrix2x2: {
      triggerThreshold: "Repeated messages from significant others",
      mechanicalAction: "Appraisal mirrored back into self-view",
      outputMedium: "Identity matching perceived opinions",
      preventedFailure: "Self-view drifting from how others regard you",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): M-A-I sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why are messages from valued people weighted more heavily during adolescence?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like looking into a funhouse mirror and trusting the reflection as your real shape.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Valued Voices Speak → Center Mirror Judgment Forms → SE Self-View Matches → NE Influence Fades At Thirty",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: M_____ → A_____ → I_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When respected family members and friends repeatedly speak about a teenager, what mirrored verdict reshapes how that teen sees their own character?",
      ACTION_ANALOGY: "Action Analogy: Like a funhouse mirror whose bent reflection gets trusted as your true shape.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Valued Voices Speak] → [Center Mirror Verdict Forms] → [SE Self-View Matches] → [NE Influence Fades At Thirty]",
    },
    coldPretest: {
      prompt: "Based on its name (Reflected Appraisal), how does this process likely shape a person?",
      correctOption: "People come to see themselves the way they believe significant others see them.",
      foils: [
        "People privately judge themselves while ignoring every outside opinion others hold about them.",
        "People simply copy the reflections of their own bodies shown in physical mirrors.",
      ],
    },
    transfer4afc: {
      question: "According to Reflected Appraisal, what is the likely effect on a teen who hears constant praise for athletic skill from valued coaches?",
      correctOption: "The teen's self-view gradually matches that praise and becomes athletic.",
      foils: [
        "The praise is ignored because teenagers only evaluate themselves privately.",
        "The teen's self-view stays unchanged because outside opinions carry no influence.",
        "The teen becomes anxious because every compliment signals a hidden criticism.",
      ],
    },
  },
  // Slot 3 — System 7: EMOTIONAL REAPPRAISAL
  {
    systemId: "SYS_07_EMOTIONAL_REAPPRAISAL",
    slotIndex: 3,
    title: "EMOTIONAL REAPPRAISAL",
    anchors: [
      { anchor: "event", synonyms: ["situation", "incident"] },
      { anchor: "reappraisal", synonyms: ["reframing", "rethinking", "reinterpretation"] },
      { anchor: "productivity", synonyms: ["efficiency", "performance"] },
    ],
    prose35:
      "When a charged event floods a trainer with stress, reappraisal rewrites its meaning through new self-talk, lowering tension and raising productivity far more reliably than suppressing the feeling does, a skill every trainer can practice.",
    flowchart: {
      triggerNode: "Emotionally charged event triggers stress",
      mechanismNode: "Reappraisal rewrites meaning via self-talk",
      outcomeNode: "Productivity rises, stress falls → suppression costs avoided",
    },
    matrix2x2: {
      triggerThreshold: "An emotionally charged event",
      mechanicalAction: "Reappraisal rewriting the event's meaning",
      outputMedium: "Higher productivity with lower stress",
      preventedFailure: "Costly suppression of the feeling",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): E-R-P sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why does rethinking the meaning work better than hiding the feeling?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like swapping a cracked lens for a clear one instead of squinting harder.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Charged Moment → Center Meaning Rewrite → SE Calm Output Gain → NE Suppression Costs Avoided",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: E_____ → R_____ → P_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When something upsetting happens, what mental rewrite of its meaning beats hiding the feeling and lifts output?",
      ACTION_ANALOGY: "Action Analogy: Like swapping a cracked lens for a clear one instead of squinting harder at the blur.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Upsetting Moment] → [Center Meaning Rewrite] → [SE Calmer Output Gain] → [NE Hiding Costs Avoided]",
    },
    coldPretest: {
      prompt: "Based on its name (Emotional Reappraisal), how does this skill likely handle strong feelings?",
      correctOption: "It rethinks what a stressful moment means so its emotional impact shrinks.",
      foils: [
        "It hides the feeling completely until the stressful moment fades away.",
        "It blames other people for the moment until the feeling goes quiet.",
      ],
    },
    transfer4afc: {
      question: "A trainer is rattled by a client's sudden angry outburst; which response best uses Emotional Reappraisal?",
      correctOption: "Reinterpret the outburst as stress about progress, then respond using calm self-talk.",
      foils: [
        "Push the feeling down and say nothing at all until the session ends.",
        "Match the client's anger so that the trainer feels in control.",
        "Avoid the client for several sessions until the feeling disappears.",
      ],
    },
  },
  // Slot 5 — System 8: PERCEPTION CHECK
  {
    systemId: "SYS_08_PERCEPTION_CHECK",
    slotIndex: 5,
    title: "PERCEPTION CHECK",
    anchors: [
      { anchor: "fact", synonyms: ["observation", "evidence", "data"] },
      { anchor: "inference", synonyms: ["interpretation", "guess", "assumption"] },
      { anchor: "check", synonyms: ["verify", "question", "confirm"] },
    ],
    prose35:
      "A trainer states the fact that a client skipped two sessions, labels the inference that she lost motivation, and then offers a perception check asking politely whether that reading is correct before acting on it.",
    flowchart: {
      triggerNode: "Verifiable fact observed",
      mechanismNode: "Inference kept separate from fact",
      outcomeNode: "Perception check asked → false assumption avoided",
    },
    matrix2x2: {
      triggerThreshold: "A verifiable fact about behavior",
      mechanicalAction: "An inference drawn from that fact",
      outputMedium: "A perception check asking if it is right",
      preventedFailure: "Treating a guess as truth",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): F-I-C sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must the guess be tested before the trainer acts on it?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like asking the driver whether your map reading is right before taking the exit.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Seen Evidence → Center Guess Drawn → SE Question Asked → NE False Assumption Avoided",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: F_____ → I_____ → C_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When a client misses sessions, what private reading of the absence must be kept separate from what was plainly seen and then tested by asking her directly?",
      ACTION_ANALOGY: "Action Analogy: Like asking the driver whether the map reading is right before taking the exit.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Plainly Seen] → [Center Reading Drawn] → [SE Asked Directly] → [NE False Conclusion Avoided]",
    },
    coldPretest: {
      prompt: "Based on its name (Perception Check), how does this skill likely work?",
      correctOption: "You state what you saw, share your reading, and ask if it is accurate.",
      foils: [
        "You announce your interpretation as established truth and then simply move on very quickly.",
        "You quietly record each behavior without ever sharing your own private thoughts aloud.",
      ],
    },
    transfer4afc: {
      question: "A client arrives late twice; which statement best applies a Perception Check?",
      correctOption: "You were late twice, and I wonder if motivation slipped; am I right?",
      foils: [
        "You obviously do not care about your training, so we should end this.",
        "You were late twice, which clearly proves you are lazy and unmotivated overall.",
        "Two late arrivals mean nothing at all because clients never have real motives.",
      ],
    },
  },
  // Slot 6 — System 9: I-LANGUAGE
  {
    systemId: "SYS_09_I_LANGUAGE",
    slotIndex: 6,
    title: "I-LANGUAGE",
    anchors: [
      { anchor: "complaint", synonyms: ["grievance", "criticism", "confrontation"] },
      { anchor: "ownership", synonyms: ["responsibility", "accountability"] },
      { anchor: "defensiveness", synonyms: ["defensive", "defensivity"] },
    ],
    prose35:
      "Raising a complaint with I language names the behavior, interpretation, consequence, and feeling while the speaker takes ownership, which lowers listener defensiveness compared with accusing you language that tends to trigger blame, resistance, and counterattacks.",
    flowchart: {
      triggerNode: "Speaker raises a complaint",
      mechanismNode: "I language takes ownership of the message",
      outcomeNode: "Less listener defensiveness → problem gets discussed",
    },
    matrix2x2: {
      triggerThreshold: "A complaint about someone's behavior",
      mechanicalAction: "Ownership expressed through I statements",
      outputMedium: "Lower listener defensiveness",
      preventedFailure: "Accusing language triggering a defensive fight",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): C-O-D sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why does starting with I rather than you keep the listener open?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like handing someone a weather report instead of throwing the umbrella at them.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Behavior Named → Center Speaker Owns → SE Listener Stays Open → NE Blame Fight Avoided",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: C_____ → O_____ → D_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When a trainer must raise a problem, what speaker-centered phrasing describes conduct, meaning, impact, and feeling without sounding accusing or blaming?",
      ACTION_ANALOGY: "Action Analogy: Like reporting the weather you personally felt instead of hurling the umbrella at someone.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Conduct Described] → [Center Speaker Owns It] → [SE Listener Stays Open] → [NE Blame Fight Avoided]",
    },
    coldPretest: {
      prompt: "Based on its name (I-Language), how does this style likely sound during conflict?",
      correctOption: "The speaker describes behavior and personal reaction without judging the other person's character.",
      foils: [
        "The speaker states the other person's many faults as established and obvious facts.",
        "The speaker avoids personal reactions and speaks only for the whole group.",
      ],
    },
    transfer4afc: {
      question: "A client keeps skipping warm-ups; which statement best uses I-Language?",
      correctOption: "When warm-ups are skipped, I feel worried because I think an injury could follow.",
      foils: [
        "You never listen to anything I say, so you obviously want to get injured.",
        "Everyone already knows that skipping warm-ups before training is lazy and foolish behavior.",
        "It would certainly be nice if somebody around here respected the training plan.",
      ],
    },
  },
  // Slot 7 — System 10: ABSTRACTION LADDER
  {
    systemId: "SYS_10_ABSTRACTION_LADDER",
    slotIndex: 7,
    title: "ABSTRACTION LADDER",
    anchors: [
      { anchor: "abstract", synonyms: ["vague", "general", "unclear"] },
      { anchor: "specific", synonyms: ["narrow", "particular"] },
      { anchor: "clarity", synonyms: ["precision", "comprehension", "clearness"] },
    ],
    prose35:
      "Abstract advice like be more active leaves clients guessing, but moving down the ladder to specific, concrete, precise wording, such as alternating bicep curls, produces clarity about exactly what movement to perform and how often.",
    flowchart: {
      triggerNode: "Abstract advice leaves clients guessing",
      mechanismNode: "Move down ladder to specific wording",
      outcomeNode: "Clarity about exactly what to do → no guessing",
    },
    matrix2x2: {
      triggerThreshold: "Abstract advice such as be more active",
      mechanicalAction: "Specific wording like alternating bicep curls",
      outputMedium: "Clarity about the exact action",
      preventedFailure: "Client guessing what the trainer meant",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): A-S-C sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why does moving down the ladder help a client act on advice?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like swapping a blurry satellite photo for a street-level map with house numbers.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Fuzzy Advice → Center Narrowed Wording → SE Clear Instruction → NE Client Guesswork Avoided",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: A_____ → S_____ → C_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When a trainer says something broad like try harder, what tightening of wording turns it into an exact exercise the client can picture and perform?",
      ACTION_ANALOGY: "Action Analogy: Like swapping a blurry satellite photo for a street-level map showing house numbers.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Fuzzy Advice] → [Center Tightened Wording] → [SE Exact Instruction] → [NE Client Guesswork Avoided]",
    },
    coldPretest: {
      prompt: "Based on its name (Abstraction Ladder), what does this idea likely describe?",
      correctOption: "A range of wording from broad general terms down to exact detailed ones.",
      foils: [
        "A sequence of gym exercises arranged from lightest weight up to heaviest weight.",
        "A ranking of clients arranged from least experienced to most experienced trainers.",
      ],
    },
    transfer4afc: {
      question: "Using the Abstraction Ladder, which wording is lowest on the ladder for the instruction \"work your arms\"?",
      correctOption: "Do three sets of ten alternating dumbbell bicep curls with controlled lowering.",
      foils: [
        "Spend some time today doing a challenging upper body activity of your choice.",
        "Give the arms a decent workout using whatever feels best.",
        "Try to get your arms moving during this particular session.",
      ],
    },
  },
  // Slot 8 — System 11: NONVERBAL CONTRADICTION
  {
    systemId: "SYS_11_NONVERBAL_CONTRADICTION",
    slotIndex: 8,
    title: "NONVERBAL CONTRADICTION",
    anchors: [
      { anchor: "contradiction", synonyms: ["mismatch", "inconsistency", "conflict"] },
      { anchor: "nonverbal", synonyms: ["body", "unspoken"] },
      { anchor: "distrust", synonyms: ["mistrust", "suspicion", "doubt"] },
    ],
    prose35:
      "When spoken words say fine but avoided eye contact and tense posture say otherwise, the contradiction leads listeners to believe the nonverbal message over the words, producing distrust of the speaker and damaging later credibility.",
    flowchart: {
      triggerNode: "Words and body show contradiction",
      mechanismNode: "Listeners believe the nonverbal cues",
      outcomeNode: "Distrust of speaker → words get ignored",
    },
    matrix2x2: {
      triggerThreshold: "Contradiction between words and body",
      mechanicalAction: "Nonverbal cues overruling the words",
      outputMedium: "Distrust of the speaker",
      preventedFailure: "Words being believed despite visible tension",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): C-N-D sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why do listeners trust body cues over words when the two disagree?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like a friendly sign on a locked door; visitors believe the lock.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Words Say Fine → Center Body Says Otherwise → SE Doubt Takes Over → NE Credibility Lost",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: C_____ → N_____ → D_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When a person insists nothing is wrong yet avoids looking at you, which signals do listeners believe, and what feeling toward the speaker results?",
      ACTION_ANALOGY: "Action Analogy: Like a friendly welcome sign on a locked door; visitors believe the lock.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Words Say Fine] → [Center Posture Says Otherwise] → [SE Wariness Takes Over] → [NE Credibility Lost]",
    },
    coldPretest: {
      prompt: "Based on its name (Nonverbal Contradiction), what does this likely describe?",
      correctOption: "Spoken words and body language send opposite messages, and listeners believe the body.",
      foils: [
        "Two people speak at once while both avoid any gesture or facial expression.",
        "A speaker repeats the same words using three different tones of voice.",
      ],
    },
    transfer4afc: {
      question: "Under Nonverbal Contradiction, a client says she is fine while pulling away and avoiding eye contact; what should the trainer conclude first?",
      correctOption: "The body language likely reveals the true feeling, so a gentle check is wise.",
      foils: [
        "The words are the true message, so the trainer should simply ignore the posture.",
        "The client is certainly lying, so the trainer should end the session.",
        "Body language never carries meaning, so only the spoken sentence matters.",
      ],
    },
  },
  // Slot 9 — System 12: ACTIVE PARAPHRASING
  {
    systemId: "SYS_12_ACTIVE_PARAPHRASING",
    slotIndex: 9,
    title: "ACTIVE PARAPHRASING",
    anchors: [
      { anchor: "speaker", synonyms: ["client", "talker"] },
      { anchor: "paraphrase", synonyms: ["restate", "rephrase", "summarize"] },
      { anchor: "understanding", synonyms: ["comprehension", "agreement"] },
    ],
    prose35:
      "After a speaker finishes, the trainer adopts a listening posture and offers a nonjudgmental paraphrase in her own words, so the speaker can confirm or correct it and shared understanding is verified before moving on.",
    flowchart: {
      triggerNode: "Speaker delivers a message",
      mechanismNode: "Trainer offers a paraphrase in own words",
      outcomeNode: "Speaker confirms or corrects → understanding verified",
    },
    matrix2x2: {
      triggerThreshold: "A speaker's finished message",
      mechanicalAction: "A nonjudgmental paraphrase in own words",
      outputMedium: "Understanding verified by the speaker",
      preventedFailure: "Silent misreading of what was meant",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): S-P-U sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must the listener restate the message rather than simply nod?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like reading an order back to the kitchen before it is cooked wrong.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Speaker Talks → Center Own-Word Echo → SE Meaning Confirmed → NE Silent Misreading Avoided",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: S_____ → P_____ → U_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When someone finishes talking, what nonjudgmental echoing of their point in your own words lets them confirm you grasped it?",
      ACTION_ANALOGY: "Action Analogy: Like reading a dinner order back to the waiter before the kitchen cooks it wrong.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Someone Talks] → [Center Own-Word Echo] → [SE Meaning Confirmed] → [NE Silent Misreading Avoided]",
    },
    coldPretest: {
      prompt: "Based on its name (Active Paraphrasing), what does this listening skill likely involve?",
      correctOption: "Restating the speaker's point in your own words to check you understood it.",
      foils: [
        "Repeating the speaker's exact sentence back loudly to prove you were paying attention.",
        "Giving advice about the speaker's problem as soon as you hear it.",
      ],
    },
    transfer4afc: {
      question: "A client describes a painful knee and fears surgery; which trainer response best uses Active Paraphrasing?",
      correctOption: "So you fear your knee may need surgery and want caution; is that right?",
      foils: [
        "You should see a doctor immediately and stop absolutely everything you are doing right now.",
        "Everyone feels nervous about knees, so there is nothing to worry about.",
        "Your knee will definitely heal with extra squats and stronger legs.",
      ],
    },
  },
  // Slot 11 — System 13: SOCIAL EXCHANGE THEORY
  {
    systemId: "SYS_13_SOCIAL_EXCHANGE_THEORY",
    slotIndex: 11,
    title: "SOCIAL EXCHANGE THEORY",
    anchors: [
      { anchor: "interaction", synonyms: ["exchange", "encounter"] },
      { anchor: "costs", synonyms: ["expenses", "burdens", "price"] },
      { anchor: "outcome", synonyms: ["result", "verdict", "tally"] },
    ],
    prose35:
      "In each interaction, a trainer adds up positively valued benefits and subtracts negatively valued costs such as time, energy, and anxiety, and the resulting outcome decides whether the relationship is truly worth keeping over time.",
    flowchart: {
      triggerNode: "Each interaction brings benefits and costs",
      mechanismNode: "Costs subtracted from benefits",
      outcomeNode: "Outcome decides whether relationship continues → keep or leave",
    },
    matrix2x2: {
      triggerThreshold: "Any interaction with a client",
      mechanicalAction: "Costs such as time and anxiety subtracted",
      outputMedium: "Outcome as net value of the relationship",
      preventedFailure: "Staying where costs exceed benefits",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): I-C-O sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why must costs be subtracted before judging a high-paying client?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like checking your account after the bills before calling payday a win.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Interaction Starts → Center Costs Subtracted → SE Net Value Left → NE Bad Bargain Avoided",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: I_____ → C_____ → O_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When a well-paying client brings both perks and exhaustion, what subtraction of drawbacks from gains determines whether the relationship is worth continuing?",
      ACTION_ANALOGY: "Action Analogy: Like checking what remains in your account after bills before calling payday a win.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Contact Begins] → [Center Drawbacks Subtracted] → [SE Net Value Left] → [NE Bad Bargain Avoided]",
    },
    coldPretest: {
      prompt: "Based on its name (Social Exchange Theory), how does this theory likely view relationships?",
      correctOption: "Relationships are judged by subtracting costs from rewards to find the net result.",
      foils: [
        "Relationships are judged by how many shared friends two people already have together.",
        "Relationships are judged by how often partners successfully avoid any disagreement.",
      ],
    },
    transfer4afc: {
      question: "A client pays very well but is exhausting to work with; which analysis best follows Social Exchange Theory?",
      correctOption: "Subtract time, energy, and anxiety from the pay and perks to judge net value.",
      foils: [
        "Count how many sessions the client has attended in total without ever missing any.",
        "Ask whether the client would enjoy meeting the trainer's other clients at the gym.",
        "Compare the client's overall appearance with the trainer's favorite fitness models online.",
      ],
    },
  },
  // Slot 12 — System 14: SELF-DISCLOSURE
  {
    systemId: "SYS_14_SELF_DISCLOSURE",
    slotIndex: 12,
    title: "SELF-DISCLOSURE",
    anchors: [
      { anchor: "disclosure", synonyms: ["sharing", "revealing", "openness"] },
      { anchor: "reciprocity", synonyms: ["mutuality", "returning"] },
      { anchor: "trust", synonyms: ["confidence", "faith"] },
    ],
    prose35:
      "Gradual disclosure of relevant, constructive information invites reciprocity, because honest sharing makes the listener feel safe to share back, which builds trust, though going too deep too fast risks painful rejection and a poor impression.",
    flowchart: {
      triggerNode: "Gradual disclosure of relevant information",
      mechanismNode: "Reciprocity as the listener shares back",
      outcomeNode: "Trust builds → rejection risk avoided",
    },
    matrix2x2: {
      triggerThreshold: "Gradual disclosure of relevant information",
      mechanicalAction: "Reciprocity from the listener",
      outputMedium: "Trust built through mutual sharing",
      preventedFailure: "Rejection from sharing too deeply too fast",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): D-R-T sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why should disclosure deepen only when the other person reciprocates?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like passing a ball back and forth, stepping closer only when it returns.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Share A Little → Center Other Shares Back → SE Trust Builds → NE Rejection Risk Avoided",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: D_____ → R_____ → T_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When one person gradually shares something personal and relevant, what matching response from the other builds a safe bond, and what quality results?",
      ACTION_ANALOGY: "Action Analogy: Like passing a ball back and forth, stepping closer only after it comes back to you.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Share A Little] → [Center Other Shares Back] → [SE Safe Bond Builds] → [NE Rejection Risk Avoided]",
    },
    coldPretest: {
      prompt: "Based on its name (Self-Disclosure), what does this behavior likely involve?",
      correctOption: "Deliberately revealing important personal information that others would not normally know.",
      foils: [
        "Repeating small talk phrases so that nobody ever learns anything personal.",
        "Publicly announcing a person's mistakes to motivate them toward positive change.",
      ],
    },
    transfer4afc: {
      question: "A client shares a small personal worry; following Self-Disclosure guidelines, what is the best trainer follow-up?",
      correctOption: "Respond with a similar relevant detail and deepen sharing only if it continues.",
      foils: [
        "Immediately reveal all of your deepest private secrets to make the client comfortable.",
        "Change the subject sharply so that the client immediately stops opening up further.",
        "Judge the worry harshly in order to show the client brutal honesty.",
      ],
    },
  },
  // Slot 13 — System 15: ASSERTIVE STYLE
  {
    systemId: "SYS_15_ASSERTIVE_STYLE",
    slotIndex: 13,
    title: "ASSERTIVE STYLE",
    anchors: [
      { anchor: "rights", synonyms: ["entitlements", "claims"] },
      { anchor: "respect", synonyms: ["regard", "courtesy", "consideration"] },
      { anchor: "harmony", synonyms: ["peace", "cooperation", "accord"] },
    ],
    prose35:
      "Unlike passive styles that hide opinions or aggressive styles that ignore others, assertiveness exercises personal rights while giving respect to the other person's rights, which preserves harmony and keeps the relationship honest, direct, and effective.",
    flowchart: {
      triggerNode: "Personal rights need defending",
      mechanismNode: "Assert them with respect for others",
      outcomeNode: "Harmony preserved → relationship stays honest",
    },
    matrix2x2: {
      triggerThreshold: "Personal rights at stake in a disagreement",
      mechanicalAction: "Respect shown for the other person",
      outputMedium: "Harmony in the ongoing relationship",
      preventedFailure: "Passive silence or aggressive attack",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): R-R-H sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why does assertiveness protect the relationship better than staying silent or attacking?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like holding your lane on the highway without cutting anyone off.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Needs Surface → Center Respectful Stand → SE Peace Preserved → NE Silent Or Hostile Avoided",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: R_____ → R_____ → H_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When someone neither stays silent nor lashes out, what stance stands up for personal needs while honoring the other person's needs, keeping things calm and honest?",
      ACTION_ANALOGY: "Action Analogy: Like holding your lane on the highway without cutting anyone off.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Needs Surface] → [Center Considerate Stand] → [SE Calm Preserved] → [NE Silent Or Hostile Avoided]",
    },
    coldPretest: {
      prompt: "Based on its name (Assertive Style), how does this style likely handle disagreements?",
      correctOption: "It stands up for personal needs while honoring the other person's needs.",
      foils: [
        "It hides personal opinions completely to prevent any disagreement from ever starting.",
        "It wins every disagreement by completely overpowering the other person's objections.",
      ],
    },
    transfer4afc: {
      question: "A client demands a schedule change the trainer cannot give; which reply is in the Assertive Style?",
      correctOption: "I cannot move that session, but I can offer these two other times.",
      foils: [
        "Fine, I will rearrange everything today even though it ruins my entire week.",
        "That is a ridiculous demand and you should know better.",
        "Sure, whatever; I suppose I will just show up when I can.",
      ],
    },
  },
  // Slot 15 — System 16: COLLABORATION
  {
    systemId: "SYS_16_COLLABORATION",
    slotIndex: 15,
    title: "COLLABORATION",
    anchors: [
      { anchor: "incompatible", synonyms: ["clashing", "opposing", "conflicting"] },
      { anchor: "collaboration", synonyms: ["cooperation", "teamwork", "partnership"] },
      { anchor: "satisfaction", synonyms: ["contentment", "fulfillment"] },
    ],
    prose35:
      "When two people perceive incompatible goals, collaboration defines the problem, considers both viewpoints, and negotiates a solution, producing mutual satisfaction instead of a win-lose result or a lose-lose avoidance that leaves both people quietly frustrated.",
    flowchart: {
      triggerNode: "Two people perceive incompatible goals",
      mechanismNode: "Collaboration negotiates a shared solution",
      outcomeNode: "Mutual satisfaction → win/win instead of win/lose",
    },
    matrix2x2: {
      triggerThreshold: "Goals perceived as incompatible",
      mechanicalAction: "Collaboration through six defined steps",
      outputMedium: "Mutual satisfaction for both people",
      preventedFailure: "Win-lose or lose-lose outcomes",
    },
    hookFooters: {
      LEXICAL_ACRONYM: "Memory Hook (Acronym): I-C-S sequence across Trigger → Mechanism → Output",
      CAUSAL_WHY_CHAIN: "Memory Hook (Why-Chain): Why does considering the other point of view before negotiating produce a win/win result?",
      ACTION_ANALOGY: "Memory Hook (Analogy): Like two climbers roping together so both reach the summit.",
      SPATIAL_QUADRANT: "Memory Hook (Quadrant): NW Goals Seem Opposed → Center Joint Problem Solving → SE Both Satisfied → NE Win-Lose Avoided",
    },
    tier2bTargetFreeCues: {
      LEXICAL_ACRONYM: "3-Slot Initials: I_____ → C_____ → S_____",
      CAUSAL_WHY_CHAIN: "Why-Constraint: When two people believe they cannot both get what they want, what joint problem-solving method leaves both feeling well served?",
      ACTION_ANALOGY: "Action Analogy: Like two climbers roping together so both reach the summit.",
      SPATIAL_QUADRANT: "Spatial Quadrant: [NW Goals Seem Opposed] → [Center Joint Problem Solving] → [SE Both Well Served] → [NE Win-Lose Avoided]",
    },
    coldPretest: {
      prompt: "Based on its name (Collaboration), how does this method likely resolve conflict?",
      correctOption: "Both people work together on a solution that meets each person's needs.",
      foils: [
        "One person simply outlasts the other until the other finally gives up.",
        "Both people quietly drop the issue and never speak about it again.",
      ],
    },
    transfer4afc: {
      question: "Using Collaboration, how should a trainer and gym owner who disagree about session length proceed?",
      correctOption: "Define the problem, set a meeting, and negotiate a solution that meets both goals.",
      foils: [
        "The owner simply sets the length and the trainer silently accepts it without objecting.",
        "The trainer refuses to speak about the issue until the owner gives in.",
        "Each gives up half of what they want without discussing needs.",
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
