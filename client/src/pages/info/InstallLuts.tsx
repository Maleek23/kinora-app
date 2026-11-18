import { useEffect } from "react";
import { Link } from "wouter";
import { Footer } from "@/components/layout/Footer";

/** One editor's steps. */
function App({ id, title, lede, children }: { id: string; title: string; lede: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 space-y-3 border-t border-border pt-6" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="k-section-title text-lg">{title}</h2>
      <p className="text-sm text-muted-foreground">{lede}</p>
      <div className="space-y-3 text-sm leading-relaxed text-muted-foreground [&_a]:underline [&_h3]:text-sm [&_h3]:font-medium [&_h3]:text-foreground [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5 [&_strong]:font-medium [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
        {children}
      </div>
    </section>
  );
}

const APPS = [
  { id: "resolve", label: "DaVinci Resolve" },
  { id: "dji", label: "DJI D-Log M" },
  { id: "capcut", label: "CapCut" },
  { id: "premiere", label: "Premiere Pro" },
  { id: "final-cut", label: "Final Cut Pro" },
  { id: "lightroom", label: "Lightroom" },
  { id: "photoshop", label: "Photoshop" },
];

/**
 * Install LUTs (/resources/install-luts): how to load a Kinora .cube in each
 * editor. Matches the Help centre and docs/LAB.md (Simple vs Color managed,
 * DJI after DJI's own LUT).
 */
