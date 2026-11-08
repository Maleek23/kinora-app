/**
 * Compare: looks side by side across many photos. One shared WebGL renderer
 * draws every cell (look + texture, with the headroom LUT for leaks), one at a
 * time; baked LUTs, decoded photos and finished cells are cached, the small
 * grid cells across visits too (in the thumbnail database).
 */
import { LabRenderer } from "./renderer";
import { DEFAULT_PARAMS, LOOKS, bakeHeadLut, bakeLut, needsHeadLut, pickLook, type CustomLut, type LabParams } from "./pipeline";
import { textureState } from "./texture";
import { gallery, library, type SavedLook } from "./gallery";
import { lookKey, renderThumb, thumbCache, toPixels } from "./looklib";

// ---------------------------------------------------------------- sample photos

export interface SampleCredit { author: string; license: string; licenseUrl?: string; source: string }
export interface SamplePhoto { id: string; name: string; url: string; alt: string; credit: SampleCredit }

const TOS: SampleCredit = { author: "Blender Foundation (Tears of Steel)", license: "CC BY 3.0", licenseUrl: "https://creativecommons.org/licenses/by/3.0/", source: "https://mango.blender.org" };
const PIXLS: SampleCredit = { author: "raw.pixls.us contributor", license: "CC0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", source: "https://raw.pixls.us" };
const CC_BY_2 = "https://creativecommons.org/licenses/by/2.0/";
const CC0 = "https://creativecommons.org/publicdomain/zero/1.0/";

/** Photos Kinora ships for comparing looks: every one CC0, public domain or CC BY (credited on the page). */
export const SAMPLE_PHOTOS: SamplePhoto[] = [
  { id: "closeup", name: "Close-up", url: "/media/landing/src-closeup-1280.webp", alt: "Close-up of a woman's face against blurred green trees", credit: TOS },
  { id: "kuria", name: "Daylight portrait", url: "/media/compare/portrait-deep-woman-kuria-daylight-1280.jpg", alt: "Portrait of a Kenyan woman in open shade", credit: { author: "Angela Sevin", license: "CC BY 2.0", licenseUrl: CC_BY_2, source: "https://commons.wikimedia.org/wiki/File:Kenyan_woman_(Kuria_tribe).jpg" } },
  { id: "redhead", name: "Fair skin", url: "/media/compare/portrait-veryfair-redhead-daylight-1280.jpg", alt: "Portrait of a red-haired woman in soft daylight", credit: { author: "dusdin, cropped by Gridge", license: "CC BY 2.0", licenseUrl: CC_BY_2, source: "https://commons.wikimedia.org/wiki/File:Woman_redhead_natural_portrait_1.jpg" } },
  { id: "studio", name: "Studio", url: "/media/compare/portrait-deep-man-studio-red-1280.jpg", alt: "Studio portrait of a man against a red backdrop", credit: { author: "Kojo Soboh", license: "CC0", licenseUrl: CC0, source: "https://commons.wikimedia.org/wiki/File:Kojo_Soboh.jpg" } },
  { id: "canal", name: "Street", url: "/media/landing/src-canal-1280.webp", alt: "A man walking past canal houses and a red car", credit: TOS },
  { id: "neon", name: "Night neon", url: "/media/compare/night-hongkong-neon-street-1280.jpg", alt: "A Hong Kong street at night under neon signs", credit: { author: "Wilfredor", license: "CC0", licenseUrl: CC0, source: "https://commons.wikimedia.org/wiki/File:Hong_Kong_night_street.jpg" } },
  { id: "food", name: "Food", url: "/media/compare/food-fish-dish-restaurant-1280.jpg", alt: "A fish dish on a restaurant table under warm light", credit: { author: "Prayitno", license: "CC BY 2.0", licenseUrl: CC_BY_2, source: "https://commons.wikimedia.org/wiki/File:Chef%27s_special_fish_dish_at_a_restaurant.jpg" } },
  { id: "tallinn", name: "Old town", url: "/media/landing/raw-tallinn-before-1280.jpg", alt: "Tallinn's old town from above: red roofs, a church spire and the sea", credit: PIXLS },
  { id: "dunes", name: "Dunes", url: "/media/landing/raw-dunes-before-1280.jpg", alt: "A sandy path through dune grass toward the sea under evening clouds", credit: PIXLS },
  { id: "concrete", name: "Concrete", url: "/media/compare/architecture-brutalist-concrete-ramp-1280.jpg", alt: "A curving concrete parking ramp under an overcast sky", credit: { author: "seier+seier", license: "CC BY 2.0", licenseUrl: CC_BY_2, source: "https://commons.wikimedia.org/wiki/File:1972_copenhagen_brutalism,_concrete_parking_ramp,_glostrup,_denmark_(4732736908).jpg" } },
];

