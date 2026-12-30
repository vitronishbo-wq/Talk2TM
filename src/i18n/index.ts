import { pt } from './locales/pt';
import { resolveIsoFromTimeZone } from '../utils/phone';
import {
  GLOBAL_FALLBACK_LOCALE,
  LOCALE_REGISTRY,
  SUPPORTED_LOCALES,
  type LanguagePreference,
  type SupportedLocale,
  type TranslationDictionary,
  type TranslationKey,
  type TranslationParams,
} from './types';

export {
  GLOBAL_FALLBACK_LOCALE,
  LOCALE_REGISTRY,
  SUPPORTED_LOCALES,
  type LanguagePreference,
  type LocaleDescriptor,
  type SupportedLocale,
  type TranslationDictionary,
  type TranslationKey,
  type TranslationParams,
} from './types';

const dictionaries: Partial<Record<SupportedLocale, TranslationDictionary>> = {
  pt,
};

const pendingLoads = new Map<SupportedLocale, Promise<TranslationDictionary>>();
const displayNamesCache = new Map<string, Intl.DisplayNames | null>();
const listeners = new Set<(locale: SupportedLocale) => void>();

let currentPreference: LanguagePreference = 'auto';
let activeLocale: SupportedLocale = GLOBAL_FALLBACK_LOCALE;
let prefetchScheduled = false;

const COUNTRY_ISO_TO_LOCALE: Record<string, SupportedLocale> = {
  // Lusófonos
  AO: 'pt', PT: 'pt', BR: 'pt', MZ: 'pt', CV: 'pt', ST: 'pt', GW: 'pt', TL: 'pt', MO: 'pt',
  // Francófonos
  FR: 'fr', SN: 'fr', CI: 'fr', CD: 'fr', CG: 'fr', GA: 'fr', GN: 'fr', ML: 'fr', BF: 'fr',
  NE: 'fr', TG: 'fr', BJ: 'fr', TD: 'fr', CF: 'fr', BI: 'fr', RW: 'fr', DJ: 'fr', KM: 'fr',
  MG: 'fr', MC: 'fr', MA: 'fr', DZ: 'fr', TN: 'fr', HT: 'fr', RE: 'fr', YT: 'fr', GP: 'fr',
  MQ: 'fr', GF: 'fr', NC: 'fr', PF: 'fr',
  // Hispanófonos
  ES: 'es', MX: 'es', AR: 'es', CO: 'es', CL: 'es', PE: 'es', VE: 'es', EC: 'es', GT: 'es',
  CU: 'es', BO: 'es', DO: 'es', HN: 'es', PY: 'es', SV: 'es', NI: 'es', CR: 'es', PA: 'es',
  UY: 'es', GQ: 'es', PR: 'es',
  // Anglófonos
  US: 'en', GB: 'en', IE: 'en', AU: 'en', NZ: 'en', ZA: 'en', NG: 'en', KE: 'en', GH: 'en',
  UG: 'en', TZ: 'en', ZM: 'en', ZW: 'en', BW: 'en', NA: 'en', MW: 'en', JM: 'en', TT: 'en',
  BB: 'en', BS: 'en', BM: 'en', SG: 'en', IN: 'en', PH: 'en', HK: 'en', NF: 'en',
  GG: 'en', JE: 'en', IM: 'en', SH: 'en',
};

const MULTILINGUAL_COUNTRY_LOCALES: Record<string, { allowed: readonly SupportedLocale[]; fallback?: SupportedLocale }> = {
  CA: { allowed: ['fr', 'en'], fallback: 'en' },
  BE: { allowed: ['fr', 'en'], fallback: 'fr' },
  CH: { allowed: ['fr', 'en'] },
  LU: { allowed: ['fr', 'pt', 'en'], fallback: 'fr' },
  CM: { allowed: ['fr', 'en'], fallback: 'fr' },
  MU: { allowed: ['fr', 'en'], fallback: 'en' },
};

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export function normalizeLanguagePreference(value: unknown): LanguagePreference {
  if (value === 'auto') return 'auto';
  if (isSupportedLocale(value)) return value;
  return 'auto';
}

