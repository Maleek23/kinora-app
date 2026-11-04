/**
 * READ ME texts for the LUT packs made by make-packs.ts. Look lists and the
 * measured numbers are passed in, so the texts always match what was baked.
 */

export interface LookLine { name: string; note: string }
export interface Checks { meanDe: number; p99De: number; maxDe: number; dwgCode: number; greyMid: number; greyTints: string[] }

const wrap = (text: string, width = 84, indent = "") => {
  const out: string[] = []; let line = indent;
  for (const w of text.split(/\s+/)) {
    if (line.trim() && (line + " " + w).length > width) { out.push(line); line = indent + w; } else line = line.trim() ? `${line} ${w}` : indent + w;
  }
  if (line.trim()) out.push(line);
  return out.join("\n");
};
const lookList = (looks: LookLine[]) => looks.map(l => `  ${l.name}\n${wrap(l.note, 84, "      ")}`).join("\n");

/** Color Managed project settings, shared by every pack. */
const MANAGED_SETTINGS = `Project Settings > Color Management (names from Resolve 18-20; 21 is the same):
  Color science .................. DaVinci YRGB Color Managed
  Automatic color management ..... OFF  (untick it, so the options below appear)
  Color processing mode .......... Custom
  Input color space .............. your camera (or set it per clip, see below)
  Timeline color space ........... DaVinci WG/Intermediate
  Timeline working luminance ..... any (it only matters for tone mapping, which is off)
  Output color space ............. Rec.709 Gamma 2.4
  Input DRT ...................... None
  Output DRT ..................... None      <- important (older versions: "Output tone mapping")
  Gamut mapping / Limit output gamut: None / off, if your version shows them
  Use inverse DRT for SDR to HDR . off
Per clip: Media Pool > select clips > right-click > Input Color Space > your camera
  (e.g. Apple Log for iPhone Log footage, Blackmagic Design Film Gen 5 for BRAW,
  Rec.709 Gamma 2.4 or Rec.2100 HLG for normal phone video).`;

const FREE_NODE_KIT = `FREE RESOLVE TEXTURE KIT (grain, halation, vignette without Studio)
------------------------------------------------------------------
A LUT can only hold colour: every input colour maps to one output colour. Grain
(random per frame), halation and bloom (light spreading to neighbouring pixels),
light leaks and vignettes depend on where a pixel is, so they can't be in a .cube.
Add them after the LUT. Resolve Studio has Film Look Creator and the Film Grain
and Halation effects; in the free version build them from nodes:

  HALATION (red glow around bright lights), after the LUT node:
    1. After the LUT node add a serial node (Alt+S); with it selected, Alt+L
       (Add Layer). Both nodes now get the LUT's output and meet in a Layer
       Mixer; call the lower one "HALATION". Right-click the Layer Mixer >
       Composite Mode > Screen (or Add).
    2. In HALATION, Curves: drag the bottom of the curve so everything below
       about 75% goes black. Only the highlights are left.
    3. Blur palette: Radius 1.0-1.5 (wider for a bigger glow).
    4. Primaries: Gain to red-orange (red up, blue down), Saturation 70-100.
    5. Strength: Key palette > Key Output Gain 0.2-0.4 on HALATION.
  GRAIN: put a film-grain plate you are licensed to use on track V2 over the
    clip, Inspector > Composite Mode Overlay (or Soft Light), Opacity 10-30%.
    The plate should be mid-grey grain footage, at least your timeline size.
  VIGNETTE: a serial node with a Circular window, inverted, Softness 40-60,
    Gain or Offset down a little.
  SOFTNESS / BLOOM: a Layer node with Blur Radius 0.6-1.0 mixed at 10-20%.
Keep texture after the LUT so it sits "on the film", the way Kinora orders it.`;

