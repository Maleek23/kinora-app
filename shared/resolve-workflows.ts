// Editor workflow presets + per-app LUT application recipes.
// Shared between client and server so the UI and API never drift.

export type ResolveStepKind = "edit" | "audio" | "color" | "lut" | "ai" | "delivery";

export interface WorkflowStep {
  label: string;
  detail: string;
  kind: ResolveStepKind;
}

export interface EditorWorkflow {
  id: string;
  name: string;
  description: string;
  /** Suggested page order, e.g. ["Media", "Edit", "Color", "Deliver"] */
  pages: string[];
  steps: WorkflowStep[];
  outputs: string[];
  accent: string;
}

export interface EditorTarget {
  id: string;
  name: string;
  short: string;
  /** Where LUTs live so they show up in the app's LUT browser. */
  lutFolder: string;
  /** Formats this editor can import. */
  acceptsFormats: string[];
  /** Step-by-step way to apply a Kinora LUT. */
  applySteps: string[];
  notes: string[];
}

export const EDITOR_TARGETS: EditorTarget[] = [
  {
    id: "resolve",
    name: "DaVinci Resolve",
    short: "Resolve",
    lutFolder: "macOS: /Library/Application Support/Blackmagic Design/DaVinci Resolve/LUT/  •  Windows: %APPDATA%/Blackmagic Design/DaVinci Resolve/Support/LUT/  •  Linux: ~/.local/share/DaVinciResolve/LUT/",
    acceptsFormats: ["cube", "3dl", "look", "lut"],
    applySteps: [
      "Copy the .cube LUT into the LUT folder so Resolve lists it.",
      "Color page → add a node after your CST / Color Management node.",
      "Right-click the node → LUT → pick the LUT (or drag it from the LUT browser).",
      "Blend with the node Key Output gain, then trim with offset/gain.",
    ],
    notes: [
      "Resolve reads .cube (17/33/65), .3dl, and legacy .look.",
      "For HDR/DWG, keep the LUT display-referred after your CST.",
      "Studio unlocks film grain and halation nodes for extra texture.",
    ],
  },
  {
    id: "premiere",
    name: "Adobe Premiere Pro",
    short: "Premiere",
    lutFolder: "macOS: /Library/Application Support/Adobe/Common/LUTs/Creative/  •  Windows: C:\\Program Files\\Adobe\\Common\\LUTs\\Creative\\",
    acceptsFormats: ["cube", "look"],
    applySteps: [
      "Drop the .cube into the Creative (or Technical) LUTs folder.",
      "Select the clip → Lumetri Color → Basic Correction → Input LUT.",
      "Use Intensity to blend, then push with Creative → Look.",
    ],
    notes: [
      "Premiere's Lumetri reads .cube only.",
      "For log footage, apply a technical input LUT first, then the Kinora look LUT.",
    ],
  },
  {
    id: "aftereffects",
    name: "Adobe After Effects",
    short: "After Effects",
    lutFolder: "Project folder or /Library/Application Support/Adobe/Common/LUTs/",
    acceptsFormats: ["cube", "3dl"],
    applySteps: [
      "Add a Lumetri Color effect to the layer.",
      "Basic Correction → Input LUT → select the Kinora .cube.",
      "Or use Effect → Color Correction → Apply Color LUT.",
    ],
    notes: ["AE reads .cube and .3dl.", "Use 32-bit color and a Color Management pass for wide gamut."],
  },
  {
    id: "finalcut",
    name: "Final Cut Pro",
    short: "Final Cut",
    lutFolder: "~/Movies/Motion Templates.localized/ or add via the Custom LUT effect",
    acceptsFormats: ["cube"],
    applySteps: [
      "Select the clip → Effects → Custom LUT.",
      "Set the LUT to the Kinora .cube (Log or Look processing).",
      "Blend with the effect's Mix/opacity.",
    ],
    notes: ["FCP reads .cube.", "For HDR, use the HDR tools after the LUT."],
  },
  {
    id: "avid",
    name: "Avid Media Composer",
    short: "Avid",
    lutFolder: "Avid LUT folder configured in Source Settings",
    acceptsFormats: ["cube", "3dl"],
    applySteps: [
      "Link the source, then open Source Settings → Color Encoding.",
      "Choose the LUT (cube/3dl) or a Color Adapter.",
      "Refine in the Color Correction workspace.",
    ],
    notes: ["Avid's color adapter supports .cube/.3dl.", "Check the project color space before applying."],
  },
  {
    id: "capcut",
    name: "CapCut / Web Editors",
    short: "CapCut",
    lutFolder: "In-app LUT import (Adjust → LUT → Import)",
    acceptsFormats: ["cube"],
    applySteps: [
      "Adjust → LUT → Import → select the Kinora .cube.",
      "Set the intensity slider to taste.",
    ],
    notes: ["Most consumer editors accept .cube only.", "Use a 33-cube for smooth gradients."],
  },
];

