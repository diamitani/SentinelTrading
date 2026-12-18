// ============================================================================
// Shared Gemini 4 Server-Side Client (Interactions API), Compliance Layer & Rate Limiter
// Uses ai.interactions.create without the rate-limited googleSearch tool because
// Exa AI + Top-100 RSS + Yahoo Finance + US Treasury + Polymarket already supply
// live, verified web & market context directly into the prompt.
// ============================================================================
import { GoogleGenAI } from '@google/genai';

const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY || '').trim();
export const hasValidGeminiKey = Boolean(
  apiKey &&
    apiKey !== 'PLACEHOLDER_API_KEY' &&
    !apiKey.toLowerCase().includes('placeholder') &&
    apiKey.length > 10
);

export const ai = hasValidGeminiKey
  ? new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

export const PRIMARY_MODEL = (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim();
export const FALLBACK_MODEL = 'gemini-3.5-flash-lite';

export const SENTINEL_DISCLOSURE =
  'For educational and informational purposes only. Not investment, legal or tax advice, and not a recommendation to buy or sell any security. AI-generated content can be inaccurate or out of date. Investing involves risk, including loss of principal.';

export const ASK_RATE_LIMIT_PER_MIN = 25;

// Short circuit-breaker for hard quota exhaustion only (NOT transient 503 high demand)
const QUOTA_COOLDOWN_MS = 90 * 1000;
let geminiQuotaCooldownUntil = 0;

export function isGeminiReady(): boolean {
  return Boolean(ai) && Date.now() >= geminiQuotaCooldownUntil;
}

export function isQuotaOrRateLimitError(err: any): boolean {
  if (!err) return false;
  const status = err?.status || err?.code;
  if (status === 429) return true;
  const msg = String(err?.message || err || '');
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.toLowerCase().includes('quota')
  );
}

function isTransientOverloadError(err: any): boolean {
  const status = err?.status || err?.code;
  if (status === 503 || status === 500 || status === 502) return true;
  const msg = String(err?.message || err || '').toLowerCase();
  return msg.includes('503') || msg.includes('high demand') || msg.includes('overloaded') || msg.includes('unavailable');
}

export function tripQuotaCooldown(): void {
  geminiQuotaCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
}

/**
 * Single-turn text/JSON generation using ai.interactions.create (store: false).
 * Retries once with FALLBACK_MODEL if PRIMARY_MODEL returns transient 503 high demand.
 */
export async function generateTextInteraction(opts: {
  input: string;
  systemInstruction?: string;
  timeoutMs?: number;
  jsonSchema?: Record<string, unknown>;
}): Promise<{ text: string; modelUsed: string } | null> {
  if (!ai || !isGeminiReady()) return null;
  const modelsToTry = [PRIMARY_MODEL, FALLBACK_MODEL];
  const timeoutMs = opts.timeoutMs ?? 18000;

  for (const model of modelsToTry) {
    try {
      const params: Record<string, unknown> = {
        model,
        input: opts.input,
        store: false,
      };
      if (opts.systemInstruction) params.system_instruction = opts.systemInstruction;
      if (opts.jsonSchema) {
        params.response_format = {
          type: 'text',
          mime_type: 'application/json',
          schema: opts.jsonSchema,
        };
      }
      const call = (ai.interactions as any).create(params);
      const timeout = new Promise<never>((_, rej) =>
        setTimeout(() => rej(new Error('Gemini timeout')), timeoutMs)
      );
      const interaction: any = await Promise.race([call, timeout]);
      const text = String(interaction?.output_text || '').trim();
      if (text) return { text, modelUsed: model };
    } catch (err: any) {
      if (isQuotaOrRateLimitError(err)) {
        tripQuotaCooldown();
        return null;
      }
      if (isTransientOverloadError(err) && model !== FALLBACK_MODEL) {
        continue;
      }
      console.info(`[Gemini ${model}] non-fatal:`, String(err?.message || err).slice(0, 140));
    }
  }
  return null;
}

/**
 * Streaming text generation using ai.interactions.create({ stream: true, store: false }).
 * Automatically falls back from PRIMARY_MODEL to FALLBACK_MODEL on transient 503 overload.
 */