export function resolveReadme(looks: LookLine[], c: Checks, date: string): string {
  return `KINORA RESOLVE PACK - film looks for log footage
================================================
Baked ${date} from the current Kinora engine with the app's own export code
(scripts/packs/make-packs.ts in the Kinora source; "npm run packs -- resolve").

${looks.length} film looks, each as a 65-point .cube, for two kinds of Resolve project.

FIRST: WHICH KIND OF PROJECT ARE YOU IN?
  Project Settings (gear, bottom right) > Color Management > Color science.
    "DaVinci YRGB"                 -> SIMPLE PROJECT. Use the camera folders below (steps 2-4).
    "DaVinci YRGB Color Managed"   -> COLOR MANAGED. Use the "DWG Color Managed" folder (step 5).
  Never mix them: a Simple-project LUT inside a Color Managed project is converted
  twice (much too bright and flat), and a Color Managed LUT in a Simple project
  looks dark and flat (log-looking).

SIMPLE PROJECT folders (camera log in -> Kinora film -> Rec.709 / Gamma 2.4 out):
  Blackmagic Film Gen5 (Pocket 4K-6K, BRAW)    <- use these for the Pocket 6K
  DaVinci Wide Gamut Intermediate (any camera)  <- any camera, via a Color Space Transform
  Sony S-Log3 SGamut3.Cine
  ARRI LogC3 AWG3

COLOR MANAGED folder (DaVinci WG/Intermediate in -> Kinora film -> DaVinci WG/Intermediate out):
  DWG Color Managed                             <- any camera Resolve has an input transform for.
                                                   Resolve does the camera conversion and the
                                                   final Rec.709 itself.

Both kinds give the same picture: each Color Managed LUT is the matching Simple LUT
run backwards through Resolve's own DWG -> Rec.709 Gamma 2.4 output transform.
They are COLOUR ONLY. Add grain and halation in Resolve (see step 3 and the
texture kit at the end).

DJI Osmo Action 5 Pro (D-Log M) has its own pack: Kinora-DJI-Action5-Pack.

THE LOOKS
---------
${lookList(looks)}

These are the film looks as they come, with no Print Lab changes, grade or
style. For a look you have changed in Kinora (Print Lab, Grade, a style), use
Develop > Export > "LUT for DaVinci Resolve": it bakes your exact settings for
any of Kinora's camera inputs. For curated negative x print x process looks,
see the Kinora Cine Print pack.


1. INSTALL
----------
Resolve > Project Settings > Color Management > Lookup Tables > "Open LUT Folder".
Copy the "Kinora-Resolve-Pack" folder in, then click "Update Lists". They appear under
LUTs > Kinora-Resolve-Pack > (your camera) in the Color page (right-click a node > LUT).
Replacing an older Kinora-Resolve-Pack? Delete the old folder first.


2. PROJECT SETTINGS (Pocket 6K, the simple way)
-----------------------------------------------
Project Settings > Color Management:
  Color science ............ DaVinci YRGB   (NOT "Color Managed")
  Timeline color space ..... Rec.709 Gamma 2.4
  Output color space ....... Rec.709 Gamma 2.4

Project Settings > Camera RAW > Blackmagic RAW:
  Decode using ............. Clip  (or Project, with the values below)
  Color Science ............ Gen 5
  Gamma .................... Blackmagic Design Film
  Gamut .................... Blackmagic Design (Wide Gamut)
  (ISO / white balance can be set per clip in the Camera Raw palette.)

If you shot ProRes in "Film" mode on the Pocket 6K, it is already Blackmagic
Film Gen 5: use the same LUTs.


3. NODE TREE
------------
  [01 BALANCE] -> [02 KINORA LUT] -> [03 TEXTURE] -> [04 FINAL TOUCHES]

01 BALANCE (before the LUT, in log)
   Set exposure and white balance here: Offset / printer points, or the
   Camera Raw ISO and white balance for BRAW. Aim for skin and mid tones to sit
   naturally. This is where you shape the shot; the LUT is the "film stock".

02 KINORA LUT
   Right-click the node > LUT > Kinora-Resolve-Pack > your camera > pick a look.
   Too strong? Lower this node's Key Output Gain (Key palette), e.g. 0.7.

03 TEXTURE (optional)
   Studio: Film Look Creator, or the Film Grain and Halation effects.
   Free Resolve: the texture kit at the end of this file.
   Keep halation subtle (Kinora's own default is 0.25 of its range).

04 FINAL TOUCHES
   Small contrast / saturation / window work after the look.


4. OTHER CAMERAS (DaVinci Wide Gamut LUTs)
------------------------------------------
Same project settings as step 2 (DaVinci YRGB, Rec.709 Gamma 2.4 timeline).
Node 01: Color Space Transform OFX
   Input  = your camera (e.g. Canon Cinema Gamut / Canon Log 3, Panasonic V-Log, iPhone Apple Log)
   Output color space = DaVinci Wide Gamut, Output gamma = DaVinci Intermediate
   Tone mapping = None, Gamut mapping = None
Node 02: balance (optional, now in DaVinci Intermediate)
Node 03: Kinora LUT from "DaVinci Wide Gamut Intermediate (any camera)".

In a "DaVinci YRGB Color Managed" project, use step 5 instead.


5. COLOR MANAGED PROJECT (DWG) - the "DWG Color Managed" folder
---------------------------------------------------------------
${MANAGED_SETTINGS}

Node tree: [01 BALANCE] -> [02 KINORA LUT from "DWG Color Managed"] -> [03 TEXTURE] -> [04 FINAL]
  Balance in node 01 as usual (Offset works well in DaVinci Intermediate).

Why Output DRT None: Kinora's LUT already contains the film look's whole tone
curve. Resolve's DaVinci tone mapping would compress the highlights a second time
(greyer whites, softer highlights).

What you get: the finished picture is display-referred Rec.709 (SDR, up to 100
nits). The round trip through DWG is exact for that range; there is no "extra"
highlight detail above 100 nits for HDR delivery.

Not sure it's set up right? The Kinora Validation Kit has a Color Managed test
(chart__dwg-managed.tif) that checks this exact routing and tells you if tone
mapping is on, the wrong LUT is used, or a clip was converted twice.


6. CHECKS (measured on these files when they were baked)
---------
- Each .cube against Kinora's engine, on realistic scene colours encoded in each
  camera's log: mean ${c.meanDe.toFixed(2)} dE00, 99% under ${c.p99De.toFixed(2)}, worst ${c.maxDe.toFixed(2)}
  (the worst cases are saturated colours at the edge of a camera gamut, where
  a cube interpolates across a steep part of the look).
- Mid grey stays neutral through every look (|a*|, |b*| at most ${c.greyMid.toFixed(2)}). Away from
  mid grey some looks tint greys on purpose, as their prints do:
${c.greyTints.map(t => wrap(t, 84, "    ")).join("\n")}
- DWG Color Managed cubes, run through Resolve's output transform, give the Simple
  cubes' values back to within ${c.dwgCode.toFixed(4)} of a Rec.709 code value, at every cube
  point.
- Built from the published Blackmagic, DaVinci, Sony and ARRI log curves and gamuts.

Not for: footage that is already Rec.709 in a Simple project (use the normal
Kinora .cube export from the app for that), or HDR/HLG delivery.


${FREE_NODE_KIT}

Kinora · film data adapted from spectral_film_lut (J. Lohse, MIT) · look names are Kinora's own.
`;
}