export const EDITOR_WORKFLOWS: EditorWorkflow[] = [
  {
    id: "phone_capcut",
    name: "Phone video in CapCut",
    description: "Put a Kinora look on normal (Rec.709) phone video in CapCut.",
    pages: ["Kinora", "CapCut"],
    steps: [
      { label: "Export the LUT", detail: "In Kinora, Export → Cube LUT (33). Normal phone video is Rec.709, so no log setting is needed.", kind: "lut" },
      { label: "Import it", detail: "In CapCut, select the clip, then Adjust → LUT → Import and pick the .cube.", kind: "lut" },
      { label: "Set the strength", detail: "Start at 70 to 80% intensity; film looks are strong at 100% on bright phone footage.", kind: "color" },
      { label: "Export", detail: "Export at your project resolution; the LUT is baked into the video.", kind: "delivery" },
    ],
    outputs: ["Rec.709 video with the look baked in"],
    accent: "from-primary to-chart-2",
  },
  {
    id: "log_resolve",
    name: "Log footage in Resolve",
    description: "Grade log footage (Apple Log, S-Log3, Blackmagic, DJI D-Log M) with a camera-specific Kinora LUT.",
    pages: ["Media", "Color", "Deliver"],
    steps: [
      { label: "Simple project", detail: "Color science DaVinci YRGB, timeline and output Rec.709 Gamma 2.4.", kind: "color" },
      { label: "Export for your camera", detail: "In Kinora, Export → Resolve → Simple project and pick your camera's log.", kind: "lut" },
      { label: "DJI D-Log M", detail: "Put DJI's own D-Log M to Rec.709 LUT on the first node, then the Kinora LUT exported for \"Rec.709 camera video\".", kind: "lut" },
      { label: "Node order", detail: "Node 01 balance, node 02 the Kinora LUT, then texture.", kind: "color" },
      { label: "Render", detail: "Deliver in your usual format.", kind: "delivery" },
    ],
    outputs: ["graded Rec.709 timeline"],
    accent: "from-chart-2 to-chart-3",
  },
  {
    id: "cinematic_short",
    name: "Cinematic Short",
    description: "Tighten cuts, apply a film look with your Kinora LUT or a free DCTL, deliver 4K.",
    pages: ["Media", "Edit", "Color", "Deliver"],
    steps: [
      { label: "Ingest + color manage", detail: "Set timeline color space and input CST.", kind: "color" },
      { label: "Tighten cuts", detail: "Assembly then trim pass; markers for VFX/audio.", kind: "edit" },
      { label: "Grade", detail: "Balance, then apply the Kinora LUT or a DCTL look.", kind: "lut" },
      { label: "Grain + halation", detail: "Add texture (Resolve Studio).", kind: "color" },
      { label: "Render 4K", detail: "H.265 or ProRes master plus a web H.264 proxy.", kind: "delivery" },
    ],
    outputs: ["3840x2160 master", "web proxy MP4"],
    accent: "from-chart-3 to-primary",
  },
  {
    id: "color_match",
    name: "Color Match",
    description: "Match your uploaded reference still, then refine with a Kinora LUT.",
    pages: ["Media", "Color", "Deliver"],
    steps: [
      { label: "Pick reference", detail: "Use the uploaded image as the shot/still target.", kind: "color" },
      { label: "Match", detail: "Shot Match / Color Match to the reference still.", kind: "color" },
      { label: "Refine look", detail: "Apply the Kinora LUT and blend by intensity.", kind: "lut" },
      { label: "Render", detail: "Render the matched timeline in your delivery format.", kind: "delivery" },
    ],
    outputs: ["graded timeline", "render in delivery format"],
    accent: "from-primary to-chart-3",
  },
];

export function getEditorWorkflow(id: string): EditorWorkflow | undefined {
  return EDITOR_WORKFLOWS.find((w) => w.id === id);
}

export function getEditorTarget(id: string): EditorTarget | undefined {
  return EDITOR_TARGETS.find((e) => e.id === id);
}

export interface EditorRecipe {
  editor: EditorTarget;
  lut: string;
  blend: number;
  nodeTree?: { node: number; label: string; type: string; file?: string }[];
  steps: string[];
  tips: string[];
}

/** Build an application recipe for a Kinora LUT in the chosen editor. */
export function buildEditorRecipe(editorId: string, lutFilename: string, intensity = 100): EditorRecipe {
  const editor = getEditorTarget(editorId);
  if (!editor) {
    throw new Error(`Unknown editor: ${editorId}`);
  }
  const blend = Math.round(intensity) / 100;

  const recipe: EditorRecipe = {
    editor,
    lut: lutFilename,
    blend,
    steps: editor.applySteps,
    tips: editor.notes,
  };

  if (editor.id === "resolve") {
    recipe.nodeTree = [
      { node: 1, label: "Balance", type: "corrector" },
      { node: 2, label: "CST / Color Management", type: "color-space-transform" },
      { node: 3, label: `LUT: ${lutFilename}`, type: "lut", file: lutFilename },
      { node: 4, label: "Grain / Halation (Studio)", type: "effect" },
      { node: 5, label: "Trim / Output", type: "corrector" },
    ];
  }

  return recipe;
}

// Backwards-compatible aliases.
export const RESOLVE_WORKFLOWS = EDITOR_WORKFLOWS;
export const buildResolveRecipe = buildEditorRecipe;
export const getWorkflow = getEditorWorkflow;
