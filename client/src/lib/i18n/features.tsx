/**
 * Japanese labels for three features: recipe codes, lab time (ラボ時間) and
 * Shoot sounds. Each key has English and Japanese, shown together: English
 * first, or Japanese first when the browser's language is Japanese. This is
 * deliberately scoped to these components; a full app translation is a
 * separate project (docs/LAB.md, "Japanese labels").
 */
import type { ReactNode } from "react";
import { preferredLang } from "@/lib/firstrun";

export const STRINGS = {
  // recipe codes
  recipeCode: { en: "Recipe code", ja: "レシピコード" },
  copyCode: { en: "Copy code", ja: "コードをコピー" },
  copyLink: { en: "Copy link", ja: "リンクをコピー" },
  copied: { en: "Copied", ja: "コピーしました" },
  recipeCodeHint: { en: "Anyone with Kinora can paste it in Develop, or scan the card's QR code, to get this look.", ja: "Kinoraの現像画面に貼り付けるか、カードのQRコードを読み取ると、このルックが使えます。" },
  pasteRecipe: { en: "Paste recipe code", ja: "レシピコードを貼り付け" },
  pasteHint: { en: "A recipe code is a short code from a Kinora recipe card or link. It sets the look, Print Lab, grade, texture and skin; your crop stays.", ja: "レシピカードやリンクの短いコードです。ルック、プリントラボ、グレード、質感、肌の設定が入ります。トリミングはそのまま。" },
  apply: { en: "Apply", ja: "適用" },
  fromClipboard: { en: "From clipboard", ja: "クリップボードから" },
  cancel: { en: "Cancel", ja: "キャンセル" },
  codeFormat: { en: "That doesn't look like a Kinora recipe code. Codes start with K1 and look like K1AXRva3lv…", ja: "Kinoraのレシピコードではないようです。コードは K1 で始まります。" },
  codeChecksum: { en: "That code is incomplete or mistyped. Copy it again, all of it, and paste it here.", ja: "コードが途中で切れているか、打ち間違いがあります。もう一度すべてコピーして貼り付けてください。" },
  codeVersion: { en: "That code was made with a newer Kinora. Update the app, then try it again.", ja: "新しいバージョンのKinoraで作られたコードです。アプリを更新してからお試しください。" },
  codeLook: { en: "That code is for a look this version of Kinora doesn't have yet. Update the app, then try it again.", ja: "このバージョンにはまだないルックのコードです。アプリを更新してからお試しください。" },
  // lab time
  labTime: { en: "Lab time", ja: "ラボ時間" },
  labNow: { en: "Now", ja: "今すぐ" },
  lab1h: { en: "1 hour", ja: "1時間" },
  labOvernight: { en: "Overnight", ja: "翌朝" },
  labNote1h: { en: "When the roll is finished it spends an hour at the lab before you see it.", ja: "撮り終えたフィルムは1時間ラボで現像されます。" },
  labNoteOvernight: { en: "When the roll is finished it's ready at 7:00 the next morning.", ja: "撮り終えたフィルムは翌朝7時に仕上がります。" },
  labFree: { en: "Free, and you can develop it early any time.", ja: "無料。いつでも早めに現像できます。" },
  inTheLab: { en: "Your roll is in the lab", ja: "ラボで現像中" },
  stillShooting: { en: "Still in the camera", ja: "撮影中" },
  tellMe: { en: "Tell me when it's ready", ja: "仕上がったら知らせる" },
  labSettings: { en: "Lab settings", ja: "ラボ設定" },
  developNow: { en: "Develop now", ja: "今すぐ現像" },
  developNowNote: { en: "Changed your mind? Develop the roll now. It's free, always.", ja: "気が変わったら、今すぐ現像できます。いつでも無料です。" },
  backFromLab: { en: "Back from the lab", ja: "現像済み" },
  // sounds
  shutterSounds: { en: "Shutter sounds", ja: "シャッター音" },
  soundOff: { en: "Off", ja: "オフ" },
  soundHaptics: { en: "Haptics only", ja: "振動のみ" },
  soundQuiet: { en: "Quiet", ja: "静音" },
  soundNormal: { en: "Normal", ja: "標準" },
  soundOffNote: { en: "No sound, no vibration.", ja: "音も振動もなし。" },
  soundHapticsNote: { en: "Silent; a vibration where the phone supports it.", ja: "無音。対応端末では振動します。" },
  soundQuietNote: { en: "A soft shutter click. The default.", ja: "小さなシャッター音(初期設定)。" },
  soundNormalNote: { en: "A fuller shutter, film advance and rewind.", ja: "シャッター、巻き上げ、巻き戻しの音。" },
  silentSwitch: { en: "Your phone's silent switch and volume apply too.", ja: "本体の消音モードと音量も反映されます。" },
} as const;
export type StringKey = keyof typeof STRINGS;

/** True when the browser's first language is Japanese: Japanese is shown first. */
/** Japanese first when the person chose it in onboarding, else when the browser is Japanese. */
export const prefersJapanese = () => preferredLang() === "ja";

/** Plain text, both languages: "Lab time · ラボ時間" (or the other way round for Japanese browsers). */
export function tr(k: StringKey, sep = " · "): string {
  const s = STRINGS[k];
  return prefersJapanese() ? `${s.ja}${sep}${s.en}` : `${s.en}${sep}${s.ja}`;
}
/** Just one language. */
export const en = (k: StringKey) => STRINGS[k].en;

/** Both languages: the first in full, the second smaller and quieter. */
export function Bi({ k, className = "ml-2 opacity-60", block = false }: { k: StringKey; className?: string; block?: boolean }): ReactNode {
  const s = STRINGS[k], ja = prefersJapanese();
  const second = ja ? <span lang="en" className={className}>{s.en}</span> : <span lang="ja" className={className}>{s.ja}</span>;
  return block
    ? <>{ja ? <span lang="ja">{s.ja}</span> : s.en}<span className="block">{second}</span></>
    : <>{ja ? <span lang="ja">{s.ja}</span> : s.en}{second}</>;
}