export function djiReadme(looks: LookLine[], c: Checks, date: string): string {
  return `KINORA FOR DJI OSMO ACTION 5 PRO  (free DaVinci Resolve)
=========================================================
Baked ${date} from the current Kinora engine (scripts/packs/make-packs.ts).

DJI does not publish the D-Log M maths, and Resolve's built-in "DJI D-Log"
transform is a different profile (it gives wrong contrast on D-Log M). So the
reliable route is two LUT nodes: DJI's own conversion first, then Kinora.

1. GET DJI'S OFFICIAL LUT (free, from DJI)
   dji.com > Osmo Action 5 Pro > Downloads > "DJI OSMO Action 5 Pro D-Log M to Rec.709 V1.cube"
   Install it in the same Resolve LUT folder as Kinora (Project Settings >
   Color Management > Open LUT Folder > copy > Update Lists).

2. PROJECT SETTINGS
   Color science DaVinci YRGB (not Color Managed).
   Timeline and output color space: Rec.709 Gamma 2.4.

3. NODE TREE (Color page)
   01 BALANCE  -> 02 DJI D-Log M to Rec.709 -> 03 KINORA LOOK -> 04 HALATION -> 05 VIGNETTE -> 06 FINAL
   01 BALANCE: exposure and white balance BEFORE the DJI LUT (Offset wheel).
               Aim for natural skin; don't push highlights to clipping here.
   02: right-click > LUT > DJI ... D-Log M to Rec.709 V1
   03: right-click > LUT > Kinora-Resolve-Pack > DJI Action 5 Pro ... > pick a look
       Too strong: Key palette > Key Output Gain 0.6-0.8.
   04-06: see the free texture kit at the end of this file.

   Shot in the Action 5's "Normal" colour mode instead of D-Log M? Skip node 02:
   the Kinora DJI LUTs work directly on Normal footage.

4. THE LOOKS
${lookList(looks)}

   Daytime streets: K-1 Kinora Print, N-250D Day Cine, N-50D Fine Day.
   Night, neon, practicals: N-500T Night Cine, N-320T Low Light.
   Nostalgic: X-200T Nineties, C-125 Seventies. Softer: E-500 Soft Cine.
   More (negative x print x process): the Kinora Cine Print pack has a
   "DJI D-Log M - after DJI's LUT" folder too.

CHECKED (on these files, when baked): mid grey stays neutral through Kinora (|a*|,
|b*| at most ${c.greyMid.toFixed(2)}; some looks warm or cool the highlights and shadows on
purpose, see the main READ ME); each .cube matches Kinora's engine to ${c.meanDe.toFixed(2)} dE00
on average.
LIMIT: highlights are limited to what DJI's Rec.709 LUT keeps; for the most
highlight latitude, expose D-Log M so skies aren't near clipping.

5. COLOR MANAGED PROJECT (DaVinci YRGB Color Managed, DWG timeline)
   Use this if you mix the DJI with iPhone or other cameras in one Color Managed
   project. Otherwise the Simple project above is the easiest.
   Project Settings > Color Management:
     Color science DaVinci YRGB Color Managed, Automatic color management OFF,
     Color processing mode Custom, Timeline color space DaVinci WG/Intermediate,
     Output color space Rec.709 Gamma 2.4, Input DRT None, Output DRT None
     (older versions: tone mapping None), gamut mapping None / off.

   DJI D-Log M clips: Resolve has no input transform it gets right for D-Log M,
   so let DJI's LUT do it:
     Media Pool > right-click the DJI clips > Input Color Space > DaVinci WG/Intermediate
       (this tells Resolve "leave these pixels alone")
     01 BALANCE -> 02 DJI D-Log M to Rec.709 V1 -> 03 KINORA LUT from
       "DWG Color Managed - DJI D-Log M after DJI LUT" -> 04 texture / final
   Same picture as the Simple project route, exactly.

   iPhone and other cameras in the same project: set their Input Color Space to
   the camera (iPhone Log footage: Apple Log; normal iPhone video: Rec.709 Gamma 2.4,
   or Rec.2100 HLG for HDR clips), then one LUT from "DWG Color Managed".

   Wrong LUT for the project? A Simple LUT in a Color Managed project looks far too
   bright and flat; a Color Managed LUT in a Simple project looks dark and flat.


${FREE_NODE_KIT}
`;
}

