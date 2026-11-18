/**
 * Where a Kinora look goes, by the file each app takes. One list for the
 * landing page and the install guide, so what we claim stays what we ship.
 * Only apps that load the file as-is are listed (no plugins, no conversions).
 */
export interface AppGroup { title: string; file: string; apps: string[] }

export const SUPPORTED_APPS: AppGroup[] = [
  { title: "Video", file: ".cube", apps: ["DaVinci Resolve (free and Studio)", "Premiere Pro", "Final Cut Pro", "After Effects", "CapCut (desktop)", "LumaFusion", "VN", "OBS"] },
  { title: "Photo", file: ".xmp profile · .cube", apps: ["Lightroom Classic", "Lightroom (desktop and phone)", "Camera Raw", "Photoshop", "Affinity Photo"] },
  { title: "Open source", file: "HALD · .cube", apps: ["darktable", "RawTherapee", "GIMP / G'MIC"] },
  { title: "Finishing", file: ".3dl · 65³ .cube", apps: ["Nuke", "Flame", "Baselight", "Lustre"] },
  { title: "Camera log", file: "Resolve export", apps: ["Apple Log", "DJI D-Log M", "Sony S-Log3", "ARRI LogC3 / LogC4", "Canon Log", "Panasonic V-Log", "Fujifilm F-Log", "Nikon N-Log", "RED Log3G10", "Blackmagic Film"] },
];

export const SUPPORTED_APP_COUNT = SUPPORTED_APPS.slice(0, 4).reduce((n, g) => n + g.apps.length, 0);