// ---------------------------------------------------------------- photos and looks

export interface ComparePhoto {
  key: string; name: string; alt: string;
  src: Blob | string;
  /** The photo's own source settings (unbake, gain, exposure, gamut). */
  base: Partial<LabParams>;
  galleryId?: string;
  sample?: SamplePhoto;
}
export interface CompareLook { key: string; name: string; params: LabParams; custom: CustomLut | null; saved?: SavedLook }

export const MAX_LOOKS = 6;

export async function userPhotos(limit = 6): Promise<ComparePhoto[]> {
  const list = (await gallery.list()).filter(i => i.blob.type.startsWith("image/")).slice(0, limit);
  return list.map(i => {
    const { unbake, sourceGain, exposure, sourceGamut } = i.params;
    return { key: `photo:${i.id}`, name: i.name, alt: i.name, src: i.blob, galleryId: i.id, base: { unbake, sourceGain, exposure, ...(sourceGamut ? { sourceGamut } : {}) } };
  });
}
export const samplePhotos = (): ComparePhoto[] => SAMPLE_PHOTOS.map(s => ({ key: `sample:${s.id}`, name: s.name, alt: s.alt, src: s.url, base: { unbake: 0 }, sample: s }));

/** Every look the user can compare: their saved looks, then Kinora's. */
export async function allLooks(): Promise<CompareLook[]> {
  const saved = await library.list().catch(() => [] as SavedLook[]);
  return [
    ...saved.map(l => ({ key: lookKey.saved(l.id), name: l.name, params: { ...DEFAULT_PARAMS, ...l.params }, custom: l.custom ?? null, saved: l })),
    ...LOOKS.map(l => ({ key: lookKey.builtin(l.id), name: l.name, params: { ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, l.id) } as LabParams, custom: null })),
  ];
}

/** The look on this photo: the look's grade and texture, the photo's own source settings. */
export function paramsOn(look: CompareLook, photo: ComparePhoto): LabParams {
  const { aspect: _a, ...grade } = look.params;
  return { ...DEFAULT_PARAMS, ...grade, ...photo.base } as LabParams;
}

/** Put a sample photo in the user's gallery so Develop can open it. */
export async function galleryIdFor(photo: ComparePhoto): Promise<string> {
  if (photo.galleryId) return photo.galleryId;
  const blob = await (await fetch(photo.src as string)).blob();
  const id = `${Date.now()}-0-${Math.random().toString(36).slice(2, 7)}`;
  await gallery.put({ id, name: `${photo.name} (sample)`, created: Date.now(), blob, params: { ...DEFAULT_PARAMS, unbake: 0 } });
  return id;
}

// ---------------------------------------------------------------- rendering

/** A still from a clip (a second in, or its middle when shorter), for cards and comparisons of video. */
async function videoFrame(blob: Blob): Promise<ImageBitmap> {
  const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "auto";
  const url = URL.createObjectURL(blob); v.src = url;
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error("The clip couldn't be read.")); });
    v.currentTime = Math.min(1, (v.duration || 0) / 2);
    await new Promise(res => { v.onseeked = res; setTimeout(res, 3000); });
    return await createImageBitmap(v);
  } finally { URL.revokeObjectURL(url); }
}

/** The photo a look is shown on in the Looks page (its "Shown on" choice), as a compare photo. */
export async function previewPhotoFor(pick: string | null): Promise<ComparePhoto> {
  if (pick && pick !== "sample") {
    const hit = (await userPhotos(50)).find(p => p.galleryId === pick);
    if (hit) return hit;
  }
  return samplePhotos().find(p => p.key === "sample:kuria") ?? samplePhotos()[0];
}

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
export const GRID_EDGE = 480;
const CACHE_V = "cmp1";

class Engine {
  private r: LabRenderer | null | undefined;
  private bitmaps = new Map<string, Promise<ImageBitmap>>();
  private luts = new Map<string, { lut: Float32Array; head: Float32Array | null }>();
  private urls = new Map<string, string>();
  private chain: Promise<unknown> = Promise.resolve();
  private out = document.createElement("canvas");

