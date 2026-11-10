// Dashboard languages: English (default) and Arabic (right to left).
// t("English text") returns the Arabic text when Arabic is on and a translation exists, otherwise the English text,
// so screens can be translated step by step. Placeholders: t("{n} jobs", { n: 3 }).
import { AR } from "./i18n-ar";

export type Lang = "en" | "ar";
const KEY = "ha_admin_lang";

function readLang(): Lang {
  try {
    return localStorage.getItem(KEY) === "ar" ? "ar" : "en";
  } catch {
    return "en";
  }
}

let current: Lang = readLang();
const listeners = new Set<(l: Lang) => void>();

/** Sets <html lang/dir> so the whole layout mirrors for Arabic. */
export function applyDocumentLang(lang: Lang = current) {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
}

export const getLang = () => current;
export const isRtl = () => current === "ar";

export function setLang(lang: Lang) {
  current = lang;
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    // private mode: the choice lasts for this visit only
  }
  applyDocumentLang(lang);
  listeners.forEach((fn) => fn(lang));
  // Reload so labels built once when a screen file loads (tabs, column titles) come back in the new language
  window.location.reload();
}

export function onLangChange(fn: (l: Lang) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function t(text: string, vars?: Record<string, string | number>): string {
  let out = current === "ar" ? AR[text] ?? text : text;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}

/** Same as t(); used by screens where a local variable is already called "t". */
export const tr = t;

/** Locale for dates and numbers in the current language (Arabic text, Latin digits for readability). */
export const dateLocale = () => (current === "ar" ? "ar-EG-u-nu-latn" : "en-GB");