export interface CineInput { folder: string; what: string; where: string }
export interface Distinct { min: number; minPair: string; median: number; images: number }

export function cinePrintReadme(looks: (LookLine & { texture?: boolean })[], inputs: CineInput[], c: Checks, c33: Checks, d: Distinct, date: string, credits: string): string {
  return `KINORA CINE PRINT - ${looks.length} negative x print x process looks
${"=".repeat(52)}
Baked ${date} from the current Kinora engine with the app's own export code
(scripts/packs/make-packs.ts in the Kinora source; "npm run packs -- cineprint").

Each look is a camera negative printed on a projection print by a film lab, the
way a cinema release print is made: which negative, which print stock, how the
negative was developed (normal, pushed, pulled), whether the print skipped the
bleach (bleach bypass) or was pre-flashed, and how the printer lights were set
(the "timing": lighter or darker, warmer or cooler). All of it comes from
Kinora's Print Lab, which simulates the negative and print dyes spectrally and
balances the printer lights so mid grey always prints at the right level.
In Kinora they are the "Cine Print" family in Looks (CP-01 to CP-19, with the
Print section already set) and the styles named in CP-20 to CP-24.

How different are they? Every pair of looks differs by at least ${d.min.toFixed(1)} dE00
on average over ${d.images} test photos (median pair ${d.median.toFixed(1)}; closest pair:
${d.minPair}).
Why the timing matters: once the printer lights are balanced, two negatives on
the same print look much closer than their names suggest (often under 1 dE00);
the print, the process and the timing make most of the difference you see.

THE LOOKS
---------
${lookList(looks.map(l => ({ name: l.name, note: l.note + (l.texture ? " (In Kinora this style also adds grain, halation and other texture; the LUT is its colour only.)" : "") })))}

Printer points: 1 point = 1/12 stop of printer light. "Printed light/dark" = 3
points less/more light overall. "Warm/cool" = 2 points on the red and blue
lights (warm: less red, more blue light). "Green/magenta" = 2 points on the
green light. Push/pull = development time (published push/pull times for cine negative).
Bleach bypass 50% / 100% = that share of the print's silver left in. Flashed
print / negative = a uniform pre-exposure before development (full strength).


WHICH FOLDER
------------
Each folder has all ${looks.length} looks, in two sizes:
  65-point (grading)    for the grade and the final render
  33-point (monitoring) for on-set monitors, camera and recorder LUT slots,
                        and editing apps that only take 33-point cubes
                        (the 33s match the 65s closely; render with the 65s).

${inputs.map(i => `  ${i.folder}\n${wrap(i.what, 84, "      ")}\n${wrap(i.where, 84, "      ")}`).join("\n\n")}


SIMPLE PROJECT OR COLOR MANAGED? (DaVinci Resolve)
-------------------------------------------------
Project Settings (gear, bottom right) > Color Management > Color science:
  "DaVinci YRGB"                -> SIMPLE PROJECT: use the "Rec.709 video",
                                   "Apple Log", "DJI D-Log M" or "DaVinci Wide
                                   Gamut Intermediate - Simple project" folders.
  "DaVinci YRGB Color Managed"  -> COLOR MANAGED: use "DWG Color Managed".
Never mix them: a Simple-project LUT in a Color Managed project is converted twice
(much too bright and flat); a Color Managed LUT in a Simple project looks dark and
flat (log-looking).

Simple project:
  Color science DaVinci YRGB, Timeline and Output color space Rec.709 Gamma 2.4.
  Apple Log / Rec.709 / DJI clips: the LUT takes the clip as recorded.
  Any other camera: node 01 = Color Space Transform (Input: your camera; Output:
  DaVinci Wide Gamut / DaVinci Intermediate; tone and gamut mapping None), then
  a LUT from "DaVinci Wide Gamut Intermediate - Simple project".

Color Managed:
${MANAGED_SETTINGS.split("\n").map(l => "  " + l).join("\n")}
  DJI D-Log M: easiest in a Simple project (DJI's LUT, then the "DJI D-Log M"
  folder). In a Color Managed project, export that look from Kinora instead
  (Develop > Export > LUT for DaVinci Resolve > Color managed > DJI D-Log M
  after DJI's LUT): Resolve has no reliable input transform for D-Log M.


NODE ORDER
----------
  [01 BALANCE] -> [02 CINE PRINT LUT] -> [03 TEXTURE] -> [04 FINAL]
  DJI D-Log M: [01 BALANCE] -> [DJI D-Log M to Rec.709] -> [02 CINE PRINT LUT] -> ...
01 BALANCE before the LUT: exposure and white balance, like a colourist timing the
   negative. Offset (or Resolve's printer-light keys) moves the image the way the
   timing does.
02 CINE PRINT LUT: right-click > LUT > Kinora-Cine-Print-Pack > size > input > look.
   Too strong? Key palette > Key Output Gain 0.6-0.8 on this node.
03 TEXTURE after the LUT (see below).
04 FINAL: windows, small contrast and saturation touches.
Expose and balance so mid grey sits where it should: the looks were made for
mid grey (18%) to land on the print's aim. Very over- or under-exposed footage
will look like a badly timed print, which is part of the charm, or not.


${FREE_NODE_KIT}


CHECKS (measured on these files when they were baked)
------
- Each .cube against Kinora's engine on realistic colours encoded for its input:
  65-point: mean ${c.meanDe.toFixed(2)} dE00, 99% under ${c.p99De.toFixed(2)}, worst ${c.maxDe.toFixed(2)}
  33-point: mean ${c33.meanDe.toFixed(2)} dE00, 99% under ${c33.p99De.toFixed(2)}, worst ${c33.maxDe.toFixed(2)}
  (the worst cases are saturated colours at the edge of the input gamut, where
  a cube interpolates across a steep part of the look).
- DWG Color Managed cubes run through Resolve's output transform give the Simple
  cubes' values back to within ${Math.max(c.dwgCode, c33.dwgCode).toFixed(4)} of a Rec.709 code value, at every
  cube point.
- Grey is NOT always neutral here, on purpose: warm, cool, green and magenta
  timings tint the whole print, as they would at a lab.

CONTACT SHEET
-------------
"Kinora Cine Print - contact sheet.jpg" shows all ${looks.length} looks (colour only, as the
LUTs do it) on four pictures.
${wrap(credits)}

LIMITS
------
- Colour only: no grain, halation, bloom, gate weave or leaks (see the texture kit).
- SDR Rec.709 output (100 nits); not for HDR delivery.
- Print Lab's push/pull, bleach bypass and flashing are physical models fitted to
  published behaviour, not measurements of one particular lab's process.

Kinora · film data adapted from spectral_film_lut (J. Lohse, MIT) · all look names
are Kinora's own; no film-stock or product names are used.
`;
}