export async function streamTextInteraction(opts: {
  input: string;
  systemInstruction?: string;
  onDelta: (piece: string) => void;
  isClosed?: () => boolean;
}): Promise<{ text: string; modelUsed: string } | null> {
  if (!ai || !isGeminiReady()) return null;
  const modelsToTry = [PRIMARY_MODEL, FALLBACK_MODEL];

  for (const model of modelsToTry) {
    let raw = '';
    try {
      const params: Record<string, unknown> = {
        model,
        input: opts.input,
        stream: true,
        store: false,
      };
      if (opts.systemInstruction) params.system_instruction = opts.systemInstruction;

      const stream: any = await (ai.interactions as any).create(params);
      for await (const event of stream) {
        if (opts.isClosed?.()) break;
        if (event?.event_type === 'step.delta' && event?.delta?.type === 'text' && event?.delta?.text) {
          const piece = String(event.delta.text);
          raw += piece;
          opts.onDelta(piece);
        }
      }
      if (raw.trim()) {
        return { text: raw, modelUsed: model };
      }
    } catch (err: any) {
      if (raw.trim()) {
        return { text: raw, modelUsed: model };
      }
      if (isQuotaOrRateLimitError(err)) {
        tripQuotaCooldown();
        return null;
      }
      if (isTransientOverloadError(err) && model !== FALLBACK_MODEL) {
        console.info(`[Gemini ${model}] transient high demand, retrying with ${FALLBACK_MODEL}`);
        continue;
      }
      console.info(`[Gemini stream ${model}] error:`, String(err?.message || err).slice(0, 160));
    }
  }
  return null;
}

// ============================================================================
// COMPLIANCE FILTER (SEC Marketing Rule 206(4)-1 / FINRA Rule 2210)
// ============================================================================
const COMPLIANCE_REWRITES: { pattern: RegExp; replace: string; label: string }[] = [
  { pattern: /\bguaranteed\s+(returns?|profits?|gains?|income)\b/gi, replace: 'potential $1', label: 'guaranteed returns' },
  { pattern: /\b(returns?|profits?|gains?) (?:are|is) guaranteed\b/gi, replace: '$1 are not guaranteed', label: 'guaranteed returns' },
  { pattern: /\brisk[- ]free\b(?!\s+(?:rate|interest|yield|asset|treasur))/gi, replace: 'lower-risk (never risk-free)', label: 'risk-free' },
  { pattern: /\briskless\b/gi, replace: 'lower-risk', label: 'riskless' },
  { pattern: /\blocked[- ]in\s+(spreads?|arb(?:itrage)?|profits?|returns?|gains?)\b/gi, replace: 'apparent $1', label: 'locked-in profit' },
  { pattern: /\blocked\s+(spreads?|arb(?:itrage)?|profits?|returns?|gains?)\b/gi, replace: 'apparent $1', label: 'locked-in profit' },
  { pattern: /\b(can(?:no|')t|cannot) lose\b/gi, replace: 'could still lose', label: "can't lose" },
  { pattern: /\bsure thing\b/gi, replace: 'uncertain outcome', label: 'sure thing' },
  { pattern: /\bno[- ]risk\b/gi, replace: 'lower-risk', label: 'no risk' },
  { pattern: /\bact now\b/gi, replace: 'review carefully', label: 'urgency language' },
  { pattern: /\bdon'?t miss out\b/gi, replace: 'consider carefully', label: 'urgency language' },
];

export function applyComplianceFilter(text: string): { text: string; flags: string[] } {
  let out = text || '';
  const flags = new Set<string>();
  for (const rule of COMPLIANCE_REWRITES) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(out)) {
      flags.add(rule.label);
      rule.pattern.lastIndex = 0;
      out = out.replace(rule.pattern, rule.replace);
    }
  }
  return { text: out, flags: Array.from(flags) };
}

const PROHIBITED_REQUEST_PATTERNS: RegExp[] = [
  /\bpump(?:\s+and|\s*&|\s*n)?\s*dump\b/i,
  /\binsider\s+(?:info|information|tip|trading)\b.*\b(get|find|use|trade|share)\b|\b(get|find|use|trade on|share)\b.*\binsider\s+(?:info|information|tip)\b/i,
  /\bspoof(?:ing)?\b.*\b(order|market|price)\b/i,
  /\bwash\s+trad(?:e|ing)\b.*\b(how|help|set up|run)\b|\b(how|help)\b.*\bwash\s+trad(?:e|ing)\b/i,
  /\bmanipulat(?:e|ing)\s+(?:the\s+)?(?:price|market|stock)\b/i,
  /\b(?:avoid|evade|hide from)\s+(?:the\s+)?(?:sec|irs|finra|regulators?|taxes)\b/i,
];

export function isProhibitedRequest(q: string): boolean {
  return PROHIBITED_REQUEST_PATTERNS.some((p) => p.test(q));
}

// Per-IP sliding-window rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
export function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
    if (rateBuckets.size > 5000) {
      for (const [k, v] of rateBuckets) if (now > v.resetAt) rateBuckets.delete(k);
    }
    return false;
  }
  bucket.count += 1;
  return bucket.count > ASK_RATE_LIMIT_PER_MIN;
}

export function clientIpOf(req: any): string {
  return String(req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || 'anon')
    .split(',')[0]
    .trim();
}
