import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, Link2, X } from "lucide-react";
import type { CustomLut, LabParams } from "@/lib/lab/pipeline";
import { compareEngine, type CompareLook, type ComparePhoto } from "@/lib/lab/compare";
import { CARD_SIZES, recipeCardPng, recipeFileName, recipeFor, type CardSize } from "@/lib/lab/recipe";
import { canEncode, encodeRecipe, recipeBaseline, recipeLink } from "@/lib/lab/recipecode";
import { Bi, STRINGS, tr } from "@/lib/i18n/features";
import { writeKinora } from "@/lib/lab/lookfile";
import { lastLogSpace } from "@/lib/lab/logexport";
import { download, slug } from "@/lib/lab/looklib";
import { betaStep } from "@/lib/beta";

const CARD_EDGE = 1080;
const SIZE_KEY = "kinora.recipe.size";

/**
 * Recipe card: what's inside a look or an edit, as a picture to share
 * (4:5 post or 9:16 story), optionally with the .kinora file alongside.
 */
export function RecipeSheet({ name, params, custom, kind, photo, onClose, category, origin }: {
  name: string; params: LabParams; custom: CustomLut | null; kind: "builtin" | "saved" | "edit";
  /** The photo the before/after is made from. */
  photo: ComparePhoto; onClose: () => void; category?: string; origin?: string;
}) {
  const [size, setSize] = useState<CardSize>(() => { try { return localStorage.getItem(SIZE_KEY) === "story" ? "story" : "post"; } catch { return "post"; } });
  const [withFile, setWithFile] = useState(false);
  const [preview, setPreview] = useState<{ url: string; blob: Blob; size: CardSize } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const recipe = useMemo(() => recipeFor(name, params, kind), [name, params, kind]);
  // The short code for this look and its settings (Kinora looks only; an imported LUT can't travel as text)
  const code = useMemo(() => {
    if (!canEncode(params)) return null;
    try { return encodeRecipe(kind === "builtin" ? recipeBaseline(params.look) : params); } catch { return null; }
  }, [params, kind]);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const copy = async (what: "code" | "link") => {
    if (!code) return;
    const text = what === "code" ? code : recipeLink(code);
    try { await navigator.clipboard.writeText(text); }
    catch {
      // clipboard blocked (http, old browser): select it so it can be copied by hand
      const el = document.querySelector<HTMLInputElement>("[data-testid=recipe-code]"); el?.select();
    }
    setCopied(what); setTimeout(() => setCopied(c => (c === what ? null : c)), 1800);
  };
  const look: CompareLook = useMemo(() => ({ key: `recipe:${kind}:${name}`, name, params, custom }), [kind, name, params, custom]);

  useEffect(() => {
    let alive = true, made: string | null = null;
    setPreview(p => (p && p.size === size ? p : null));
    (async () => {
      try {
        const eng = compareEngine();
        const [before, after] = await Promise.all([eng.render(null, photo, CARD_EDGE, false), eng.render(look, photo, CARD_EDGE, false)]);
        const blob = await recipeCardPng(recipe, before, after, size, code);
        if (!alive) return;
        made = URL.createObjectURL(blob);
        setPreview({ url: made, blob, size });
      } catch (e) { if (alive) setStatus((e as Error).message || "The card couldn't be drawn."); }
    })();
    return () => { alive = false; if (made) setTimeout(() => URL.revokeObjectURL(made!), 1000); };
  }, [recipe, look, photo, size, code]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const pick = (s: CardSize) => { setSize(s); try { localStorage.setItem(SIZE_KEY, s); } catch { /* per visit */ } };
  const save = async () => {
    if (!preview || preview.size !== size) return;
    setBusy(true); setStatus(null);
    try {
      await download(preview.blob, recipeFileName(slug(name), size));
      betaStep("recipe_card");
      if (withFile) await download(new Blob([writeKinora({ name, params, custom, category, origin }, lastLogSpace().id)], { type: "application/json" }), `${slug(name)}.kinora`);
      setStatus(withFile ? "Recipe card and .kinora file saved." : "Recipe card saved.");
    } catch (e) { setStatus((e as Error).message || "Saving failed. Try again."); }
    finally { setBusy(false); }
  };
  const { w, h } = CARD_SIZES[size];

  return (
    <div className="looks-overlay rc-overlay" onClick={onClose}>
      <div className="looks-panel rc-panel" role="dialog" aria-modal="true" aria-label={`Recipe card for ${name}`} onClick={e => e.stopPropagation()} data-testid="recipe-sheet">
        <div className="looks-panel-top">
          <h3>Recipe card</h3>
          <button type="button" className="looks-icon" onClick={onClose} aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        <p className="looks-panel-note">What's inside {name}: film, grade, texture and skin, with a before and after. Share it as a picture.</p>
        <div className="rc-preview" style={{ aspectRatio: `${w} / ${h}`, width: `min(100%, calc(50vh * ${w} / ${h}))` }}>
          {preview && preview.size === size
            ? <img src={preview.url} alt={`Recipe card for ${name}: ${recipe.film.map(r => r.join(" ")).join(", ")}`} data-testid="recipe-preview" />
            : <span className="looks-card-wait" aria-label="Drawing the card" role="img" />}
        </div>
        <div className="rc-sizes" role="radiogroup" aria-label="Card size">
          {(Object.keys(CARD_SIZES) as CardSize[]).map(s => (
            <button key={s} type="button" role="radio" aria-checked={size === s} className={`looks-chip ${size === s ? "on" : ""}`} onClick={() => pick(s)} data-testid={`recipe-size-${s}`}>
              {CARD_SIZES[s].label}<span>{CARD_SIZES[s].w}×{CARD_SIZES[s].h}</span>
            </button>
          ))}
        </div>
        {code ? (
          <div className="rc-code" data-testid="recipe-code-row">
            <span className="rc-code-label"><Bi k="recipeCode" className="" /></span>
            <input readOnly value={code} aria-label={tr("recipeCode")} data-testid="recipe-code" onFocus={e => e.currentTarget.select()} />
            <div className="rc-code-actions">
              <button type="button" className="looks-btn" onClick={() => copy("code")} data-testid="recipe-copy-code">
                {copied === "code" ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />} {copied === "code" ? STRINGS.copied.en : STRINGS.copyCode.en}<span lang="ja" className="text-xs opacity-60">{copied === "code" ? STRINGS.copied.ja : STRINGS.copyCode.ja}</span>
              </button>
              <button type="button" className="looks-btn" onClick={() => copy("link")} data-testid="recipe-copy-link">
                {copied === "link" ? <Check className="h-4 w-4" aria-hidden /> : <Link2 className="h-4 w-4" aria-hidden />} {copied === "link" ? STRINGS.copied.en : STRINGS.copyLink.en}<span lang="ja" className="text-xs opacity-60">{copied === "link" ? STRINGS.copied.ja : STRINGS.copyLink.ja}</span>
              </button>
            </div>
            <small>{STRINGS.recipeCodeHint.en}<span lang="ja" className="block">{STRINGS.recipeCodeHint.ja}</span></small>
          </div>
        ) : (
          <p className="looks-panel-note" data-testid="recipe-no-code">This look is built on an imported or matched LUT, so it has no recipe code. Save the .kinora file to share it.</p>
        )}
        <label className="rc-check">
          <input type="checkbox" checked={withFile} onChange={e => setWithFile(e.target.checked)} data-testid="recipe-with-kinora" />
          <span>Also save the .kinora file<small>So whoever gets the card can open the look in Kinora.</small></span>
        </label>
        <button type="button" className="looks-btn primary rc-save" disabled={busy || !preview || preview.size !== size} onClick={save} data-testid="recipe-save">
          <Download className="h-4 w-4" aria-hidden /> {busy ? "Saving…" : !preview || preview.size !== size ? "Drawing the card…" : "Save card (PNG)"}
        </button>
        {status && <p className="looks-status" role="status">{status}</p>}
      </div>
    </div>
  );
}
