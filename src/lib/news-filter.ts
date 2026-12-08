const BLOCKED_SOURCE_REGEX = /\btree\s*news\b|\btreeofalpha\b|\btree\s+of\s+alpha\b/i;
const BLOCKED_URL_REGEX = /(?:^|\/\/|\.)tree\.news(?:\/|$)|treeofalpha/i;
const BLOCKED_TITLE_PREFIX_REGEX = /^\s*\[?\s*tree\s*news\s*\]?\s*[:\-]/i;
const BLOCKED_AUTHORS = new Set(["tree", "tree news", "treenews", "tree of alpha"]);

const SOURCE_LANG_TAG_REGEX = /\(([a-z]{2}(?:-[a-z]{2})?)\)\s*$/i;
const NON_ENGLISH_SOURCE_TAGS = new Set([
  "ar",
  "zh",
  "zh-cn",
  "zh-tw",
  "zh-hk",
  "ja",
  "jp",
  "ko",
  "kr",
  "ru",
  "tr",
  "es",
  "fr",
  "de",
  "pt",
  "pt-br",
  "vi",
  "id",
  "th",
  "it",
  "nl",
  "pl",
  "fa",
  "he",
  "hi",
  "bn",
  "ur",
  "ms",
  "tl",
  "cs",
  "ro",
  "sv",
  "da",
  "no",
  "fi",
  "el",
  "hu",
  "uk",
]);

const NON_LATIN_SCRIPT_REGEX =
  /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\u3000-\u303F\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3040-\u30FF\u31F0-\u31FF\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF\u0400-\u04FF\u0500-\u052F\u0590-\u05FF\u0E00-\u0E7F\u0900-\u0DFF\u0370-\u03FF\u0530-\u058F\u10A0-\u10FF\u1200-\u137F]/;

const NON_ENGLISH_LATIN_CHARS_REGEX = /[¿¡ğĞşŞıİăĂơƠưƯđĐ]/;
const NON_ENGLISH_ACCENTED_WORDS_REGEX =
  /(?:^|[^\p{L}])(qué|cómo|dónde|cuándo|según|también|después|además|más|año|años|après|être|très|déjà|français|für|über|não|após|então|você|são|números)(?=$|[^\p{L}])/iu;
const NON_ENGLISH_LATIN_WORDS_REGEX =
  /\b(?:del|las|los|una|unos|unas|precio|mercado|criptomonedas|esperar|semana|hoy|ahora|entre|desde|hasta|dans|pour|avec|cette|selon|sont|mais|nous|vous|nicht|und|das|werden|oder|zwischen|uma|dos|pelo|pela|mais|como|untuk|yang|dari|dalam|pada|dengan|akan)\b/gi;
const ASCII_LETTER_REGEX = /[A-Za-z]/g;
const EXTENDED_LATIN_LETTER_REGEX = /[\u00C0-\u024F\u1E00-\u1EFF]/g;

/**
 * Returns true if the article originates from a blocked aggregator such as Tree News.
 */
export function isBlockedNewsSource(input: {
  sourceName?: string | null;
  url?: string | null;
  author?: string | null;
  title?: string | null;
}): boolean {
  const sourceName = input.sourceName?.trim() || "";
  const url = input.url?.trim() || "";
  const title = input.title?.trim() || "";
  const author = input.author?.trim().toLowerCase() || "";

  if (sourceName && BLOCKED_SOURCE_REGEX.test(sourceName)) {
    return true;
  }
  if (url && BLOCKED_URL_REGEX.test(url)) {
    return true;
  }
  if (title && BLOCKED_TITLE_PREFIX_REGEX.test(title)) {
    return true;
  }
  if (author && BLOCKED_AUTHORS.has(author)) {
    return true;
  }

  return false;
}

/**
 * Returns true if the news source carries a trailing non-English language tag like `(ZH)` or `(JA)`.
 */
export function hasNonEnglishSourceTag(sourceName?: string | null): boolean {
  const trimmed = sourceName?.trim() || "";
  if (!trimmed) return false;
  const match = SOURCE_LANG_TAG_REGEX.exec(trimmed);
  if (!match) return false;
  return NON_ENGLISH_SOURCE_TAGS.has(match[1].toLowerCase());
}

/**
 * Validates that a headline is written in English and excludes non-Latin scripts
 * (Arabic, Chinese, Japanese, Korean, Cyrillic, etc.) and heavily accented non-English headlines.
 */
export function isEnglishHeadline(title?: string | null): boolean {
  const trimmed = title?.trim() || "";
  if (trimmed.length < 6) {
    return false;
  }
  if (NON_LATIN_SCRIPT_REGEX.test(trimmed)) {
    return false;
  }
  if (NON_ENGLISH_LATIN_CHARS_REGEX.test(trimmed)) {
    return false;
  }
  if (NON_ENGLISH_ACCENTED_WORDS_REGEX.test(trimmed)) {
    return false;
  }

  const nonEnglishWordMatches = trimmed.match(NON_ENGLISH_LATIN_WORDS_REGEX)?.length ?? 0;
  if (nonEnglishWordMatches >= 2) {
    return false;
  }

  const asciiCount = trimmed.match(ASCII_LETTER_REGEX)?.length ?? 0;
  if (asciiCount < 4) {
    return false;
  }

  const extendedCount = trimmed.match(EXTENDED_LATIN_LETTER_REGEX)?.length ?? 0;
  if (extendedCount >= 3 && extendedCount / (asciiCount + extendedCount) > 0.12) {
    return false;
  }

  return true;
}

/**
 * Returns true if a news item has valid metadata, is not from a blocked source,
 * and has an English headline.
 */
export function shouldIncludeNewsArticle(article: {
  title?: string | null;
  url?: string | null;
  sourceName?: string | null;
  author?: string | null;
}): boolean {
  const title = article.title?.trim() || "";
  const url = article.url?.trim() || "";
  if (!title || !/^https?:\/\//i.test(url)) {
    return false;
  }
  if (isBlockedNewsSource(article)) {
    return false;
  }
  if (hasNonEnglishSourceTag(article.sourceName)) {
    return false;
  }
  return isEnglishHeadline(title);
}

/**
 * Filters articles down to clean English headlines, deduplicates by normalized URL and title,
 * and optionally slices to `limit`.
 */
export function filterCleanEnglishNews<
  T extends { title: string; url: string; sourceName: string; author?: string | null },
>(articles: T[], limit?: number): T[] {
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const filtered: T[] = [];

  for (const article of articles) {
    if (!shouldIncludeNewsArticle(article)) {
      continue;
    }

    const normUrl = article.url.trim().toLowerCase().replace(/\/+$/, "");
    const normTitle = article.title.trim().toLowerCase().replace(/\s+/g, " ");
    if (seenUrls.has(normUrl) || seenTitles.has(normTitle)) {
      continue;
    }

    seenUrls.add(normUrl);
    seenTitles.add(normTitle);
    filtered.push(article);

    if (typeof limit === "number" && filtered.length >= Math.max(0, limit)) {
      break;
    }
  }

  return filtered;
}