export function matchSupportedLocaleTag(tag: unknown): SupportedLocale | null {
  if (typeof tag !== 'string') return null;
  const clean = tag.trim().toLowerCase().replace(/_/g, '-');
  if (!clean) return null;
  const base = clean.split('-')[0];
  return isSupportedLocale(base) ? base : null;
}

function extractRegionFromLocaleTag(tag: unknown): string | null {
  if (typeof tag !== 'string') return null;
  const match = tag.trim().match(/[-_]([A-Za-z]{2})\b/);
  return match ? match[1].toUpperCase() : null;
}

function resolveCandidateTag(tag: string): SupportedLocale | null {
  const base = matchSupportedLocaleTag(tag);
  if (base === 'en') {
    const region = extractRegionFromLocaleTag(tag);
    if (region && COUNTRY_ISO_TO_LOCALE[region] && COUNTRY_ISO_TO_LOCALE[region] !== 'en') {
      return COUNTRY_ISO_TO_LOCALE[region];
    }
  }
  return base;
}

/**
 * Detecta o idioma padrão pela localização IANA (sem GPS/custos) + idioma/subtag do navegador,
 * com fallback global final em Português ('pt').
 */
export function detectSystemLocale(overrides?: {
  timeZone?: string;
  languages?: readonly string[];
  language?: string;
}): SupportedLocale {
  const candidates: string[] = [];

  if (overrides) {
    if (Array.isArray(overrides.languages)) candidates.push(...overrides.languages);
    if (overrides.language) candidates.push(overrides.language);
  } else if (typeof navigator !== 'undefined') {
    if (Array.isArray(navigator.languages)) candidates.push(...navigator.languages);
    if (navigator.language) candidates.push(navigator.language);
  }

  // 1. Fuso IANA explícito (ou do sistema em runtime): resolve região física antes de 'en-US' genérico
  const timeZone = overrides ? overrides.timeZone : undefined;
  const tzIso = overrides ? (timeZone ? resolveIsoFromTimeZone(timeZone) : undefined) : resolveIsoFromTimeZone();

  if (tzIso) {
    const multi = MULTILINGUAL_COUNTRY_LOCALES[tzIso];
    if (multi) {
      for (const tag of candidates) {
        const matched = matchSupportedLocaleTag(tag);
        if (matched && multi.allowed.includes(matched)) {
          return matched;
        }
      }
      if (multi.fallback) return multi.fallback;
    } else if (COUNTRY_ISO_TO_LOCALE[tzIso]) {
      return COUNTRY_ISO_TO_LOCALE[tzIso];
    }
  }

  // 2. Desempate por idioma/subtag do navegador (UTC, inválido, países fora das 4 línguas ou testes sem fuso)
  for (const tag of candidates) {
    const matched = resolveCandidateTag(tag);
    if (matched) return matched;
  }

  return GLOBAL_FALLBACK_LOCALE;
}

/**
 * Resolve o idioma efetivo com prioridade absoluta:
 * preferência manual explícita > localização/sistema > fallback global ('pt').
 */
export function resolveEffectiveLocale(
  preference: LanguagePreference = 'auto',
  overrides?: { timeZone?: string; languages?: readonly string[]; language?: string }
): SupportedLocale {
  if (preference !== 'auto' && isSupportedLocale(preference)) {
    return preference;
  }
  return detectSystemLocale(overrides);
}

export function registerLocaleDictionary(locale: SupportedLocale, dict: TranslationDictionary): void {
  dictionaries[locale] = dict;
}

export async function loadLocaleDictionary(locale: SupportedLocale): Promise<TranslationDictionary> {
  const existing = dictionaries[locale];
  if (existing) return existing;

  const inflight = pendingLoads.get(locale);
  if (inflight) return inflight;

  const loader = (async () => {
    try {
      let loaded: TranslationDictionary;
      switch (locale) {
        case 'en': {
          const mod = await import('./locales/en');
          loaded = mod.en;
          break;
        }
        case 'fr': {
          const mod = await import('./locales/fr');
          loaded = mod.fr;
          break;
        }
        case 'es': {
          const mod = await import('./locales/es');
          loaded = mod.es;
          break;
        }
        case 'pt':
        default: {
          loaded = pt;
          break;
        }
      }
      dictionaries[locale] = loaded;
      return loaded;
    } catch (err) {
      console.warn(`[i18n] Falha ao carregar dicionário "${locale}", usando fallback "pt":`, err);
      return pt;
    } finally {
      pendingLoads.delete(locale);
    }
  })();

  pendingLoads.set(locale, loader);
  return loader;
}