  private renderer(): LabRenderer | null {
    if (this.r !== undefined) return this.r;
    try { this.r = new LabRenderer(document.createElement("canvas")); } catch { this.r = null; }
    return this.r;
  }
  private bitmap(photo: ComparePhoto, edge: number): Promise<ImageBitmap> {
    const k = `${photo.key}|${edge}`;
    let b = this.bitmaps.get(k);
    if (!b) {
      b = (async () => {
        const blob = typeof photo.src === "string" ? await (await fetch(photo.src)).blob() : photo.src;
        const full = blob.type.startsWith("video/") ? await videoFrame(blob) : await createImageBitmap(blob, { imageOrientation: "from-image" } as ImageBitmapOptions);
        const s = Math.min(1, edge / Math.max(full.width, full.height));
        if (s === 1) return full;
        const small = await createImageBitmap(full, { resizeWidth: Math.round(full.width * s), resizeHeight: Math.round(full.height * s), resizeQuality: "high" });
        full.close?.();
        return small;
      })();
      b.catch(() => this.bitmaps.delete(k));
      this.bitmaps.set(k, b);
    }
    return b;
  }
  private lutFor(p: LabParams, custom: CustomLut | null, sig: string) {
    let l = this.luts.get(sig);
    if (!l) { l = { lut: bakeLut(p, custom, 33), head: needsHeadLut(p) ? bakeHeadLut(p, custom, 33) : null }; this.luts.set(sig, l); }
    return l;
  }

  /** The cache key of one cell: look (by content, so an edited saved look re-renders), photo and size. */
  key(look: CompareLook | null, photo: ComparePhoto, edge: number) {
    const lk = look ? `${look.key}:${hash(JSON.stringify(look.params) + (look.custom ? hash(look.custom.data.length + look.custom.title) : ""))}` : "orig";
    return `${CACHE_V}|${lk}|${photo.key}|${hash(JSON.stringify(photo.base))}|${edge}`;
  }
  cached(look: CompareLook | null, photo: ComparePhoto, edge: number) { return this.urls.get(this.key(look, photo, edge)); }

  /** One cell as an image URL: the photo through the look (null = the original). Serialized on one GL context. */
  render(look: CompareLook | null, photo: ComparePhoto, edge: number, persist = edge <= GRID_EDGE): Promise<string> {
    const key = this.key(look, photo, edge);
    const hit = this.urls.get(key);
    if (hit) return Promise.resolve(hit);
    const job = this.chain.then(async () => {
      const again = this.urls.get(key); if (again) return again;
      if (persist) { const stored = await thumbCache.get(key); if (stored) { this.urls.set(key, stored); return stored; } }
      const bmp = await this.bitmap(photo, edge);
      const w = bmp.width, h = bmp.height;
      const c = this.out; c.width = w; c.height = h;
      const ctx = c.getContext("2d")!;
      const r = look ? this.renderer() : null;
      if (!look) ctx.drawImage(bmp, 0, 0, w, h);
      else if (r) {
        const p = paramsOn(look, photo);
        const l = this.lutFor(p, look.custom, (([, lk, , bh]) => `${lk}|${bh}`)(key.split("|")));
        r.setImage(bmp, w, h);
        r.setLut(l.lut, 33, l.head ? { data: l.head, size: 33 } : null);
        r.render({ ...textureState(p), seed: 7, clipSeed: 7, crop: [0, 0, 1, 1], device: null, outScale: 1 }, w, h);
        ctx.drawImage(r.canvas, 0, 0, w, h);
      } else {
        // no WebGL: colour only, on the CPU
        const img = new Image(); img.src = renderThumb(await toPixels(photo.src, edge), paramsOn(look, photo), look.custom);
        await img.decode(); ctx.drawImage(img, 0, 0, w, h);
      }
      const url = persist ? c.toDataURL("image/jpeg", 0.84) : URL.createObjectURL(await new Promise<Blob>(res => c.toBlob(b => res(b!), "image/jpeg", 0.9)));
      this.urls.set(key, url);
      if (persist) thumbCache.put(key, url);
      // give the page a frame between cells
      await new Promise(res => setTimeout(res, 0));
      return url;
    });
    this.chain = job.catch(() => undefined);
    return job;
  }
}

let engine: Engine | null = null;
export const compareEngine = () => (engine ??= new Engine());
