import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { Footer } from "@/components/layout/Footer";
import { useSupportEmail } from "@/hooks/use-support-email";
import { TIER_CONFIG, annualSavingPercent } from "@shared/tiers";
import { ManageBilling } from "@/components/shared/ManageBilling";
import { hideWebPurchases } from "@/lib/native/platform";

/** Help topics about buying on the web. Hidden in the iPhone app (App Store 3.1.1; see hideWebPurchases). */
const WEB_PURCHASE_TOPICS = new Set(["plans", "refunds"]);

/**
 * Help centre (/help): short, plain answers to the questions people ask most.
 * Rule from the operating plan: a question asked three times becomes an entry here.
 * Each answer has an id, so support can link straight to it (/help#resolve-dwg).
 */
interface Entry { id: string; q: string; keywords: string; a: (ctx: Ctx) => ReactNode }
interface Topic { id: string; title: string; entries: Entry[] }
interface Ctx { email: string }

const money = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);
const plus = TIER_CONFIG.plus, pro = TIER_CONFIG.pro, free = TIER_CONFIG.free;

const Mail = ({ email, subject }: { email: string; subject?: string }) => (
  <a href={`mailto:${email}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`}>{email}</a>
);

const TOPICS: Topic[] = [
  {
    id: "saving",
    title: "Saving and exporting",
    entries: [
      {
        id: "where-saved", q: "Where are my photos and looks saved?", keywords: "save device browser storage my looks lost cleared",
        a: () => (<>
          <p>Your photos never leave your device. Kinora develops them in your browser and doesn't upload them.</p>
          <p>Looks you keep with <strong>Save this look to My looks</strong> are stored in this browser on this device. They don't follow you to another browser or phone, and clearing your browser's site data deletes them.</p>
          <p>To keep a look safe or move it, open <strong>Export</strong> and download it as a <strong>.kinora</strong> file. Open that file in Kinora on any device to get the look back, colour and texture included.</p>
        </>),
      },
      {
        id: "export-how", q: "How do I export a photo, a video or a LUT?", keywords: "export download jpeg cube lut finished photo video",
        a: () => (<>
          <p>In Develop, pick a look, then press <strong>Export</strong>. You can download:</p>
          <ul>
            <li><strong>Finished photo</strong> or <strong>video</strong>: the full film render, with grain, halation and other texture.</li>
            <li><strong>Cube LUT</strong>: the look's colour as a .cube file for editors (for Rec.709 or phone footage).</li>
            <li><strong>LUT for DaVinci Resolve</strong>: for log footage, in a Simple or a Color managed project (see below).</li>
            <li><strong>.kinora</strong>: the look itself, to open again in Kinora.</li>
          </ul>
        </>),
      },
      {
        id: "preview-vs-live", q: "What's the difference between the preview and the live site?", keywords: "preview live site demo account billing email sign in",
        a: () => (<>
          <p>Kinora's <strong>preview</strong> is a copy of the app that runs entirely in your browser, with no server behind it. Develop, looks and exports work the same, but:</p>
          <ul>
            <li>Signing in only pretends: the account exists in that browser and nowhere else.</li>
            <li>Plans, payments, password-reset emails and the iPhone waitlist don't work there.</li>
            <li>Some browsers block downloads inside a preview window. If a download doesn't start, use the live site.</li>
          </ul>
          <p>On the <strong>live site</strong>, your account, plan and saved LUTs are kept on Kinora's server. Your photos still stay on your device.</p>
        </>),
      },
      {
        id: "download-blocked", q: "My export didn't download.", keywords: "download blocked nothing happens export failed safari",
        a: () => (<>
          <p>Check your browser's downloads list first; some browsers save without asking. Then:</p>
          <ul>
            <li>Allow downloads for this site if your browser asks.</li>
            <li>Very large photos (24 MP and up) take a while on phones. Keep the tab open until the file appears.</li>
            <li>On iPhone, files go to the Files app, under Downloads.</li>
          </ul>
        </>),
      },
    ],
  },
  {
    id: "resolve",
    title: "DaVinci Resolve",
    entries: [
      {
        id: "resolve-simple", q: "Simple project or Color managed (DWG)? Which LUT do I need?", keywords: "resolve davinci simple yrgb color managed dwg wide gamut intermediate project settings",
        a: () => (<>
          <p>Check <strong>Project Settings → Color Management → Color science</strong> in Resolve.</p>
          <ul>
            <li><strong>DaVinci YRGB</strong> (Resolve's default): choose <strong>Simple project</strong>. Pick your camera under Footage. The LUT turns that camera's log into the finished Rec.709 picture. Use a Rec.709 Gamma 2.4 timeline and balance your shot on a node before the LUT.</li>
            <li><strong>DaVinci YRGB Color Managed</strong> with a <strong>DaVinci WG/Intermediate</strong> timeline: choose <strong>Color managed (DWG)</strong>. Resolve converts each camera itself, so one LUT fits every clip. Set output to Rec.709 Gamma 2.4 and set Input and Output DRT (tone mapping) to <strong>None</strong>.</li>
          </ul>
          <p>Don't mix them up. A Simple-project LUT in a Color managed project gets converted twice and looks wrong.</p>
          <p>More detail: <Link href="/guides">Guides</Link> and <Link href="/resources/install-luts">installing LUTs</Link>.</p>
        </>),
      },
      {
        id: "resolve-install", q: "Where do I put the .cube file in Resolve?", keywords: "install lut folder resolve open lut folder refresh",
        a: () => (<>
          <p>In Resolve, open <strong>Project Settings → Color Management → Open LUT Folder</strong>, copy the .cube there, then press <strong>Update Lists</strong>. On the Color page, right-click a node → <strong>LUT</strong> and pick it. Step by step: <Link href="/resources/install-luts">installing LUTs</Link>.</p>
        </>),
      },
    ],
  },
  {
    id: "cameras",
    title: "Cameras and log footage",
    entries: [
      {
        id: "dji-dlogm", q: "How do I use Kinora with DJI D-Log M?", keywords: "dji d-log m dlog drone osmo action mavic mini",
        a: () => (<>
          <p>DJI doesn't publish the maths for D-Log M, so Kinora works after DJI's own conversion:</p>
          <ol>
            <li>Download DJI's <strong>D-Log M to Rec.709</strong> LUT from DJI's website.</li>
            <li>In Develop, choose Export → LUT for DaVinci Resolve. Under Footage pick <strong>Rec.709 camera video (DJI, GoPro, phones)</strong>, or in a Color managed project <strong>DJI D-Log M after DJI's LUT</strong>.</li>
            <li>In Resolve, put DJI's LUT on the first node and Kinora's LUT on the node after it.</li>
          </ol>
          <p>In a Color managed project, also set those clips' <strong>Input Color Space</strong> to DaVinci WG/Intermediate so Resolve leaves them alone.</p>
        </>),
      },
      {
        id: "apple-log", q: "How do I use Kinora with iPhone Apple Log?", keywords: "iphone apple log prores 15 pro 16 pro",
        a: () => (<>
          <p>Apple Log is supported directly (iPhone 15 Pro and later).</p>
          <ul>
            <li><strong>Simple project:</strong> Export → LUT for DaVinci Resolve, Footage <strong>Apple Log (iPhone)</strong>. Put the LUT on a node after your balance.</li>
            <li><strong>Color managed:</strong> leave the clip's Input Color Space as Apple Log and use the Color managed (DWG) LUT. Resolve converts the clip; the same LUT then fits your other cameras.</li>
          </ul>
          <p>For phone video that isn't Apple Log (the normal camera mode), use the regular Cube LUT.</p>
        </>),
      },
      {
        id: "other-log", q: "Which other cameras are supported?", keywords: "sony slog3 arri logc canon clog panasonic vlog red fujifilm flog nikon nlog blackmagic braw",
        a: () => (<p>The Resolve export covers Sony S-Log3, ARRI LogC3 and LogC4, Canon Log 2 and 3, Panasonic V-Log, RED Log3G10, Fujifilm F-Log and F-Log2, Nikon N-Log, Blackmagic Film Gen 5, Apple Log and DaVinci Wide Gamut. In a Color managed project, any camera Resolve can convert works with the one DWG LUT.</p>),
      },
    ],
  },
  {
    id: "looks",
    title: "Looks and texture",
    entries: [
      {
        id: "texture-not-in-lut", q: "Why doesn't my LUT have the grain, halation or light leaks?", keywords: "texture grain halation bloom leaks lut missing flat different",
        a: () => (<>
          <p>A LUT can only change colour: each input colour maps to one output colour, the same for every pixel. Grain, halation, bloom, softness and light leaks depend on where a pixel is and what's around it, so no LUT file can hold them.</p>
          <p>Kinora puts the colour in the LUT and leaves texture out on purpose. For the full look with texture, export the finished photo or video from Develop. In your editor, add grain and halation after the LUT with its own tools.</p>
        </>),
      },
      {
        id: "lut-looks-different", q: "The LUT looks different from Kinora's preview.", keywords: "lut wrong colour different washed out contrast",
        a: () => (<ul>
          <li>Check the footage matches the LUT's input: Cube LUTs expect Rec.709 or phone video; log footage needs the Resolve export for that camera.</li>
          <li>Check the Resolve project type (Simple or Color managed) matches the LUT you exported.</li>
          <li>Texture isn't in the LUT (see above), so a LUT looks cleaner than the finished photo.</li>
          <li>Lightroom can't load .cube files. Use the photo export, or Photoshop's Color Lookup.</li>
        </ul>),
      },
    ],
  },
  {
    id: "formats",
    title: "Formats and sizes",
    entries: [
      {
        id: "formats-in", q: "What can I open?", keywords: "open import raw dng heic jpeg png video mov mp4",
        a: () => (<p>Photos in JPEG, PNG, HEIC, WebP and TIFF; RAW as DNG (including DJI and phone DNGs); and video your browser can play, such as MP4 and MOV. Very large RAW files can be slow on older phones.</p>),
      },
      {
        id: "formats-out", q: "Which export formats and sizes are there?", keywords: "export jpeg png tiff webp avif heic 16-bit size resolution 4k video quality",
        a: () => (<>
          <ul>
            <li><strong>Photos:</strong> JPEG, PNG, TIFF, WebP, AVIF and HEIC where your browser supports them. PNG and TIFF also come in 16-bit. Sizes from 2048 px up to the original, plus ×1.5 and ×2 film upscale (it enlarges the grain, it doesn't invent detail). Large photos are rendered in tiles at full size.</li>
            <li><strong>Video:</strong> Standard, High or Master quality, at the original size (up to 4K) or 1080p. 10-bit where your browser can encode it.</li>
            <li><strong>LUTs:</strong> .cube at 33 points, or 65 points for mastering on Pro.</li>
          </ul>
          <p>What your plan includes is under <a href="#plans">Plans and billing</a>.</p>
        </>),
      },
    ],
  },
  {
    id: "plans",
    title: "Plans and billing",
    entries: [
      {
        id: "plans-compare", q: "What do Free, Plus and Pro include?", keywords: "plans price free plus pro compare limits monthly yearly",
        a: () => (<>
          <ul>
            <li><strong>Free:</strong> {free.features.join("; ")}.</li>
            <li><strong>Plus</strong> ({money(plus.priceMonthly)} a month or {money(plus.priceYearly)} a year, {annualSavingPercent("plus")}% less): {plus.features.join("; ")}.</li>
            <li><strong>Pro</strong> ({money(pro.priceMonthly)} a month or {money(pro.priceYearly)} a year, {annualSavingPercent("pro")}% less): {pro.features.join("; ")}.</li>
          </ul>
          <p>Prices are in US dollars, plus tax where it applies. While Kinora is in beta, some limits may not be switched on yet. Details on <Link href="/upgrade">Plans</Link>.</p>
        </>),
      },
      {
        id: "cancel", q: "How do I cancel or change my plan?", keywords: "cancel subscription change plan downgrade upgrade billing card",
        a: ({ email }) => (<>
          <p>To upgrade, go to <Link href="/upgrade">Plans</Link>. To cancel, change plan, update your card or get invoices, use <b>Manage billing</b> (also in <Link href="/settings">Settings</Link>). When you cancel, you keep your plan until the end of the period you paid for.</p>
          <p><ManageBilling /></p>
          <p>If that doesn't work for you, email <Mail email={email} subject="Cancel or change my plan" /> from your account's email address and we'll do it for you.</p>
          <p>Bought in the iPhone app? Apple handles that subscription: Settings → your name → Subscriptions.</p>
        </>),
      },
      {
        id: "discounts", q: "Are there student or creator discounts?", keywords: "student discount creator 40% coupon promo",
        a: ({ email }) => (<p>Yes: students and creator-programme members get 40% off yearly plans. Email <Mail email={email} subject="Student or creator discount" /> with proof of study or a link to your work.</p>),
      },
    ],
  },
  {
    id: "refunds",
    title: "Refunds",
    entries: [
      {
        id: "refund-policy", q: "Can I get a refund?", keywords: "refund money back charge",
        a: ({ email }) => (<>
          <ul>
            <li><strong>New subscription:</strong> a full refund if you ask within 14 days of your first payment. Once per person.</li>
            <li><strong>Yearly renewal:</strong> refundable within 7 days of the renewal.</li>
            <li><strong>Packs and Founder lifetime:</strong> refundable within 14 days if you haven't downloaded the files.</li>
            <li><strong>iPhone app purchases:</strong> Apple handles these at reportaproblem.apple.com.</li>
          </ul>
          <p>Email <Mail email={email} subject="Refund request" /> from your account's email. Refunds go back to your card, usually within 5 to 10 business days. Full terms: <Link href="/refunds">refund policy</Link>.</p>
        </>),
      },
    ],
  },
  {
    id: "privacy",
    title: "Privacy",
    entries: [
      {
        id: "privacy-photos", q: "Do you upload or keep my photos?", keywords: "privacy photos upload data stored server",
        a: () => (<p>No. Develop, Shoot and exports run on your device, and your photos and video stay there. Look Lab is the exception: it sends the reference pictures you choose to Kinora's server to build the look. They aren't saved to your account.</p>),
      },
      {
        id: "privacy-data", q: "What do you keep about me?", keywords: "data account email analytics cookies delete account",
        a: ({ email }) => (<>
          <p>For an account: your email, a scrambled (hashed) password, your plan and any LUTs you save.<span data-web-purchase> Payments are handled by Stripe; Kinora never sees your card number.</span></p>
          <p>We count visits with a random ID and no tracking cookies. The only cookie keeps you signed in.</p>
          <p>To delete your account yourself, go to <Link href="/settings">Settings</Link> → Delete account. To get a copy of your data, or if you can't sign in, email <Mail email={email} subject="My data" />. We delete accounts within 30 days. Full policy: <Link href="/privacy">privacy policy</Link>.</p>
        </>),
      },
    ],
  },
  {
    id: "contact",
    title: "Contact",
    entries: [
      {
        id: "contact-us", q: "How do I reach a person?", keywords: "contact email support help human bug report",
        a: ({ email }) => (<>
          <p>Email <Mail email={email} /> and we'll reply within one business day on a paid plan and two on Free. Billing problems and locked accounts are answered the same business day.</p>
          <p>For a bug, tell us your device and browser, what you pressed, and what happened. A screenshot helps.</p>
          <p>To report a security problem, email the same address with "Security" in the subject. We reply within 24 hours.</p>
        </>),
      },
    ],
  },
];

function matches(e: Entry, q: string) {
  if (!q) return true;
  const hay = `${e.q} ${e.keywords}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w));
}

export default function Help() {
  const email = useSupportEmail();
  const [query, setQuery] = useState("");
  const [hash, setHash] = useState(() => (typeof window !== "undefined" ? window.location.hash.slice(1) : ""));

  useEffect(() => {
    const prev = document.title;
    document.title = "Help centre · Kinora";
    const onHash = () => setHash(window.location.hash.slice(1));
    window.addEventListener("hashchange", onHash);
    if (hash) requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ block: "start" }));
    return () => { document.title = prev; window.removeEventListener("hashchange", onHash); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => TOPICS.filter(t => !(hideWebPurchases() && WEB_PURCHASE_TOPICS.has(t.id))).map(t => ({ ...t, entries: t.entries.filter(e => matches(e, query)) })).filter(t => t.entries.length), [query]);
  const ctx: Ctx = { email };

  return (
    <div className="min-h-screen bg-background">
      <main className="container mx-auto max-w-3xl px-4 py-12" data-testid="help-page">
        <div className="k-page-head">
          <p className="k-eyebrow">Kinora · help</p>
          <h1 className="k-title">Help centre</h1>
          <p className="k-lede [&_a]:underline">Short answers to the questions people ask most. Can't find yours? Email <Mail email={email} />.</p>
        </div>

        <label className="mt-6 block">
          <span className="sr-only">Search help</span>
          <input
            type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search, e.g. Resolve, refund, D-Log M"
            className="min-h-[44px] w-full rounded-lg border border-border bg-background px-3 text-sm" data-testid="help-search"
          />
        </label>

        {!query && (
          <nav aria-label="Help topics" className="mt-4 flex flex-wrap gap-2">
            {TOPICS.map(t => (
              <a key={t.id} href={`#${t.id}`} className="inline-flex min-h-[36px] items-center rounded-full border border-border px-3 text-xs leading-none text-muted-foreground hover:text-foreground">{t.title}</a>
            ))}
          </nav>
        )}

        <div className="mt-8 space-y-8">
          {shown.length === 0 && (
            <p className="text-sm text-muted-foreground [&_a]:underline" data-testid="help-empty">Nothing matches "{query}". Try another word, or email <Mail email={email} subject={`Question: ${query}`} />.</p>
          )}
          {shown.map(t => (
            <section key={t.id} id={t.id} className="scroll-mt-24 space-y-2 border-t border-border pt-5">
              <h2 className="k-section-title">{t.title}</h2>
              {t.entries.map(e => (
                <details key={e.id} id={e.id} open={!!query || hash === e.id || hash === t.id} className="group scroll-mt-24 rounded-lg border border-border px-4 py-3">
                  <summary className="cursor-pointer list-none text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
                    <span className="mr-2 inline-block text-muted-foreground transition-transform group-open:rotate-90" aria-hidden>›</span>{e.q}
                  </summary>
                  <div className="mt-3 space-y-2 text-sm leading-relaxed text-muted-foreground [&_a]:underline [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5 [&_strong]:font-medium [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
                    {e.a(ctx)}
                  </div>
                </details>
              ))}
            </section>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
