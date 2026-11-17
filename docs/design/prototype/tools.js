/* Kinora prototype: tool screens plugin.
   Registers develop, export, looklab, packs, luttools, paywall, compare, settings,
   help, account, about and diary on window.KinoraProto. Every photo is a real
   Kinora engine render (media/<image>__<look>.webp); where the preview has to
   approximate the engine (grain, halation, push, temperature), the screen says so. */
(function () {
  "use strict";
  var T0 = Date.now();
  (function wait() {
    var kp = window.KinoraProto;
    if (kp && typeof kp.register === "function") { try { init(kp); } catch (e) {} return; }
    if (Date.now() - T0 < 5000) setTimeout(wait, 60);
  })();

  function init(KP) {
    if (KP.__ktTools) return;
    KP.__ktTools = true;

    /* ---------- basics ---------- */
    var RMQ = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
    var rm = function () { return !!RMQ.matches; };
    var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
    var clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };
    var pad2 = function (n) { return String(n).padStart(2, "0"); };
    var uid = (function () { var n = 0; return function (p) { return (p || "kt") + "-" + (++n); }; })();

    /* persistent in-memory state (no storage APIs) */
    var ST = { haptics: true, lang: "en", signedIn: true, email: "you@kinora.app", priv: { loc: false, trips: true, rolls: true }, dev: {}, myLooks: [], plan: "free", bill: "year", deleteStep: 0 };
    /* plan lives on the page (KinoraProto.plan / setPlan) so onboarding, paywall and account agree */
    var localPlan = "free";
    Object.defineProperty(ST, "plan", { configurable: true, enumerable: true,
      get: function () { try { return typeof KP.plan === "function" ? KP.plan() : localPlan; } catch (e) { return localPlan; } },
      set: function (v) { localPlan = v; try { if (typeof KP.setPlan === "function") KP.setPlan(v); } catch (e) {} } });

    var hp = function (k) { if (!ST.haptics) return; try { KP.haptic(k); } catch (e) {} };
    var toast = function (m) { try { KP.toast(m); } catch (e) {} };
    var go = function (id, p) { try { KP.go(id, p || {}); } catch (e) {} };
    var back = function () { try { KP.back(); } catch (e) {} };
    var has = function (id) { try { return typeof KP.has === "function" ? !!KP.has(id) : false; } catch (e) { return false; } };
    var M = function (n) { try { return KP.media(n); } catch (e) { return "media/" + n + ".webp"; } };
    var R = function (img, look) { return M(look ? img + "__" + look : img); };

    var FALL = [
      { code: "CI-03", key: "ci03", name: "N-500T", fullName: "N-500T Night Cine", family: "Cine negative \u00b7 tungsten", plus: false },
      { code: "CF-04", key: "cf04", name: "Golden Hour", fullName: "Golden Hour", family: "Light & time", plus: false },
      { code: "CF-02", key: "cf02", name: "Vivid 100", fullName: "Vivid 100", family: "Colour film", plus: false },
      { code: "BW-01", key: "bw01", name: "M-400", fullName: "M-400 Matte", family: "Black & white", plus: false },
      { code: "CI-02", key: "ci02", name: "N-250D", fullName: "N-250D Day Cine", family: "Cine negative \u00b7 daylight", plus: false },
      { code: "SE-03", key: "se03", name: "Maple", fullName: "Maple", family: "Seasonal", plus: true },
      { code: "CI-01", key: "ci01", name: "K-1", fullName: "K-1 Kinora Print", family: "House look", plus: false },
      { code: "NT-06", key: "nt06", name: "Day for Night", fullName: "Day for Night", family: "Cinema", plus: false }
    ];
    var LOOKS = (Array.isArray(KP.looks) && KP.looks.length ? KP.looks : FALL).map(function (l) {
      return { code: l.code, key: l.key, short: l.name || l.fullName, name: l.fullName || l.name, family: l.family || "", desc: l.desc || "", plus: !!l.plus };
    });
    var LK = {}; LOOKS.forEach(function (l) { LK[l.key] = l; });
    var IMGS = Array.isArray(KP.images) && KP.images.length ? KP.images.slice() : ["neon", "lake", "dunes", "dunes-wide", "castle", "tallinn", "cellar", "concrete", "dish"];
    var IMGN = { neon: "Neon street", lake: "Lake", dunes: "Dunes", "dunes-wide": "Dune path", castle: "Castle", tallinn: "Tallinn", cellar: "Cellar", concrete: "Car park", dish: "Lunch" };
    var HOME = { ci03: "neon", cf04: "lake", cf02: "tallinn", bw01: "concrete", ci02: "dunes-wide", se03: "castle", ci01: "cellar", nt06: "dunes" };
    var GRAIN = { ci03: 800, cf04: 200, cf02: 100, bw01: 400, ci02: 250, se03: 160, ci01: 320, nt06: 400 };
    var HAL = { ci03: 60, cf04: 40, cf02: 20, bw01: 0, ci02: 30, se03: 30, ci01: 40, nt06: 20 };
    var lookName = function (k) { return LK[k] ? LK[k].name : "Original"; };
    var lookCode = function (k) { return LK[k] ? LK[k].code : "RAW"; };

    /* ---------- icons ---------- */
    var sv = function (d, x) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ' + (x || "") + ">" + d + "</svg>"; };
    var I = {
      back: sv('<path d="M14.5 5.5 8 12l6.5 6.5"/>', 'stroke-width="2"'),
      chev: sv('<path d="M9.5 5.5 16 12l-6.5 6.5"/>', 'stroke-width="2"'),
      close: sv('<path d="M6 6l12 12M18 6 6 18"/>', 'stroke-width="2"'),
      check: sv('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 'stroke-width="2.4"'),
      aperture: sv('<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5 15.6 12M20.1 9.4 11 10.4M17.3 18.6 11.9 11.2M8.3 19.7 12.6 11.8M3.9 13.6 12 12.6M6.6 5.4 12.3 12.4"/>', 'stroke-width="1.6"'),
      sun: sv('<circle cx="12" cy="12" r="3.6"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>'),
      drop: sv('<path d="M12 3.5s6 6.4 6 10.6a6 6 0 0 1-12 0c0-4.2 6-10.6 6-10.6z"/>'),
      film: sv('<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M8 3.5v17M16 3.5v17M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4"/>'),
      crop: sv('<path d="M7 3v14h14"/><path d="M3 7h14v14"/>'),
      share: sv('<path d="M12 14.5V4M8 7.5 12 4l4 3.5M6 11v8h12v-8"/>'),
      lock: sv('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
      cube: sv('<path d="M12 3.5 19.5 7.7v8.6L12 20.5l-7.5-4.2V7.7z"/><path d="M4.5 7.7 12 12l7.5-4.3M12 12v8.5"/>'),
      file: sv('<path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4"/>'),
      swap: sv('<path d="M7 7h11l-3-3M17 17H6l3 3"/>', 'stroke-width="1.9"'),
      eye: sv('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
      copy: sv('<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15V6a1 1 0 0 1 1-1h9"/>'),
      user: sv('<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6"/>'),
      book: sv('<path d="M5 4.5h9.5a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h9.5"/>'),
      info: sv('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6v.2"/>', 'stroke-width="1.9"'),
      search: sv('<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/>'),
      spark: sv('<path d="M12 3.5 13.8 10 20.5 12l-6.7 2L12 20.5 10.2 14 3.5 12l6.7-2z"/>'),
      upload: sv('<path d="M12 15V4.5M8 8l4-3.5L16 8M5 14.5V19h14v-4.5"/>'),
      diary: sv('<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M9 3.5v17M12 8h4M12 11.5h4"/>'),
      wand: sv('<path d="m4 20 11-11M14 4v3M12.5 5.5h3M19 9v3M17.5 10.5h3M18 3.5l.1.1"/>'),
      wrench: sv('<path d="M14.5 5.5a4 4 0 0 0 4.9 5L20 11l-9 9-3.5-3.5 9-9 .5.6a4 4 0 0 0-2.5-2.6z"/>'),
      thumb: sv('<path d="M7 11v8.5H4.5V11zM7 11l3.5-6.5c1.3 0 2.2 1 2 2.3L12 10h5.6a1.6 1.6 0 0 1 1.6 1.9l-1.2 6.2a1.8 1.8 0 0 1-1.8 1.4H7"/>')
    };
    var ARC_U = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.2 8.6A7 7 0 1 1 5 13.4"/><path d="M5.6 4.2v4.6h4.6"/></svg>';
    var ARC_R = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.8 8.6A7 7 0 1 0 19 13.4"/><path d="M18.4 4.2v4.6h-4.6"/></svg>';
    var mk = function (label, cls) { return '<span class="kt-mk ' + (cls || "") + '"><span class="kt-mk-a">' + label + '</span><span class="kt-mk-b" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></span></span>'; };

    /* ---------- styles ---------- */
    var CSS = [
      ".kt{position:absolute;inset:0;overflow:hidden;color:var(--ink);background:var(--app-bg);font:14px/1.45 var(--f-ui);-webkit-font-smoothing:antialiased}",
      ".kt *,.kt *::before,.kt *::after{box-sizing:border-box}",
      ":where(.kt) button{font:inherit;color:inherit;background:none;border:0;padding:0;margin:0;cursor:pointer;-webkit-tap-highlight-color:transparent;text-align:inherit}",
      ":where(.kt) button:disabled{cursor:default}",
      ".kt :focus-visible,.kt-sheet :focus-visible{outline:2px solid var(--focus);outline-offset:3px}",
      ":where(.kt,.kt-sheet) :is(h1,h2,h3,p,ul,ol,dl,dd){margin:0;padding:0}",
      ":where(.kt) :is(ul,ol){list-style:none}",
      ":where(.kt,.kt-sheet) img{display:block;max-width:100%}",
      ":where(.kt,.kt-sheet) input{font:inherit;color:inherit;-webkit-user-select:text;user-select:text}",
      ".kt-bd{position:absolute;inset:-70px;z-index:0;pointer-events:none}",
      ".kt-bd img{width:100%;height:100%;object-fit:cover;filter:blur(40px) saturate(1.2)}",
      ".kt-bd::after{content:'';position:absolute;inset:0;background:var(--wash)}",
      ".kt-sc{position:absolute;inset:0;z-index:1;overflow-y:auto;overflow-x:hidden;scrollbar-width:none;display:flex;flex-direction:column;gap:16px;padding:calc(var(--top,54px) + 6px) 16px 56px}",
      ".kt-sc::-webkit-scrollbar{display:none}",
      ".kt-sc>*{flex-shrink:0}",
      ".kt-g{background:var(--glass);-webkit-backdrop-filter:blur(22px) saturate(1.5);backdrop-filter:blur(22px) saturate(1.5);box-shadow:inset 0 0 0 1px var(--glass-line),var(--glass-sh)}",
      ".kt-gh{background:var(--glass-hi);-webkit-backdrop-filter:blur(26px) saturate(1.6);backdrop-filter:blur(26px) saturate(1.6);box-shadow:inset 0 0 0 1px var(--glass-line),var(--glass-sh)}",
      ".kt-eb{font:600 11px/1.1 var(--f-cond);letter-spacing:.16em;text-transform:uppercase;color:var(--ink-2)}",
      ".kt-serif{font-family:var(--f-serif);font-weight:400;letter-spacing:-.015em;text-wrap:balance}",
      ".kt-serif em{font-style:italic}",
      ".kt-h1{font:400 44px/.94 var(--f-serif);letter-spacing:-.015em;text-wrap:balance}",
      ".kt-h2{font:400 26px/1.02 var(--f-serif);letter-spacing:-.01em}",
      ".kt-lede{font-size:14px;line-height:1.5;color:var(--ink-2)}",
      ".kt-fine{font-size:11px;line-height:1.45;color:var(--ink-2)}",
      ".kt-engine{display:flex;align-items:center;gap:6px;font:600 10.5px/1.25 var(--f-cond);letter-spacing:.12em;text-transform:uppercase;color:var(--ink-2)}",
      ".kt-engine::before{content:'';width:6px;height:6px;border-radius:50%;background:var(--amber);box-shadow:0 0 6px var(--amber);flex:none}",
      ".kt-hrow{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px}",
      ".kt-ib{width:42px;height:42px;flex:none;border-radius:50%;display:grid;place-items:center;color:var(--ink);transition:transform .16s var(--ease)}",
      ".kt-ib:active{transform:scale(.92)}",
      ".kt-ib svg{width:20px;height:20px}",
      ".kt-mhead{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px;min-height:44px}",
      ".kt-mhead h1{font:600 15px/1.2 var(--f-ui);text-align:center;white-space:nowrap}",
      ".kt-mtext{justify-self:start;font:500 15px/1 var(--f-ui);color:var(--ink-2);padding:12px 4px}",
      ".kt-mright{justify-self:end}",
      ".kt-mdone{justify-self:end;height:36px;padding:0 16px;border-radius:999px;background:var(--amber);color:var(--amber-ink);font:600 14px/1 var(--f-ui)}",
      ".kt-mdone:disabled{background:var(--hair);color:var(--ink-3)}",
      ".kt-lvl{font:600 9.5px/1 var(--f-cond);letter-spacing:.16em;text-transform:uppercase;color:var(--ink-3);text-align:center;display:block;margin-top:3px}",
      /* buttons */
      ".kt-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:8px;height:50px;padding:0 20px;border-radius:999px;font:600 15px/1 var(--f-ui);letter-spacing:-.01em;white-space:nowrap;overflow:hidden;isolation:isolate;transition:transform .16s var(--ease),background-color .25s,color .25s,box-shadow .25s,opacity .25s}",
      ".kt-btn:active{transform:scale(.97)}",
      ".kt-btn:disabled{opacity:.45}",
      ".kt-btn svg{width:18px;height:18px;flex:none}",
      ".kt-amber{background:var(--amber);color:var(--amber-ink);box-shadow:0 10px 24px -10px var(--amber-glow),inset 0 1px 0 rgba(255,255,255,.5)}",
      ".kt-ghost{color:var(--ink)}",
      ".kt-sm{height:40px;padding:0 14px;font-size:13px}",
      ".kt-wide{width:100%}",
      ".kt-danger{background:var(--danger);color:#fff}",
      ".kt-link{font:600 13px/1.2 var(--f-ui);color:var(--ink-2);padding:8px 2px;text-decoration:underline;text-decoration-color:var(--hair);text-underline-offset:4px}",
      ".kt-prog::before{content:'';position:absolute;inset:0;z-index:-1;transform-origin:0 50%;transform:scaleX(var(--p,0));background:rgba(43,21,4,.22)}",
      /* morph to check */
      ".kt-mk{display:grid;place-items:center}",
      ".kt-mk>span{grid-area:1/1;display:inline-flex;align-items:center;gap:7px;transition:opacity .2s,transform .3s var(--spring)}",
      ".kt-mk-b{opacity:0;transform:scale(.6)}",
      ".kt-mk-b svg{width:22px;height:22px}",
      ".kt-mk-b path{stroke-dasharray:24;stroke-dashoffset:24;transition:stroke-dashoffset .35s .08s var(--ease)}",
      ".kt-done .kt-mk-a{opacity:0;transform:translateY(-8px)}",
      ".kt-done .kt-mk-b{opacity:1;transform:none}",
      ".kt-done .kt-mk-b path{stroke-dashoffset:0}",
      /* chips + lcd */
      ".kt-code{display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 9px 0 8px;border-radius:999px;background:var(--chip-bg);color:var(--chip-ink);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);font:600 11px/1 var(--f-cond);letter-spacing:.1em;text-transform:uppercase;white-space:nowrap}",
      ".kt-code::before{content:'';width:6px;height:6px;border-radius:50%;background:var(--amber);box-shadow:0 0 6px var(--amber)}",
      ".kt-lcd{display:inline-flex;align-items:center;gap:4px;height:26px;padding:0 9px;border-radius:7px;background:var(--lcd-bg);color:var(--lcd-ink);font:600 13px/1 var(--f-cond);letter-spacing:.1em;text-transform:uppercase;font-variant-numeric:tabular-nums;white-space:nowrap;box-shadow:inset 0 1px 4px rgba(0,0,0,.7),0 0 0 1px rgba(255,255,255,.08);text-shadow:0 0 7px rgba(255,140,40,.55)}",
      ".kt-lcd i{font-style:normal;color:var(--lcd-dim);text-shadow:none}",
      ".kt-lcd b{font-weight:700}",
      ".kt-lcd.kt-flash b{animation:ktFlash .3s var(--ease)}",
      "@keyframes ktFlash{0%{opacity:.35}100%{opacity:1}}",
      ".kt-lcdp{border-radius:18px;padding:14px 16px;background:var(--lcd-bg);color:var(--lcd-ink);box-shadow:inset 0 1px 5px rgba(0,0,0,.75),0 0 0 1px rgba(255,255,255,.06);font:600 11px/1.2 var(--f-cond);letter-spacing:.16em;text-transform:uppercase;display:flex;flex-direction:column;gap:8px;text-shadow:0 0 7px rgba(255,140,40,.45)}",
      ".kt-lcdp i{font-style:normal;color:var(--lcd-dim);text-shadow:none}",
      ".kt-lcdp .kt-big{font:700 44px/.9 var(--f-cond);letter-spacing:.02em;font-variant-numeric:tabular-nums;text-shadow:0 0 10px rgba(255,140,40,.6)}",
      ".kt-lr{display:flex;align-items:baseline;justify-content:space-between;gap:10px;min-width:0}",
      ".kt-lr>*{min-width:0}",
      ".kt-pro{display:inline-flex;align-items:center;gap:3px;height:16px;padding:0 6px;border-radius:999px;background:var(--ink);color:var(--inv);font:700 9.5px/1 var(--f-cond);letter-spacing:.14em;text-transform:uppercase;vertical-align:middle}",
      ".kt-pro svg{width:10px;height:10px}",
      /* segmented */
      ".kt-seg{position:relative;display:grid;grid-template-columns:repeat(var(--n,2),1fr);padding:4px;border-radius:999px;background:var(--field);box-shadow:inset 0 0 0 1px var(--glass-line)}",
      ".kt-seg-i{position:absolute;top:4px;bottom:4px;left:4px;width:calc((100% - 8px) / var(--n,2));border-radius:999px;background:var(--ink);transform:translateX(calc(var(--i,0) * 100%));transition:transform .42s var(--spring)}",
      ".kt-seg>button{position:relative;z-index:1;height:36px;padding:0 6px;border-radius:999px;text-align:center;font:600 13px/1 var(--f-ui);color:var(--ink-2);transition:color .25s;display:inline-flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap}",
      ".kt-seg>button[aria-checked='true']{color:var(--inv)}",
      ".kt-seg>button svg{width:13px;height:13px}",
      ".kt-seg.kt-shake{animation:ktShake .38s var(--ease)}",
      "@keyframes ktShake{20%{transform:translateX(-5px)}45%{transform:translateX(4px)}70%{transform:translateX(-2px)}}",
      /* switch */
      ".kt-sw{width:52px;height:32px;border-radius:999px;background:var(--hair);position:relative;flex:none;box-shadow:inset 0 0 0 1px var(--glass-line);transition:background .25s}",
      ".kt-sw::after{content:'';position:absolute;top:3px;left:3px;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.25);transition:transform .3s var(--spring),width .2s var(--ease)}",
      ".kt-sw:active::after{width:31px}",
      ".kt-sw[aria-checked='true']{background:var(--amber)}",
      ".kt-sw[aria-checked='true']::after{transform:translateX(20px)}",
      ".kt-sw[aria-checked='true']:active::after{transform:translateX(15px)}",
      /* lists */
      ".kt-list{border-radius:20px;overflow:hidden;display:flex;flex-direction:column}",
      ".kt-row{display:flex;align-items:center;gap:12px;padding:13px 14px;min-height:54px;width:100%;position:relative}",
      ".kt-row+.kt-row::before{content:'';position:absolute;top:0;left:14px;right:0;height:1px;background:var(--hair)}",
      ".kt-row .kt-rt{flex:1;min-width:0}",
      ".kt-row b{display:block;font:600 14px/1.25 var(--f-ui)}",
      ".kt-row small{display:block;font:400 12.5px/1.35 var(--f-ui);color:var(--ink-2);margin-top:2px}",
      ".kt-row .kt-chev{width:18px;height:18px;color:var(--ink-3);flex:none;transition:transform .3s var(--spring)}",
      ".kt-row[aria-expanded='true'] .kt-chev{transform:rotate(90deg)}",
      ".kt-row .kt-ic{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:var(--lcd-bg);color:var(--lcd-ink);flex:none}",
      ".kt-row .kt-ic svg{width:19px;height:19px}",
      ".kt-row .kt-val{font:500 13px/1 var(--f-ui);color:var(--ink-2);white-space:nowrap}",
      ".kt-sech{font:600 11px/1.1 var(--f-cond);letter-spacing:.16em;text-transform:uppercase;color:var(--ink-2);padding:6px 4px 0}",
      ".kt-acc{display:grid;grid-template-rows:0fr;transition:grid-template-rows .4s var(--ease)}",
      ".kt-acc>div{overflow:hidden}",
      ".kt-acc.kt-open{grid-template-rows:1fr}",
      ".kt-accb{padding:0 14px 14px;display:flex;flex-direction:column;gap:8px;font-size:13px;line-height:1.5;color:var(--ink-2)}",
      ".kt-accb b,.kt-accb strong{color:var(--ink)}",
      /* chips row */
      ".kt-chips{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin-inline:-16px;padding:2px 16px 4px}",
      ".kt-chips::-webkit-scrollbar{display:none}",
      ".kt-chip{flex:none;height:34px;padding:0 13px;border-radius:999px;font:600 12.5px/1 var(--f-ui);display:inline-flex;align-items:center;gap:6px;background:var(--field);box-shadow:inset 0 0 0 1px var(--glass-line);color:var(--ink-2);transition:background .25s,color .25s,transform .16s var(--ease)}",
      ".kt-chip:active{transform:scale(.95)}",
      ".kt-chip[aria-checked='true'],.kt-chip[aria-pressed='true']{background:var(--ink);color:var(--inv);box-shadow:none}",
      ".kt-chip img{width:22px;height:22px;border-radius:6px;object-fit:cover;margin-left:-6px}",
      /* text input */
      ".kt-in{height:50px;border:0;border-radius:14px;padding:0 14px;background:var(--field);box-shadow:inset 0 0 0 1px var(--glass-line);font:500 15px/1 var(--f-ui);color:var(--ink);width:100%}",
      ".kt-in.kt-ser{font:400 24px/1 var(--f-serif);height:54px}",
      ".kt-in:focus{outline:2px solid var(--focus);outline-offset:2px}",
      ".kt-in.kt-bad{box-shadow:inset 0 0 0 2px var(--danger)}",
      ".kt-flabel{font:600 11px/1 var(--f-cond);letter-spacing:.16em;text-transform:uppercase;color:var(--ink-2)}",
      ".kt-field{display:flex;flex-direction:column;gap:8px}",
      ".kt-sr{position:absolute!important;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}",
      ".kt-filein{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;height:100%}",
      /* scrub wheel */
      ".kt-wl{display:flex;flex-direction:column;gap:6px}",
      ".kt-wl-h{display:flex;align-items:center;justify-content:space-between;gap:10px}",
      ".kt-wl-l{font:600 11px/1 var(--f-cond);letter-spacing:.16em;text-transform:uppercase;color:var(--ink-2);white-space:nowrap}",
      ".kt-wl .kt-lcd{min-width:84px;justify-content:flex-end}",
      ".kt-wh{position:relative;height:50px;overflow:hidden;border-radius:12px;touch-action:none;cursor:ew-resize;background:linear-gradient(180deg,transparent,var(--hair));-webkit-mask-image:linear-gradient(90deg,transparent,#000 14%,#000 86%,transparent);mask-image:linear-gradient(90deg,transparent,#000 14%,#000 86%,transparent)}",
      ".kt-wh:focus-visible{outline:none;box-shadow:inset 0 0 0 2px var(--focus)}",
      ".kt-wt{position:absolute;top:0;bottom:0;left:0;will-change:transform}",
      ".kt-wt.kt-settle{transition:transform .32s var(--spring)}",
      ".kt-tk{position:absolute;top:6px;width:1px;height:9px;margin-left:-.5px;background:var(--ink-3)}",
      ".kt-tk.kt-mj{height:17px;width:1.5px;background:var(--ink-2)}",
      ".kt-tk.kt-zero{background:var(--amber);opacity:.7}",
      ".kt-tl{position:absolute;top:26px;transform:translateX(-50%);font:600 11.5px/1 var(--f-cond);letter-spacing:.06em;color:var(--ink-2);white-space:nowrap;font-variant-numeric:tabular-nums}",
      ".kt-nd{position:absolute;left:50%;top:2px;bottom:4px;width:2px;margin-left:-1px;border-radius:1px;background:var(--amber);box-shadow:0 0 8px var(--amber);pointer-events:none}",
      ".kt-wh.kt-drag .kt-nd{box-shadow:0 0 14px var(--amber)}",
      /* ===== develop ===== */
      ".kt-dev{background:#0b0807;color:var(--photo-ink)}",
      ".kt-dev .kt-stage{position:absolute;left:0;right:0;top:calc(var(--top,54px) + 50px);bottom:calc(var(--kt-panel,346px) + 50px);display:grid;place-items:center;padding:8px 18px}",
      ".kt-frame{position:relative;overflow:hidden;background:#000;transition:width .45s var(--spring),height .45s var(--spring)}",
      ".kt-rot{position:absolute;inset:0;transform:rotate(var(--rot,0deg)) scale(var(--rs,1));transition:transform .2s var(--ease)}",
      ".kt-rot img,.kt-rot canvas,.kt-ov{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}",
      ".kt-grade{position:absolute;inset:0;transition:filter .18s linear}",
      ".kt-gimg{transition:opacity .35s var(--ease)}",
      ".kt-gimg.kt-anim{animation:ktDevIn .55s var(--ease)}",
      "@keyframes ktDevIn{from{opacity:0;filter:brightness(.6) sepia(.4)}}",
      ".kt-ov{pointer-events:none}",
      ".kt-fade{background:rgb(52,40,34);mix-blend-mode:lighten;opacity:0}",
      ".kt-hil{background:rgb(214,206,196);mix-blend-mode:darken;opacity:0}",
      ".kt-hip{background:#fff;mix-blend-mode:soft-light;opacity:0}",
      ".kt-temp{mix-blend-mode:soft-light;opacity:0}",
      ".kt-tint{mix-blend-mode:soft-light;opacity:0}",
      ".kt-halo{filter:grayscale(1) brightness(.9) contrast(7) sepia(1) saturate(9) hue-rotate(-28deg) blur(9px);mix-blend-mode:screen;opacity:0}",
      ".kt-grain{mix-blend-mode:overlay;opacity:0;image-rendering:auto}",
      ".kt-orig .kt-grade{filter:none!important}",
      ".kt-orig .kt-gimg,.kt-orig .kt-ov,.kt-orig .kt-halo,.kt-orig .kt-grain{opacity:0!important;transition:opacity .15s}",
      ".kt-corner{position:absolute;width:16px;height:16px;border:0 solid rgba(255,247,238,.75);pointer-events:none;z-index:3}",
      ".kt-corner.a{left:-9px;top:-9px;border-left-width:1.5px;border-top-width:1.5px}",
      ".kt-corner.b{right:-9px;top:-9px;border-right-width:1.5px;border-top-width:1.5px}",
      ".kt-corner.c{left:-9px;bottom:-9px;border-left-width:1.5px;border-bottom-width:1.5px}",
      ".kt-corner.d{right:-9px;bottom:-9px;border-right-width:1.5px;border-bottom-width:1.5px}",
      ".kt-fwrap{position:relative}",
      ".kt-grid3{position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .25s;background:linear-gradient(90deg,transparent calc(33.33% - .5px),rgba(255,255,255,.45) 0,rgba(255,255,255,.45) calc(33.33% + .5px),transparent 0,transparent calc(66.66% - .5px),rgba(255,255,255,.45) 0,rgba(255,255,255,.45) calc(66.66% + .5px),transparent 0),linear-gradient(180deg,transparent calc(33.33% - .5px),rgba(255,255,255,.45) 0,rgba(255,255,255,.45) calc(33.33% + .5px),transparent 0,transparent calc(66.66% - .5px),rgba(255,255,255,.45) 0,rgba(255,255,255,.45) calc(66.66% + .5px),transparent 0)}",
      ".kt-cropmode .kt-grid3{opacity:1}",
      ".kt-otag{position:absolute;left:10px;top:10px;z-index:4;opacity:0;transition:opacity .2s}",
      ".kt-orig .kt-otag{opacity:1}",
      ".kt-dtop{position:absolute;z-index:5;left:16px;right:16px;top:calc(var(--top,54px) + 2px);display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:8px}",
      ".kt-pill{height:40px;padding:0 15px;border-radius:999px;font:600 14px/1 var(--f-ui);display:inline-flex;align-items:center;justify-content:center;gap:7px;background:var(--photo-glass);color:var(--photo-ink);box-shadow:inset 0 0 0 1px var(--photo-line);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);white-space:nowrap;transition:background .25s,color .25s,transform .16s var(--ease)}",
      ".kt-pill:active{transform:scale(.96)}",
      ".kt-pill svg{width:16px;height:16px}",
      ".kt-hold{justify-self:center;touch-action:none;-webkit-user-select:none;user-select:none}",
      ".kt-orig .kt-hold{background:var(--amber);color:var(--amber-ink);box-shadow:none}",
      ".kt-pill.kt-amber{background:var(--amber);color:var(--amber-ink);box-shadow:0 10px 24px -10px var(--amber-glow)}",
      ".kt-pill.kt-warn{background:var(--danger);color:#fff;box-shadow:none}",
      ".kt-panel{position:absolute;left:0;right:0;bottom:0;height:var(--kt-panel,346px);z-index:6;border-radius:30px 30px 0 0;color:var(--ink);display:flex;flex-direction:column}",
      ".kt-tools{position:absolute;left:12px;right:12px;bottom:calc(100% + 8px);display:flex;align-items:center;gap:6px}",
      ".kt-tools .kt-sp{flex:1}",
      ".kt-tools .kt-lcd{height:30px}",
      ".kt-arc{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:var(--photo-glass);color:var(--photo-ink);box-shadow:inset 0 0 0 1px var(--photo-line);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);transition:opacity .25s}",
      ".kt-arc svg{width:20px;height:20px;transform:rotate(var(--a,0deg));transition:transform .5s var(--spring)}",
      ".kt-arc:disabled{opacity:.35}",
      ".kt-pbody{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;scrollbar-width:none;padding:16px 16px 10px;display:flex;flex-direction:column;gap:14px}",
      ".kt-pbody::-webkit-scrollbar{display:none}",
      ".kt-pbody.kt-swap>*{animation:ktUp .28s var(--ease) both}",
      "@keyframes ktUp{from{opacity:0;transform:translateY(8px)}}",
      ".kt-phead{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:20px}",
      ".kt-phead span:last-child{font:500 13px/1 var(--f-ui);color:var(--ink-2);font-variant-numeric:tabular-nums}",
      ".kt-reset{font:600 11px/1 var(--f-cond);letter-spacing:.14em;text-transform:uppercase;color:var(--ink-2);padding:6px 10px;border-radius:999px;box-shadow:inset 0 0 0 1px var(--hair)}",
      ".kt-tabs{flex:none;display:grid;grid-template-columns:repeat(6,1fr);height:64px;padding-bottom:12px;border-top:1px solid var(--hair);position:relative}",
      ".kt-tab{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font:600 10.5px/1 var(--f-cond);letter-spacing:.12em;text-transform:uppercase;color:var(--ink-3);transition:color .2s}",
      ".kt-tab svg{width:21px;height:21px;transition:transform .3s var(--spring)}",
      ".kt-tab[aria-selected='true']{color:var(--focus)}",
      ".kt-tab[aria-selected='true'] svg{transform:translateY(-1px) scale(1.06)}",
      ".kt-tabi{position:absolute;top:-1px;left:0;width:calc(100% / 6);height:2px;display:flex;justify-content:center;transform:translateX(calc(var(--i,0) * 100%));transition:transform .42s var(--spring)}",
      ".kt-tabi::after{content:'';width:28px;height:2px;border-radius:1px;background:var(--amber);box-shadow:0 0 8px var(--amber)}",
      ".kt-thumbs{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;margin-inline:-16px;padding:2px 16px 4px;scroll-snap-type:x proximity}",
      ".kt-thumbs::-webkit-scrollbar{display:none}",
      ".kt-th{flex:none;width:64px;display:flex;flex-direction:column;gap:5px;scroll-snap-align:start}",
      ".kt-th span:first-child{position:relative;display:block;width:64px;height:80px;border-radius:12px;overflow:hidden;background:var(--latent);box-shadow:0 0 0 0 var(--amber);transition:box-shadow .25s,transform .2s var(--spring)}",
      ".kt-th img{width:100%;height:100%;object-fit:cover}",
      ".kt-th b{font:700 11px/1 var(--f-cond);letter-spacing:.1em;text-align:center;color:var(--ink-2)}",
      ".kt-th small{display:block;font:500 9.5px/1.1 var(--f-ui);text-align:center;color:var(--ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".kt-th[aria-checked='true'] span:first-child{box-shadow:0 0 0 2px var(--amber),0 6px 14px -6px var(--amber-glow);transform:translateY(-2px)}",
      ".kt-th[aria-checked='true'] b{color:var(--focus)}",
      ".kt-th .kt-plus{position:absolute;right:4px;top:4px;height:15px;padding:0 5px;border-radius:999px;background:rgba(0,0,0,.6);color:#fff;font:700 8.5px/15px var(--f-cond);letter-spacing:.12em}",
      ".kt-foot{font:500 10.5px/1.4 var(--f-ui);color:var(--ink-3)}",
      ".kt-foot::before{content:'\u2248 ';color:var(--focus);font-weight:700}",
      ".kt-asp{display:flex;gap:6px;flex-wrap:wrap}",
      ".kt-asp .kt-chip{height:32px;padding:0 12px}",
      ".kt-devdone{position:absolute;inset:0;z-index:20;display:grid;place-items:center;padding:calc(var(--top,54px) + 50px) 0 calc(var(--kt-panel,346px) + 50px);background:rgba(8,5,4,.45);opacity:0;pointer-events:none;transition:opacity .25s}",
      ".kt-devdone.kt-on{opacity:1;pointer-events:auto}",
      ".kt-ring{width:92px;height:92px}",
      ".kt-ring circle{fill:none;stroke-width:4}",
      ".kt-ring .rb{stroke:rgba(255,179,107,.22)}",
      ".kt-ring .rp{stroke:var(--amber);stroke-linecap:round;transform:rotate(-90deg);transform-origin:50% 50%;stroke-dasharray:226;stroke-dashoffset:calc(226 - var(--p,0) * 226);filter:drop-shadow(0 0 6px var(--amber))}",
      ".kt-ring .rf{fill:var(--amber);stroke:none;transform:scale(0);transform-origin:50% 50%;transition:transform .4s var(--spring)}",
      ".kt-ring .ck{fill:none;stroke:var(--amber-ink);stroke-width:5;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:60;stroke-dashoffset:60;transition:stroke-dashoffset .4s .15s var(--ease)}",
      ".kt-fin .kt-ring .rf{transform:scale(1)}",
      ".kt-fin .kt-ring .ck{stroke-dashoffset:0}",
      ".kt-devdone p{margin-top:10px;font:600 11px/1 var(--f-cond);letter-spacing:.18em;text-transform:uppercase;color:var(--lcd-ink);text-align:center;text-shadow:0 0 8px rgba(255,140,40,.6)}",
      /* ===== export ===== */
      ".kt-knobw{position:relative;width:100%;max-width:361px;height:262px;margin:0 auto;touch-action:none}",
      ".kt-knobsvg{position:absolute;left:50%;top:136px;width:200px;height:200px;margin:-100px 0 0 -100px;pointer-events:none;color:var(--ink-3)}",
      ".kt-knob{position:absolute;left:50%;top:136px;width:116px;height:116px;margin:-58px 0 0 -58px;border-radius:50%;cursor:grab;touch-action:none;background:repeating-conic-gradient(from 0deg,rgba(255,255,255,.08) 0 3deg,rgba(0,0,0,.28) 3deg 6deg),radial-gradient(circle at 50% 35%,#3a3531,#151210 70%);box-shadow:0 18px 30px -12px rgba(0,0,0,.65),0 0 0 1px rgba(255,255,255,.06),inset 0 1px 0 rgba(255,255,255,.12)}",
      ".kt-knob:active{cursor:grabbing}",
      ".kt-knob::before{content:'';position:absolute;inset:12px;border-radius:50%;background:radial-gradient(circle at 50% 30%,#3b3632,#1a1714 75%);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 2px 6px rgba(0,0,0,.6)}",
      ".kt-knobr{position:absolute;inset:0;transform:rotate(var(--ang,0deg))}",
      ".kt-knobr.kt-settle{transition:transform .45s var(--spring)}",
      ".kt-knobr::after{content:'';position:absolute;left:50%;top:18px;width:4px;height:22px;margin-left:-2px;border-radius:2px;background:var(--amber);box-shadow:0 0 10px var(--amber)}",
      ".kt-kl{position:absolute;width:104px;margin-left:-52px;margin-top:-17px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:3px;padding:4px 2px;border-radius:10px;transition:color .25s,transform .3s var(--spring)}",
      ".kt-kl b{font:700 13px/1 var(--f-cond);letter-spacing:.12em;text-transform:uppercase;color:var(--ink-2);transition:color .25s}",
      ".kt-kl small{font:600 9.5px/1 var(--f-cond);letter-spacing:.12em;text-transform:uppercase;color:var(--ink-3);white-space:nowrap}",
      ".kt-kl[aria-checked='true'] b{color:var(--ink)}",
      ".kt-kl[aria-checked='true']{transform:scale(1.06)}",
      ".kt-kl[aria-checked='true']::before{content:'';position:absolute;top:-6px;width:5px;height:5px;border-radius:50%;background:var(--amber);box-shadow:0 0 6px var(--amber)}",
      ".kt-exrow{display:flex;flex-direction:column;gap:8px}",
      ".kt-exrow .kt-seg>button{font-size:13px}",
      ".kt-dim{opacity:.4;pointer-events:none;filter:saturate(.4);transition:opacity .3s}",
      ".kt-hint{font:500 12.5px/1.45 var(--f-ui);color:var(--ink-2);padding:10px 12px;border-radius:14px;background:var(--field);box-shadow:inset 0 0 0 1px var(--glass-line)}",
      ".kt-hint b{color:var(--ink)}",
      /* ===== looklab ===== */
      ".kt-steps{display:flex;align-items:center;gap:6px}",
      ".kt-steps span{flex:1;height:4px;border-radius:2px;background:var(--hair);overflow:hidden;position:relative}",
      ".kt-steps span::after{content:'';position:absolute;inset:0;background:var(--amber);transform-origin:0 50%;transform:scaleX(0);transition:transform .5s var(--ease)}",
      ".kt-steps span.kt-on::after{transform:none}",
      ".kt-refs{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}",
      ".kt-ref{position:relative;aspect-ratio:4/5;border-radius:14px;overflow:hidden;background:var(--latent);transition:transform .2s var(--spring),box-shadow .25s}",
      ".kt-ref img{width:100%;height:100%;object-fit:cover}",
      ".kt-ref .kt-code{position:absolute;left:6px;bottom:6px;height:19px;font-size:10px}",
      ".kt-ref[aria-checked='true']{box-shadow:0 0 0 3px var(--amber),0 10px 20px -10px var(--amber-glow);transform:scale(.97)}",
      ".kt-ref[aria-checked='true']::after{content:'';position:absolute;right:8px;top:8px;width:20px;height:20px;border-radius:50%;background:var(--amber) url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='m6 12.5 4 4L18 8' fill='none' stroke='%232B1504' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\") center/14px no-repeat;animation:ktPop .4s var(--spring)}",
      "@keyframes ktPop{0%{transform:scale(.3)}60%{transform:scale(1.2)}100%{transform:scale(1)}}",
      ".kt-own{position:relative;display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:18px;font:600 14px/1.2 var(--f-ui)}",
      ".kt-own small{display:block;font:400 12px/1.3 var(--f-ui);color:var(--ink-2);margin-top:2px}",
      ".kt-own .kt-ic{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;background:var(--lcd-bg);color:var(--lcd-ink);flex:none}",
      ".kt-own .kt-ic svg{width:22px;height:22px}",
      ".kt-own:focus-within{outline:2px solid var(--focus);outline-offset:3px}",
      ".kt-anal{display:grid;grid-template-columns:96px 1fr;gap:12px;align-items:stretch}",
      ".kt-anal .kt-refimg{border-radius:14px;overflow:hidden;aspect-ratio:4/5;background:var(--latent);position:relative}",
      ".kt-anal .kt-refimg img{width:100%;height:100%;object-fit:cover}",
      ".kt-scan{position:absolute;left:0;right:0;height:30%;top:-30%;background:linear-gradient(180deg,transparent,rgba(255,154,60,.45),transparent);animation:ktScan 1.3s linear infinite}",
      "@keyframes ktScan{to{top:100%}}",
      ".kt-pal{display:grid;grid-template-columns:repeat(5,1fr);gap:4px}",
      ".kt-pal span{height:30px;border-radius:6px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.1);transform:scaleY(0);transform-origin:50% 100%;transition:transform .45s var(--spring)}",
      ".kt-pal.kt-on span{transform:none}",
      ".kt-pal i{font:600 8.5px/1 var(--f-cond);letter-spacing:.06em;color:var(--lcd-dim);text-align:center;font-style:normal}",
      ".kt-curve{width:100%;height:92px;display:block}",
      ".kt-curve .cv{fill:none;stroke:var(--lcd-ink);stroke-width:2;stroke-dasharray:400;stroke-dashoffset:400;transition:stroke-dashoffset 1s var(--ease);filter:drop-shadow(0 0 4px rgba(255,140,40,.6))}",
      ".kt-curve.kt-on .cv{stroke-dashoffset:0}",
      ".kt-curve .gd{stroke:rgba(255,179,107,.14);stroke-width:1}",
      ".kt-curve .id{stroke:rgba(255,179,107,.3);stroke-width:1;stroke-dasharray:3 3}",
      ".kt-phase{display:flex;flex-direction:column;gap:5px}",
      ".kt-phase li{display:flex;align-items:center;gap:8px;font:600 10.5px/1.2 var(--f-cond);letter-spacing:.12em;color:var(--lcd-dim)}",
      ".kt-phase li::before{content:'';width:7px;height:7px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--lcd-dim);flex:none}",
      ".kt-phase li.kt-on{color:var(--lcd-ink)}",
      ".kt-phase li.kt-on::before{background:var(--amber);box-shadow:0 0 6px var(--amber)}",
      ".kt-ba{position:relative;aspect-ratio:4/5;border-radius:22px;overflow:hidden;background:var(--latent);--p:50%;touch-action:pan-y;box-shadow:0 24px 40px -26px rgba(20,8,0,.7)}",
      ".kt-ba img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}",
      ".kt-ba .kt-r{clip-path:inset(0 0 0 var(--p))}",
      ".kt-ba-l{position:absolute;top:0;bottom:0;left:var(--p);width:2px;margin-left:-1px;background:#fff;z-index:2;pointer-events:none;box-shadow:0 0 12px rgba(0,0,0,.4)}",
      ".kt-ba-k{position:absolute;top:50%;left:50%;width:40px;height:40px;margin:-20px 0 0 -20px;border-radius:50%;display:grid;place-items:center;background:var(--photo-glass);color:#fff;box-shadow:inset 0 0 0 1.5px #fff;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);transition:transform .25s var(--spring)}",
      ".kt-ba.kt-drag .kt-ba-k{transform:scale(1.12)}",
      ".kt-ba-k svg{width:20px;height:20px}",
      ".kt-ba input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:ew-resize;z-index:3;touch-action:pan-y}",
      ".kt-ba:focus-within{outline:2px solid var(--focus);outline-offset:3px}",
      ".kt-ba .kt-tg{position:absolute;top:10px;z-index:2;pointer-events:none}",
      ".kt-ba .kt-tg.l{left:10px}.kt-ba .kt-tg.r{right:10px}",
      ".kt-ba .kt-tg.l::before{background:#fff;box-shadow:none}",
      ".kt-sbs{display:grid;grid-template-columns:1fr 1fr;gap:6px}",
      ".kt-sbs>div{position:relative;aspect-ratio:4/5;border-radius:16px;overflow:hidden;background:var(--latent)}",
      ".kt-sbs img{width:100%;height:100%;object-fit:cover;transition:opacity .3s}",
      ".kt-sbs .kt-code{position:absolute;left:8px;top:8px}",
      ".kt-swr{display:flex;align-items:center;gap:12px;padding:14px;border-radius:20px}",
      ".kt-swr>div{flex:1;min-width:0}",
      ".kt-swr b{display:block;font:600 14px/1.2 var(--f-ui)}",
      ".kt-swr span{display:block;font-size:12.5px;color:var(--ink-2);margin-top:3px}",
      /* ===== packs ===== */
      ".kt-pack{border-radius:26px;padding:14px;display:flex;flex-direction:column;gap:12px}",
      ".kt-pack-h{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}",
      ".kt-pack-h h2{font:400 28px/1 var(--f-serif);letter-spacing:-.01em}",
      ".kt-price{font:700 28px/1 var(--f-cond);letter-spacing:.01em;font-variant-numeric:tabular-nums;white-space:nowrap}",
      ".kt-price small{display:block;font:600 9.5px/1.2 var(--f-cond);letter-spacing:.14em;text-transform:uppercase;color:var(--ink-2);text-align:right;margin-top:3px}",
      ".kt-sheetc{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;padding:8px 6px;border-radius:12px;background:var(--film-base);position:relative}",
      ".kt-sheetc span{position:relative;aspect-ratio:3/4;border-radius:3px;overflow:hidden;background:var(--latent);box-shadow:inset 0 0 0 1px rgba(229,154,75,.2)}",
      ".kt-sheetc img{width:100%;height:100%;object-fit:cover}",
      ".kt-sheetc em{position:absolute;left:3px;bottom:3px;font:700 8.5px/1 var(--f-cond);font-style:normal;letter-spacing:.08em;color:var(--film-edge);text-shadow:0 1px 2px #000}",
      ".kt-sheetc .kt-more{display:grid;place-items:center;font:700 16px/1 var(--f-cond);color:var(--film-edge);letter-spacing:.06em;background:#120c09}",
      ".kt-inside{display:flex;flex-direction:column;gap:7px;font-size:13px;line-height:1.45;color:var(--ink-2)}",
      ".kt-inside li{padding-left:16px;position:relative}",
      ".kt-inside li::before{content:'';position:absolute;left:0;top:.55em;width:6px;height:6px;border-radius:50%;background:var(--amber)}",
      ".kt-names{display:flex;flex-wrap:wrap;gap:5px}",
      ".kt-names span{height:24px;padding:0 9px;border-radius:999px;display:inline-flex;align-items:center;font:600 10.5px/1 var(--f-cond);letter-spacing:.08em;text-transform:uppercase;background:var(--field);box-shadow:inset 0 0 0 1px var(--glass-line);color:var(--ink-2)}",
      ".kt-buy{display:flex;gap:8px}",
      ".kt-buy .kt-btn{flex:1}",
      ".kt-owned .kt-buy .kt-amber{background:var(--ink);color:var(--inv);box-shadow:none}",
      /* overlay sheet (in-screen) */
      ".kt-ovl{position:absolute;inset:0;z-index:40;visibility:hidden}",
      ".kt-ovl.kt-on{visibility:visible}",
      ".kt-scrim{position:absolute;inset:0;width:100%;background:rgba(10,7,5,.45);opacity:0;transition:opacity .3s}",
      ".kt-ovl.kt-on .kt-scrim{opacity:1}",
      ".kt-osh{position:absolute;left:0;right:0;bottom:0;border-radius:32px 32px 0 0;padding:10px 18px 30px;display:flex;flex-direction:column;gap:14px;transform:translateY(105%);transition:transform .46s cubic-bezier(.2,.9,.25,1)}",
      ".kt-ovl.kt-on .kt-osh{transform:none}",
      ".kt-grab{width:40px;height:5px;border-radius:3px;background:var(--ink-3);margin:0 auto}",
      ".kt-rcpt{border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;gap:8px;background:var(--field);box-shadow:inset 0 0 0 1px var(--glass-line)}",
      ".kt-rcpt div{display:flex;justify-content:space-between;gap:10px;font-size:13.5px}",
      ".kt-rcpt div span:first-child{color:var(--ink-2)}",
      ".kt-rcpt div b{font-weight:600}",
      ".kt-rcpt .kt-tot{border-top:1px solid var(--hair);padding-top:8px;font-size:15px}",
      /* ===== luttools ===== */
      ".kt-drop{position:relative;display:flex;flex-direction:column;align-items:center;gap:8px;padding:20px 16px;border-radius:22px;text-align:center;border:1.5px dashed var(--ink-3);transition:border-color .25s,background .25s}",
      ".kt-drop.kt-over{border-color:var(--amber);background:var(--bench-glow)}",
      ".kt-drop .kt-ic{width:46px;height:46px;border-radius:14px;display:grid;place-items:center;background:var(--lcd-bg);color:var(--lcd-ink)}",
      ".kt-drop .kt-ic svg{width:24px;height:24px}",
      ".kt-drop b{font:600 15px/1.2 var(--f-ui)}",
      ".kt-drop small{font-size:12px;color:var(--ink-2)}",
      ".kt-drop:focus-within{outline:2px solid var(--focus);outline-offset:3px}",
      ".kt-samples{display:grid;grid-template-columns:1fr 1fr;gap:8px}",
      ".kt-kv{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;font:600 11px/1.3 var(--f-cond);letter-spacing:.12em;text-transform:uppercase}",
      ".kt-kv dt{color:var(--lcd-dim)}",
      ".kt-kv dd{color:var(--lcd-ink);text-align:right;font-variant-numeric:tabular-nums;word-break:break-word}",
      ".kt-flag{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:14px;font-size:12.5px;line-height:1.4;background:var(--field);box-shadow:inset 0 0 0 1px var(--glass-line)}",
      ".kt-flag::before{content:'';width:8px;height:8px;border-radius:50%;margin-top:5px;flex:none;background:var(--ok,#4CAF7A);box-shadow:0 0 6px var(--ok,#4CAF7A)}",
      ".kt-flag.kt-warnf::before{background:var(--amber);box-shadow:0 0 6px var(--amber)}",
      ".kt-flag.kt-err::before{background:var(--danger);box-shadow:0 0 6px var(--danger)}",
      ".kt-flag b{font-weight:600}",
      ".kt-flag code,.kt-diff code{font:500 11.5px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace}",
      ".kt-diff{border-radius:14px;overflow:hidden;background:var(--lcd-bg);box-shadow:inset 0 1px 4px rgba(0,0,0,.7);padding:8px 0;max-height:260px;overflow-y:auto;scrollbar-width:thin}",
      ".kt-diff div{display:flex;gap:8px;padding:1px 10px;font:500 11px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;color:rgba(255,236,214,.78);white-space:pre;overflow:hidden;text-overflow:ellipsis}",
      ".kt-diff div i{font-style:normal;width:10px;flex:none;opacity:.8}",
      ".kt-diff .del{background:rgba(255,90,60,.16);color:#FFB4A2}",
      ".kt-diff .add{background:rgba(110,220,140,.14);color:#B6F0C4}",
      ".kt-diff .sep{color:var(--lcd-dim);font-family:var(--f-cond);letter-spacing:.12em}",
      ".kt-tgt{display:grid;grid-template-columns:1fr 1fr;gap:8px}",
      ".kt-tgtc{position:relative;display:flex;flex-direction:column;gap:6px;padding:12px;border-radius:18px;min-height:96px;transition:box-shadow .25s,transform .2s var(--spring)}",
      ".kt-tgtc b{font:700 18px/1 var(--f-cond);letter-spacing:.06em}",
      ".kt-tgtc small{font-size:11.5px;line-height:1.35;color:var(--ink-2)}",
      ".kt-tgtc[aria-checked='true']{box-shadow:inset 0 0 0 2px var(--amber),var(--glass-sh);transform:translateY(-1px)}",
      ".kt-tgtc .kt-pro{position:absolute;right:10px;top:12px}",
      /* ===== paywall ===== */
      ".kt-pw{--ink:#F6EFE7;--ink-2:rgba(246,239,231,.74);--ink-3:rgba(246,239,231,.5);--inv:#1A1613;--glass:rgba(24,20,17,.46);--glass-hi:rgba(30,26,22,.8);--glass-line:rgba(255,255,255,.13);--glass-sh:0 12px 30px -12px rgba(0,0,0,.6);--hair:rgba(246,239,231,.13);--field:rgba(0,0,0,.3);--wash:rgba(10,7,6,.62);--focus:#FFB36B;background:#0d0a09;color:var(--ink);color-scheme:dark}",
      ".kt-pwh{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:44px}",
      ".kt-plan{position:relative;width:100%;border-radius:24px;padding:16px;display:flex;flex-direction:column;gap:10px;text-align:left;transition:box-shadow .3s,transform .25s var(--spring)}",
      ".kt-plan[aria-checked='true']{box-shadow:inset 0 0 0 2px var(--amber),0 18px 40px -20px var(--amber-glow);transform:scale(1.01)}",
      ".kt-plan-h{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}",
      ".kt-plan-h h2{font:400 30px/1 var(--f-serif)}",
      ".kt-plan-h p{font-size:12.5px;color:var(--ink-2);margin-top:4px}",
      ".kt-amt{display:flex;flex-direction:column;align-items:flex-end;flex:none}",
      ".kt-amt b{font:700 30px/1 var(--f-cond);letter-spacing:.01em;font-variant-numeric:tabular-nums;display:inline-block}",
      ".kt-amt b.kt-roll{animation:ktRoll .42s var(--spring)}",
      "@keyframes ktRoll{0%{transform:translateY(60%);opacity:0}100%{transform:none;opacity:1}}",
      ".kt-amt small{font:600 9.5px/1.3 var(--f-cond);letter-spacing:.14em;text-transform:uppercase;color:var(--ink-2);margin-top:4px;white-space:nowrap;text-align:right}",
      ".kt-badge{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;background:var(--amber);color:var(--amber-ink);font:700 10px/1 var(--f-cond);letter-spacing:.14em;text-transform:uppercase}",
      ".kt-feat{display:grid;grid-template-columns:1fr 44px 44px 44px;align-items:center;font-size:12.5px}",
      ".kt-feat>*{padding:8px 0;border-top:1px solid var(--hair)}",
      ".kt-feat .kt-fh{border-top:0;font:700 10.5px/1 var(--f-cond);letter-spacing:.14em;text-transform:uppercase;color:var(--ink-2);text-align:center;transition:color .25s}",
      ".kt-feat .kt-fh.kt-sel{color:var(--focus)}",
      ".kt-feat span{color:var(--ink-2);line-height:1.3;padding-right:8px}",
      ".kt-feat i{font-style:normal;text-align:center;display:grid;place-items:center;font:600 10.5px/1.1 var(--f-cond);letter-spacing:.04em;color:var(--ink-2);transition:background .25s}",
      ".kt-feat i svg{width:16px;height:16px;color:var(--amber)}",
      ".kt-feat i.kt-no{color:var(--ink-3)}",
      ".kt-feat i.kt-sel{background:rgba(255,154,60,.08)}",
      ".kt-terms{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-radius:14px;box-shadow:inset 0 0 0 1px var(--hair)}",
      ".kt-terms .kt-tag{align-self:flex-start;height:18px;padding:0 7px;border-radius:999px;background:var(--hair);font:700 9.5px/18px var(--f-cond);letter-spacing:.16em;text-transform:uppercase;color:var(--ink-2)}",
      ".kt-legal{display:flex;justify-content:center;gap:14px;flex-wrap:wrap}",
      ".kt-spin{display:inline-block;width:14px;height:14px;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;animation:ktSpin .7s linear infinite}",
      "@keyframes ktSpin{to{transform:rotate(360deg)}}",
      /* ===== help ===== */
      ".kt-gl{display:grid;grid-template-columns:1fr 1fr;gap:8px}",
      ".kt-gcard{display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:20px;min-height:112px;justify-content:space-between;text-align:left;transition:transform .2s var(--spring)}",
      ".kt-gcard:active{transform:scale(.97)}",
      ".kt-gcard b{font:400 20px/1.05 var(--f-serif)}",
      ".kt-gcard small{display:block;font:400 11.5px/1.3 var(--f-ui);color:var(--ink-2);margin-top:3px}",
      ".kt-mono{width:36px;height:36px;border-radius:10px;display:grid;place-items:center;background:var(--lcd-bg);color:var(--lcd-ink);font:700 13px/1 var(--f-cond);letter-spacing:.06em;text-shadow:0 0 6px rgba(255,140,40,.55);flex:none}",
      ".kt-art{display:flex;flex-direction:column;gap:14px}",
      ".kt-art.kt-anim>*{animation:ktUp .32s var(--ease) both}",
      ".kt-ol{display:flex;flex-direction:column;gap:10px;counter-reset:s}",
      ".kt-ol li{display:flex;gap:12px;align-items:flex-start;font-size:14px;line-height:1.5}",
      ".kt-ol li::before{counter-increment:s;content:counter(s,decimal-leading-zero);flex:none;min-width:34px;height:24px;border-radius:6px;display:grid;place-items:center;background:var(--lcd-bg);color:var(--lcd-ink);font:700 12px/24px var(--f-cond);letter-spacing:.08em;text-align:center;text-shadow:0 0 6px rgba(255,140,40,.5)}",
      ".kt-tip{border-radius:18px;padding:12px 14px;font-size:13px;line-height:1.5;color:var(--ink-2);display:flex;flex-direction:column;gap:4px}",
      ".kt-tip b{font:600 11px/1 var(--f-cond);letter-spacing:.16em;text-transform:uppercase;color:var(--focus)}",
      ".kt-p{font-size:14px;line-height:1.55;color:var(--ink)}",
      ".kt-draft{align-self:flex-start;height:20px;padding:0 8px;border-radius:999px;display:inline-flex;align-items:center;font:700 10px/1 var(--f-cond);letter-spacing:.14em;text-transform:uppercase;box-shadow:inset 0 0 0 1px var(--focus);color:var(--focus)}",
      ".kt-path{display:flex;gap:8px;align-items:center;border-radius:14px;padding:6px 6px 6px 12px;background:var(--field);box-shadow:inset 0 0 0 1px var(--glass-line)}",
      ".kt-path code{flex:1;min-width:0;font:500 11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--ink-2);word-break:break-all}",
      ".kt-path .kt-btn{height:34px;padding:0 12px;font-size:12.5px;flex:none;min-width:74px}",
      ".kt-fb{display:flex;align-items:center;gap:8px;justify-content:space-between;padding:10px 12px;border-radius:16px}",
      ".kt-fb span{font-size:13px;color:var(--ink-2)}",
      ".kt-fb button{width:40px;height:36px;border-radius:999px;display:grid;place-items:center;box-shadow:inset 0 0 0 1px var(--hair);transition:background .25s,color .25s,transform .3s var(--spring)}",
      ".kt-fb button svg{width:18px;height:18px}",
      ".kt-fb button.kt-down svg{transform:scaleY(-1)}",
      ".kt-fb button[aria-pressed='true']{background:var(--amber);color:var(--amber-ink);box-shadow:none;transform:scale(1.08)}",
      ".kt-sbox{position:relative}",
      ".kt-sbox svg{position:absolute;left:12px;top:14px;width:20px;height:20px;color:var(--ink-3);pointer-events:none}",
      ".kt-sbox .kt-in{padding-left:40px}",
      /* ===== settings / account / about ===== */
      ".kt-confirm{display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:18px;background:rgba(200,50,30,.08);box-shadow:inset 0 0 0 1px rgba(200,50,30,.35)}",
      ".kt-confirm p{font-size:13px;line-height:1.45;color:var(--ink-2)}",
      ".kt-confirm .kt-buy .kt-btn{height:44px;font-size:14px}",
      ".kt-hold2{position:relative;overflow:hidden}",
      ".kt-hold2::after{content:'';position:absolute;inset:0;background:rgba(255,255,255,.25);transform-origin:0 50%;transform:scaleX(var(--h,0))}",
      ".kt-av{font-style:normal;width:64px;height:64px;border-radius:50%;flex:none;display:grid;place-items:center;color:#fff;font:400 26px/1 var(--f-serif);background:radial-gradient(circle at 30% 25%,rgba(255,255,255,.6),transparent 42%),conic-gradient(from 200deg,#9C8CFF,#FF9A3C,#9C8CFF);box-shadow:0 0 0 3px var(--ring),0 0 0 5px var(--amber)}",
      ".kt-acct{display:flex;align-items:center;gap:14px;padding:14px;border-radius:22px}",
      ".kt-acct b{display:block;font:400 24px/1.05 var(--f-serif)}",
      ".kt-acct span{display:block;font-size:12.5px;color:var(--ink-2);margin-top:3px}",
      ".kt-swap{animation:ktUp .3s var(--ease) both}",
      ".kt-wm{display:flex;align-items:baseline;gap:8px;font:700 22px/1 var(--f-cond);letter-spacing:.32em}",
      ".kt-wm span{font:italic 400 22px/1 var(--f-serif);letter-spacing:0;color:var(--ink-2)}",
      ".kt-hero{position:relative;height:150px;border-radius:24px;overflow:hidden;background:var(--latent)}",
      ".kt-hero img{width:100%;height:100%;object-fit:cover}",
      ".kt-hero .kt-lcd{position:absolute;left:12px;bottom:12px}",
      /* ===== diary ===== */
      ".kt-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:0;border-radius:14px;overflow:hidden;background:var(--lcd-bg);box-shadow:inset 0 1px 4px rgba(0,0,0,.7)}",
      ".kt-stats div{padding:10px;display:flex;flex-direction:column;gap:4px;min-width:0}",
      ".kt-stats div+div{box-shadow:inset 1px 0 0 rgba(255,179,107,.14)}",
      ".kt-stats span{font:600 9.5px/1 var(--f-cond);letter-spacing:.16em;text-transform:uppercase;color:var(--lcd-dim)}",
      ".kt-stats b{font:700 24px/1 var(--f-cond);letter-spacing:.04em;color:var(--lcd-ink);text-shadow:0 0 7px rgba(255,140,40,.55);font-variant-numeric:tabular-nums}",
      ".kt-tline{position:relative;display:flex;flex-direction:column;gap:12px;padding-left:22px}",
      ".kt-tline::before{content:'';position:absolute;left:6px;top:8px;bottom:8px;width:2px;border-radius:1px;background:linear-gradient(180deg,var(--amber),var(--hair) 40%)}",
      ".kt-day{font:600 11px/1 var(--f-cond);letter-spacing:.16em;text-transform:uppercase;color:var(--ink-2);margin:6px 0 -2px -22px;padding-left:22px}",
      ".kt-ent{position:relative;border-radius:20px;padding:12px;display:flex;flex-direction:column;gap:10px;text-align:left;width:100%;animation:ktUp .4s var(--ease) both;animation-delay:calc(var(--d,0) * 45ms)}",
      ".kt-ent::before{content:'';position:absolute;left:-21px;top:18px;width:12px;height:12px;border-radius:50%;background:var(--app-bg);box-shadow:inset 0 0 0 2px var(--amber)}",
      ".kt-ent.kt-roll::before{background:var(--amber);box-shadow:0 0 0 3px var(--ring),0 0 8px var(--amber)}",
      ".kt-ent-h{display:flex;align-items:center;gap:10px}",
      ".kt-ent-h .kt-rt{flex:1;min-width:0}",
      ".kt-ent-h .kt-rt b{display:block;font:400 19px/1.1 var(--f-serif)}",
      ".kt-ent-h small{display:block;font-size:12px;color:var(--ink-2);margin-top:2px}",
      ".kt-ent-h img{width:46px;height:46px;border-radius:10px;object-fit:cover;flex:none}",
      ".kt-strip{display:grid;grid-template-columns:repeat(6,1fr);gap:3px;padding:6px 4px;border-radius:10px;background:var(--film-base)}",
      ".kt-strip img{aspect-ratio:3/4;width:100%;object-fit:cover;border-radius:2px;animation:ktUp .35s var(--ease) both;animation-delay:calc(var(--d,0) * 40ms)}",
      ".kt-chg{display:flex;flex-wrap:wrap;gap:5px}",
      ".kt-chg span{height:22px;padding:0 8px;border-radius:6px;display:inline-flex;align-items:center;background:var(--lcd-bg);color:var(--lcd-ink);font:600 10.5px/1 var(--f-cond);letter-spacing:.08em;text-transform:uppercase;font-variant-numeric:tabular-nums}",
      ".kt-chg span i{font-style:normal;color:var(--lcd-dim);margin:0 4px}",
      /* sheets (L5 content inside the page's sheet) */
      ".kt-sheet{display:flex;flex-direction:column;gap:14px;color:var(--ink);font:14px/1.45 var(--f-ui)}",
      ".kt-sheet *,.kt-sheet *::before,.kt-sheet *::after{box-sizing:border-box}",
      ":where(.kt-sheet) button{font:inherit;color:inherit;background:none;border:0;padding:0;margin:0;cursor:pointer;-webkit-tap-highlight-color:transparent;text-align:inherit}",
      ".kt-shh{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}",
      ".kt-shh h2{font:400 32px/1 var(--f-serif);letter-spacing:-.015em;margin-top:6px}",
      ".kt-sheet .kt-chips{margin-inline:-18px;padding-inline:18px}",
      "@media (prefers-reduced-motion: reduce){.kt *,.kt-sheet *{animation-duration:1ms!important;animation-iteration-count:1!important;animation-delay:0s!important;transition-duration:1ms!important;transition-delay:0s!important}.kt-scan{display:none}}"
    ].join("\n");
    if (!document.getElementById("kt-style")) {
      var st = document.createElement("style"); st.id = "kt-style"; st.textContent = CSS; document.head.appendChild(st);
    }

    /* ---------- lifecycle helper ---------- */
    function life() {
      var L = { fns: [], timers: [], rafs: [], dead: false };
      L.on = function (el, t, fn, o) { if (!el) return; el.addEventListener(t, fn, o); L.fns.push(function () { el.removeEventListener(t, fn, o); }); };
      L.t = function (fn, ms) { var id = setTimeout(function () { if (!L.dead) fn(); }, ms); L.timers.push(id); return id; };
      L.raf = function (fn) { var id = requestAnimationFrame(function (ts) { if (!L.dead) fn(ts); }); L.rafs.push(id); return id; };
      L.add = function (fn) { L.fns.push(fn); };
      L.done = function () { L.dead = true; L.fns.forEach(function (f) { try { f(); } catch (e) {} }); L.timers.forEach(clearTimeout); L.rafs.forEach(cancelAnimationFrame); };
      return L;
    }
    function q(root, s) { return root.querySelector(s); }
    function qa(root, s) { return Array.prototype.slice.call(root.querySelectorAll(s)); }
    function morph(L, btn, ms) { if (!btn) return; btn.classList.add("kt-done"); L.t(function () { btn.classList.remove("kt-done"); }, ms || 1600); }
    function progress(L, btn, dur, cb) {
      btn.classList.add("kt-prog"); btn.disabled = true;
      if (rm()) { btn.style.setProperty("--p", 1); fin(); return; }
      var t0 = null;
      (function step(ts) { if (t0 == null) t0 = ts; var p = Math.min(1, (ts - t0) / dur); var e = 1 - Math.pow(1 - p, 2); btn.style.setProperty("--p", e.toFixed(3)); if (p < 1) L.raf(step); else fin(); })(performance.now());
      L.raf(function () {});
      function fin() { btn.classList.add("kt-done"); hp("success"); if (cb) cb(); L.t(function () { btn.classList.remove("kt-done"); btn.style.setProperty("--p", 0); btn.disabled = false; }, 2200); }
    }
    function segHTML(name, items, cur, label) {
      var i = Math.max(0, items.findIndex(function (it) { return it[0] === cur; }));
      return '<div class="kt-seg" role="radiogroup" aria-label="' + esc(label || name) + '" data-seg="' + name + '" style="--n:' + items.length + ";--i:" + i + '"><span class="kt-seg-i" aria-hidden="true"></span>' +
        items.map(function (it, k) { return '<button type="button" role="radio" aria-checked="' + (k === i) + '" data-v="' + esc(it[0]) + '">' + it[1] + "</button>"; }).join("") + "</div>";
    }
    function segSet(seg, v) {
      var bs = qa(seg, "button[role=radio]"); var i = bs.findIndex(function (b) { return b.dataset.v === String(v); }); if (i < 0) return;
      seg.style.setProperty("--i", i); bs.forEach(function (b, k) { b.setAttribute("aria-checked", k === i ? "true" : "false"); });
    }
    function segVal(seg) { var b = q(seg, "button[aria-checked='true']"); return b ? b.dataset.v : null; }
    /* arrow-key navigation for radio groups */
    function radioKeys(L, root) {
      L.on(root, "keydown", function (e) {
        var b = e.target.closest && e.target.closest("[role=radio]"); if (!b) return;
        var g = b.closest("[role=radiogroup]"); if (!g) return;
        var k = e.key; if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].indexOf(k) < 0) return;
        var all = qa(g, "[role=radio]").filter(function (x) { return !x.disabled; }); var i = all.indexOf(b);
        var n = all[(i + (k === "ArrowLeft" || k === "ArrowUp" ? -1 : 1) + all.length) % all.length];
        if (n) { e.preventDefault(); n.focus(); n.click(); }
      });
    }
    function head3(title, sub) {
      return '<header class="kt-hrow"><button type="button" class="kt-ib kt-g" data-k="back" aria-label="Back">' + I.back + '</button><span class="kt-eb">' + esc(sub || "") + '</span><span style="width:42px" aria-hidden="true"></span></header>' +
        (title ? '<h1 class="kt-h1">' + title + "</h1>" : "");
    }
    function head4(title, lvl, right) {
      return '<header class="kt-mhead"><button type="button" class="kt-mtext" data-k="back">Cancel</button><h1>' + esc(title) + '<span class="kt-lvl">' + esc(lvl) + "</span></h1>" + (right || '<span aria-hidden="true"></span>') + "</header>";
    }
    function bd(src) { return '<div class="kt-bd" aria-hidden="true"><img src="' + esc(src) + '" alt=""></div>'; }

    /* ---------- scrub wheel ---------- */
    function wheelHTML(id, label, unit) {
      return '<div class="kt-wl" data-wl="' + id + '"><div class="kt-wl-h"><span class="kt-wl-l" id="' + id + '-l">' + esc(label) + '</span><span class="kt-lcd" aria-hidden="true"><b></b><i>' + esc(unit || "") + '</i></span></div>' +
        '<div class="kt-wh" role="slider" tabindex="0" aria-labelledby="' + id + '-l"><div class="kt-wt"></div><span class="kt-nd" aria-hidden="true"></span></div></div>';
    }
    /* spec: {min,max,step,values?,log?,len(px),minor,major,def,fmt(v),lab(v),unitTxt} */
    function Wheel(L, wl, spec, onChange, onCommit) {
      var wh = q(wl, ".kt-wh"), tr = q(wl, ".kt-wt"), lcdB = q(wl, ".kt-lcd b"), lcd = q(wl, ".kt-lcd");
      var W = { v: spec.value, spec: spec };
      var vals = spec.values || null;
      var len = spec.len || 440;
      var pos = function (v) {
        if (vals) { var i = vals.indexOf(v); if (i < 0) i = nearestIdx(v); return i * (len / (vals.length - 1)); }
        if (spec.log) return Math.log(v / spec.min) / Math.log(spec.max / spec.min) * len;
        return (v - spec.min) / (spec.max - spec.min) * len;
      };
      var nearestIdx = function (v) { var b = 0, d = Infinity; vals.forEach(function (x, i) { var dd = Math.abs(Math.log(x) - Math.log(v)); if (dd < d) { d = dd; b = i; } }); return b; };
      var inv = function (p) {
        p = clamp(p, 0, len);
        if (vals) return vals[Math.round(p / (len / (vals.length - 1)))];
        var v = spec.log ? spec.min * Math.pow(spec.max / spec.min, p / len) : spec.min + p / len * (spec.max - spec.min);
        var s = spec.step || 1; v = Math.round(v / s) * s; return +clamp(v, spec.min, spec.max).toFixed(4);
      };
      /* ticks */
      var h = "";
      if (vals) vals.forEach(function (v) { var mj = spec.major ? spec.major(v) : true; h += '<span class="kt-tk' + (mj ? " kt-mj" : "") + '" style="left:' + pos(v).toFixed(1) + 'px"></span>' + (mj ? '<span class="kt-tl" style="left:' + pos(v).toFixed(1) + 'px">' + esc(spec.lab ? spec.lab(v) : v) + "</span>" : ""); });
      else {
        var mi = spec.minor || spec.step, n = Math.round((spec.max - spec.min) / mi);
        for (var k = 0; k <= n; k++) {
          var v = +(spec.min + k * mi).toFixed(4), mj = spec.majorEvery ? Math.abs(Math.round(v / spec.majorEvery) * spec.majorEvery - v) < 1e-6 : false;
          var zero = spec.def != null && Math.abs(v - spec.def) < 1e-6 && spec.zeroMark;
          h += '<span class="kt-tk' + (mj ? " kt-mj" : "") + (zero ? " kt-zero" : "") + '" style="left:' + pos(v).toFixed(1) + 'px"></span>' + (mj ? '<span class="kt-tl" style="left:' + pos(v).toFixed(1) + 'px">' + esc(spec.lab ? spec.lab(v) : v) + "</span>" : "");
        }
      }
      tr.style.width = len + "px"; tr.innerHTML = h;
      var center = function () { return wh.clientWidth / 2 || 180; };
      var place = function (p) { tr.style.transform = "translateX(" + (center() - p).toFixed(1) + "px)"; };
      var show = function () {
        var t = spec.fmt ? spec.fmt(W.v) : String(W.v); lcdB.textContent = t;
        wh.setAttribute("aria-valuenow", String(W.v)); wh.setAttribute("aria-valuemin", String(vals ? vals[0] : spec.min)); wh.setAttribute("aria-valuemax", String(vals ? vals[vals.length - 1] : spec.max));
        wh.setAttribute("aria-valuetext", t + " " + (spec.unitTxt || ""));
      };
      var majorOf = function (v) { return vals ? (spec.major ? spec.major(v) : true) : (spec.majorEvery ? Math.abs(Math.round(v / spec.majorEvery) * spec.majorEvery - v) < 1e-6 : false); };
      W.set = function (v, fire, settle) {
        if (vals && vals.indexOf(v) < 0) v = vals[nearestIdx(v)];
        if (!vals) v = clamp(v, spec.min, spec.max);
        var ch = v !== W.v; W.v = v;
        if (settle) { tr.classList.add("kt-settle"); L.t(function () { tr.classList.remove("kt-settle"); }, 340); }
        place(pos(v)); show();
        if (ch && fire && onChange) onChange(v);
        return ch;
      };
      var drag = null, startV = null;
      var tick = function (prev, v) {
        if (prev === v) return;
        if (spec.def != null && v === spec.def) { hp("select"); return; }
        if (vals || majorOf(v)) { hp("tick"); lcd.classList.remove("kt-flash"); void lcd.offsetWidth; lcd.classList.add("kt-flash"); }
      };
      L.on(wh, "pointerdown", function (e) {
        if (e.button > 0) return;
        drag = { x: e.clientX, p: pos(W.v), id: e.pointerId, moved: false }; startV = W.v;
        try { wh.setPointerCapture(e.pointerId); } catch (er) {}
        wh.classList.add("kt-drag"); tr.classList.remove("kt-settle");
      });
      L.on(wh, "pointermove", function (e) {
        if (!drag || e.pointerId !== drag.id) return;
        var dx = e.clientX - drag.x; if (Math.abs(dx) > 2) drag.moved = true;
        var p = clamp(drag.p - dx, 0, len), v = inv(p);
        /* magnetic detent at default */
        if (spec.def != null && Math.abs(p - pos(spec.def)) < 7) { v = spec.def; }
        place(vals ? p : p);
        var prev = W.v; if (v !== W.v) { W.v = v; show(); tick(prev, v); if (onChange) onChange(v); }
      });
      var justDragged = false;
      var up = function (e) {
        if (!drag || (e && e.pointerId !== drag.id)) return;
        justDragged = drag.moved; drag = null; wh.classList.remove("kt-drag"); W.set(W.v, false, true);
        if (W.v !== startV && onCommit) onCommit(W.v, startV);
      };
      L.on(wh, "pointerup", up); L.on(wh, "pointercancel", up); L.on(wh, "lostpointercapture", up);
      var lastTap = 0;
      L.on(wh, "click", function () {
        if (justDragged) { justDragged = false; lastTap = 0; return; }
        var n = Date.now(); if (n - lastTap < 320 && spec.def != null && W.v !== spec.def) { var o = W.v; W.set(spec.def, true, true); hp("select"); if (onCommit) onCommit(W.v, o); }
        lastTap = n;
      });
      var stepBy = function (dir, big) {
        var o = W.v, v;
        if (vals) { var i = vals.indexOf(W.v); v = vals[clamp(i + dir * (big ? 3 : 1), 0, vals.length - 1)]; }
        else { var s = (spec.kstep || spec.step || 1) * (big ? 10 : 1); v = +clamp(W.v + dir * s, spec.min, spec.max).toFixed(4); }
        if (W.set(v, true, true)) { tick(o, v); if (onCommit) onCommit(v, o); }
      };
      L.on(wh, "keydown", function (e) {
        var k = e.key;
        if (k === "ArrowRight" || k === "ArrowUp") { e.preventDefault(); stepBy(1); }
        else if (k === "ArrowLeft" || k === "ArrowDown") { e.preventDefault(); stepBy(-1); }
        else if (k === "PageUp") { e.preventDefault(); stepBy(1, true); }
        else if (k === "PageDown") { e.preventDefault(); stepBy(-1, true); }
        else if (k === "Home" || k === "End") { e.preventDefault(); var o = W.v; var v = k === "Home" ? (vals ? vals[0] : spec.min) : (vals ? vals[vals.length - 1] : spec.max); if (W.set(v, true, true) && onCommit) onCommit(v, o); }
      });
      var wAcc = 0, wTimer = null;
      L.on(wh, "wheel", function (e) {
        var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0; if (!d) return; e.preventDefault();
        if (wTimer == null) startV = W.v;
        wAcc += d; var p = clamp(pos(W.v) + wAcc, 0, len), v = inv(p);
        if (v !== W.v) { var prev = W.v; wAcc = 0; W.v = v; place(pos(v)); show(); tick(prev, v); if (onChange) onChange(v); }
        clearTimeout(wTimer); wTimer = setTimeout(function () { wTimer = null; wAcc = 0; if (W.v !== startV && onCommit) onCommit(W.v, startV); }, 260);
      }, { passive: false });
      L.add(function () { clearTimeout(wTimer); });
      W.relayout = function () { place(pos(W.v)); };
      W.set(spec.value, false);
      return W;
    }

    /* ---------- image helpers (Look Lab analysis) ---------- */
    function loadImg(src) {
      return new Promise(function (res, rej) { var im = new Image(); im.decoding = "async"; im.onload = function () { res(im); }; im.onerror = rej; im.src = src; });
    }
    function pixels(im, n) {
      n = n || 64; var c = document.createElement("canvas"); var r = im.naturalWidth / im.naturalHeight || 1;
      c.width = r >= 1 ? n : Math.max(8, Math.round(n * r)); c.height = r >= 1 ? Math.max(8, Math.round(n / r)) : n;
      var x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(im, 0, 0, c.width, c.height);
      return x.getImageData(0, 0, c.width, c.height).data;
    }
    var lin = function (c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    function lab(r, g, b) {
      var R1 = lin(r), G1 = lin(g), B1 = lin(b);
      var X = (R1 * 0.4124 + G1 * 0.3576 + B1 * 0.1805) / 0.95047, Y = R1 * 0.2126 + G1 * 0.7152 + B1 * 0.0722, Z = (R1 * 0.0193 + G1 * 0.1192 + B1 * 0.9505) / 1.08883;
      var f = function (t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; };
      var fx = f(X), fy = f(Y), fz = f(Z);
      return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
    }
    function stats(d) {
      var Ls = [], sa = 0, sb = 0, sc = 0, n = 0;
      for (var i = 0; i < d.length; i += 4) { var o = lab(d[i], d[i + 1], d[i + 2]); Ls.push(o[0]); sa += o[1]; sb += o[2]; sc += Math.hypot(o[1], o[2]); n++; }
      Ls.sort(function (a, b) { return a - b; });
      var qn = function (p) { return Ls[Math.min(Ls.length - 1, Math.floor(p * Ls.length))]; };
      var curve = []; for (var k = 0; k <= 20; k++) curve.push(qn(k / 20) / 100);
      return { a: sa / n, b: sb / n, c: sc / n, q: [qn(0.05), qn(0.25), qn(0.5), qn(0.75), qn(0.95)], curve: curve };
    }
    function palette(d, k) {
      var px = []; for (var i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]);
      var lum = function (p) { return p[0] * 0.2126 + p[1] * 0.7152 + p[2] * 0.0722; };
      px.sort(function (a, b) { return lum(a) - lum(b); });
      var cs = []; for (var j = 0; j < k; j++) cs.push(px[Math.floor((j + 0.5) / k * px.length)].slice());
      for (var it = 0; it < 8; it++) {
        var acc = cs.map(function () { return [0, 0, 0, 0]; });
        px.forEach(function (p) { var b = 0, bd = Infinity; cs.forEach(function (c, ci) { var dd = (p[0] - c[0]) * (p[0] - c[0]) + (p[1] - c[1]) * (p[1] - c[1]) + (p[2] - c[2]) * (p[2] - c[2]); if (dd < bd) { bd = dd; b = ci; } }); var a = acc[b]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++; });
        cs = cs.map(function (c, ci) { var a = acc[ci]; return a[3] ? [a[0] / a[3], a[1] / a[3], a[2] / a[3], a[3]] : c; });
      }
      cs.sort(function (a, b) { return lum(a) - lum(b); });
      return cs.map(function (c) { return "#" + [c[0], c[1], c[2]].map(function (v) { return pad2(Math.round(clamp(v, 0, 255)).toString(16)); }).join(""); });
    }
    function sdist(A, B) {
      var d = 0; for (var i = 0; i < 5; i++) d += Math.pow(A.q[i] - B.q[i], 2) * 0.6;
      d += Math.pow(A.a - B.a, 2) * 2 + Math.pow(A.b - B.b, 2) * 2 + Math.pow(A.c - B.c, 2) * 1.5;
      return d;
    }

    /* ======================================================================
       1. DEVELOP (L4)
       ====================================================================== */
    var ISOS = [50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200];
    var signed = function (v, d) { var s = (+v).toFixed(d == null ? 0 : d); return (v > 0 ? "+" : v < 0 ? "\u2212" : "") + s.replace("-", ""); };
    var WSPEC = {
      exp: { label: "Exposure", unit: "EV", min: -2, max: 2, step: 0.05, kstep: 0.1, minor: 0.1, majorEvery: 1, len: 440, def: 0, zeroMark: true, fmt: function (v) { return signed(v, 2); }, lab: function (v) { return signed(v); }, unitTxt: "EV" },
      con: { label: "Contrast", unit: "", min: -100, max: 100, step: 1, minor: 5, majorEvery: 50, len: 440, def: 0, zeroMark: true, fmt: function (v) { return signed(v); }, lab: function (v) { return signed(v); } },
      hil: { label: "Highlights", unit: "", min: -100, max: 100, step: 1, minor: 5, majorEvery: 50, len: 440, def: 0, zeroMark: true, fmt: function (v) { return signed(v); }, lab: function (v) { return signed(v); } },
      sat: { label: "Saturation", unit: "", min: -100, max: 100, step: 1, minor: 5, majorEvery: 50, len: 440, def: 0, zeroMark: true, fmt: function (v) { return signed(v); }, lab: function (v) { return signed(v); } },
      tint: { label: "Tint \u00b7 G / M", unit: "", min: -100, max: 100, step: 1, minor: 5, majorEvery: 50, len: 440, def: 0, zeroMark: true, fmt: function (v) { return signed(v); }, lab: function (v) { return v < 0 ? "G" + -v : v > 0 ? "M" + v : "0"; } },
      fade: { label: "Fade \u00b7 matte blacks", unit: "%", min: 0, max: 100, step: 1, minor: 2, majorEvery: 25, len: 440, def: 0, fmt: function (v) { return String(v); }, lab: function (v) { return String(v); }, unitTxt: "percent" },
      iso: { label: "Grain \u00b7 ISO", unit: "ISO", values: ISOS, len: 486, major: function (v) { return [50, 100, 200, 400, 800, 1600, 3200].indexOf(v) >= 0; }, fmt: function (v) { return String(v); }, lab: function (v) { return String(v); }, unitTxt: "ISO" },
      hal: { label: "Halation", unit: "%", min: 0, max: 100, step: 1, minor: 2, majorEvery: 25, len: 440, def: 0, fmt: function (v) { return String(v); }, lab: function (v) { return String(v); }, unitTxt: "percent" },
      push: { label: "Push / pull", unit: "EV", min: -2, max: 2, step: 0.1, minor: 0.1, majorEvery: 1, len: 440, def: 0, zeroMark: true, fmt: function (v) { return signed(v, 1); }, lab: function (v) { return signed(v); }, unitTxt: "stops" },
      temp: { label: "Temp", unit: "K", min: 3000, max: 10000, step: 100, minor: 100, majorEvery: 1000, len: 560, def: 5500, fmt: function (v) { return String(v); }, lab: function (v) { return (v / 1000) + "K"; }, unitTxt: "kelvin" },
      str: { label: "Strength", unit: "%", min: 0, max: 100, step: 1, minor: 2, majorEvery: 25, len: 440, def: 100, fmt: function (v) { return String(v); }, lab: function (v) { return String(v); }, unitTxt: "percent" },
      rot: { label: "Straighten", unit: "\u00b0", min: -45, max: 45, step: 0.5, kstep: 0.5, minor: 1, majorEvery: 15, len: 720, def: 0, zeroMark: true, fmt: function (v) { return signed(v, 1); }, lab: function (v) { return signed(v) + "\u00b0"; }, unitTxt: "degrees" }
    };
    var NAMES = { look: "Look", str: "Strength", exp: "Exposure", con: "Contrast", hil: "Highlights", sat: "Saturation", tint: "Tint", fade: "Fade", iso: "Grain ISO", hal: "Halation", push: "Push/pull", temp: "Temp", asp: "Crop", rot: "Straighten" };
    var TABS = [["look", "Look", I.aperture], ["light", "Light", I.sun], ["color", "Color", I.drop], ["film", "Film", I.film], ["crop", "Crop", I.crop], ["export", "Export", I.share]];
    var ASPECTS = [["orig", "Original"], ["1:1", "1:1"], ["4:5", "4:5"], ["9:16", "9:16"], ["16:9", "16:9"], ["2.39:1", "2.39:1"]];
    var ASPR = { "1:1": 1, "4:5": 0.8, "9:16": 9 / 16, "16:9": 16 / 9, "2.39:1": 2.39 };

    function devDefaults(look) {
      return { look: look || null, str: 100, exp: 0, con: 0, hil: 0, sat: 0, tint: 0, fade: 0, iso: look ? (GRAIN[look] || 200) : 100, hal: look ? (HAL[look] || 0) : 0, push: 0, temp: 5500, asp: "orig", rot: 0 };
    }
    function devState(p) {
      var img = IMGS.indexOf(p.img) >= 0 ? p.img : (p.look && HOME[p.look]) || "neon";
      var look = p.look && LK[p.look] ? p.look : null;
      var key = img + "|" + (look || "");
      if (!ST.dev[key]) {
        var s0 = devDefaults(null), s1 = devDefaults(look);
        var hist = [{ s: s0, label: "Open" }];
        if (look) { hist.push({ s: Object.assign({}, s1, { iso: 100, hal: 0 }), label: "Look " + LK[look].code }); hist.push({ s: s1, label: "Film from look" }); }
        ST.dev[key] = { img: img, hist: hist, idx: hist.length - 1, tab: "look" };
      }
      return ST.dev[key];
    }

    KP.register("develop", {
      title: "Develop", level: "L4",
      render: function (p) {
        var D = devState(p || {}), s = D.hist[D.idx].s, img = D.img;
        var thumbs = '<button type="button" class="kt-th" role="radio" aria-checked="' + (!s.look) + '" data-look=""><span><img src="' + esc(R(img)) + '" alt="" loading="lazy"></span><b>RAW</b><small>Original</small></button>' +
          LOOKS.map(function (l) { return '<button type="button" class="kt-th" role="radio" aria-checked="' + (s.look === l.key) + '" data-look="' + l.key + '" aria-label="' + esc(l.code + " " + l.name) + '"><span><img src="' + esc(R(img, l.key)) + '" alt="" loading="lazy">' + (l.plus ? '<em class="kt-plus" style="font-style:normal">PLUS</em>' : "") + '</span><b>' + esc(l.code) + "</b><small>" + esc(l.short) + "</small></button>"; }).join("");
        return '<div class="kt kt-dev" data-tab="' + D.tab + '">' +
          '<div class="kt-dtop"><span style="display:flex;gap:6px"><button type="button" class="kt-pill" data-k="cancel">Cancel</button><button type="button" class="kt-pill" data-k="tour" aria-label="Show tips for Develop" style="padding:0 12px;font-weight:700">?</button></span>' +
          '<button type="button" class="kt-pill kt-hold" data-k="hold" aria-label="Hold to compare with the original">' + I.eye + "Hold to compare</button>" +
          '<button type="button" class="kt-pill kt-amber" data-k="done">Done</button></div>' +
          '<div class="kt-stage"><div class="kt-fwrap"><div class="kt-frame" role="img" aria-label="' + esc((IMGN[img] || img) + ", " + lookName(s.look)) + '">' +
          '<div class="kt-rot"><div class="kt-grade">' +
          '<img class="kt-raw" src="' + esc(R(img)) + '" alt="" draggable="false">' +
          '<img class="kt-gimg" src="' + esc(R(img, s.look)) + '" alt="" draggable="false">' +
          '<div class="kt-ov kt-fade"></div><div class="kt-ov kt-hil"></div><div class="kt-ov kt-hip"></div><div class="kt-ov kt-temp"></div><div class="kt-ov kt-tint"></div>' +
          '</div><img class="kt-ov kt-halo" src="' + esc(R(img, s.look)) + '" alt="" draggable="false"><canvas class="kt-ov kt-grain" aria-hidden="true"></canvas></div>' +
          '<span class="kt-grid3" aria-hidden="true"></span><span class="kt-code kt-otag">Original</span></div>' +
          '<span class="kt-corner a"></span><span class="kt-corner b"></span><span class="kt-corner c"></span><span class="kt-corner d"></span></div></div>' +
          '<section class="kt-panel kt-gh" aria-label="Develop controls">' +
          '<div class="kt-tools"><span class="kt-lcd" data-k="fr"><i>FR</i><b>01</b><i>\u00b7</i><b class="kt-lc">' + esc(lookCode(s.look)) + '</b></span><span class="kt-sp"></span>' +
          '<button type="button" class="kt-arc" data-k="undo" aria-label="Undo">' + ARC_U + '</button><button type="button" class="kt-arc" data-k="redo" aria-label="Redo">' + ARC_R + '</button>' +
          '<span class="kt-lcd kt-step" aria-live="polite"><i>STEP</i><b class="kt-sn">1/1</b></span></div>' +
          '<div class="kt-pbody" data-pb>' +
          /* LOOK */
          '<div data-pane="look"><div class="kt-phead"><span class="kt-eb">Look</span><button type="button" class="kt-reset" data-k="filmview" style="margin-left:8px">Film view</button><span class="kt-ln" style="margin-left:auto">' + esc(lookName(s.look)) + '</span></div>' +
          '<div class="kt-thumbs" role="radiogroup" aria-label="Look" style="margin-top:10px">' + thumbs + '</div>' +
          '<div style="margin-top:8px">' + wheelHTML("kt-w-str", WSPEC.str.label, WSPEC.str.unit) + '</div><p class="kt-foot" style="margin-top:8px">Strength blends the real render over the original.</p></div>' +
          /* LIGHT */
          '<div data-pane="light" hidden><div class="kt-phead"><span class="kt-eb">Light</span><button type="button" class="kt-reset" data-k="reset" data-g="exp,con,hil">Reset</button></div>' +
          wheelHTML("kt-w-exp", WSPEC.exp.label, WSPEC.exp.unit) + wheelHTML("kt-w-con", WSPEC.con.label, "") + wheelHTML("kt-w-hil", WSPEC.hil.label, "") +
          '<p class="kt-foot">Preview approximation: CSS filters and blend layers over the real render, not the Kinora engine.</p></div>' +
          /* COLOR */
          '<div data-pane="color" hidden><div class="kt-phead"><span class="kt-eb">Color</span><button type="button" class="kt-reset" data-k="reset" data-g="sat,tint,fade">Reset</button></div>' +
          wheelHTML("kt-w-sat", WSPEC.sat.label, "") + wheelHTML("kt-w-tint", WSPEC.tint.label, "") + wheelHTML("kt-w-fade", WSPEC.fade.label, "%") +
          '<p class="kt-foot">Preview approximation: CSS filters and blend layers over the real render, not the Kinora engine.</p></div>' +
          /* FILM */
          '<div data-pane="film" hidden><div class="kt-phead"><span class="kt-eb">Film</span><span class="kt-fsum"></span></div>' +
          wheelHTML("kt-w-iso", WSPEC.iso.label, "ISO") + wheelHTML("kt-w-hal", WSPEC.hal.label, "%") + wheelHTML("kt-w-push", WSPEC.push.label, "EV") + wheelHTML("kt-w-temp", WSPEC.temp.label, "K") +
          '<p class="kt-foot">Preview approximation: grain is a canvas noise layer, halation a blurred red glow from the highlights, push and temp are CSS filters. The app renders these in the film engine; LUT files carry color only.</p></div>' +
          /* CROP */
          '<div data-pane="crop" hidden><div class="kt-phead"><span class="kt-eb">Crop</span><button type="button" class="kt-reset" data-k="reset" data-g="asp,rot">Reset</button></div>' +
          '<div class="kt-asp" role="radiogroup" aria-label="Aspect ratio">' + ASPECTS.map(function (a) { return '<button type="button" class="kt-chip" role="radio" aria-checked="' + (s.asp === a[0]) + '" data-asp="' + a[0] + '">' + a[1] + "</button>"; }).join("") + "</div>" +
          wheelHTML("kt-w-rot", WSPEC.rot.label, "\u00b0") + "</div>" +
          "</div>" +
          '<div class="kt-tabs" role="tablist" aria-label="Develop tools"><span class="kt-tabi" aria-hidden="true"></span>' +
          TABS.map(function (t) { return '<button type="button" class="kt-tab" role="tab" aria-selected="' + (D.tab === t[0]) + '" data-tab="' + t[0] + '">' + t[2] + "<span>" + t[1] + "</span></button>"; }).join("") + "</div>" +
          "</section>" +
          '<div class="kt-devdone" aria-hidden="true"><div style="display:flex;flex-direction:column;align-items:center"><svg class="kt-ring" viewBox="0 0 92 92"><circle class="rb" cx="46" cy="46" r="36"/><circle class="rp" cx="46" cy="46" r="36"/><circle class="rf" cx="46" cy="46" r="34"/><path class="ck" d="M32 47l10 10 19-21"/></svg><p class="kt-dtxt">Developing</p></div></div>' +
          "</div>";
      },
      mount: function (root, p, api) {
        var L = life(), D = devState(p || {}), el = q(root, ".kt-dev"), img = D.img;
        if (!el) return L.done;
        var app = root.closest(".app"), sc = root.closest(".screen"), oldTone = app ? app.dataset.tone : null;
        if (app) app.dataset.tone = "photo"; if (sc) sc.dataset.tone = "photo";
        L.add(function () { if (app && app.dataset.tone === "photo") app.dataset.tone = oldTone || ""; if (sc && sc.dataset.tone === "photo") sc.dataset.tone = oldTone || ""; });
        var cur = function () { return D.hist[D.idx].s; };
        var S = Object.assign({}, cur());
        var frame = q(el, ".kt-frame"), stage = q(el, ".kt-stage"), grade = q(el, ".kt-grade"), gimg = q(el, ".kt-gimg"), halo = q(el, ".kt-halo"), cv = q(el, ".kt-grain"), rot = q(el, ".kt-rot");
        var ov = { fade: q(el, ".kt-fade"), hil: q(el, ".kt-hil"), hip: q(el, ".kt-hip"), temp: q(el, ".kt-temp"), tint: q(el, ".kt-tint") };
        var natR = 4 / 5;
        /* --- apply state to the preview (approximations) --- */
        var grainKey = "";
        function drawGrain() {
          var a = clamp(Math.log2(S.iso / 50) / 6, 0, 1);
          var key = S.iso + "|" + frame.clientWidth + "x" + frame.clientHeight; if (key === grainKey) return; grainKey = key;
          var sz = 1 + a * 1.6, w = Math.max(40, Math.round(frame.clientWidth / sz)), h = Math.max(40, Math.round(frame.clientHeight / sz));
          cv.width = w; cv.height = h; var x = cv.getContext("2d"); var id = x.createImageData(w, h), d = id.data;
          for (var i = 0; i < d.length; i += 4) { var n = 128 + (Math.random() + Math.random() + Math.random() - 1.5) * 95; d[i] = d[i + 1] = d[i + 2] = clamp(n, 0, 255); d[i + 3] = 255; }
          x.putImageData(id, 0, 0);
        }
        function apply() {
          var bri = Math.pow(2, S.exp * 0.5) * (1 + S.push * 0.12);
          var con = (1 + S.con / 160) * (1 + S.push * 0.1);
          var sat = clamp(1 + S.sat / 100, 0, 2) * (1 + S.push * 0.04);
          grade.style.filter = "brightness(" + bri.toFixed(3) + ") contrast(" + con.toFixed(3) + ") saturate(" + sat.toFixed(3) + ")";
          gimg.style.opacity = S.look ? (S.str / 100).toFixed(2) : "0";
          ov.fade.style.opacity = (S.fade / 100 * 0.9).toFixed(3);
          ov.hil.style.opacity = S.hil < 0 ? (-S.hil / 100 * 0.85).toFixed(3) : "0";
          ov.hip.style.opacity = S.hil > 0 ? (S.hil / 100 * 0.35).toFixed(3) : "0";
          var dt = (S.temp - 5500) / 4500; ov.temp.style.background = dt >= 0 ? "#ff8a1e" : "#1f78ff"; ov.temp.style.opacity = Math.min(0.75, Math.abs(dt) * 0.8).toFixed(3);
          ov.tint.style.background = S.tint >= 0 ? "#ff2fa8" : "#2fe06a"; ov.tint.style.opacity = (Math.abs(S.tint) / 100 * 0.55).toFixed(3);
          halo.style.opacity = (S.hal / 100 * 0.6).toFixed(3);
          cv.style.opacity = (0.04 + clamp(Math.log2(S.iso / 50) / 6, 0, 1) * 0.26).toFixed(3);
          drawGrain();
          rot.style.setProperty("--rot", S.rot + "deg");
          var rr = Math.abs(S.rot) * Math.PI / 180, ar = frame.clientWidth / Math.max(1, frame.clientHeight);
          var scale = Math.cos(rr) + Math.sin(rr) * Math.max(ar, 1 / ar);
          rot.style.setProperty("--rs", scale.toFixed(3));
          q(el, ".kt-lc").textContent = lookCode(S.look);
          q(el, ".kt-ln").textContent = lookName(S.look);
          var fs = q(el, ".kt-fsum"); if (fs) fs.textContent = "ISO " + S.iso + " \u00b7 " + S.hal + "%";
          frame.setAttribute("aria-label", (IMGN[img] || img) + ", " + lookName(S.look));
        }
        function fit() {
          var W = stage.clientWidth - 36, H = stage.clientHeight - 16; if (W <= 0 || H <= 0) return;
          var r = S.asp === "orig" ? natR : ASPR[S.asp] || natR;
          var w = Math.min(W, H * r), h = w / r; frame.style.width = Math.round(w) + "px"; frame.style.height = Math.round(h) + "px";
          grainKey = ""; L.t(function () { drawGrain(); apply(); }, rm() ? 0 : 470);
        }
        var raw = q(el, ".kt-raw");
        var onNat = function () { if (raw.naturalWidth) { natR = raw.naturalWidth / raw.naturalHeight; fit(); } };
        if (raw.complete) onNat(); else L.on(raw, "load", onNat);
        /* --- history --- */
        var stepEl = q(el, ".kt-sn"), undoB = q(el, "[data-k=undo]"), redoB = q(el, "[data-k=redo]"), ang = { u: 0, r: 0 };
        function syncHist() {
          stepEl.textContent = (D.idx + 1) + "/" + D.hist.length;
          undoB.disabled = D.idx === 0; redoB.disabled = D.idx >= D.hist.length - 1;
          undoB.setAttribute("aria-label", D.idx > 0 ? "Undo " + D.hist[D.idx].label : "Undo");
          redoB.setAttribute("aria-label", D.idx < D.hist.length - 1 ? "Redo " + D.hist[D.idx + 1].label : "Redo");
        }
        function commit(label) {
          D.hist = D.hist.slice(0, D.idx + 1); D.hist.push({ s: Object.assign({}, S), label: label }); if (D.hist.length > 40) D.hist.shift(); D.idx = D.hist.length - 1; syncHist();
          var lcd = stepEl.parentNode; lcd.classList.remove("kt-flash"); void lcd.offsetWidth; lcd.classList.add("kt-flash");
        }
        function restore() { S = Object.assign({}, cur()); syncAll(); }
        /* --- wheels --- */
        var W = {};
        ["str", "exp", "con", "hil", "sat", "tint", "fade", "iso", "hal", "push", "temp", "rot"].forEach(function (k) {
          var wl = q(el, '[data-wl="kt-w-' + k + '"]');
          W[k] = Wheel(L, wl, Object.assign({}, WSPEC[k], { value: S[k] }), function (v) { S[k] = v; apply(); }, function (v) { S[k] = v; apply(); commit(NAMES[k] + " " + WSPEC[k].fmt(v)); });
        });
        function syncAll() {
          Object.keys(W).forEach(function (k) { W[k].set(S[k], false, true); });
          qa(el, ".kt-th").forEach(function (b) { b.setAttribute("aria-checked", String((b.dataset.look || null) === S.look)); });
          qa(el, "[data-asp]").forEach(function (b) { b.setAttribute("aria-checked", String(b.dataset.asp === S.asp)); });
          setLook(S.look, true); fit(); apply();
        }
        var lastLook = S.look;
        function setLook(k, quiet) {
          var src = R(img, k || undefined);
          if (k !== lastLook || gimg.getAttribute("src") !== src) {
            gimg.src = src; halo.src = src; lastLook = k;
            if (!quiet && !rm()) { gimg.classList.remove("kt-anim"); void gimg.offsetWidth; gimg.classList.add("kt-anim"); }
          }
          apply();
        }
        /* --- tabs --- */
        var tabsEl = q(el, ".kt-tabs"), pb = q(el, "[data-pb]");
        function showTab(t, focus) {
          D.tab = t; el.dataset.tab = t;
          var i = TABS.findIndex(function (x) { return x[0] === t; });
          tabsEl.style.setProperty("--i", i);
          qa(el, ".kt-tab").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.tab === t)); b.tabIndex = b.dataset.tab === t ? 0 : -1; });
          qa(el, "[data-pane]").forEach(function (pn) { pn.hidden = pn.dataset.pane !== t; });
          el.classList.toggle("kt-cropmode", t === "crop");
          pb.classList.remove("kt-swap"); void pb.offsetWidth; if (!rm()) pb.classList.add("kt-swap"); pb.scrollTop = 0;
          L.raf(function () { Object.keys(W).forEach(function (k) { W[k].relayout(); }); });
          if (focus) { var b = q(el, '.kt-tab[data-tab="' + t + '"]'); if (b) b.focus(); }
        }
        L.on(tabsEl, "keydown", function (e) {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return; e.preventDefault();
          var T5 = TABS.slice(0, 5).map(function (x) { return x[0]; }), i = T5.indexOf(D.tab);
          showTab(T5[(i + (e.key === "ArrowLeft" ? -1 : 1) + 5) % 5], true); hp("select");
        });
        /* --- hold to compare --- */
        var hold = q(el, "[data-k=hold]");
        var hOn = function (e) { if (e && e.button > 0) return; el.classList.add("kt-orig"); hold.setAttribute("aria-pressed", "true"); hp("select"); if (e && e.pointerId != null) { try { hold.setPointerCapture(e.pointerId); } catch (er) {} } };
        var hOff = function () { if (!el.classList.contains("kt-orig")) return; el.classList.remove("kt-orig"); hold.setAttribute("aria-pressed", "false"); };
        L.on(hold, "pointerdown", hOn); L.on(hold, "pointerup", hOff); L.on(hold, "pointercancel", hOff); L.on(hold, "lostpointercapture", hOff);
        L.on(hold, "keydown", function (e) { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); hOn(); } });
        L.on(hold, "keyup", function (e) { if (e.key === " " || e.key === "Enter") hOff(); });
        L.on(hold, "contextmenu", function (e) { e.preventDefault(); });
        /* long-press on the photo also compares */
        var lp = null;
        L.on(frame, "pointerdown", function (e) { lp = setTimeout(function () { hOn(); }, 260); });
        var lpEnd = function () { clearTimeout(lp); hOff(); };
        L.on(frame, "pointerup", lpEnd); L.on(frame, "pointerleave", lpEnd); L.on(frame, "pointercancel", lpEnd);
        L.add(function () { clearTimeout(lp); });
        /* --- clicks --- */
        var cancelArm = false, cancelT = null;
        L.on(el, "click", function (e) {
          var t = e.target.closest("button"); if (!t || !el.contains(t)) return;
          if (t.classList.contains("kt-tab")) {
            if (t.dataset.tab === "export") { hp("impact"); go("export", { look: S.look || "ci01", img: img, str: S.str }); return; }
            if (t.dataset.tab !== D.tab) { hp("select"); showTab(t.dataset.tab); } return;
          }
          if (t.classList.contains("kt-th")) {
            var k = t.dataset.look || null; if (k === S.look) return;
            qa(el, ".kt-th").forEach(function (b) { b.setAttribute("aria-checked", String(b === t)); });
            S.look = k; if (k && S.str === 0) { S.str = 100; W.str.set(100, false, true); }
            setLook(k); hp("tick"); commit(k ? "Look " + LK[k].code : "Original");
            t.scrollIntoView({ behavior: rm() ? "auto" : "smooth", inline: "center", block: "nearest" });
            return;
          }
          if (t.dataset.asp) {
            if (t.dataset.asp === S.asp) return;
            qa(el, "[data-asp]").forEach(function (b) { b.setAttribute("aria-checked", String(b === t)); });
            S.asp = t.dataset.asp; fit(); hp("tick"); commit("Crop " + t.textContent); return;
          }
          var k2 = t.dataset.k;
          if (k2 === "reset") {
            var g = t.dataset.g.split(","), dflt = devDefaults(S.look), ch = false;
            g.forEach(function (n) { var dv = n === "iso" || n === "hal" ? dflt[n] : devDefaults(null)[n]; if (S[n] !== dv) { S[n] = dv; ch = true; } });
            if (ch) { syncAll(); commit("Reset " + g.map(function (n) { return NAMES[n]; }).join(", ")); hp("impact"); } else hp("select");
            return;
          }
          if (k2 === "undo" || k2 === "redo") {
            if (k2 === "undo" && D.idx > 0) { D.idx--; ang.u -= 45; undoB.firstChild.style.setProperty("--a", ang.u + "deg"); }
            else if (k2 === "redo" && D.idx < D.hist.length - 1) { D.idx++; ang.r += 45; redoB.firstChild.style.setProperty("--a", ang.r + "deg"); }
            else return;
            hp("tick"); restore(); syncHist();
            var lcd = stepEl.parentNode; lcd.classList.remove("kt-flash"); void lcd.offsetWidth; lcd.classList.add("kt-flash");
            return;
          }
          if (k2 === "cancel") {
            if (D.idx > 0 && !cancelArm) {
              cancelArm = true; t.textContent = "Discard edits"; t.classList.add("kt-warn"); hp("warning");
              cancelT = L.t(function () { cancelArm = false; t.textContent = "Cancel"; t.classList.remove("kt-warn"); }, 2600); return;
            }
            back(); return;
          }
          if (k2 === "done") {
            if (t.disabled) return; t.disabled = true;
            var dd = q(el, ".kt-devdone"), ring = q(dd, ".kt-ring"), txt = q(dd, ".kt-dtxt");
            dd.classList.add("kt-on"); dd.setAttribute("aria-hidden", "false"); hp("impact");
            var finish = function () { dd.classList.add("kt-fin"); txt.textContent = "Developed"; hp("success"); toast("Saved to Library"); L.t(back, rm() ? 300 : 900); };
            if (rm()) { ring.style.setProperty("--p", 1); finish(); return; }
            var t0 = null;
            (function step(ts) { if (t0 == null) t0 = ts; var pr = Math.min(1, (ts - t0) / 950); ring.style.setProperty("--p", (1 - Math.pow(1 - pr, 2)).toFixed(3)); txt.textContent = "Developing " + pad2(Math.round(pr * 24)) + "/24"; if (pr < 1) L.raf(step); else finish(); })(performance.now());
            return;
          }
        });
        radioKeys(L, el);
        var ro = window.ResizeObserver ? new ResizeObserver(function () { fit(); Object.keys(W).forEach(function (k) { W[k].relayout(); }); }) : null;
        if (ro) { ro.observe(stage); L.add(function () { ro.disconnect(); }); }
        showTab(D.tab === "export" ? "look" : D.tab); syncHist(); setLook(S.look, true); fit(); apply();
        L.t(function () { var sel = q(el, '.kt-th[aria-checked="true"]'); if (sel && sel.scrollIntoView) { var th = q(el, ".kt-thumbs"); th.scrollLeft = sel.offsetLeft - th.clientWidth / 2 + sel.clientWidth / 2; } }, 30);
        return L.done;
      }
    });

    /* ======================================================================
       2. EXPORT (L4)
       ====================================================================== */
    var TARGETS = [
      { id: "capcut", name: "CapCut", sub: "Normal video", log: false, cs: "REC.709", guide: "capcut", app: "CapCut" },
      { id: "resolve", name: "Resolve", sub: "Simple project", log: null, cs: "REC.709", guide: "resolve", app: "Resolve" },
      { id: "applelog", name: "Apple Log", sub: "iPhone log", log: true, cs: "APPLE LOG", guide: "finalcut", app: "Final Cut Pro" },
      { id: "dlogm", name: "DJI D-Log M", sub: "Flat footage", log: true, cs: "D-LOG M", guide: "dji", app: "Resolve (D-Log M)" },
      { id: "slog3", name: "S-Log3", sub: "Sony log", log: true, cs: "S-LOG3", guide: "resolve", app: "Resolve" },
      { id: "dwg", name: "DWG", sub: "Color managed", log: true, cs: "DAVINCI WG", guide: "resolve", app: "Resolve (DWG)" },
      { id: "photo", name: "Photo", sub: "Finished photo", log: false, cs: "SRGB", guide: "photoshop", app: "Photoshop" }
    ];
    var KANG = function (i) { return -135 + i * 45; };
    function exSize(o) {
      if (o.target === "photo") return { n: "4.2", u: "MB" };
      var n = Math.pow(+o.grid, 3), per = o.fmt === "3dl" ? 15 : o.fmt === "look" ? 46 : 27;
      var b = n * per + 300; if (b < 1e6) return { n: String(Math.round(b / 1000)), u: "KB" }; return { n: (b / 1e6).toFixed(1), u: "MB" };
    }
    KP.register("export", {
      title: "Export", level: "L4",
      render: function (p) {
        p = p || {}; var look = LK[p.look] ? p.look : "ci01", img = IMGS.indexOf(p.img) >= 0 ? p.img : HOME[look] || "cellar";
        var S0 = ST.ex || (ST.ex = { t: 0, foot: "normal", grid: "33", fmt: "cube" });
        var labels = TARGETS.map(function (t, i) {
          var a = KANG(i) * Math.PI / 180, r = 118, x = 50 + Math.sin(a) * r / 3.61, y = 136 - Math.cos(a) * r;
          return '<button type="button" class="kt-kl" role="radio" aria-checked="' + (i === S0.t) + '" data-ti="' + i + '" style="left:' + x.toFixed(2) + "%;top:" + y.toFixed(1) + 'px"><b>' + esc(t.name) + "</b><small>" + esc(t.sub) + "</small></button>";
        }).join("");
        var ticks = "";
        for (var d = -150; d <= 150; d += 7.5) { var mj = Math.abs(((d + 135) % 45 + 45) % 45) < 0.01 && d >= -135 && d <= 135; var a2 = d * Math.PI / 180, r1 = mj ? 70 : 74, r2 = 82; ticks += '<line x1="' + (100 + Math.sin(a2) * r1).toFixed(1) + '" y1="' + (100 - Math.cos(a2) * r1).toFixed(1) + '" x2="' + (100 + Math.sin(a2) * r2).toFixed(1) + '" y2="' + (100 - Math.cos(a2) * r2).toFixed(1) + '" stroke="currentColor" stroke-width="' + (mj ? 2 : 1) + '" stroke-linecap="round" opacity="' + (mj ? 0.9 : 0.5) + '"/>'; }
        return '<div class="kt">' + bd(R(img, look)) + '<div class="kt-sc">' + head4("Export", "L4 \u00b7 LUT") +
          '<div><p class="kt-eb">LUT for your editor</p><h2 class="kt-h1" style="font-size:40px;margin-top:6px">' + esc(LK[look].name) + '</h2><p class="kt-lede" style="margin-top:6px">' + esc(LK[look].code) + " \u00b7 strength " + esc(p.str != null ? p.str : 100) + "</p></div>" +
          '<div class="kt-lcdp" aria-live="polite"><div class="kt-lr"><span class="kt-xready">READY FOR CAPCUT</span><span class="kt-xcs" style="text-align:right">.CUBE \u00b7 REC.709</span></div>' +
          '<div class="kt-lr" style="align-items:flex-end"><span><span class="kt-big kt-xsz">1.0</span> <i class="kt-xu">MB</i></span><span class="kt-xgrid" style="text-align:right">STANDARD GRID \u00b7 33\u00b3</span></div></div>' +
          '<div><p class="kt-flabel">Target</p><div class="kt-knobw" role="radiogroup" aria-label="Target">' + labels +
          '<svg class="kt-knobsvg" viewBox="0 0 200 200" aria-hidden="true">' + ticks + "</svg>" +
          '<div class="kt-knob" role="slider" tabindex="0" aria-label="Target dial" aria-valuemin="0" aria-valuemax="6"><div class="kt-knobr"></div></div></div></div>' +
          '<div class="kt-exrow"><p class="kt-flabel">Footage</p>' + segHTML("foot", [["normal", "Normal video"], ["log", "Camera log"]], S0.foot, "Footage") + '<p class="kt-hint kt-xhint" hidden></p></div>' +
          '<div class="kt-exrow kt-xlut"><p class="kt-flabel">Grid size</p>' + segHTML("grid", [["17", "17"], ["33", "33"], ["65", I.lock + "65 <span class=\"kt-pro\">Pro</span>"]], S0.grid, "Grid size") + "</div>" +
          '<div class="kt-exrow kt-xlut"><p class="kt-flabel">Format</p>' + segHTML("fmt", [["cube", ".cube"], ["3dl", ".3dl"], ["look", ".look"]], S0.fmt, "Format") + "</div>" +
          '<button type="button" class="kt-btn kt-amber kt-wide" data-k="go">' + mk('<span class="kt-xbtn">Export .cube</span>') + "</button>" +
          '<button type="button" class="kt-link" data-k="howto" style="align-self:center">How to install in CapCut \u203a</button>' +
          '<p class="kt-fine" style="text-align:center">A LUT carries color only. Grain, halation and other texture stay in Kinora or go on top in your editor. Log and DWG exports are Pro in the app; open here for the prototype.</p>' +
          "</div></div>";
      },
      mount: function (root, p, api) {
        var L = life(), el = q(root, ".kt"); if (!el) return L.done;
        var S = ST.ex, knob = q(el, ".kt-knob"), rotEl = q(el, ".kt-knobr"), wrap = q(el, ".kt-knobw");
        function sync(anim) {
          var t = TARGETS[S.t];
          rotEl.classList.toggle("kt-settle", !!anim); rotEl.style.setProperty("--ang", KANG(S.t) + "deg");
          qa(el, ".kt-kl").forEach(function (b) { b.setAttribute("aria-checked", String(+b.dataset.ti === S.t)); });
          knob.setAttribute("aria-valuenow", S.t); knob.setAttribute("aria-valuetext", t.name + ", " + t.sub);
          var photo = t.id === "photo"; qa(el, ".kt-xlut").forEach(function (x) { x.classList.toggle("kt-dim", photo); });
          var fmtTxt = photo ? "JPEG" : "." + S.fmt.toUpperCase();
          var cs = S.foot === "log" && !t.log ? (t.id === "resolve" ? "CAMERA LOG" : "REC.709") : t.cs;
          q(el, ".kt-xready").textContent = "READY FOR " + t.name.toUpperCase();
          q(el, ".kt-xcs").textContent = fmtTxt + " \u00b7 " + (photo ? "SRGB" : cs);
          var sz = exSize({ target: t.id, grid: S.grid, fmt: S.fmt }); q(el, ".kt-xsz").textContent = sz.n; q(el, ".kt-xu").textContent = sz.u;
          q(el, ".kt-xgrid").textContent = photo ? "FULL SIZE \u00b7 GRAIN + HALATION" : ({ 17: "SMALL GRID", 33: "STANDARD GRID", 65: "FINE GRID" }[S.grid]) + " \u00b7 " + S.grid + "\u00b3";
          q(el, ".kt-xbtn").textContent = photo ? "Export photo" : "Export ." + S.fmt;
          q(el, "[data-k=howto]").textContent = "How to install in " + t.app + " \u203a";
          var hint = q(el, ".kt-xhint");
          if (S.foot === "log" && (t.id === "capcut" || t.id === "photo")) { hint.hidden = false; hint.innerHTML = "<b>Log footage in CapCut?</b> Convert it to Rec.709 first (for DJI, with DJI's LUT), then add the Kinora Cube LUT."; }
          else if (t.id === "dlogm") { hint.hidden = false; hint.innerHTML = "DJI doesn't publish the maths for D-Log M, so <b>Kinora works after DJI's own conversion</b>: DJI's LUT on the first node, Kinora's after it."; }
          else if (t.id === "dwg") { hint.hidden = false; hint.innerHTML = "One <b>Color managed</b> LUT fits every camera on a DaVinci WG/Intermediate timeline. Don't use it in a Simple project."; }
          else hint.hidden = true;
          segSet(q(el, '[data-seg="foot"]'), S.foot); segSet(q(el, '[data-seg="grid"]'), S.grid); segSet(q(el, '[data-seg="fmt"]'), S.fmt);
        }
        function setT(i, src) {
          i = clamp(i, 0, TARGETS.length - 1); if (i === S.t) { sync(true); return; }
          S.t = i; var t = TARGETS[i];
          if (t.log === true) S.foot = "log"; else if (t.log === false && t.id !== "capcut") S.foot = "normal"; else if (t.id === "capcut") S.foot = "normal";
          hp("tick"); sync(true);
          var lp = q(el, ".kt-lcdp"); lp.style.animation = "none"; void lp.offsetWidth; lp.style.animation = rm() ? "" : "ktFlash .3s var(--ease)";
        }
        /* knob drag: rotate with the pointer, detent on release */
        var dr = null;
        var angAt = function (e) { var r = knob.getBoundingClientRect(); var cx = r.left + r.width / 2, cy = r.top + r.height / 2; return Math.atan2(e.clientX - cx, cy - e.clientY) * 180 / Math.PI; };
        L.on(knob, "pointerdown", function (e) { if (e.button > 0) return; dr = { id: e.pointerId, last: Math.round((clamp(KANG(S.t), -135, 135) + 135) / 45) }; try { knob.setPointerCapture(e.pointerId); } catch (er) {} rotEl.classList.remove("kt-settle"); e.preventDefault(); });
        L.on(knob, "pointermove", function (e) {
          if (!dr || dr.id !== e.pointerId) return;
          var a = clamp(angAt(e), -140, 140); rotEl.style.setProperty("--ang", a.toFixed(1) + "deg");
          var i = clamp(Math.round((a + 135) / 45), 0, 6); if (i !== dr.last) { dr.last = i; S.t = i; var t = TARGETS[i]; if (t.log === true) S.foot = "log"; else if (t.log === false) S.foot = "normal"; hp("tick"); var keep = rotEl.style.getPropertyValue("--ang"); sync(false); rotEl.style.setProperty("--ang", keep); }
        });
        var end = function (e) { if (!dr || (e && dr.id !== e.pointerId)) return; dr = null; sync(true); hp("select"); };
        L.on(knob, "pointerup", end); L.on(knob, "pointercancel", end); L.on(knob, "lostpointercapture", end);
        L.on(knob, "keydown", function (e) {
          var k = e.key; if (k === "ArrowRight" || k === "ArrowUp") { e.preventDefault(); setT(S.t + 1); } else if (k === "ArrowLeft" || k === "ArrowDown") { e.preventDefault(); setT(S.t - 1); } else if (k === "Home") { e.preventDefault(); setT(0); } else if (k === "End") { e.preventDefault(); setT(6); }
        });
        L.on(wrap, "wheel", function (e) { var d = e.deltaY || e.deltaX; if (Math.abs(d) < 4) return; e.preventDefault(); if (!wrap._w) { wrap._w = true; setT(S.t + (d > 0 ? 1 : -1)); L.t(function () { wrap._w = false; }, 160); } }, { passive: false });
        L.on(el, "click", function (e) {
          var b = e.target.closest("button"); if (!b) return;
          if (b.dataset.k === "back") { back(); return; }
          if (b.classList.contains("kt-kl")) { setT(+b.dataset.ti); return; }
          var seg = b.closest(".kt-seg");
          if (seg && b.dataset.v) {
            var n = seg.dataset.seg, v = b.dataset.v;
            if (n === "grid" && v === "65") { hp("warning"); seg.classList.remove("kt-shake"); void seg.offsetWidth; seg.classList.add("kt-shake"); L.t(function () { go("paywall", { from: "export" }); }, rm() ? 0 : 260); return; }
            if (S[n] === v) return; S[n] = v; hp("select");
            if (n === "foot") { var t = TARGETS[S.t]; if (v === "normal" && t.log === true) { S.t = 1; hp("tick"); } }
            sync(true); return;
          }
          if (b.dataset.k === "go") {
            if (b.disabled) return; hp("impact");
            var t2 = TARGETS[S.t];
            progress(L, b, 1300, function () { toast(t2.id === "photo" ? "Prototype: no photo file is written" : "Prototype: no ." + S.fmt + " file is written. In the app it saves to Files."); });
            return;
          }
          if (b.dataset.k === "howto") { hp("select"); go("help", { topic: TARGETS[S.t].guide }); }
        });
        radioKeys(L, el);
        sync(false);
        return L.done;
      }
    });

    /* ======================================================================
       3. LOOK LAB (L4)
       ====================================================================== */
    var REFS = [["neon", "ci03"], ["lake", "cf04"], ["dunes", "nt06"], ["tallinn", "cf02"], ["cellar", "ci01"], ["concrete", "bw01"]];
    var TGTS = ["dunes-wide", "castle", "dish", "concrete"];
    function nameFor(st) {
      var hue = Math.atan2(st.b, st.a) * 180 / Math.PI, light = st.q[2];
      var tone = light < 30 ? "Night" : light < 48 ? "Low" : light > 66 ? "Bright" : "Soft";
      var col = st.c < 8 ? "Silver" : hue > 70 && hue < 110 ? "Gold" : hue >= 110 && hue < 200 ? "Green" : hue >= 200 || hue < -100 ? "Blue" : hue >= -100 && hue < 20 ? "Rose" : "Amber";
      return tone + " " + col;
    }
    KP.register("looklab", {
      title: "Look Lab", level: "L4",
      render: function () {
        var LL = ST.lab || (ST.lab = { step: 1, ref: null, own: null, ownName: "", target: "dunes-wide", name: "", pub: false, res: null });
        return '<div class="kt">' + bd(LL.ref ? (LL.own || R(LL.ref[0], LL.ref[1])) : R("neon", "ci03")) + '<div class="kt-sc">' +
          head4("Look Lab", "L4 \u00b7 Match a look", '<span class="kt-lcd kt-mright"><i>STEP</i><b class="kt-lstep">1/3</b></span>') +
          '<div class="kt-steps" aria-hidden="true"><span></span><span></span><span></span></div>' +
          '<div class="kt-lab" aria-live="polite"></div></div></div>';
      },
      mount: function (root) {
        var L = life(), el = q(root, ".kt"); if (!el) return L.done;
        var LL = ST.lab, box = q(el, ".kt-lab"), runId = 0;
        function stepUI() {
          q(el, ".kt-lstep").textContent = LL.step + "/3";
          qa(el, ".kt-steps span").forEach(function (s, i) { s.classList.toggle("kt-on", i < LL.step); });
        }
        function refSrc() { return LL.own || (LL.ref ? R(LL.ref[0], LL.ref[1]) : ""); }
        function setBd(src) { var b = q(el, ".kt-bd img"); if (b && src) b.src = src; }
        function v1() {
          box.innerHTML = '<div class="kt-swap" style="display:flex;flex-direction:column;gap:14px"><div><p class="kt-eb">Look Lab</p><h2 class="kt-h1" style="margin-top:6px">Match a <em>look</em></h2><p class="kt-lede" style="margin-top:8px">Give Kinora a reference you love: a still or a film frame. It learns how it\u2019s rendered (tone, color, film texture) and builds a look you can try on your own photos and export to any editor.</p></div>' +
            '<p class="kt-flabel">1 \u00b7 Pick a reference</p><div class="kt-refs" role="radiogroup" aria-label="Reference">' +
            REFS.map(function (r) { var on = !LL.own && LL.ref && LL.ref[0] === r[0] && LL.ref[1] === r[1]; return '<button type="button" class="kt-ref" role="radio" aria-checked="' + !!on + '" data-ref="' + r[0] + "|" + r[1] + '" aria-label="Sample reference: ' + esc((IMGN[r[0]] || r[0]) + ", " + lookName(r[1])) + '"><img src="' + esc(R(r[0], r[1])) + '" alt="" loading="lazy"><span class="kt-code">' + esc(lookCode(r[1])) + "</span></button>"; }).join("") + "</div>" +
            '<label class="kt-own kt-g"><span class="kt-ic">' + I.upload + '</span><span style="flex:1;min-width:0"><span class="kt-ownt">' + (LL.own ? esc(LL.ownName || "Your photo") : "Use your own photo") + '</span><small>' + (LL.own ? "Selected \u00b7 stays on this device in the prototype" : "A still or film frame. Read on this device; nothing is uploaded.") + '</small></span><input class="kt-filein" type="file" accept="image/*" aria-label="Choose your own reference photo"></label>' +
            '<button type="button" class="kt-btn kt-amber kt-wide" data-k="analyze"' + (LL.ref || LL.own ? "" : " disabled") + ">" + I.spark + "Analyze reference</button>" +
            '<p class="kt-fine">Samples are real Kinora renders. In the app, Look Lab sends the references you choose to Kinora\u2019s server to build the look; they aren\u2019t saved to your account.</p></div>';
        }
        function v2() {
          var my = ++runId;
          box.innerHTML = '<div class="kt-swap" style="display:flex;flex-direction:column;gap:14px"><p class="kt-flabel">2 \u00b7 Analyzing</p>' +
            '<div class="kt-anal"><div class="kt-refimg"><img src="' + esc(refSrc()) + '" alt="Reference"><span class="kt-scan" aria-hidden="true"></span></div>' +
            '<div class="kt-lcdp" style="gap:10px;padding:12px 14px"><div class="kt-lr"><span class="kt-aph">MEASURING</span><span><b class="kt-apc">00</b><i>%</i></span></div>' +
            '<ul class="kt-phase"><li>CIELAB</li><li>HUE FAMILIES</li><li>TONE BY QUANTILES</li><li>SPLIT TONE</li></ul></div></div>' +
            '<div class="kt-lcdp"><div class="kt-lr"><span>PALETTE</span><i class="kt-pn">EXTRACTED \u00b7 5</i></div><div class="kt-pal"><span></span><span></span><span></span><span></span><span></span></div><div class="kt-pal kt-palh" style="margin-top:-2px"><i></i><i></i><i></i><i></i><i></i></div></div>' +
            '<div class="kt-lcdp"><div class="kt-lr"><span>TONE CURVE</span><i>REFERENCE L* BY QUANTILE</i></div><svg class="kt-curve" viewBox="0 0 200 92" preserveAspectRatio="none" aria-label="Tone curve sketch"><path class="gd" d="M0 23H200M0 46H200M0 69H200M50 0V92M100 0V92M150 0V92"/><path class="id" d="M0 92L200 0"/><path class="cv" d="M0 92L200 0"/></svg></div>' +
            '<p class="kt-fine">Palette and tone curve are measured from the reference pixels on this device (CIELAB, k-means, lightness quantiles).</p></div>';
          var ph = qa(box, ".kt-phase li"), pc = q(box, ".kt-apc"), aph = q(box, ".kt-aph");
          var analysis = loadImg(refSrc()).then(function (im) { var d = pixels(im, 72); return { st: stats(d), pal: palette(d, 5) }; });
          var dur = rm() ? 0 : 2200, t0 = performance.now();
          (function tickp() {
            if (my !== runId || L.dead) return;
            var pr = dur ? Math.min(1, (performance.now() - t0) / dur) : 1;
            pc.textContent = pad2(Math.min(99, Math.round(pr * 100))); var k = Math.min(3, Math.floor(pr * 4));
            ph.forEach(function (li, i) { if (i <= k && !li.classList.contains("kt-on")) { li.classList.add("kt-on"); hp("tick"); } });
            aph.textContent = ["MEASURING", "HUE FAMILIES", "TONE", "SPLIT TONE"][k];
            if (pr < 1) L.raf(tickp); else analysis.then(done, fail);
          })();
          function done(a) {
            if (my !== runId || L.dead) return;
            LL.res = a; pc.textContent = "100"; aph.textContent = "DONE";
            var sw = qa(box, ".kt-pal:not(.kt-palh) span"), hx = qa(box, ".kt-palh i");
            a.pal.forEach(function (c, i) { sw[i].style.background = c; sw[i].style.transitionDelay = (i * 70) + "ms"; hx[i].textContent = c.slice(1).toUpperCase(); });
            q(box, ".kt-pal").classList.add("kt-on");
            var pts = a.st.curve.map(function (y, i) { return (i * 10) + " " + (92 - y * 92).toFixed(1); });
            var cvp = q(box, ".cv"); cvp.setAttribute("d", "M" + pts.join("L")); var svg = q(box, ".kt-curve"); void svg.getBoundingClientRect(); svg.classList.add("kt-on");
            var sc = q(box, ".kt-scan"); if (sc) sc.remove();
            hp("success");
            L.t(function () { if (my === runId) { LL.step = 3; stepUI(); v3(); } }, rm() ? 200 : 1300);
          }
          function fail() {
            if (my !== runId) return;
            var fb = LL.ref ? { st: null, pal: ["#120c0a", "#3b2a20", "#7a5034", "#c08a52", "#f2d2a0"] } : null;
            if (!fb) { toast("That file couldn't be read. Try another photo."); LL.step = 1; stepUI(); v1(); return; }
            done({ st: { a: 0, b: 0, c: 10, q: [5, 25, 50, 75, 95], curve: Array.from({ length: 21 }, function (_, i) { return i / 20; }) }, pal: fb.pal });
          }
        }
        function closest() {
          if (!LL.own && LL.ref) return Promise.resolve(LL.ref[1]);
          if (LL.match && LL.match.t === LL.target && LL.match.src === LL.own) return Promise.resolve(LL.match.k);
          var ref = LL.res && LL.res.st; if (!ref) return Promise.resolve("ci01");
          return Promise.all(LOOKS.map(function (l) { return loadImg(R(LL.target, l.key)).then(function (im) { return { k: l.key, d: sdist(ref, stats(pixels(im, 40))) }; }, function () { return { k: l.key, d: Infinity }; }); }))
            .then(function (arr) { arr.sort(function (a, b) { return a.d - b.d; }); LL.match = { t: LL.target, src: LL.own, k: arr[0].k }; return arr[0].k; });
        }
        function v3() {
          if (!LL.name) LL.name = LL.res && LL.res.st ? nameFor(LL.res.st) : "My look 01";
          box.innerHTML = '<div class="kt-swap" style="display:flex;flex-direction:column;gap:14px"><p class="kt-flabel">3 \u00b7 Try it on a photo</p>' +
            '<div class="kt-chips" role="radiogroup" aria-label="Target photo">' + TGTS.map(function (t) { return '<button type="button" class="kt-chip" role="radio" aria-checked="' + (t === LL.target) + '" data-tg="' + t + '"><img src="' + esc(R(t)) + '" alt="">' + esc(IMGN[t] || t) + "</button>"; }).join("") + "</div>" +
            '<div class="kt-ba" style="--p:50%"><img src="' + esc(R(LL.target)) + '" alt="Target before"><img class="kt-r kt-after" src="' + esc(R(LL.target)) + '" alt="Target with the matched look"><span class="kt-ba-l" aria-hidden="true"></span><span class="kt-ba-k" aria-hidden="true">' + I.swap + '</span><span class="kt-code kt-tg l">Before</span><span class="kt-code kt-tg r kt-matchc">\u2026</span><input type="range" min="0" max="100" value="50" aria-label="Before and after split"></div>' +
            '<p class="kt-hint kt-standin">Finding the closest real render\u2026</p>' +
            '<div class="kt-field"><label class="kt-flabel" for="kt-lname">Look name</label><input id="kt-lname" class="kt-in kt-ser" maxlength="32" value="' + esc(LL.name) + '" autocomplete="off"></div>' +
            '<div class="kt-swr kt-g"><div><b>Publish to Darkroom</b><span>Share it on your profile so others can use it. Off keeps it in My looks only.</span></div><button type="button" class="kt-sw" role="switch" aria-checked="' + LL.pub + '" aria-label="Publish to Darkroom" data-k="pub"></button></div>' +
            '<div class="kt-buy"><button type="button" class="kt-btn kt-ghost kt-g" data-k="again">Start over</button><button type="button" class="kt-btn kt-amber" data-k="save">' + mk('<span class="kt-svl">' + (LL.pub ? "Save & publish" : "Save to My looks") + "</span>") + "</button></div></div>";
          wireBA(L, q(box, ".kt-ba"));
          refreshMatch();
        }
        function refreshMatch() {
          var hint = q(box, ".kt-standin"), aft = q(box, ".kt-after"), chip = q(box, ".kt-matchc");
          closest().then(function (k) {
            if (L.dead || !aft) return;
            aft.src = R(LL.target, k); chip.textContent = LK[k].code;
            hint.innerHTML = "<b>Stand-in preview.</b> The after side is the closest real Kinora render, " + esc(LK[k].code + " " + LK[k].name) + (LL.own ? ", picked by comparing your reference\u2019s lightness quantiles and color with each render" : ", the look this sample reference was rendered with") + ". The app builds a new LUT from your reference.";
          });
        }
        L.on(box, "change", function (e) {
          var f = e.target.files && e.target.files[0]; if (!f) return;
          if (!/^image\//.test(f.type)) { toast("Pick an image file"); hp("warning"); return; }
          if (LL.own) try { URL.revokeObjectURL(LL.own); } catch (er) {}
          LL.own = URL.createObjectURL(f); LL.ownName = f.name; LL.ref = null; LL.match = null; LL.name = "";
          hp("select"); setBd(LL.own); v1(); var an = q(box, "[data-k=analyze]"); if (an) an.focus();
        });
        L.on(box, "input", function (e) { if (e.target.id === "kt-lname") LL.name = e.target.value; });
        L.on(el, "click", function (e) {
          var b = e.target.closest("button"); if (!b) return;
          if (b.dataset.k === "back") { runId++; back(); return; }
          if (b.dataset.ref) {
            var r = b.dataset.ref.split("|"); LL.ref = r; LL.own = null; LL.name = ""; LL.match = null;
            qa(box, ".kt-ref").forEach(function (x) { x.setAttribute("aria-checked", String(x === b)); });
            q(box, ".kt-ownt").textContent = "Use your own photo"; q(box, "[data-k=analyze]").disabled = false; setBd(R(r[0], r[1])); hp("select"); return;
          }
          if (b.dataset.k === "analyze") { hp("impact"); LL.step = 2; stepUI(); v2(); return; }
          if (b.dataset.tg) {
            if (b.dataset.tg === LL.target) return; LL.target = b.dataset.tg;
            qa(box, "[data-tg]").forEach(function (x) { x.setAttribute("aria-checked", String(x === b)); });
            var ims = qa(box, ".kt-ba img"); ims[0].src = R(LL.target); ims[1].src = R(LL.target); hp("select"); refreshMatch(); return;
          }
          if (b.dataset.k === "pub") {
            LL.pub = b.getAttribute("aria-checked") !== "true"; b.setAttribute("aria-checked", String(LL.pub)); hp("select");
            q(box, ".kt-svl").textContent = LL.pub ? "Save & publish" : "Save to My looks"; return;
          }
          if (b.dataset.k === "again") { runId++; LL.step = 1; LL.res = null; LL.name = ""; stepUI(); v1(); hp("select"); return; }
          if (b.dataset.k === "save") {
            var inp = q(box, "#kt-lname"); var nm = (inp.value || "").trim();
            if (!nm) { inp.classList.add("kt-bad"); hp("warning"); inp.focus(); L.t(function () { inp.classList.remove("kt-bad"); }, 1200); return; }
            ST.myLooks.push({ name: nm, pub: LL.pub }); morph(L, b, 1800); hp("success");
            toast(LL.pub ? "\u201c" + nm + "\u201d saved and published to the Darkroom (prototype)" : "\u201c" + nm + "\u201d saved to My looks");
          }
        });
        radioKeys(L, el);
        stepUI(); if (LL.step === 3 && LL.res) v3(); else { LL.step = 1; stepUI(); v1(); }
        return function () { runId++; L.done(); };
      }
    });
    /* split slider wiring shared by Look Lab + Compare */
    function wireBA(L, ba) {
      if (!ba) return;
      var inp = q(ba, "input"), last = 50;
      var set = function (v) { ba.style.setProperty("--p", v + "%"); var dz = Math.abs(v - 50) < 2.5; if (dz && Math.abs(last - 50) >= 2.5) hp("select"); else if (Math.floor(v / 10) !== Math.floor(last / 10)) hp("tick"); last = v; };
      L.on(inp, "input", function () { var v = +inp.value; if (Math.abs(v - 50) < 2.5) { v = 50; inp.value = 50; } set(v); });
      L.on(inp, "pointerdown", function () { ba.classList.add("kt-drag"); });
      var off = function () { ba.classList.remove("kt-drag"); };
      L.on(inp, "pointerup", off); L.on(inp, "pointercancel", off); L.on(inp, "blur", off);
      set(+inp.value);
    }

    /* ======================================================================
       4. PACKS (L3)
       ====================================================================== */
    var PACKS = [
      { id: "starter", name: "Resolve & DJI Starter pack", short: "Starter pack", price: "$24.99", count: 13,
        thumbs: [["cellar", "ci01"], ["dunes-wide", "ci02"], ["neon", "ci03"], ["tallinn", "cf02"]],
        looks: ["K-1 Kinora Print", "N-250D Day Cine", "N-500T Night Cine", "N-200T Tungsten", "N-50D Fine Day", "N-320T Low Light", "Soft Cine 500", "X-200T Nineties", "C-125 Seventies", "Portrait 400", "Vivid 100", "Neutral Slide 100", "M-250 Cine Mono"],
        inside: ["13 Kinora film looks as 65-point .cube LUTs", "Folders per camera, plus DWG Color Managed versions", "A READ ME with Resolve setup and the measured accuracy of every cube", "Cameras: Blackmagic (BRAW, Film Gen 5), Sony S-Log3, ARRI LogC3, DJI D-Log M and DJI Normal, any camera through DaVinci Wide Gamut", "Download: Resolve pack about 116 MB \u00b7 DJI pack about 91 MB"],
        cap: "4 of the 13 looks, as real renders" },
      { id: "cineprint", name: "Cine Print pack", short: "Cine Print", price: "$49.99", count: 24,
        thumbs: [["concrete", "ci01"], ["lake", "ci03"], ["tallinn", "ci02"], ["dunes", "nt06"]],
        looks: ["CP-01 Day Negative \u00b7 Printed Dense & Warm", "CP-02 Day Negative \u00b7 Printed Dark", "CP-03 Day Negative \u00b7 Printed Cool & Light", "CP-04 Night Negative \u00b7 Printed Cool", "CP-05 Night Negative \u00b7 Printed Green", "CP-06 Night Negative \u00b7 Printed Magenta", "CP-07 Fine-Grain \u00b7 Printed Light", "CP-08 Fine-Grain \u00b7 Printed Warm & Light", "CP-09 Fine-Grain \u00b7 Printed Warm & Dark", "CP-10 Seventies \u00b7 Printed Cool & Dark", "CP-11 Seventies \u00b7 Printed Warm", "CP-12 Seventies \u00b7 Printed Cool", "CP-13 Seventies \u00b7 Push +1", "CP-14 Fine-Grain \u00b7 Pull \u22121", "CP-15 Night \u00b7 Bleach Bypass 50%", "CP-16 Night \u00b7 Flashed Print", "CP-17 Night \u00b7 Push +2", "CP-18 Eighties \u00b7 Bleach Bypass 100%", "CP-19 Tungsten \u00b7 Flashed Negative", "Sunlit Release Print", "Window Cine", "Faded Summer", "Tungsten Print", "Neon Drugstore"],
        inside: ["24 negative \u00d7 print \u00d7 process looks, 240 .cube files", "Each look for 5 inputs, at 65 points (grading) and 33 points (monitoring)", "A contact sheet and a READ ME with measured accuracy", "Cameras: iPhone (normal video and Apple Log), DJI D-Log M and Normal, any camera in Resolve through DaVinci Wide Gamut", "Download: 5 zips, one per input (48\u201380 MB each), or everything in one zip (about 326 MB)"],
        cap: "Sample frames from Kinora\u2019s cine print engine; the pack\u2019s own frames are in its contact sheet" }
    ];
    KP.register("packs", {
      title: "LUT packs", level: "L3",
      render: function () {
        ST.owned = ST.owned || {};
        return '<div class="kt">' + bd(R("neon", "ci03")) + '<div class="kt-sc">' + head3("LUT <em>packs</em>", "Looks \u00b7 L3") +
          '<p class="kt-lede">Kinora looks as LUT files for Apple Log, DJI D-Log M, S-Log3 and DaVinci Wide Gamut, ready to drop into Resolve, Premiere or Final Cut. One payment; download again whenever you need to.</p>' +
          PACKS.map(function (pk) {
            var own = !!ST.owned[pk.id];
            return '<article class="kt-pack kt-g' + (own ? " kt-owned" : "") + '" data-pack="' + pk.id + '"><div class="kt-pack-h"><div><p class="kt-eb">' + pk.count + ' looks \u00b7 .cube</p><h2 style="margin-top:6px">' + esc(pk.name) + '</h2></div><div class="kt-price">' + pk.price + "<small>One payment</small></div></div>" +
              '<div class="kt-sheetc">' + pk.thumbs.slice(0, 3).map(function (t) { return '<span><img src="' + esc(R(t[0], t[1])) + '" alt="" loading="lazy"><em>' + esc(lookCode(t[1])) + "</em></span>"; }).join("") + '<span class="kt-more">+' + (pk.count - 3) + "</span></div>" +
              '<p class="kt-engine">' + esc(pk.cap) + "</p>" +
              '<button type="button" class="kt-row" aria-expanded="false" data-k="inside" style="padding:6px 2px;min-height:40px"><span class="kt-rt"><b>What\u2019s inside</b></span><span class="kt-chev">' + I.chev + "</span></button>" +
              '<div class="kt-acc"><div><ul class="kt-inside">' + pk.inside.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + '</ul><p class="kt-flabel" style="margin:12px 0 8px">The looks</p><div class="kt-names">' + pk.looks.map(function (x) { return "<span>" + esc(x) + "</span>"; }).join("") + '</div><p class="kt-fine" style="margin-top:10px">Texture isn\u2019t in LUTs: a LUT carries color only. Add grain and halation in Kinora or on top in your editor. Names pending trademark review.</p></div></div>' +
              '<div class="kt-buy"><button type="button" class="kt-btn kt-amber" data-k="buy">' + (own ? "Downloaded \u00b7 Open" : "Buy " + pk.price) + "</button></div></article>";
          }).join("") +
          '<div class="kt-swr kt-g"><div><b>Pro includes both packs</b><span>Plus $4.99/mo or $39.99/yr \u00b7 Pro $9.99/mo or $79.99/yr</span></div><button type="button" class="kt-btn kt-sm kt-ghost" data-k="plans" style="box-shadow:inset 0 0 0 1px var(--hair)">See plans</button></div>' +
          '<button type="button" class="kt-link" data-k="howto" style="align-self:center">How to install LUTs \u203a</button>' +
          '<p class="kt-fine" style="text-align:center">Packs can be refunded within 14 days if you haven\u2019t downloaded the files. Prices in USD.</p></div>' +
          '<div class="kt-ovl" aria-hidden="true"><button type="button" class="kt-scrim" data-k="close" aria-label="Close checkout" tabindex="-1"></button><div class="kt-osh kt-gh" role="dialog" aria-modal="true" aria-label="Checkout"></div></div></div>';
      },
      mount: function (root) {
        var L = life(), el = q(root, ".kt"); if (!el) return L.done;
        var ovl = q(el, ".kt-ovl"), sh = q(el, ".kt-osh"), opener = null;
        function openCheckout(pk, btn) {
          opener = btn;
          sh.innerHTML = '<span class="kt-grab" aria-hidden="true"></span><div class="kt-shh"><div><p class="kt-eb">Checkout \u00b7 sample</p><h2 class="kt-serif" style="font-size:30px;margin-top:6px">' + esc(pk.short) + '</h2></div><button type="button" class="kt-ib kt-g" data-k="close" aria-label="Close">' + I.close + "</button></div>" +
            '<div class="kt-rcpt"><div><span>' + esc(pk.name) + "</span><b>" + pk.price + '</b></div><div><span>Tax</span><b>Added where required</b></div><div class="kt-tot"><span>Total</span><b>' + pk.price + ' USD</b></div></div>' +
            '<p class="kt-fine">Fake checkout for the prototype: nothing is charged and no account details are asked for. In the iPhone app, Apple handles billing.</p>' +
            '<button type="button" class="kt-btn kt-amber kt-wide" data-k="pay" data-pack="' + pk.id + '">' + mk("Confirm \u00b7 " + pk.price) + "</button>";
          ovl.classList.add("kt-on"); ovl.setAttribute("aria-hidden", "false"); hp("impact");
          L.t(function () { var c = q(sh, "[data-k=pay]"); if (c) c.focus(); }, rm() ? 0 : 300);
        }
        function closeCheckout() { ovl.classList.remove("kt-on"); ovl.setAttribute("aria-hidden", "true"); if (opener) try { opener.focus(); } catch (e) {} }
        L.on(el, "keydown", function (e) { if (e.key === "Escape" && ovl.classList.contains("kt-on")) closeCheckout(); });
        L.on(el, "click", function (e) {
          var b = e.target.closest("button"); if (!b) return; var k = b.dataset.k;
          if (k === "back") { back(); return; }
          if (k === "inside") { var x = b.getAttribute("aria-expanded") !== "true"; b.setAttribute("aria-expanded", String(x)); b.nextElementSibling.classList.toggle("kt-open", x); hp("select"); return; }
          if (k === "buy") { var pk = PACKS.find(function (p) { return p.id === b.closest("[data-pack]").dataset.pack; }); if (ST.owned[pk.id]) { toast("Prototype: the download opens in Files"); hp("select"); return; } openCheckout(pk, b); return; }
          if (k === "close") { closeCheckout(); return; }
          if (k === "pay") {
            var id = b.dataset.pack; progress(L, b, 1100, function () {
              ST.owned[id] = true; toast("Prototype: nothing was charged");
              L.t(function () { closeCheckout(); var card = q(el, '[data-pack="' + id + '"]'); if (card) { card.classList.add("kt-owned"); var bb = q(card, "[data-k=buy]"); bb.textContent = "Downloaded \u00b7 Open"; } }, rm() ? 100 : 700);
            }); return;
          }
          if (k === "plans") { hp("select"); go("paywall", { from: "packs" }); return; }
          if (k === "howto") { hp("select"); go("help", { topic: "resolve" }); }
        });
        return L.done;
      }
    });

    /* ======================================================================
       5. LUT TOOLS (L4): a real .cube parser
       ====================================================================== */
    function parseCube(text, fname) {
      var r = { name: fname || "untitled.cube", title: null, titleQuoted: true, size: null, size1d: null, dmin: [0, 0, 0], dmax: [1, 1, 1], domainSet: false, inputRange: null, data: [], dataLine: [], lines: 0, errs: [], warns: [], kwCase: [], unknown: [], crlf: /\r\n/.test(text), header: [] };
      var lines = text.split(/\r?\n/); r.lines = lines.length;
      for (var i = 0; i < lines.length; i++) {
        var raw = lines[i], s = raw.trim(); if (!s || s.charAt(0) === "#") continue;
        if (/^[A-Za-z_]/.test(s)) {
          var m = s.match(/^([A-Za-z_0-9]+)\s*(.*)$/), kw = m[1], up = kw.toUpperCase(), rest = m[2].trim();
          r.header.push({ n: i + 1, text: s });
          if (kw !== up) r.kwCase.push(i + 1);
          if (up === "TITLE") { r.titleQuoted = /^".*"$/.test(rest); r.title = rest.replace(/^"|"$/g, ""); }
          else if (up === "LUT_3D_SIZE") { r.size = parseInt(rest, 10); if (!(r.size >= 2 && r.size <= 256)) { r.errs.push("LUT_3D_SIZE " + esc(rest) + " on line " + (i + 1) + " is not a valid size (2\u2013256)."); } }
          else if (up === "LUT_1D_SIZE") { r.size1d = parseInt(rest, 10); }
          else if (up === "DOMAIN_MIN" || up === "DOMAIN_MAX") { var v = rest.split(/\s+/).map(Number); if (v.length !== 3 || v.some(isNaN)) r.errs.push(up + " on line " + (i + 1) + " needs three numbers."); else { r[up === "DOMAIN_MIN" ? "dmin" : "dmax"] = v; r.domainSet = true; } }
          else if (up === "LUT_3D_INPUT_RANGE") { var v2 = rest.split(/\s+/).map(Number); if (v2.length === 2 && !v2.some(isNaN)) { r.inputRange = v2; r.dmin = [v2[0], v2[0], v2[0]]; r.dmax = [v2[1], v2[1], v2[1]]; } }
          else r.unknown.push(up);
          continue;
        }
        var parts = s.split(/\s+/);
        if (parts.length !== 3) { if (r.errs.length < 40) r.errs.push("Line " + (i + 1) + " has " + parts.length + " values, expected 3."); continue; }
        var a = +parts[0], b = +parts[1], c = +parts[2];
        if (isNaN(a) || isNaN(b) || isNaN(c)) { if (r.errs.length < 40) r.errs.push("Line " + (i + 1) + " isn't numeric."); continue; }
        r.data.push(a, b, c); r.dataLine.push(i + 1);
      }
      var n = r.dataLine.length; r.points = n;
      var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], oor = 0, oorLines = [], eps = 1e-6;
      for (var j = 0; j < n; j++) {
        var bad = false;
        for (var ch = 0; ch < 3; ch++) { var x = r.data[j * 3 + ch]; if (x < mn[ch]) mn[ch] = x; if (x > mx[ch]) mx[ch] = x; if (x < r.dmin[ch] - eps || x > r.dmax[ch] + eps) { oor++; bad = true; } }
        if (bad && oorLines.length < 8) oorLines.push(r.dataLine[j]);
      }
      r.min = mn; r.max = mx; r.oor = oor; r.oorLines = oorLines;
      if (r.size == null && !r.size1d) r.errs.unshift("No LUT_3D_SIZE line.");
      if (r.size1d && r.size == null) r.warns.push("This is a 1D LUT (LUT_1D_SIZE " + r.size1d + "): per-channel curves only.");
      if (r.size) { var exp = Math.pow(r.size, 3); if (n !== exp) r.errs.push("Expected " + exp.toLocaleString("en-US") + " points for " + r.size + "\u00b3, found " + n.toLocaleString("en-US") + "."); }
      if (!r.title) r.warns.push("No TITLE line. Editors show the file name instead.");
      else if (!r.titleQuoted) r.warns.push("TITLE isn\u2019t in double quotes; some editors reject it.");
      if (r.kwCase.length) r.warns.push("Lowercase keywords on line " + r.kwCase.slice(0, 4).join(", ") + ". The spec uses upper case.");
      if (r.inputRange) r.warns.push("LUT_3D_INPUT_RANGE is the legacy form of DOMAIN_MIN / DOMAIN_MAX.");
      if (r.unknown.length) r.warns.push("Unknown keywords: " + r.unknown.slice(0, 4).join(", ") + ".");
      if (r.crlf) r.warns.push("Windows (CRLF) line endings. Fine in most editors.");
      if (r.size && ![17, 33, 65].includes(r.size)) r.warns.push("Grid " + r.size + "\u00b3 is unusual; most editors expect 17, 33 or 65.");
      return r;
    }
    var f6 = function (x) { return x.toFixed(6); };
    function repairCube(r) {
      var out = [], diff = [], clamped = 0, clampedLines = 0, n = r.points;
      var size = r.size; if (!size || Math.pow(size, 3) !== n) { var cr = Math.round(Math.cbrt(n)); if (cr >= 2 && Math.pow(cr, 3) === n) size = cr; }
      if (!size || Math.pow(size, 3) !== n) return { ok: false, why: "The point count (" + n.toLocaleString("en-US") + ") isn\u2019t a cube of any grid size, so points are missing. Repair can\u2019t invent them; re-export the LUT." };
      var title = (r.title || r.name.replace(/\.[^.]+$/, "")).replace(/"/g, "'");
      var hdr = ["# Repaired with Kinora LUT tools (prototype)", 'TITLE "' + title + '"', "LUT_3D_SIZE " + size, "DOMAIN_MIN 0.0 0.0 0.0", "DOMAIN_MAX 1.0 1.0 1.0"];
      r.header.forEach(function (h) { diff.push({ t: "del", s: h.text }); });
      hdr.forEach(function (h) { diff.push({ t: "add", s: h }); out.push(h); });
      var shown = 0;
      for (var j = 0; j < n; j++) {
        var o = [r.data[j * 3], r.data[j * 3 + 1], r.data[j * 3 + 2]], nv = o.slice(), hit = false;
        for (var c = 0; c < 3; c++) {
          var lo = r.dmin[c], hi = r.dmax[c], v = clamp(o[c], lo, hi);
          if (v !== o[c]) { clamped++; hit = true; }
          nv[c] = hi - lo !== 0 ? (v - lo) / (hi - lo) : v;
        }
        if (hit) { clampedLines++; if (shown < 6) { if (shown === 0) diff.push({ t: "sep", s: "\u00b7\u00b7\u00b7 data (clamped points) \u00b7\u00b7\u00b7" }); diff.push({ t: "del", s: "L" + r.dataLine[j] + "  " + o.join(" ") }); diff.push({ t: "add", s: "L" + r.dataLine[j] + "  " + nv.map(f6).join(" ") }); shown++; } }
        out.push(nv.map(f6).join(" "));
      }
      return { ok: true, text: out.join("\n") + "\n", diff: diff, clamped: clamped, clampedLines: clampedLines, size: size, title: title };
    }
    function sampleCube(broken) {
      var N = 5, L2 = [];
      if (broken) { L2.push("title Broken sample from a colorist", "lut_3d_size 5", "LUT_3D_INPUT_RANGE 0.0 1.0"); }
      else { L2.push("# Kinora sample: gentle warm print", 'TITLE "Kinora sample warm"', "LUT_3D_SIZE 5", "DOMAIN_MIN 0.0 0.0 0.0", "DOMAIN_MAX 1.0 1.0 1.0"); }
      for (var b = 0; b < N; b++) for (var g = 0; g < N; g++) for (var r0 = 0; r0 < N; r0++) {
        var R0 = r0 / (N - 1), G0 = g / (N - 1), B0 = b / (N - 1), k = broken ? 1.18 : 1;
        var o = [ (R0 - 0.5) * k + 0.5 + (broken ? 0.03 : 0.012), (G0 - 0.5) * k + 0.5, (B0 - 0.5) * k + 0.5 - (broken ? 0.04 : 0.015) ];
        if (!broken) o = o.map(function (v) { return clamp(v, 0, 1); });
        L2.push(o.map(function (v) { return v.toFixed(broken ? 4 : 6); }).join(" "));
      }
      return { name: broken ? "colorist_broken.cube" : "kinora_sample_warm.cube", text: L2.join(broken ? "\r\n" : "\n") + "\n" };
    }
    var CONV = [
      { id: "cube17", b: ".cube 17", s: "Smallest file, for quick previews" },
      { id: "cube33", b: ".cube 33", s: "CapCut, LumaFusion, Premiere: smooth and small" },
      { id: "cube65", b: ".cube 65", s: "Resolve and Premiere finishing", pro: true }
    ];
    KP.register("luttools", {
      title: "LUT tools", level: "L4",
      render: function (p) {
        var T = ST.lt || (ST.lt = { mode: (p && p.mode) || "check", file: null, conv: "cube33" });
        if (p && p.mode) T.mode = p.mode;
        return '<div class="kt">' + bd(R("cellar", "ci01")) + '<div class="kt-sc">' + head4("LUT tools", "L4 \u00b7 Check \u00b7 Convert \u00b7 Repair") +
          '<div><h2 class="kt-h1" style="font-size:40px">LUT <em>tools</em></h2><p class="kt-lede" style="margin-top:6px">For LUT files from anywhere: yours, a colorist\u2019s, or a pack you bought.</p></div>' +
          segHTML("mode", [["check", "Check"], ["convert", "Convert"], ["repair", "Repair"]], T.mode, "Tool") +
          '<label class="kt-drop"><span class="kt-ic">' + I.file + '</span><b class="kt-fn">Choose a .cube file</b><small class="kt-fs">Read on this device. Nothing is uploaded.</small><input class="kt-filein" type="file" accept=".cube,.CUBE,text/plain" aria-label="Choose a .cube file"></label>' +
          '<div class="kt-samples"><button type="button" class="kt-btn kt-sm kt-ghost kt-g" data-k="s-ok">Sample: clean</button><button type="button" class="kt-btn kt-sm kt-ghost kt-g" data-k="s-bad">Sample: broken</button></div>' +
          '<div class="kt-out" aria-live="polite"></div></div></div>';
      },
      mount: function (root) {
        var L = life(), el = q(root, ".kt"); if (!el) return L.done;
        var T = ST.lt, out = q(el, ".kt-out"), drop = q(el, ".kt-drop");
        var desc = { check: "Find clipping, broken points and header problems before a LUT reaches a client.", convert: "Re-export a .cube at the grid size your editor wants. Convert writes .cube files only.", repair: "Clamp out-of-range values and normalize the header, then save a clean file." };
        function fileUI() {
          q(el, ".kt-fn").textContent = T.file ? T.file.r.name : "Choose a .cube file";
          q(el, ".kt-fs").textContent = T.file ? (T.file.bytes / 1024).toFixed(1) + " KB \u00b7 " + T.file.r.lines.toLocaleString("en-US") + " lines \u00b7 tap to choose another" : "Read on this device. Nothing is uploaded.";
        }
        function rng(r, c) { return r.points ? r.min[c].toFixed(3) + " \u2026 " + r.max[c].toFixed(3) : "\u2014"; }
        function view() {
          fileUI();
          var r = T.file && T.file.r, h = '<p class="kt-fine" style="margin-bottom:12px">' + desc[T.mode] + "</p>";
          if (!r) { out.innerHTML = '<div class="kt-swap">' + h + "</div>"; return; }
          var issues = r.errs.length + (r.oor ? 1 : 0);
          if (T.mode === "check") {
            h += '<div class="kt-lcdp"><div class="kt-lr"><span>' + (issues ? issues + " ISSUE" + (issues > 1 ? "S" : "") : "PASS") + "</span><i>" + r.warns.length + " NOTE" + (r.warns.length === 1 ? "" : "S") + '</i></div><div class="kt-lr" style="align-items:flex-end"><span><span class="kt-big">' + (r.size || r.size1d || "\u2014") + '</span><i>' + (r.size ? "\u00b3 GRID" : r.size1d ? " 1D" : "") + '</i></span><span style="text-align:right">' + r.points.toLocaleString("en-US") + " PTS</span></div>" +
              '<dl class="kt-kv"><dt>Title</dt><dd>' + esc(r.title || "\u2014") + '</dd><dt>LUT_3D_SIZE</dt><dd>' + (r.size || "\u2014") + '</dd><dt>Domain</dt><dd>' + r.dmin.join(" ") + " \u2192 " + r.dmax.join(" ") + (r.domainSet || r.inputRange ? "" : " (default)") + '</dd><dt>Red</dt><dd>' + rng(r, 0) + '</dd><dt>Green</dt><dd>' + rng(r, 1) + '</dd><dt>Blue</dt><dd>' + rng(r, 2) + "</dd></dl></div>";
            h += '<div style="display:flex;flex-direction:column;gap:8px;margin-top:12px">';
            if (r.oor) h += '<div class="kt-flag kt-err"><span><b>' + r.oor.toLocaleString("en-US") + " out-of-range value" + (r.oor > 1 ? "s" : "") + "</b> outside the domain, first on line" + (r.oorLines.length > 1 ? "s " : " ") + "<code>" + r.oorLines.join(", ") + "</code>. They clip in most editors. Repair clamps them.</span></div>";
            r.errs.forEach(function (x) { h += '<div class="kt-flag kt-err"><span>' + x + "</span></div>"; });
            r.warns.forEach(function (x) { h += '<div class="kt-flag kt-warnf"><span>' + esc(x) + "</span></div>"; });
            if (!issues && !r.warns.length) h += '<div class="kt-flag"><span><b>All RGB values are within the domain.</b> Header and point count look right.</span></div>';
            else if (!issues) h += '<div class="kt-flag"><span><b>All RGB values are within the domain.</b> Point count matches the grid.</span></div>';
            h += "</div>";
            if (issues) h += '<button type="button" class="kt-btn kt-amber kt-wide" data-k="to-repair" style="margin-top:12px">' + I.wrench + "Repair this file</button>";
          } else if (T.mode === "convert") {
            h += '<p class="kt-flabel" style="margin-bottom:8px">Convert ' + esc(r.name) + " (" + (r.size || "?") + "\u00b3) to</p>" +
              '<div class="kt-tgt" role="radiogroup" aria-label="Target format">' + CONV.map(function (c) { return '<button type="button" class="kt-tgtc kt-g" role="radio" aria-checked="' + (T.conv === c.id) + '" data-conv="' + c.id + '"><b>' + c.b + "</b><small>" + c.s + "</small>" + (c.pro ? '<span class="kt-pro">' + I.lock + "Pro</span>" : "") + "</button>"; }).join("") + "</div>" +
              '<button type="button" class="kt-btn kt-amber kt-wide" data-k="convert" style="margin-top:12px">' + mk("Convert") + "</button>" +
              '<p class="kt-fine" style="margin-top:8px">Prototype: the conversion runs in the Kinora app with its own resampling; nothing is written here.</p>';
          } else {
            var rp = T.file.rep || (T.file.rep = repairCube(r));
            if (!rp.ok) h += '<div class="kt-flag kt-err"><span>' + esc(rp.why) + "</span></div>";
            else {
              h += '<div class="kt-lcdp"><div class="kt-lr"><span>REPAIR PREVIEW</span><i>' + rp.size + "\u00b3 \u00b7 DOMAIN 0\u20131</i></div>" +
                '<div class="kt-lr" style="align-items:flex-end"><span><span class="kt-big">' + rp.clamped.toLocaleString("en-US") + '</span> <i>CLAMPED</i></span><span style="text-align:right">' + rp.clampedLines.toLocaleString("en-US") + " LINES<br>HEADER " + (r.header.length ? "NORMALIZED" : "ADDED") + "</span></div></div>" +
                '<p class="kt-flabel" style="margin:12px 0 8px">Diff</p><div class="kt-diff" role="region" aria-label="Diff preview" tabindex="0">' + rp.diff.map(function (d) { return '<div class="' + d.t + '"><i>' + (d.t === "del" ? "\u2212" : d.t === "add" ? "+" : "") + "</i>" + esc(d.s) + "</div>"; }).join("") + "</div>" +
                '<button type="button" class="kt-btn kt-amber kt-wide" data-k="save-rep" style="margin-top:12px">' + mk("Save repaired .cube") + "</button>" +
                '<p class="kt-fine" style="margin-top:8px">Clamps every value into the domain, rescales it to 0\u20131, and writes an upper-case header with a quoted TITLE. Smoothing rough gradients is in the app.</p>';
            }
          }
          out.innerHTML = '<div class="kt-swap">' + h + "</div>";
        }
        function load(name, text, bytes) {
          var t0 = performance.now(), r = parseCube(text, name);
          T.file = { r: r, bytes: bytes != null ? bytes : text.length, ms: performance.now() - t0 };
          hp(r.errs.length || r.oor ? "warning" : "success"); view();
        }
        L.on(q(el, ".kt-filein"), "change", function (e) {
          var f = e.target.files && e.target.files[0]; if (!f) return;
          if (f.size > 40 * 1024 * 1024) { toast("That file is over 40 MB"); hp("warning"); return; }
          var fr = new FileReader(); fr.onload = function () { if (!L.dead) load(f.name, String(fr.result), f.size); }; fr.onerror = function () { toast("Couldn\u2019t read that file"); }; fr.readAsText(f);
        });
        ["dragenter", "dragover"].forEach(function (t) { L.on(drop, t, function (e) { e.preventDefault(); drop.classList.add("kt-over"); }); });
        ["dragleave", "drop"].forEach(function (t) { L.on(drop, t, function () { drop.classList.remove("kt-over"); }); });
        L.on(drop, "drop", function (e) { e.preventDefault(); var f = e.dataTransfer && e.dataTransfer.files[0]; if (!f) return; f.text().then(function (t) { if (!L.dead) load(f.name, t, f.size); }); });
        L.on(el, "click", function (e) {
          var b = e.target.closest("button"); if (!b) return; var k = b.dataset.k;
          if (k === "back") { back(); return; }
          var seg = b.closest(".kt-seg");
          if (seg && b.dataset.v) { if (T.mode === b.dataset.v) return; T.mode = b.dataset.v; segSet(seg, T.mode); hp("select"); view(); return; }
          if (k === "s-ok" || k === "s-bad") { var s = sampleCube(k === "s-bad"); load(s.name, s.text); return; }
          if (k === "to-repair") { T.mode = "repair"; segSet(q(el, '[data-seg="mode"]'), "repair"); hp("select"); view(); return; }
          if (b.dataset.conv) { var c = CONV.find(function (x) { return x.id === b.dataset.conv; }); if (c.pro) { hp("warning"); go("paywall", { from: "luttools" }); return; } T.conv = c.id; qa(el, "[data-conv]").forEach(function (x) { x.setAttribute("aria-checked", String(x === b)); }); hp("select"); return; }
          if (k === "convert") { morph(L, b, 1600); hp("success"); toast("Prototype: conversion to " + CONV.find(function (x) { return x.id === T.conv; }).b + " runs in the app; no file written"); return; }
          if (k === "save-rep") { morph(L, b, 1600); hp("success"); toast("Prototype: repaired file previewed, not saved"); }
        });
        radioKeys(L, el);
        view();
        return L.done;
      }
    });

    /* ======================================================================
       6. PAYWALL (L4)
       ====================================================================== */
    var PLANS = {
      free: { name: "Free", tag: "Try it all on your own photos", m: "$0", y: "$0", ms: "forever", ys: "forever" },
      plus: { name: "Plus", tag: "Every look, full size, as many LUTs as you like", m: "$4.99", y: "$39.99", ms: "a month", ys: "a year<br>$3.33/mo \u00b7 save 33%" },
      pro: { name: "Pro", tag: "For log footage and DaVinci Resolve", m: "$9.99", y: "$79.99", ms: "a month", ys: "a year<br>$6.67/mo \u00b7 save 33%" }
    };
    var FEATS = [
      ["Kinora looks", "24", "All", "All"],
      ["Photo size", "2K", "Full", "Full"],
      ["No watermark", 1, 1, 1],
      ["LUTs for CapCut and Resolve", "3/mo", "\u221e", "\u221e"],
      ["Look Lab", "3/mo", "\u221e", "\u221e"],
      ["4K video", 0, 1, 1],
      ["Formats", ".cube", "+.3dl .look", "All 6"],
      ["Log LUTs: D-Log M, Apple Log", 0, 0, 1],
      ["65-point LUTs", 0, 0, 1],
      ["Both LUT packs", 0, 0, 1],
      ["Check and Repair tools, batch export", 0, 0, 1]
    ];
    KP.register("paywall", {
      title: "Plans", level: "L4",
      render: function (p) {
        var from = (p && p.from) || "";
        var sel = ST.pwSel || (from === "export" || from === "luttools" || from === "packs" ? "pro" : "plus"); ST.pwSel = sel;
        var why = { export: "65-point LUTs and log exports are part of Pro.", luttools: "65-point LUTs and the Check and Repair tools are part of Pro.", packs: "Pro includes both LUT packs.", settings: "Develop for free. Upgrade when a roll needs more." }[from] || "Develop for free. Upgrade when a roll needs more.";
        var card = function (id) {
          var P = PLANS[id];
          return '<button type="button" class="kt-plan kt-g" role="radio" aria-checked="' + (sel === id) + '" data-plan="' + id + '"><div class="kt-plan-h"><div><h2>' + P.name + (id === "plus" ? ' <span class="kt-badge" style="vertical-align:middle">Recommended</span>' : "") + "</h2><p>" + esc(P.tag) + '</p></div><div class="kt-amt"><b data-amt="' + id + '">' + (ST.bill === "year" ? P.y : P.m) + '</b><small data-per="' + id + '">' + (ST.bill === "year" ? P.ys : P.ms) + "</small></div></div></button>";
        };
        var cell = function (v, i) { var c = i === ["free", "plus", "pro"].indexOf(sel) ? " kt-sel" : ""; return v === 1 ? '<i class="kt-c' + i + c + '" aria-label="Included">' + I.check + "</i>" : v === 0 ? '<i class="kt-no kt-c' + i + c + '" aria-label="Not included">\u2013</i>' : '<i class="kt-c' + i + c + '">' + esc(v) + "</i>"; };
        return '<div class="kt kt-pw">' + bd(R("neon", "ci03")) + '<div class="kt-sc">' +
          '<header class="kt-pwh"><button type="button" class="kt-ib kt-g" data-k="back" aria-label="Close">' + I.close + '</button><span class="kt-eb">Plans \u00b7 L4</span><button type="button" class="kt-link" data-k="restore" style="text-decoration:none">Restore</button></header>' +
          '<div><h1 class="kt-h1">Kinora <em>Plus</em> &amp; <em>Pro</em></h1><p class="kt-lede" style="margin-top:8px">' + esc(why) + "</p></div>" +
          segHTML("bill", [["month", "Monthly"], ["year", "Yearly \u00b7 save 33%"]], ST.bill, "Billing period") +
          '<div role="radiogroup" aria-label="Plan" style="display:flex;flex-direction:column;gap:10px">' + card("free") + card("plus") + card("pro") + "</div>" +
          '<div class="kt-g" style="border-radius:22px;padding:6px 14px 8px"><div class="kt-feat" aria-label="Compare plans"><span class="kt-fh" style="text-align:left">Compare</span><span class="kt-fh">Free</span><span class="kt-fh">Plus</span><span class="kt-fh">Pro</span>' +
          FEATS.map(function (f) { return '<span>' + esc(f[0]) + "</span>" + cell(f[1], 0) + cell(f[2], 1) + cell(f[3], 2); }).join("") + "</div></div>" +
          '<button type="button" class="kt-btn kt-amber kt-wide" data-k="cta">' + mk('<span class="kt-ctal">Start free trial</span>') + "</button>" +
          '<div class="kt-terms"><span class="kt-tag">Sample terms</span><p class="kt-fine kt-trial"></p></div>' +
          '<p class="kt-fine" style="text-align:center">Plus and Pro renew automatically until you cancel. Cancel any time in Settings \u2192 Manage billing. Prices in USD. In the iPhone app, Apple handles billing.</p>' +
          '<div class="kt-legal"><button type="button" class="kt-link" data-k="terms">Terms</button><button type="button" class="kt-link" data-k="privacy">Privacy</button><button type="button" class="kt-link" data-k="restore">Restore purchases</button></div>' +
          "</div></div>";
      },
      mount: function (root, p) {
        var L = life(), el = q(root, ".kt"); if (!el) return L.done;
        var app = root.closest(".app"), sc = root.closest(".screen"), oldTone = app ? app.dataset.tone : null;
        if (app) app.dataset.tone = "photo"; if (sc) sc.dataset.tone = "photo";
        L.add(function () { if (app && app.dataset.tone === "photo") app.dataset.tone = oldTone || ""; if (sc && sc.dataset.tone === "photo") sc.dataset.tone = oldTone || ""; });
        function sync(roll) {
          var sel = ST.pwSel, P = PLANS[sel];
          qa(el, "[data-plan]").forEach(function (b) { b.setAttribute("aria-checked", String(b.dataset.plan === sel)); });
          ["free", "plus", "pro"].forEach(function (id) {
            var a = q(el, '[data-amt="' + id + '"]'), s = q(el, '[data-per="' + id + '"]'), v = ST.bill === "year" ? PLANS[id].y : PLANS[id].m;
            if (a.textContent !== v) { a.textContent = v; if (roll && !rm()) { a.classList.remove("kt-roll"); void a.offsetWidth; a.classList.add("kt-roll"); } }
            s.innerHTML = ST.bill === "year" ? PLANS[id].ys : PLANS[id].ms;
          });
          var ci = ["free", "plus", "pro"].indexOf(sel);
          [0, 1, 2].forEach(function (i) { qa(el, ".kt-c" + i).forEach(function (x) { x.classList.toggle("kt-sel", i === ci); }); });
          qa(el, ".kt-fh").forEach(function (h, i) { h.classList.toggle("kt-sel", i - 1 === ci); });
          q(el, ".kt-ctal").textContent = sel === "free" ? "Continue with Free" : "Start free trial";
          q(el, ".kt-trial").textContent = sel === "free" ? "Free stays free: 24 looks, photos up to 2K, 3 LUTs a month, Look Lab 3 looks a month." :
            "7-day free trial, then " + (ST.bill === "year" ? P.y + " a year" : P.m + " a month") + " for " + P.name + " until you cancel. Cancel before the trial ends and you won\u2019t be charged. These trial terms are a sample for the prototype.";
        }
        L.on(el, "click", function (e) {
          var b = e.target.closest("button"); if (!b) return; var k = b.dataset.k;
          if (k === "back") { back(); return; }
          var seg = b.closest(".kt-seg");
          if (seg && b.dataset.v) { if (ST.bill === b.dataset.v) return; ST.bill = b.dataset.v; segSet(seg, ST.bill); hp("select"); sync(true); return; }
          if (b.dataset.plan) { if (ST.pwSel !== b.dataset.plan) { ST.pwSel = b.dataset.plan; hp("tick"); sync(false); } return; }
          if (k === "cta") {
            if (ST.pwSel === "free") { hp("select"); back(); return; }
            if (b.disabled) return; hp("impact");
            progress(L, b, 1200, function () { ST.plan = ST.pwSel; toast("Prototype: trial not started, nothing charged"); });
            return;
          }
          if (k === "restore") {
            if (b.dataset.busy) return; b.dataset.busy = "1"; var t = b.textContent; b.innerHTML = '<span class="kt-spin" aria-hidden="true"></span> Restoring';
            L.t(function () { b.textContent = t; delete b.dataset.busy; toast("Nothing to restore on this account (prototype)"); hp("select"); }, rm() ? 200 : 1100); return;
          }
          if (k === "terms") { toast("Terms open on the web (prototype)"); return; }
          if (k === "privacy") { toast("Privacy policy opens on the web (prototype)"); }
        });
        radioKeys(L, el);
        sync(false);
        return L.done;
      }
    });

    /* ======================================================================
       7. COMPARE (L5 sheet content)
       ====================================================================== */
    KP.register("compare", {
      title: "Compare looks", level: "L5",
      render: function (p) {
        var C = ST.cmp || (ST.cmp = { a: "ci03", b: "ci01", img: null, mode: "split" });
        if (p && LK[p.look]) { C.a = p.look; if (C.b === C.a) C.b = C.a === "ci01" ? "ci03" : "ci01"; }
        if (!C.img || (p && p.img && IMGS.indexOf(p.img) >= 0)) C.img = (p && IMGS.indexOf(p.img) >= 0 && p.img) || HOME[C.a] || "neon";
        var picker = function (side, cur) {
          return '<div class="kt-chips" role="radiogroup" aria-label="' + (side === "a" ? "Left" : "Right") + ' look">' + [{ key: "", code: "RAW", short: "Original" }].concat(LOOKS).map(function (l) {
            return '<button type="button" class="kt-chip" role="radio" aria-checked="' + ((l.key || "") === (cur || "")) + '" data-side="' + side + '" data-lk="' + l.key + '"><img src="' + esc(R(C.img, l.key || undefined)) + '" alt="">' + esc(l.code) + "</button>";
          }).join("") + "</div>";
        };
        return '<div class="kt-sheet kt-cmp"><header class="kt-shh"><div><p class="kt-eb">Compare \u00b7 L5</p><h2>Two looks, one frame</h2></div><button type="button" class="kt-ib kt-g" data-k="close" aria-label="Close">' + I.close + "</button></header>" +
          segHTML("mode", [["split", "Split"], ["sbs", "Side by side"]], C.mode, "Layout") +
          '<div class="kt-cview"></div>' +
          '<div class="kt-lr"><p class="kt-flabel">Left \u00b7 <span class="kt-an"></span></p><button type="button" class="kt-ib kt-g" data-k="swap" aria-label="Swap sides" style="width:36px;height:36px">' + I.swap + "</button></div>" + picker("a", C.a) +
          '<p class="kt-flabel">Right \u00b7 <span class="kt-bn"></span></p>' + picker("b", C.b) +
          '<p class="kt-flabel">Photo</p><div class="kt-chips" role="radiogroup" aria-label="Photo">' + IMGS.map(function (k) { return '<button type="button" class="kt-chip" role="radio" aria-checked="' + (k === C.img) + '" data-img="' + k + '"><img src="' + esc(R(k)) + '" alt="">' + esc(IMGN[k] || k) + "</button>"; }).join("") + "</div>" +
          '<p class="kt-engine">Both sides are real Kinora renders</p></div>';
      },
      mount: function (root) {
        var L = life(), el = q(root, ".kt-cmp"); if (!el) return L.done;
        var C = ST.cmp, view = q(el, ".kt-cview"), swapAng = 0;
        function lbl(k) { return k ? LK[k].code + " " + LK[k].short : "Original"; }
        function build() {
          var a = R(C.img, C.a || undefined), b = R(C.img, C.b || undefined);
          if (C.mode === "split") {
            view.innerHTML = '<div class="kt-ba" style="--p:50%;aspect-ratio:1"><img class="kt-ia" src="' + esc(a) + '" alt="Left: ' + esc(lbl(C.a)) + '"><img class="kt-r kt-ib2" src="' + esc(b) + '" alt="Right: ' + esc(lbl(C.b)) + '"><span class="kt-ba-l" aria-hidden="true"></span><span class="kt-ba-k" aria-hidden="true">' + I.swap + '</span><span class="kt-code kt-tg l kt-ta">' + esc(lookCode(C.a)) + '</span><span class="kt-code kt-tg r kt-tb">' + esc(lookCode(C.b)) + '</span><input type="range" min="0" max="100" value="50" aria-label="Split position"></div>';
            wireBA(L, q(view, ".kt-ba"));
          } else {
            view.innerHTML = '<div class="kt-sbs"><div><img class="kt-ia" src="' + esc(a) + '" alt="Left: ' + esc(lbl(C.a)) + '"><span class="kt-code kt-ta">' + esc(lookCode(C.a)) + '</span></div><div><img class="kt-ib2" src="' + esc(b) + '" alt="Right: ' + esc(lbl(C.b)) + '"><span class="kt-code kt-tb">' + esc(lookCode(C.b)) + "</span></div></div>";
          }
          names();
        }
        function names() { q(el, ".kt-an").textContent = lbl(C.a); q(el, ".kt-bn").textContent = lbl(C.b); }
        function upd() {
          var ia = q(view, ".kt-ia"), ib = q(view, ".kt-ib2");
          if (ia) { ia.src = R(C.img, C.a || undefined); ia.alt = "Left: " + lbl(C.a); }
          if (ib) { ib.src = R(C.img, C.b || undefined); ib.alt = "Right: " + lbl(C.b); }
          var ta = q(view, ".kt-ta"), tb = q(view, ".kt-tb"); if (ta) ta.textContent = lookCode(C.a); if (tb) tb.textContent = lookCode(C.b);
          qa(el, "[data-side]").forEach(function (x) { x.setAttribute("aria-checked", String((x.dataset.lk || "") === ((x.dataset.side === "a" ? C.a : C.b) || ""))); var im = q(x, "img"); if (im) im.src = R(C.img, x.dataset.lk || undefined); });
          names();
        }
        L.on(el, "click", function (e) {
          var b = e.target.closest("button"); if (!b) return;
          if (b.dataset.k === "close") { back(); return; }
          var seg = b.closest(".kt-seg"); if (seg && b.dataset.v) { if (C.mode === b.dataset.v) return; C.mode = b.dataset.v; segSet(seg, C.mode); hp("select"); build(); return; }
          if (b.dataset.side) { var v = b.dataset.lk || null; if (b.dataset.side === "a") { if (C.a === v) return; C.a = v; } else { if (C.b === v) return; C.b = v; } hp("tick"); upd(); return; }
          if (b.dataset.img) { if (C.img === b.dataset.img) return; C.img = b.dataset.img; qa(el, "[data-img]").forEach(function (x) { x.setAttribute("aria-checked", String(x === b)); }); hp("select"); upd(); return; }
          if (b.dataset.k === "swap") { var t = C.a; C.a = C.b; C.b = t; swapAng += 180; var sv2 = q(b, "svg"); sv2.style.transition = "transform .45s var(--spring)"; sv2.style.transform = "rotate(" + swapAng + "deg)"; hp("impact"); upd(); }
        });
        radioKeys(L, el);
        build();
        return L.done;
      }
    });

    /* ======================================================================
       8. SETTINGS (L3)
       ====================================================================== */
    var JA = { Appearance: "\u5916\u89b3", "Sounds & haptics": "\u30b5\u30a6\u30f3\u30c9\u3068\u89e6\u899a", Language: "\u8a00\u8a9e", Privacy: "\u30d7\u30e9\u30a4\u30d0\u30b7\u30fc", Account: "\u30a2\u30ab\u30a6\u30f3\u30c8", More: "\u305d\u306e\u4ed6", Settings: "\u8a2d\u5b9a" };
    var tr = function (s) { return ST.lang === "ja" && JA[s] ? JA[s] : s; };
    KP.register("settings", {
      title: "Settings", level: "L3",
      render: function () {
        var PR = typeof KP.prefs === "function" ? KP.prefs() : null; var th = document.documentElement.dataset.theme; var tv = PR ? PR.mode : (th === "dark" || th === "light" ? th : "system");
        var row = function (k, ic, b, s, val) { return '<button type="button" class="kt-row" data-k="' + k + '"><span class="kt-ic">' + ic + '</span><span class="kt-rt"><b>' + b + "</b>" + (s ? "<small>" + s + "</small>" : "") + "</span>" + (val ? '<span class="kt-val">' + val + "</span>" : "") + '<span class="kt-chev">' + I.chev + "</span></button>"; };
        var sw = function (k, b, s, on) { return '<div class="kt-row"><span class="kt-rt"><b id="kt-sw-' + k + '">' + b + "</b><small>" + s + '</small></span><button type="button" class="kt-sw" role="switch" aria-checked="' + !!on + '" aria-labelledby="kt-sw-' + k + '" data-sw="' + k + '"></button></div>'; };
        return '<div class="kt">' + bd(R("lake", "cf04")) + '<div class="kt-sc">' + head3('<span data-tr="Settings">' + tr("Settings") + "</span>", "You \u00b7 L3") +
          '<p class="kt-sech" data-tr="Appearance">' + tr("Appearance") + "</p>" + (PR ? '<p class="kt-fine" style="padding:0 4px">Skin</p>' + segHTML("skin", [["safelight", "Safelight"], ["red", "Red"], ["contact", "Contact"]], PR.skin, "Skin") + '<p class="kt-fine" style="padding:0 4px">Mode</p>' : "") +
          segHTML("theme", PR ? [["system", "System"], ["light", "Light"], ["dark", "Dark"], ["oled", "OLED"]] : [["system", "System"], ["light", "Light"], ["dark", "Dark"]], tv, "Mode") +
          (PR ? '<p class="kt-fine" style="padding:0 4px">Darkroom Red keeps photos in colour and turns the rest of the screen red, to protect night vision.</p><p class="kt-sech">Accessibility</p><div class="kt-list kt-g">' + sw("a11y-contrast", "High contrast", "Stronger text and outlines", PR.contrast) + sw("a11y-transparency", "Reduce transparency", "Frosted glass becomes solid", PR.transparency) + sw("a11y-largeText", "Larger text", "Everything at 115%", PR.largeText) + sw("a11y-reduceMotion", "Reduce motion", PR.reduceMotion ? "On here" : "Follows your system unless turned on", PR.reduceMotion) + "</div>" : "") +
          '<div class="kt-list kt-g">' + sw("hap", '<span data-tr="Sounds & haptics">' + tr("Sounds & haptics") + "</span>", "Shutter sound, detents and taps", ST.haptics) + "</div>" +
          '<p class="kt-sech" data-tr="Language">' + tr("Language") + "</p>" + segHTML("lang", [["en", "English"], ["ja", "\u65e5\u672c\u8a9e"]], ST.lang, "Language") +
          '<p class="kt-fine" style="padding:0 4px">Kinora in Japanese or English. Saved on this device.</p>' +
          '<p class="kt-sech" data-tr="Privacy">' + tr("Privacy") + "</p>" +
          '<div class="kt-list kt-g">' + sw("loc", "Keep location on export", "Off strips GPS from exported photos and videos", ST.priv.loc) +
          sw("trips", "Trips location on device", "Trips are built from your photos\u2019 EXIF on this phone; places never leave it", ST.priv.trips) +
          sw("rolls", "Private rolls by default", "New shared rolls are invite-only until you publish", ST.priv.rolls) + "</div>" +
          '<p class="kt-sech" data-tr="Account">' + tr("Account") + "</p>" +
          '<div class="kt-list kt-g">' + row("account", I.user, ST.signedIn ? "Rin Okafor" : "Sign in", ST.signedIn ? esc(ST.email) : "Plans live on your Kinora account", "") +
          row("plan", I.spark, "Plan", "", ST.plan === "free" ? "Free" : PLANS[ST.plan].name) + row("onboard", I.film, "Restart onboarding", "Walk through the first-run screens again", "") + "</div>" +
          '<p class="kt-sech" data-tr="More">' + tr("More") + "</p>" +
          '<div class="kt-list kt-g">' + row("diary", I.diary, "Develop diary", "Rolls and edits, in order", "") + row("luttools", I.cube, "LUT tools", "Check, convert and repair .cube files", "") + row("help", I.book, "Help & guides", "Install LUTs, formats, how Kinora works", "") + row("about", I.info, "About Kinora", "Version, privacy, terms, credits", "") + "</div>" +
          '<div class="kt-del"><button type="button" class="kt-btn kt-wide kt-ghost kt-g" data-k="del1" style="color:var(--danger)">Delete account</button></div>' +
          '<p class="kt-fine" style="text-align:center">Remove your Kinora account and the data on our server.</p></div></div>';
      },
      mount: function (root) {
        var L = life(), el = q(root, ".kt"); if (!el) return L.done;
        var del = q(el, ".kt-del");
        function delUI() {
          if (ST.deleteStep === 0) del.innerHTML = '<button type="button" class="kt-btn kt-wide kt-ghost kt-g" data-k="del1" style="color:var(--danger)">Delete account</button>';
          else del.innerHTML = '<div class="kt-confirm kt-swap" role="alertdialog" aria-labelledby="kt-delh" aria-describedby="kt-deld"><b id="kt-delh" style="font:600 15px/1.2 var(--f-ui)">Delete your account?</b><p id="kt-deld">This removes your email, your plan, saved LUTs and published looks from Kinora\u2019s server. Photos on this phone stay. Step 2 of 2: hold to confirm.</p>' +
            '<div class="kt-buy"><button type="button" class="kt-btn kt-ghost kt-g" data-k="delno">Keep account</button><button type="button" class="kt-btn kt-danger kt-hold2" data-k="delyes">Hold to delete</button></div></div>';
          if (ST.deleteStep === 1) { var y = q(del, "[data-k=delno]"); if (y) y.focus(); wireHold(); }
        }
        function wireHold() {
          var b = q(del, "[data-k=delyes]"); if (!b) return; var t0 = 0, rq = 0, armed = false;
          var stop = function () { cancelAnimationFrame(rq); armed = false; b.style.setProperty("--h", 0); };
          var start = function (e) {
            if (e && e.button > 0) return; armed = true; t0 = performance.now(); hp("warning");
            (function f() { if (!armed || L.dead) return; var p = Math.min(1, (performance.now() - t0) / (rm() ? 300 : 1100)); b.style.setProperty("--h", p.toFixed(3)); if (p >= 1) { armed = false; ST.deleteStep = 0; hp("success"); toast("Prototype: account not deleted"); delUI(); return; } rq = requestAnimationFrame(f); })();
          };
          L.on(b, "pointerdown", start); L.on(b, "pointerup", stop); L.on(b, "pointerleave", stop); L.on(b, "pointercancel", stop);
          L.on(b, "keydown", function (e) { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); start(); } });
          L.on(b, "keyup", function (e) { if (e.key === "Enter" || e.key === " ") stop(); });
          L.add(function () { cancelAnimationFrame(rq); });
        }
        L.on(el, "click", function (e) {
          var b = e.target.closest("button"); if (!b) return; var k = b.dataset.k;
          if (k === "back") { back(); return; }
          var seg = b.closest(".kt-seg");
          if (seg && b.dataset.v) {
            var n = seg.dataset.seg, v = b.dataset.v;
            if (n === "theme") {
              var prev = segVal(seg); if (prev === v) return; segSet(seg, v); hp("select");
              if (typeof KP.setTheme === "function") { try { KP.setTheme(v); } catch (er) {} }
              else { L.t(function () { segSet(seg, prev); seg.classList.remove("kt-shake"); void seg.offsetWidth; seg.classList.add("kt-shake"); hp("warning"); }, rm() ? 0 : 380); toast("Use the theme switch above the phone; this prototype can\u2019t set it from here"); }
              return;
            }
            if (n === "skin") { if (segVal(seg) === v) return; segSet(seg, v); hp("select"); if (typeof KP.setSkin === "function") { try { KP.setSkin(v); } catch (er) {} } return; }
            if (n === "lang") { if (ST.lang === v) return; ST.lang = v; segSet(seg, v); hp("select"); qa(el, "[data-tr]").forEach(function (x) { x.textContent = tr(x.dataset.tr); }); toast(v === "ja" ? "\u65e5\u672c\u8a9e: headings switch here; the rest of the prototype stays in English" : "English"); return; }
          }
          if (b.dataset.sw) {
            var on = b.getAttribute("aria-checked") !== "true"; b.setAttribute("aria-checked", String(on));
            if (b.dataset.sw.indexOf("a11y-") === 0) { hp("select"); if (typeof KP.setPref === "function") { try { KP.setPref(b.dataset.sw.slice(5), on); } catch (er) {} } return; }
            if (b.dataset.sw === "hap") { ST.haptics = on; if (on) hp("select"); } else { ST.priv[b.dataset.sw] = on; hp("select"); }
            if (b.dataset.sw === "loc" && on) toast("Location will be kept in exported files");
            return;
          }
          if (k === "account") { hp("select"); go("account"); return; }
          if (k === "plan") { hp("select"); go("paywall", { from: "settings" }); return; }
          if (k === "onboard") { hp("select"); if (has("onboarding")) go("onboarding"); else toast("Onboarding restarts on next launch (prototype)"); return; }
          if (k === "diary" || k === "luttools" || k === "help" || k === "about") { hp("select"); go(k); return; }
          if (k === "del1") { ST.deleteStep = 1; hp("warning"); delUI(); return; }
          if (k === "delno") { ST.deleteStep = 0; hp("select"); delUI(); var d1 = q(del, "[data-k=del1]"); if (d1) d1.focus(); return; }
        });
        radioKeys(L, el);
        if (ST.deleteStep) delUI();
        return L.done;
      }
    });

    /* ======================================================================
       9. HELP (L3)
       ====================================================================== */
    var GUIDES = {
      capcut: { t: "Install LUTs in CapCut", m: "CC", g: "install", s: "Desktop: Adjust \u2192 LUT \u2192 Import", lede: "CapCut on Mac and Windows imports .cube LUTs. Use the Rec.709 Cube LUT.",
        steps: ["Select your clip and open Adjust in the panel on the right.", "Find LUT, choose Import, and pick the .cube file.", "Choose the imported LUT from the list. Lower its strength if you want a lighter look."],
        tip: ["Log footage in CapCut?", "Convert it to Rec.709 first (for DJI, with DJI\u2019s LUT), then add the Kinora Cube LUT."] },
      resolve: { t: "Install LUTs in DaVinci Resolve", m: "DR", g: "install", s: "Free or Studio, Simple or Color managed", lede: "The free version loads .cube LUTs exactly like Studio.",
        steps: ["Open Project Settings \u2192 Color Management and click Open LUT Folder.", "Copy the .cube file (or a pack folder) into that folder.", "Back in Project Settings, click Update Lists.", "On the Color page, add a node after your balance, right-click it \u2192 LUT, and pick the Kinora LUT."],
        path: "macOS: /Library/Application Support/Blackmagic Design/DaVinci Resolve/LUT/",
        extra: [["Simple project or Color managed?", "Simple (DaVinci YRGB, the default): use the Simple LUT for your camera. Keep a Rec.709 Gamma 2.4 timeline and output. Color managed: set the timeline color space to DaVinci WG/Intermediate, Input and Output DRT to None, each clip\u2019s Input Color Space to its camera, then use the Color managed (DWG) LUT."]],
        tip: ["Don\u2019t mix them up", "A Simple LUT inside a Color managed project gets converted twice and looks wrong."] },
      bmcamera: { t: "Blackmagic Camera (iPhone)", m: "BC", g: "install", s: "Monitor with the look while you shoot", draft: true, lede: "Use a Kinora Cube LUT as a monitoring look in Blackmagic Camera, then apply the same LUT in your editor.",
        steps: ["Export a 33-point Cube LUT from Develop (CapCut target, Normal video), or take the Apple Log folder from a pack if you shoot Apple Log.", "Save the .cube to Files, then import it in Blackmagic Camera\u2019s LUT settings.", "Turn the LUT on for the display. Check the clip still records without the LUT baked in, so you can grade later.", "In your editor, apply the same Kinora LUT to the recorded clip."],
        tip: ["Draft guide", "This one isn\u2019t in the Kinora app\u2019s help yet; menu names may differ by version."] },
      lumafusion: { t: "LumaFusion", m: "LF", g: "install", s: "iPhone and iPad editing", draft: true, lede: "LumaFusion reads standard .cube files, so the Kinora Cube LUT works as-is on Rec.709 clips.",
        steps: ["Save the Kinora .cube to Files on your iPhone or iPad.", "In LumaFusion, open the clip\u2019s Color & Effects editor.", "Add a LUT effect and import the .cube from Files.", "Lower the effect\u2019s mix for a lighter look."],
        tip: ["Draft guide", "LumaFusion is listed among the editors that read Kinora Cube LUTs; this step list isn\u2019t in the app\u2019s help yet."] },
      premiere: { t: "Install LUTs in Premiere Pro", m: "PR", g: "install", s: "Lumetri Color: Look or Input LUT", lede: "Use the Lumetri Color panel.",
        steps: ["Open Window \u2192 Lumetri Color and select your clip.", "For Rec.709 footage: under Creative \u2192 Look, choose Browse\u2026 and pick the Kinora Cube LUT.", "For log footage with a Kinora log LUT from a pack (for example the Apple Log folder): under Basic Correction \u2192 Input LUT, choose Browse\u2026 and pick it. Leave Creative \u2192 Look empty.", "Balance exposure and white balance in Basic Correction before judging the look."],
        tip: ["Converted twice?", "If Premiere also converts log automatically (newer versions can), turn that off for the clip so the footage isn\u2019t converted twice."] },
      finalcut: { t: "Install LUTs in Final Cut Pro", m: "FC", g: "install", s: "Custom LUT effect", lede: "Use the Custom LUT effect.",
        steps: ["In the Effects browser, open Color and drag Custom LUT onto your clip.", "In the Inspector, open the LUT menu \u2192 Choose Custom LUT\u2026 and pick the .cube file.", "Rec.709 footage: use the Kinora Cube LUT. Apple Log: use a Kinora Apple Log LUT, and set the clip\u2019s camera LUT to None so it isn\u2019t converted twice."] },
      dji: { t: "DJI D-Log M", m: "DJ", g: "install", s: "DJI\u2019s LUT first, then Kinora\u2019s", lede: "DJI doesn\u2019t publish the maths for D-Log M, so Kinora works after DJI\u2019s own conversion.",
        steps: ["Download DJI\u2019s D-Log M to Rec.709 LUT for your camera from DJI\u2019s website.", "In Develop, choose Export \u2192 LUT for DaVinci Resolve. Under Footage pick Rec.709 camera video (DJI, GoPro, phones), or in a Color managed project DJI D-Log M after DJI\u2019s LUT.", "In Resolve, put DJI\u2019s LUT on the first node and Kinora\u2019s LUT on the node after it.", "Color managed project only: set those clips\u2019 Input Color Space to DaVinci WG/Intermediate so Resolve leaves them alone."],
        tip: ["Shot in DJI\u2019s Normal mode?", "It\u2019s already Rec.709: use the regular Cube LUT on its own."] },
      photoshop: { t: "Photoshop", m: "PS", g: "install", s: "For stills: Color Lookup", lede: "For stills. Lightroom can\u2019t load .cube files: use Kinora\u2019s photo export there.",
        steps: ["Choose Layer \u2192 New Adjustment Layer \u2192 Color Lookup.", "In Properties, open 3DLUT File \u2192 Load 3D LUT\u2026 and pick the Kinora Cube LUT.", "Lower the layer\u2019s opacity for a lighter look."] },
      how: { t: "How Kinora works", m: "K", g: "learn", s: "The color science, in plain words", lede: "What Look Lab and the pair solver do. Color differences are measured with CIEDE2000; accuracy on footage other than your references hasn\u2019t been independently verified.",
        steps: ["Measure in CIELAB: Look Lab reads every pixel of your references in CIELAB, after masking letterbox bars and skipping unusable frames.", "Hue families: reds, skin, yellows, greens, blues and magentas are matched family by family: how far each shifts in hue and chroma.", "Tone by quantiles: the references\u2019 lightness distribution is matched quantile by quantile, smoothed and kept monotonic.", "Split tone: the tint of near-neutral shadows, midtones and highlights, with shifts on skin and neutrals kept small.", "Before/after pairs: with an ungraded and a graded frame of the same shot, the LUT is solved from the pixels directly.", "Export: written as .cube (and other formats on paid plans) for display-referred Rec.709 footage; each file names the engine and version that made it."],
        tip: ["Why doesn\u2019t my LUT have the grain?", "A LUT can only change color: each input color maps to one output color, the same for every pixel. Grain, halation, bloom and light leaks depend on where a pixel is and what\u2019s around it, so no LUT file can hold them."] },
      formats: { t: "LUT formats", m: "3D", g: "learn", s: ".cube, .3dl, .look and .dctl", lede: "Choose the format your editor reads. For most workflows .cube is the one: full 3D color, every grid size, every major editor.",
        list: [[".cube", "Industry standard 3D LUT. DaVinci Resolve, Premiere Pro, Final Cut Pro, CapCut, LumaFusion, Photoshop. 17, 33 or 65 points. Free plan."], [".3dl", "Professional broadcast. Avid Media Composer, Nuke, Flame, Lustre, Baselight. Plus."], [".look", "Legacy Resolve look files. Plus."], [".dctl", "DaVinci Resolve Studio color transform. Pro."], [".lut (1D)", "Per-channel tone curves only: gamma and contrast, no cross-channel grading."]],
        tip: ["Which grid size?", "65 points for grading and finishing, 33 for monitoring and phone editors, 17 where file size matters most. 65-point LUTs are Pro."] }
    };
    KP.register("help", {
      title: "Help", level: "L3",
      render: function () { return '<div class="kt">' + bd(R("tallinn", "cf02")) + '<div class="kt-sc kt-help"></div></div>'; },
      mount: function (root, p) {
        var L = life(), el = q(root, ".kt"), sc = q(el, ".kt-help"); if (!el) return L.done;
        var direct = p && p.topic && GUIDES[p.topic] ? p.topic : null, cur = direct, query = "", fb = {};
        function list() {
          var item = function (k) { var g = GUIDES[k]; return '<button type="button" class="kt-row" data-topic="' + k + '"><span class="kt-mono">' + esc(g.m) + '</span><span class="kt-rt"><b>' + esc(g.t) + "</b><small>" + esc(g.s) + "</small></span>" + (g.draft ? '<span class="kt-draft" style="height:18px">Draft</span>' : "") + '<span class="kt-chev">' + I.chev + "</span></button>"; };
          var match = function (k) { if (!query) return true; var g = GUIDES[k]; return (g.t + " " + g.s + " " + (g.lede || "") + " " + (g.steps || []).join(" ")).toLowerCase().indexOf(query) >= 0; };
          var inst = Object.keys(GUIDES).filter(function (k) { return GUIDES[k].g === "install" && match(k); }), learn = Object.keys(GUIDES).filter(function (k) { return GUIDES[k].g === "learn" && match(k); });
          return (inst.length ? '<p class="kt-sech">Install LUTs</p><div class="kt-list kt-g">' + inst.map(item).join("") + "</div>" : "") +
            (learn.length ? '<p class="kt-sech">Learn</p><div class="kt-gl">' + learn.map(function (k) { var g = GUIDES[k]; return '<button type="button" class="kt-gcard kt-g" data-topic="' + k + '"><span class="kt-mono">' + esc(g.m) + "</span><span><b>" + esc(g.t) + "</b><small>" + esc(g.s) + "</small></span></button>"; }).join("") + "</div>" : "") +
            (!inst.length && !learn.length ? '<div class="kt-g" style="border-radius:20px;padding:20px;text-align:center"><p class="kt-h2">Nothing for \u201c' + esc(query) + '\u201d</p><p class="kt-fine" style="margin-top:6px">Try CapCut, Resolve, log or .cube.</p></div>' : "");
        }
        function home(focusTopic) {
          cur = null;
          sc.innerHTML = head3("Help &amp; <em>guides</em>", "Help \u00b7 L3") +
            '<p class="kt-lede">Guides for every editor, and short answers to the questions people ask most. Can\u2019t find yours? Email us: support@kinorafilm.com</p>' +
            '<button type="button" class="kt-btn kt-ghost kt-g kt-wide" data-k="tours" style="margin-bottom:6px">Replay tours</button>' +
            '<div class="kt-sbox">' + I.search + '<label class="kt-sr" for="kt-hq">Search help</label><input id="kt-hq" class="kt-in" type="search" placeholder="Search help" autocomplete="off" value="' + esc(query) + '"></div>' +
            '<div class="kt-hl">' + list() + "</div>" +
            '<div class="kt-tip kt-g"><b>Validation kit</b><span>A LUT is only as good as the app that applies it. Pass mark: a mean \u0394E00 of 1 or less, with no patch above 3.</span></div>';
          sc.scrollTop = 0;
          if (focusTopic) { var b = q(sc, '[data-topic="' + focusTopic + '"]'); if (b) b.focus(); }
        }
        function art(k) {
          var g = GUIDES[k]; cur = k;
          var h = head3("", (g.g === "install" ? "Install LUTs" : "Guides") + " \u00b7 L3") +
            '<div class="kt-art' + (rm() ? "" : " kt-anim") + '"><p class="kt-eb">Kinora \u00b7 Guides</p><h1 class="kt-h1" style="font-size:40px">' + esc(g.t) + "</h1>" + (g.draft ? '<span class="kt-draft">Draft \u00b7 not in the app yet</span>' : "") +
            '<p class="kt-lede">' + esc(g.lede) + "</p>";
          if (g.steps) h += '<ol class="kt-ol">' + g.steps.map(function (s) { return "<li><span>" + esc(s) + "</span></li>"; }).join("") + "</ol>";
          if (g.list) h += '<div class="kt-list kt-g">' + g.list.map(function (x) { return '<div class="kt-row"><span class="kt-mono" style="width:auto;padding:0 8px;min-width:48px">' + esc(x[0]) + '</span><span class="kt-rt"><small style="margin:0;color:var(--ink)">' + esc(x[1]) + "</small></span></div>"; }).join("") + "</div>";
          if (g.path) h += '<p class="kt-flabel">LUT folder</p><div class="kt-path"><code>' + esc(g.path) + '</code><button type="button" class="kt-btn kt-amber" data-k="copy">' + mk("Copy") + "</button></div>";
          (g.extra || []).forEach(function (x) { h += '<div class="kt-tip kt-g"><b>' + esc(x[0]) + "</b><span>" + esc(x[1]) + "</span></div>"; });
          if (g.tip) h += '<div class="kt-tip kt-g"><b>' + esc(g.tip[0]) + "</b><span>" + esc(g.tip[1]) + "</span></div>";
          h += '<p class="kt-fine">Texture isn\u2019t in LUTs: a LUT carries color only. Add grain and halation in Kinora or on top in your editor.</p>' +
            '<div class="kt-fb kt-g"><span>Was this helpful?</span><span style="display:flex;gap:6px"><button type="button" data-k="fb" data-v="up" aria-pressed="' + (fb[k] === "up") + '" aria-label="Helpful">' + I.thumb + '</button><button type="button" class="kt-down" data-k="fb" data-v="down" aria-pressed="' + (fb[k] === "down") + '" aria-label="Not helpful">' + I.thumb + "</button></span></div>" +
            '<button type="button" class="kt-btn kt-ghost kt-g kt-wide" data-k="export">' + I.cube + "Export a LUT</button></div>";
          sc.innerHTML = h; sc.scrollTop = 0;
          var bk = q(sc, "[data-k=back]"); if (bk) bk.focus({ preventScroll: true });
        }
        L.on(sc, "input", function (e) { if (e.target.id === "kt-hq") { query = e.target.value.trim().toLowerCase(); q(sc, ".kt-hl").innerHTML = list(); } });
        L.on(el, "click", function (e) {
          var b = e.target.closest("button"); if (!b) return; var k = b.dataset.k;
          if (k === "back") { if (cur && !direct) { var was = cur; hp("select"); home(was); } else back(); return; }
          if (b.dataset.topic) { hp("select"); direct = null; art(b.dataset.topic); return; }
          if (k === "copy") { var g = GUIDES[cur]; try { navigator.clipboard && navigator.clipboard.writeText(g.path.replace(/^macOS: /, "")).catch(function () {}); } catch (er) {} morph(L, b, 1500); hp("success"); toast("Copied LUT folder path"); return; }
          if (k === "fb") { var v = b.dataset.v; fb[cur] = fb[cur] === v ? null : v; qa(sc, "[data-k=fb]").forEach(function (x) { x.setAttribute("aria-pressed", String(fb[cur] === x.dataset.v)); }); hp("tick"); if (fb[cur]) toast(v === "up" ? "Thanks!" : "Thanks. We\u2019ll improve this guide"); return; }
          if (k === "export") { hp("select"); go("export", { look: "ci01" }); }
        });
        if (direct) art(direct); else home();
        return L.done;
      }
    });

    /* ======================================================================
       10. ACCOUNT (L5 sheet content)
       ====================================================================== */
    KP.register("account", {
      title: "Account", level: "L5",
      render: function () { return '<div class="kt-sheet kt-acc0"></div>'; },
      mount: function (root) {
        var L = life(), el = q(root, ".kt-acc0"); if (!el) return L.done;
        var mode = "in";
        function ui(anim) {
          var hd = '<header class="kt-shh"><div><p class="kt-eb">Account \u00b7 L5</p><h2>' + (ST.signedIn ? "You\u2019re signed in" : mode === "in" ? "Sign in" : "Create an account") + '</h2></div><button type="button" class="kt-ib kt-g" data-k="close" aria-label="Close">' + I.close + "</button></header>";
          var body;
          if (ST.signedIn) {
            body = '<div class="kt-acct kt-g"><i class="kt-av" aria-hidden="true">R</i><span style="min-width:0"><b>Rin Okafor</b><span>@rin.ok \u00b7 ' + esc(ST.email) + "</span></span></div>" +
              '<div class="kt-list kt-g"><div class="kt-row"><span class="kt-rt"><b>Plan</b><small>Your subscription tier</small></span><span class="kt-val">' + (ST.plan === "free" ? "Free" : PLANS[ST.plan].name) + '</span></div><button type="button" class="kt-row" data-k="plans"><span class="kt-rt"><b>Upgrade</b><small>Plus from $4.99 a month</small></span><span class="kt-chev">' + I.chev + "</span></button></div>" +
              '<p class="kt-fine">A plan lives on your Kinora account, so it works wherever you sign in.</p>' +
              '<button type="button" class="kt-btn kt-ghost kt-g kt-wide" data-k="out">' + mk("Sign out") + "</button>";
          } else {
            body = '<div class="kt-field"><label class="kt-flabel" for="kt-em">Email</label><input id="kt-em" class="kt-in" type="email" autocomplete="off" placeholder="you@example.com"></div>' +
              '<div class="kt-field"><label class="kt-flabel" for="kt-pw">Password</label><input id="kt-pw" class="kt-in" type="password" autocomplete="off" placeholder="' + (mode === "in" ? "Your password" : "At least 8 characters") + '"></div>' +
              '<button type="button" class="kt-btn kt-amber kt-wide" data-k="in">' + mk(mode === "in" ? "Sign in" : "Create account") + "</button>" +
              '<button type="button" class="kt-link" data-k="mode" style="align-self:center">' + (mode === "in" ? "New here? Create an account" : "Have an account? Sign in") + "</button>" +
              '<p class="kt-fine">Creating one is free and takes an email and a password. Prototype: nothing is sent anywhere.</p>';
          }
          el.innerHTML = hd + '<div class="' + (anim && !rm() ? "kt-swap " : "") + '" style="display:flex;flex-direction:column;gap:14px">' + body + "</div>";
        }
        L.on(el, "click", function (e) {
          var b = e.target.closest("button"); if (!b) return; var k = b.dataset.k;
          if (k === "close") { back(); return; }
          if (k === "plans") { hp("select"); go("paywall", { from: "account" }); return; }
          if (k === "out") { morph(L, b, 900); hp("success"); L.t(function () { ST.signedIn = false; mode = "in"; ui(true); toast("Signed out (prototype)"); }, rm() ? 50 : 650); return; }
          if (k === "mode") { mode = mode === "in" ? "up" : "in"; hp("select"); ui(true); return; }
          if (k === "in") {
            var em = q(el, "#kt-em"), pw = q(el, "#kt-pw"), ok = /^\S+@\S+\.\S+$/.test(em.value.trim()), ok2 = pw.value.length >= (mode === "in" ? 1 : 8);
            [[em, ok], [pw, ok2]].forEach(function (x) { x[0].classList.toggle("kt-bad", !x[1]); });
            if (!ok || !ok2) { hp("warning"); (ok ? pw : em).focus(); return; }
            progress(L, b, 900, function () { L.t(function () { ST.signedIn = true; ST.email = em.value.trim(); ui(true); toast(mode === "in" ? "Signed in (prototype)" : "Account created (prototype)"); }, rm() ? 50 : 500); });
          }
        });
        L.on(el, "input", function (e) { if (e.target.classList.contains("kt-bad")) e.target.classList.remove("kt-bad"); });
        ui(false);
        return L.done;
      }
    });

    /* ======================================================================
       11. ABOUT (L3)
       ====================================================================== */
    KP.register("about", {
      title: "About", level: "L3",
      render: function () {
        var acc = function (id, b, s, body) { return '<button type="button" class="kt-row" aria-expanded="false" aria-controls="kt-ab-' + id + '" data-k="acc"><span class="kt-rt"><b>' + b + "</b>" + (s ? "<small>" + s + "</small>" : "") + '</span><span class="kt-chev">' + I.chev + '</span></button><div class="kt-acc" id="kt-ab-' + id + '"><div><div class="kt-accb">' + body + "</div></div></div>"; };
        return '<div class="kt">' + bd(R("castle", "se03")) + '<div class="kt-sc">' + head3("", "About \u00b7 L3") +
          '<div class="kt-hero"><img src="' + esc(R("cellar", "ci01")) + '" alt="Oak casks in a cellar, rendered with K-1 Kinora Print"><span class="kt-lcd"><i>VER</i><b>1.0</b><i>PROTOTYPE</i></span></div>' +
          '<div class="kt-wm">KINORA <span>Darkroom</span></div><p class="kt-lede">Film looks for photo and video. Every graded photo in this prototype is a real render from Kinora\u2019s film engine.</p>' +
          '<div class="kt-list kt-g">' +
          acc("pr", "Privacy", "Your photos stay on your device", "<p>No. Develop, Shoot and exports run on your device, and your photos and video stay there. Look Lab is the exception: it sends the reference pictures you choose to Kinora\u2019s server to build the look. They aren\u2019t saved to your account.</p><p>For an account: your email, a scrambled (hashed) password, your plan and any LUTs you save. We count visits with a random ID and no tracking cookies.</p>") +
          acc("te", "Terms", "", '<p>LUTs and packs are for personal and commercial use in your own work; please don\u2019t resell or share the files.</p><button type="button" class="kt-link" data-k="terms" style="align-self:flex-start">Read the full terms</button>') +
          acc("re", "Refunds", "14 days for new subscriptions and packs", "<p><b>New subscription:</b> a full refund if you ask within 14 days of your first payment. Once per person.</p><p><b>Yearly renewal:</b> refundable within 7 days of the renewal.</p><p><b>Packs and Founder lifetime:</b> refundable within 14 days if you haven\u2019t downloaded the files.</p><p><b>iPhone app purchases:</b> Apple handles these.</p>") +
          acc("su", "Support", "support@kinorafilm.com", '<p>Email us and we\u2019ll reply within one business day on a paid plan and two on Free. Billing problems and locked accounts are answered the same business day.</p><div class="kt-path"><code>support@kinorafilm.com</code><button type="button" class="kt-btn kt-amber" data-k="copymail">' + mk("Copy") + "</button></div>") +
          acc("cr", "Credits", "Natural Earth, typefaces", "<p><b>Maps:</b> Made with Natural Earth. Free vector and raster map data @ naturalearthdata.com (public domain).</p><p><b>Type:</b> Inter, Instrument Serif, Barlow Condensed and Archivo, under the SIL Open Font License.</p><p><b>Photos:</b> sample scenes, graded by the Kinora film engine.</p>") +
          '</div><p class="kt-fine" style="text-align:center">\u00a9 Kinora \u00b7 Prototype build, not for distribution</p></div></div>';
      },
      mount: function (root) {
        var L = life(), el = q(root, ".kt"); if (!el) return L.done;
        L.on(el, "click", function (e) {
          var b = e.target.closest("button"); if (!b) return; var k = b.dataset.k;
          if (k === "back") { back(); return; }
          if (k === "acc") { var x = b.getAttribute("aria-expanded") !== "true"; b.setAttribute("aria-expanded", String(x)); q(el, "#" + b.getAttribute("aria-controls")).classList.toggle("kt-open", x); hp("select"); return; }
          if (k === "terms") { toast("Terms open on the web (prototype)"); return; }
          if (k === "copymail") { try { navigator.clipboard && navigator.clipboard.writeText("support@kinorafilm.com").catch(function () {}); } catch (er) {} morph(L, b, 1500); hp("success"); toast("Copied support@kinorafilm.com"); }
        });
        return L.done;
      }
    });

    /* ======================================================================
       12. DIARY (L3)
       ====================================================================== */
    var DIARY = [
      { day: "Today", time: "19:42", kind: "roll", title: "Kyoto trip", sub: "Shared roll \u00b7 24 frames \u00b7 4 shooters", look: "ci03", frames: [["neon", "ci03"], ["cellar", "ci03"], ["castle", "ci03"], ["dish", "ci03"], ["tallinn", "ci03"], ["concrete", "ci03"]] },
      { day: "Today", time: "18:05", kind: "edit", title: "Old town, low sun", img: "tallinn", look: "cf02", chg: [["ISO", "200", "400"], ["HAL", "20", "40%"], ["TEMP", "5500", "4800K"]] },
      { day: "Today", time: "09:12", kind: "export", title: "LUT for CapCut", img: "cellar", look: "ci01", chg: [["K-1", ".cube", "33\u00b3"]] },
      { day: "Yesterday", time: "21:10", kind: "roll", title: "Coast weekend", sub: "12 frames \u00b7 developed overnight", look: "ci02", frames: [["dunes-wide", "ci02"], ["dunes", "ci02"], ["lake", "ci02"], ["castle", "ci02"], ["dish", "ci02"], ["tallinn", "ci02"]] },
      { day: "Yesterday", time: "16:31", kind: "edit", title: "Still water", img: "lake", look: "cf04", chg: [["STR", "100", "80"], ["EXP", "0.00", "+0.30"]] },
      { day: "12 Nov", time: "22:48", kind: "lab", title: "Neon after rain", sub: "Look Lab \u00b7 from a reference", img: "neon", look: "nt06" },
      { day: "10 Nov", time: "13:20", kind: "roll", title: "Late lunch", sub: "6 frames", look: "cf02", frames: [["dish", "cf02"], ["cellar", "cf02"], ["concrete", "cf02"], ["lake", "cf02"], ["dunes", "cf02"], ["neon", "cf02"]] },
      { day: "3 Nov", time: "17:02", kind: "edit", title: "Ramp no. 4", img: "concrete", look: "bw01", chg: [["PUSH", "0", "+1EV"], ["ISO", "400", "1600"]] }
    ];
    KP.register("diary", {
      title: "Develop diary", level: "L3",
      render: function () {
        var rolls = DIARY.filter(function (d) { return d.kind === "roll"; });
        return '<div class="kt">' + bd(R("neon", "ci03")) + '<div class="kt-sc">' + head3("Develop <em>diary</em>", "Library \u00b7 L3") +
          '<div class="kt-stats"><div><span>Rolls</span><b>' + pad2(rolls.length) + '</b></div><div><span>Frames</span><b>' + (24 + 12 + 6) + '</b></div><div><span>Edits</span><b>' + pad2(DIARY.length - rolls.length) + "</b></div></div>" +
          segHTML("f", [["all", "All"], ["roll", "Rolls"], ["edit", "Edits"]], ST.dfilter || "all", "Show") +
          '<div class="kt-tline" role="list"></div><p class="kt-fine" style="text-align:center">Sample diary \u00b7 thumbnails are real Kinora renders</p></div></div>';
      },
      mount: function (root) {
        var L = life(), el = q(root, ".kt"); if (!el) return L.done;
        var tl = q(el, ".kt-tline"), open = {};
        function draw() {
          var f = ST.dfilter || "all", lastDay = null, h = "", i = 0;
          DIARY.forEach(function (d, idx) {
            if (f === "roll" && d.kind !== "roll") return; if (f === "edit" && d.kind === "roll") return;
            if (d.day !== lastDay) { h += '<p class="kt-day" role="presentation">' + esc(d.day) + "</p>"; lastDay = d.day; }
            var l = LK[d.look];
            if (d.kind === "roll") {
              var o = !!open[idx];
              h += '<div role="listitem"><button type="button" class="kt-ent kt-roll kt-g" style="--d:' + (i++) + '" data-roll="' + idx + '" aria-expanded="' + o + '"><span class="kt-ent-h"><img src="' + esc(R(d.frames[0][0], d.frames[0][1])) + '" alt=""><span class="kt-rt"><b>Developed \u201c' + esc(d.title) + '\u201d</b><small>' + esc(d.sub) + '</small></span><span class="kt-lcd"><b>' + d.time + "</b></span></span>" +
                '<span class="kt-chg"><span>' + esc(l.code) + "<i>\u00b7</i>" + esc(l.short) + "</span></span>" +
                (o ? '<span class="kt-strip">' + d.frames.map(function (fr, k) { return '<img style="--d:' + k + '" src="' + esc(R(fr[0], fr[1])) + '" alt="">'; }).join("") + "</span>" : "") + "</button></div>";
            } else {
              var lbl = d.kind === "lab" ? "Look Lab" : d.kind === "export" ? "Exported" : "Edited";
              h += '<div role="listitem"><button type="button" class="kt-ent kt-g" style="--d:' + (i++) + '" data-edit="' + idx + '"><span class="kt-ent-h"><img src="' + esc(R(d.img, d.look)) + '" alt=""><span class="kt-rt"><b>' + esc(lbl) + " \u00b7 " + esc(d.title) + "</b><small>" + esc(d.sub || (l.code + " " + l.name)) + '</small></span><span class="kt-lcd"><b>' + d.time + "</b></span></span>" +
                (d.chg ? '<span class="kt-chg">' + d.chg.map(function (c) { return "<span>" + esc(c[0]) + " " + esc(c[1]) + "<i>\u2192</i>" + esc(c[2]) + "</span>"; }).join("") + "</span>" : "") + "</button></div>";
            }
          });
          tl.innerHTML = h;
        }
        L.on(el, "click", function (e) {
          var b = e.target.closest("button"); if (!b) return;
          if (b.dataset.k === "back") { back(); return; }
          var seg = b.closest(".kt-seg"); if (seg && b.dataset.v) { if ((ST.dfilter || "all") === b.dataset.v) return; ST.dfilter = b.dataset.v; segSet(seg, b.dataset.v); hp("select"); draw(); return; }
          if (b.dataset.roll != null) { var i = +b.dataset.roll; open[i] = !open[i]; hp(open[i] ? "impact" : "select"); draw(); var nb = q(tl, '[data-roll="' + i + '"]'); if (nb) nb.focus({ preventScroll: true }); return; }
          if (b.dataset.edit != null) {
            var d = DIARY[+b.dataset.edit]; hp("select");
            if (d.kind === "export") go("export", { look: d.look, img: d.img }); else if (d.kind === "lab") go("looklab"); else go("develop", { img: d.img, look: d.look });
          }
        });
        radioKeys(L, el);
        draw();
        return L.done;
      }
    });
  }
})();