function syncDocumentLang(locale: SupportedLocale): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = LOCALE_REGISTRY[locale].intlTag;
  }
}

export async function initI18n(
  preference: LanguagePreference = 'auto',
  overrides?: { timeZone?: string; languages?: readonly string[]; language?: string }
): Promise<SupportedLocale> {
  currentPreference = normalizeLanguagePreference(preference);
  const resolved = resolveEffectiveLocale(currentPreference, overrides);
  await loadLocaleDictionary(resolved);
  activeLocale = resolved;
  syncDocumentLang(activeLocale);
  return activeLocale;
}

export async function setAppLocale(preference: LanguagePreference): Promise<SupportedLocale> {
  currentPreference = normalizeLanguagePreference(preference);
  const resolved = resolveEffectiveLocale(currentPreference);
  await loadLocaleDictionary(resolved);
  const changed = resolved !== activeLocale;
  activeLocale = resolved;
  syncDocumentLang(activeLocale);
  if (changed) {
    for (const cb of listeners) {
      try {
        cb(activeLocale);
      } catch {
        // Ignora erro de listener isolado
      }
    }
  }
  return activeLocale;
}

/**
 * Define o idioma de forma síncrona quando o dicionário já estiver carregado (ex.: testes).
 */
export function setAppLocaleSync(locale: SupportedLocale): void {
  currentPreference = locale;
  activeLocale = locale;
  syncDocumentLang(locale);
}

export function getCurrentLocale(): SupportedLocale {
  return activeLocale;
}

export function getLanguagePreference(): LanguagePreference {
  return currentPreference;
}

export function onLocaleChange(listener: (locale: SupportedLocale) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) => {
    const val = params[key];
    return val === undefined || val === null ? '' : String(val);
  });
}

export function t(key: TranslationKey, params?: TranslationParams, localeOverride?: SupportedLocale): string {
  const targetLocale = localeOverride ?? activeLocale;
  const dict = dictionaries[targetLocale];
  const raw = (dict && dict[key]) || pt[key] || String(key);
  return interpolate(raw, params);
}

/**
 * Obtém o nome localizado de um território/país usando Intl.DisplayNames nativo do navegador,
 * com cache por idioma e fallback seguro para navegadores incompatíveis.
 */
export function getLocalizedCountryName(
  iso: string,
  localeOverride?: SupportedLocale,
  fallbackName?: string
): string {
  const cleanIso = (iso || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cleanIso)) return fallbackName ?? cleanIso;

  const targetLocale = localeOverride ?? activeLocale;
  const tag = LOCALE_REGISTRY[targetLocale].intlTag;

  let formatter = displayNamesCache.get(tag);
  if (formatter === undefined) {
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
        formatter = new Intl.DisplayNames([tag], { type: 'region' });
      } else {
        formatter = null;
      }
    } catch {
      formatter = null;
    }
    displayNamesCache.set(tag, formatter);
  }

  if (formatter) {
    try {
      const resolved = formatter.of(cleanIso);
      if (resolved && resolved.toUpperCase() !== cleanIso) {
        return resolved;
      }
    } catch {
      // Fallback abaixo
    }
  }

  return fallbackName ?? cleanIso;
}

/**
 * Pré-carrega os restantes micro-dicionários em segundo plano quando online para que o Service Worker
 * os armazene em cache e permita troca de idioma 100% offline.
 */
export function prefetchLocaleChunks(): void {
  if (prefetchScheduled) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  prefetchScheduled = true;

  const run = () => {
    for (const loc of SUPPORTED_LOCALES) {
      if (!dictionaries[loc]) {
        void loadLocaleDictionary(loc);
      }
    }
  };

  if (typeof window !== 'undefined') {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      win.requestIdleCallback(run, { timeout: 2500 });
      return;
    }
    window.setTimeout(run, 1500);
  }
}