export default function InstallLuts() {
  useEffect(() => {
    document.title = "Install LUTs · Kinora";
    const h = window.location.hash.slice(1);
    if (h) requestAnimationFrame(() => document.getElementById(h)?.scrollIntoView({ block: "start" }));
    return () => { document.title = "Kinora"; };
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <main className="container mx-auto max-w-3xl px-4 py-12" data-testid="install-luts-page">
        <div className="k-page-head">
          <p className="k-eyebrow">Kinora · guides</p>
          <h1 className="k-title">Install a Kinora LUT</h1>
          <p className="k-lede">
            Every Kinora LUT is a standard <strong>.cube</strong> file, and Lightroom gets the same look as a profile (<strong>.xmp</strong>). Pick the right one for your footage, then follow the
            steps for your editor. A LUT carries colour only: grain, halation and other texture stay in Kinora or go on top in your editor.
          </p>
        </div>

        <nav aria-label="Editors" className="flex flex-wrap gap-2">
          {APPS.map(a => (
            <a key={a.id} href={`#${a.id}`} className="inline-flex min-h-[36px] items-center rounded-full border border-border px-3 text-xs leading-none text-muted-foreground hover:text-foreground">{a.label}</a>
          ))}
        </nav>

        <section className="mt-8 space-y-3" aria-labelledby="which-title" data-testid="install-which">
          <h2 id="which-title" className="k-section-title text-lg">First: which LUT do you need?</h2>
          <div className="k-table-wrap">
            <table className="k-table" style={{ whiteSpace: "normal" }}>
              <caption className="sr-only">Which Kinora export to use for which footage</caption>
              <thead><tr><th scope="col">Your footage</th><th scope="col" style={{ textAlign: "left" }}>Export from Develop</th></tr></thead>
              <tbody className="[&_td]:whitespace-normal [&_td]:text-left [&_th]:whitespace-normal">
                <tr><th scope="row" style={{ fontWeight: 400 }}>Normal phone video, DJI Normal mode, any Rec.709 clip, photos</th><td>Export → <strong>Cube LUT</strong>. Works in every video editor below and Photoshop.</td></tr>
                <tr><th scope="row" style={{ fontWeight: 400 }}>Photos in Lightroom (Classic, desktop or phone) or Camera Raw</th><td>Export → <strong>Lightroom</strong> profile (.xmp). See <a href="#lightroom" className="underline">Lightroom</a>.</td></tr>
                <tr><th scope="row" style={{ fontWeight: 400 }}>Log footage in a Resolve <strong>Simple</strong> project (DaVinci YRGB, Resolve's default)</th><td>Export → <strong>LUT for DaVinci Resolve</strong> → Simple project, then pick your camera under Footage.</td></tr>
                <tr><th scope="row" style={{ fontWeight: 400 }}>A Resolve <strong>Color managed</strong> project with a DaVinci WG/Intermediate timeline</th><td>Export → <strong>LUT for DaVinci Resolve</strong> → Color managed (DWG). One LUT fits every camera.</td></tr>
                <tr><th scope="row" style={{ fontWeight: 400 }}>DJI D-Log M</th><td>DJI's own D-Log M LUT first, then Kinora's. See <a href="#dji" className="underline">DJI D-Log M</a>.</td></tr>
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">
            Bought a pack? The folders inside are named the same way: pick the folder for what you shoot. Use 65-point files for
            grading and 33-point files where an editor prefers smaller files.
          </p>
        </section>

        <div className="mt-8 space-y-8">
          <App id="resolve" title="DaVinci Resolve (free or Studio)" lede="The free version loads .cube LUTs exactly like Studio.">
            <h3>Add the LUT</h3>
            <ol>
              <li>Open <strong>Project Settings → Color Management</strong> and click <strong>Open LUT Folder</strong>.</li>
              <li>Copy the .cube file (or a pack folder) into that folder.</li>
              <li>Back in Project Settings, click <strong>Update Lists</strong>.</li>
              <li>On the <strong>Color</strong> page, add a node after your balance, right-click it → <strong>LUT</strong>, and pick the Kinora LUT.</li>
            </ol>
            <h3>Simple project or Color managed?</h3>
            <ul>
              <li><strong>Simple</strong> (DaVinci YRGB, the default): use the Simple LUT for your camera. Keep a Rec.709 Gamma 2.4 timeline and output.</li>
              <li><strong>Color managed</strong>: set Color science to <strong>DaVinci YRGB Color Managed</strong>, Color processing mode <strong>Custom</strong>, Timeline color space <strong>DaVinci WG/Intermediate</strong>, Output <strong>Rec.709 Gamma 2.4</strong>, and Input and Output DRT (tone mapping) to <strong>None</strong>. Set each clip's Input Color Space to its camera. Then use the Color managed (DWG) LUT.</li>
            </ul>
            <p>Don't mix them up: a Simple LUT inside a Color managed project gets converted twice and looks wrong. More in <Link href="/help#resolve-simple">Help</Link>.</p>
          </App>

          <App id="dji" title="DJI D-Log M (Osmo Action, Mini, Air, Mavic)" lede="DJI doesn't publish the maths for D-Log M, so Kinora works after DJI's own conversion.">
            <ol>
              <li>Download DJI's <strong>D-Log M to Rec.709</strong> LUT for your camera from DJI's website.</li>
              <li>In Develop, choose Export → <strong>LUT for DaVinci Resolve</strong>. Under Footage pick <strong>Rec.709 camera video (DJI, GoPro, phones)</strong>, or in a Color managed project <strong>DJI D-Log M after DJI's LUT</strong>.</li>
              <li>In Resolve, put DJI's LUT on the first node and Kinora's LUT on the node after it.</li>
              <li>Color managed project only: set those clips' <strong>Input Color Space</strong> to DaVinci WG/Intermediate so Resolve leaves them alone.</li>
            </ol>
            <p>Shot in DJI's Normal mode instead? It's already Rec.709: use the regular Cube LUT on its own.</p>
          </App>

          <App id="capcut" title="CapCut (desktop)" lede="CapCut on Mac and Windows imports .cube LUTs. Use the Rec.709 Cube LUT.">
            <ol>
              <li>Select your clip and open <strong>Adjust</strong> in the panel on the right.</li>
              <li>Find <strong>LUT</strong>, choose <strong>Import</strong>, and pick the .cube file.</li>
              <li>Choose the imported LUT from the list. Lower its strength if you want a lighter look.</li>
            </ol>
            <p>Log footage in CapCut? Convert it to Rec.709 first (for DJI, with DJI's LUT), then add the Kinora Cube LUT.</p>
          </App>

          <App id="premiere" title="Premiere Pro" lede="Use the Lumetri Color panel.">
            <ol>
              <li>Open <strong>Window → Lumetri Color</strong> and select your clip.</li>
              <li>For Rec.709 footage: under <strong>Creative → Look</strong>, choose <strong>Browse…</strong> and pick the Kinora Cube LUT.</li>
              <li>For log footage with a Kinora log LUT from a pack (for example the Apple Log folder): under <strong>Basic Correction → Input LUT</strong>, choose <strong>Browse…</strong> and pick it. Leave Creative → Look empty.</li>
              <li>Balance exposure and white balance in Basic Correction before judging the look.</li>
            </ol>
            <p>If Premiere also converts log automatically (newer versions can), turn that off for the clip so the footage isn't converted twice.</p>
          </App>

          <App id="final-cut" title="Final Cut Pro" lede="Use the Custom LUT effect.">
            <ol>
              <li>In the <strong>Effects</strong> browser, open <strong>Color</strong> and drag <strong>Custom LUT</strong> onto your clip.</li>
              <li>In the <strong>Inspector</strong>, open the LUT menu → <strong>Choose Custom LUT…</strong> and pick the .cube file.</li>
              <li>Rec.709 footage: use the Kinora Cube LUT. Apple Log: use a Kinora Apple Log LUT, and set the clip's camera LUT to None so it isn't converted twice.</li>
            </ol>
          </App>

          <App id="lightroom" title="Lightroom and Camera Raw" lede="For stills. Lightroom can't open .cube files, so export the Lightroom profile (.xmp): it carries the same look.">
            <ol>
              <li><strong>Lightroom Classic:</strong> Develop → click the four squares next to <strong>Profile</strong> → <strong>+</strong> → <strong>Import Profiles…</strong> and pick the .xmp.</li>
              <li><strong>Lightroom on desktop:</strong> Edit → <strong>Profile</strong> → <strong>Browse</strong> → <strong>⋯</strong> → <strong>Import Profiles…</strong>. It syncs to Lightroom on your phone.</li>
              <li><strong>Lightroom on a phone:</strong> open a photo → <strong>Presets</strong> → <strong>⋯</strong> → <strong>Import Presets &amp; Profiles</strong>.</li>
              <li><strong>Camera Raw:</strong> open the Profile Browser → <strong>Import Profiles…</strong>.</li>
              <li>Find it under <strong>Profiles → Kinora</strong>. The <strong>Amount</strong> slider runs from 0 to 200%.</li>
            </ol>
          </App>

          <App id="photoshop" title="Photoshop" lede="For stills, as an adjustment layer.">
            <ol>
              <li>Choose <strong>Layer → New Adjustment Layer → Color Lookup</strong>.</li>
              <li>In Properties, open <strong>3DLUT File</strong> → <strong>Load 3D LUT…</strong> and pick the Kinora Cube LUT.</li>
              <li>Lower the layer's opacity for a lighter look.</li>
            </ol>
          </App>
        </div>

        <section className="mt-10 space-y-2 border-t border-border pt-6 text-sm text-muted-foreground [&_a]:underline">
          <h2 className="k-section-title text-lg text-foreground">If it looks wrong</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>Very flat or very contrasty: the LUT doesn't match the footage. Check the table at the top.</li>
            <li>In Resolve: check the project type (Simple or Color managed) matches the LUT you exported.</li>
            <li>Colours still off? See the <Link href="/help">Help centre</Link>, or check the LUT with <Link href="/analyze">Check</Link>.</li>
          </ul>
        </section>
      </main>
      <Footer />
    </div>
  );
}
