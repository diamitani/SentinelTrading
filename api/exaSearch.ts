// ============================================================================
// Exa AI Neural Search Service (Server-Side Only)
// Reads EXA_API_KEY strictly from process.env — never hardcoded or sent to browser.
// ============================================================================

export type ExaCategory = 'news' | 'company' | 'research paper' | 'financial report' | 'tweet';

export interface ExaSearchResult {
  id: string;
  title: string;
  url: string;
  domain: string;
  publishedDate?: string;
  author?: string;
  summary: string;
  highlights: string[];
  score?: number;
  source: 'Exa AI Neural Search';
}

export interface ExaSearchOptions {
  query: string;
  category?: ExaCategory;
  numResults?: number;
  daysBack?: number;
  includeDomains?: string[];
}

export interface ExaSearchResponse {
  configured: boolean;
  query: string;
  results: ExaSearchResult[];
  fetchedAt: string;
  cached?: boolean;
  error?: string;
}

const EXA_ENDPOINT = 'https://api.exa.ai/search';
const ALLOWED_CATEGORIES = new Set<ExaCategory>([
  'news',
  'company',
  'research paper',
  'financial report',
  'tweet',
]);

const CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes
const MAX_CACHE_ENTRIES = 150;
const exaCache = new Map<string, { expiresAt: number; data: ExaSearchResult[] }>();

function getExaApiKey(): string {
  const key = (process.env.EXA_API_KEY || '').trim();
  if (!key || key.toLowerCase().includes('placeholder') || key.length < 12) {
    return '';
  }
  return key;
}

export function isExaConfigured(): boolean {
  return Boolean(getExaApiKey());
}

function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'web';
  }
}

function sanitizeText(raw: unknown, maxLen = 320): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export async function searchExaWeb(options: ExaSearchOptions): Promise<ExaSearchResponse> {
  const query = sanitizeText(options.query, 400);
  const fetchedAt = new Date().toISOString();

  if (!query) {
    return { configured: isExaConfigured(), query: '', results: [], fetchedAt };
  }

  const apiKey = getExaApiKey();
  if (!apiKey) {
    return {
      configured: false,
      query,
      results: [],
      fetchedAt,
    };
  }

  const numResults = Math.max(1, Math.min(12, Math.floor(Number(options.numResults) || 6)));
  const category =
    options.category && ALLOWED_CATEGORIES.has(options.category) ? options.category : undefined;
  const daysBack =
    typeof options.daysBack === 'number' && options.daysBack > 0 && options.daysBack <= 365
      ? Math.floor(options.daysBack)
      : undefined;

  const includeDomains = Array.isArray(options.includeDomains)
    ? options.includeDomains
        .filter((d): d is string => typeof d === 'string' && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d.trim()))
        .map((d) => d.trim().toLowerCase())
        .slice(0, 10)
    : undefined;

  const cacheKey = JSON.stringify({
    q: query.toLowerCase(),
    n: numResults,
    c: category || '',
    d: daysBack || 0,
    dom: includeDomains || [],
  });

  const cached = exaCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return {
      configured: true,
      query,
      results: cached.data,
      fetchedAt,
      cached: true,
    };
  }

  const body: Record<string, unknown> = {
    query,
    type: 'auto',
    numResults,
    contents: {
      highlights: {
        numSentences: 3,
        highlightsPerUrl: 2,
      },
    },
  };

  if (category) body.category = category;
  if (includeDomains && includeDomains.length > 0) body.includeDomains = includeDomains;
  if (daysBack) {
    body.startPublishedDate = new Date(Date.now() - daysBack * 86400 * 1000).toISOString();
  }

  try {
    const resp = await fetch(EXA_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(7500),
    });

    if (!resp.ok) {
      return {
        configured: true,
        query,
        results: [],
        fetchedAt,
        error: `Exa search returned HTTP ${resp.status}`,
      };
    }

    const json: any = await resp.json();
    const rawList: any[] = Array.isArray(json?.results) ? json.results : [];
    const results: ExaSearchResult[] = [];
    const seenUrls = new Set<string>();

    for (let i = 0; i < rawList.length; i++) {
      const item = rawList[i];
      const url = safeHttpUrl(item?.url);
      if (!url || seenUrls.has(url)) continue;
      seenUrls.add(url);

      const highlights: string[] = Array.isArray(item?.highlights)
        ? item.highlights
            .map((h: unknown) => sanitizeText(h, 300))
            .filter(Boolean)
            .slice(0, 3)
        : [];

      const summary =
        highlights[0] ||
        sanitizeText(item?.summary, 280) ||
        sanitizeText(item?.text, 280) ||
        `Matched via Exa AI neural search on ${domainOf(url)}.`;

      results.push({
        id: sanitizeText(item?.id, 80) || `exa-${i}-${Date.now().toString(36)}`,
        title: sanitizeText(item?.title, 190) || domainOf(url),
        url,
        domain: domainOf(url),
        publishedDate: typeof item?.publishedDate === 'string' ? item.publishedDate : undefined,
        author: sanitizeText(item?.author, 80) || undefined,
        summary,
        highlights,
        score: typeof item?.score === 'number' ? Number(item.score.toFixed(3)) : undefined,
        source: 'Exa AI Neural Search',
      });
    }

    if (exaCache.size >= MAX_CACHE_ENTRIES) {
      const firstKey = exaCache.keys().next().value;
      if (firstKey) exaCache.delete(firstKey);
    }
    exaCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: results });

    return {
      configured: true,
      query,
      results,
      fetchedAt,
      cached: false,
    };
  } catch (err: any) {
    return {
      configured: true,
      query,
      results: [],
      fetchedAt,
      error: err?.name === 'TimeoutError' ? 'Exa search timed out' : 'Exa search request failed',
    };
  }
}

export function mapFocusToExaCategory(focus: string): ExaCategory | undefined {
  if (focus === 'filings') return 'financial report';
  if (focus === 'macro' || focus === 'commodities' || focus === 'crypto') return 'news';
  return undefined;
}
