// ============================================================================
// Ask Sentinel Streaming Research Router (/api/ask, /api/gemini/chat, /api/compliance)
// Grounds Gemini 4 live conversational streaming directly on Exa AI neural web search,
// Top-100 live RSS feeds, Yahoo Finance quotes, US Treasury rates & Polymarket odds.
// ============================================================================
import express from 'express';
import { getLiveMarketSnapshot, searchLiveLeadsForQuery } from './liveFinancialFeeds.ts';
import { isExaConfigured, searchExaWeb, mapFocusToExaCategory } from './exaSearch.ts';
import {
  ai,
  PRIMARY_MODEL,
  SENTINEL_DISCLOSURE,
  ASK_RATE_LIMIT_PER_MIN,
  applyComplianceFilter,
  isProhibitedRequest,
  isRateLimited,
  clientIpOf,
  isGeminiReady,
  generateTextInteraction,
  streamTextInteraction,
} from './geminiClient.ts';

export const askRouter = express.Router();

const ASK_MAX_QUERY_CHARS = 2000;

const ASK_FOCUS_LABELS: Record<string, string> = {
  all: 'all markets',
  equities: 'stocks and ETFs',
  macro: 'macroeconomics, rates and central banks',
  commodities: 'commodities and futures',
  crypto: 'digital assets',
  filings: 'SEC filings and company fundamentals',
};

const COMPLIANCE_SYSTEM_INSTRUCTION = `You are Sentinel, a thoughtful, conversational financial research partner speaking directly with an everyday personal trader (from $100 beginners to $50,000+ self-directed investors).

How to sound and think out loud:
- Write like a sharp, approachable research partner sitting across the desk—not a stiff corporate report or robotic bullet list. Use natural first-person phrasing ("Here's how I'm reading this...", "When an event like this hits, the first thing I check is...", "Here's why these names made my shortlist—and what I'd pass on...").
- Lead with a warm, direct 2–3 sentence takeaway in plain English before breaking down the details with short "## " headings and "- " bullets.
- Show your reasoning on **events**: connect the headline or macro catalyst to second-order ripples, check what's already priced in using the live quotes, US Treasury bond rates, and Polymarket odds provided, and call out noise vs. real signal.
- Show your reasoning on **watchlist picks** (whenever the user asks about ideas, sectors, or how to play an event): explain *why* 2–4 specific stocks, ETFs, or bond funds stand out using their exact ticker symbols like NVDA, TLT, SHY, CRWD, VNQ, AAPL, SPY, *what you skipped or would wait on* (such as crowded or already-extended names), and what catalyst or price level you'd watch next.
- Ground factual claims in the numbered live sources provided using inline citations like [1], [2]. Only cite source numbers that actually appear in the list provided. Use exact figures with dates when available, and be honest if data is mixed or uncertain.
- End with a short "## What could go wrong" section covering the main bear cases and risks, followed by one natural conversational closing line inviting the user to dig deeper (e.g., comparing two tickers, checking a specific budget size, or testing a paper trade).

Compliance rules (mandatory):
1. Provide general education and research only. Never give personalized financial advice, and never tell the user to buy, sell, or hold a specific security. Frame watchlist ideas strictly as research candidates, scenarios, and trade-offs.
2. Never promise, guarantee, or imply certain returns. Never describe anything as "risk-free", "guaranteed", "locked-in", "can't lose", or "a sure thing".
3. Do not present forecasts as facts. Use probabilistic language ("could", "may", "historically", "if this plays out").
4. Present balanced views: include both the bull case and the bear case.
5. Refuse to help with insider trading, market manipulation, evading regulations, or anything illegal.
6. For personal money decisions, remind the user to consider their own situation or consult a licensed financial professional.
7. Do not use urgency or pressure language ("act now", "don't miss out").`;

interface AskSource {
  id: number;
  title: string;
  url: string;
  domain: string;
  snippet?: string;
}

const REFERENCE_FALLBACK_SOURCES: AskSource[] = [
  {
    id: 1,
    title: 'Introduction to Investing — Investor.gov (U.S. SEC)',
    url: 'https://www.investor.gov/introduction-investing',
    domain: 'investor.gov',
    snippet: 'SEC investor-education hub covering risk, diversification and how markets work.',
  },
  {
    id: 2,
    title: 'Investor Insights & Alerts — FINRA',
    url: 'https://www.finra.org/investors',
    domain: 'finra.org',
    snippet: 'FINRA guidance for individual investors on products, risks and avoiding fraud.',
  },
];

function buildRelatedQuestions(q: string, focus: string): string[] {
  const lower = q.toLowerCase();
  if (/option|call|put/.test(lower))
    return [
      'Walk me through how implied volatility can hurt an option even if I get the direction right',
      'How would you think about sizing an options idea on a $1,000 budget?',
      'When does a plain ETF make more sense than an option?',
    ];
  if (/fed|rate|inflation|yield|bond|treasury/.test(lower))
    return [
      'Which sectors and ETFs usually react first if yields move from here?',
      'Walk me through TLT vs SHY — which fits a cautious vs active outlook?',
      'What could surprise the Fed and flip this whole thesis?',
    ];
  if (/alumin|commodit|futures|oil|gold|copper/.test(lower) || focus === 'commodities')
    return [
      'How do you tell a real supply-chain ripple from short-term headline noise?',
      'Compare owning a producer stock vs a broader commodity ETF here',
      'What is the strongest bear case against these commodity names?',
    ];
  if (/kalshi|polymarket|prediction/.test(lower))
    return [
      'How do you use Polymarket odds alongside regular stocks and bonds?',
      'Why do prediction market prices sometimes lag breaking news?',
      'What risks hide in thinly traded event contracts?',
    ];
  return [
    'Walk me through how you narrowed down those picks — and what you skipped',
    'How would you think about this idea with a $500 vs $10,000 budget?',
    'What is the strongest bear case that would make you step back?',
  ];
}

async function generateRelatedLive(q: string, answer: string): Promise<string[] | null> {
  const res = await generateTextInteraction({
    input: `User asked: ${q}\n\nSentinel replied: ${answer.slice(0, 1200)}\n\nWrite 3 short, natural conversational follow-up prompts the user might ask next (for example: digging into why a pick made the shortlist, testing a budget size, or exploring the bear case). Keep them neutral and research-focused—no buy/sell commands. Return ONLY a JSON array of 3 strings.`,
    timeoutMs: 6000,
    jsonSchema: {
      type: 'array',
      items: { type: 'string' },
    },
  });
  if (!res?.text) return null;
  try {
    const raw = res.text.replace(/```json|```/g, '').trim();
    const start = raw.indexOf('[');
    const end = raw.lastIndexOf(']');
    if (start === -1 || end === -1) return null;
    const arr = JSON.parse(raw.slice(start, end + 1));
    if (Array.isArray(arr) && arr.length > 0) {
      return arr
        .filter((x): x is string => typeof x === 'string')
        .map((x) => applyComplianceFilter(x).text.slice(0, 160))
        .slice(0, 3);
    }
  } catch {
    return null;
  }
  return null;
}

// POST /api/ask — Live SSE conversational research engine grounded on Exa AI + Top-100 RSS + Live Quotes
askRouter.post('/api/ask', async (req, res) => {
  const ip = clientIpOf(req);
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  const focus = typeof req.body?.focus === 'string' && ASK_FOCUS_LABELS[req.body.focus] ? req.body.focus : 'all';
  const history: { role: string; text: string }[] = Array.isArray(req.body?.history)
    ? req.body.history
        .filter((m: any) => m && typeof m.text === 'string' && (m.role === 'user' || m.role === 'model'))
        .slice(-6)
        .map((m: any) => ({ role: m.role, text: String(m.text).slice(0, 2000) }))
    : [];

  if (!query) return res.status(400).json({ error: 'Please enter a question.' });
  if (query.length > ASK_MAX_QUERY_CHARS) {
    return res.status(400).json({ error: `Questions are limited to ${ASK_MAX_QUERY_CHARS} characters.` });
  }
  if (isRateLimited(ip)) {
    return res.status(429).json({ error: 'You are asking questions very quickly. Please wait a minute and try again.' });
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  (res as any).flushHeaders?.();

  let closed = false;
  res.on('close', () => {
    closed = true;
  });

  const send = (payload: Record<string, unknown>) => {
    if (closed) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const finish = (related: string[], mode: 'live' | 'demo', modelUsed: string, flags: string[]) => {
    send({ type: 'related', questions: related });
    send({
      type: 'meta',
      mode,
      model: modelUsed,
      disclosure: SENTINEL_DISCLOSURE,
      complianceFlags: flags,
    });
    send({ type: 'done' });
    if (!closed) res.end();
  };

  try {
    if (isProhibitedRequest(query)) {
      send({ type: 'status', step: 'review', label: 'Reviewing request against compliance policy' });
      send({ type: 'sources', sources: REFERENCE_FALLBACK_SOURCES });
      send({
        type: 'answer',
        text: `I can't help with that. Market manipulation, trading on material non-public information and evading regulators are illegal and harm other investors [2].

## What I can help with
- How regulators detect manipulation, and how to protect yourself from pump-and-dump schemes [2].
- Researching a company using public information such as SEC filings [1].
- Understanding the risks of a strategy before you use it.`,
      });
      return finish(
        [
          'How can I spot a pump-and-dump scheme?',
          'What counts as insider trading?',
          'How do I research a stock using public filings?',
        ],
        'demo',
        'compliance-policy',
        ['prohibited request declined']
      );
    }

    send({
      type: 'status',
      step: 'plan',
      label: isExaConfigured()
        ? 'Checking live headlines, Exa AI web leads, and market prices to see what is actually moving…'
        : 'Checking live headlines, market quotes, and bond yields to see what is actually moving…',
    });

    // Pull live Exa AI neural results + Top-100 financial RSS + Yahoo Finance quotes + US Treasury + Polymarket
    const [liveSnapshot, exaResp] = await Promise.all([
      getLiveMarketSnapshot(),
      searchExaWeb({
        query,
        category: mapFocusToExaCategory(focus),
        numResults: 6,
        daysBack: 45,
      }),
    ]);

    const matchedLeads = searchLiveLeadsForQuery(liveSnapshot, query, 6);
    const mergedSources: AskSource[] = [];
    const seenUrls = new Set<string>();

    for (const exaItem of exaResp.results) {
      if (seenUrls.has(exaItem.url)) continue;
      seenUrls.add(exaItem.url);
      mergedSources.push({
        id: mergedSources.length + 1,
        title: exaItem.title,
        url: exaItem.url,
        domain: exaItem.domain,
        snippet: `Exa AI${exaItem.publishedDate ? ` · ${exaItem.publishedDate.slice(0, 10)}` : ''} · ${exaItem.summary.slice(0, 160)}`,
      });
    }

    for (const st of matchedLeads) {
      if (seenUrls.has(st.url)) continue;
      seenUrls.add(st.url);
      mergedSources.push({
        id: mergedSources.length + 1,
        title: `${st.title} — ${st.source}`,
        url: st.url,
        domain: st.domain,
        snippet: `${st.category} · ${st.publishedAt}${st.summary ? ` · ${st.summary.slice(0, 150)}` : ''}`,
      });
    }

    const activeSources = mergedSources.length > 0 ? mergedSources : REFERENCE_FALLBACK_SOURCES;
    send({ type: 'sources', sources: activeSources });

    send({
      type: 'status',
      step: 'evaluate',
      label: `Pulled ${activeSources.length} live sources — connecting the catalyst to exposed sectors, watchlist candidates, and what could go wrong…`,
    });

    const liveQuotesContext = Object.values(liveSnapshot.quotes)
      .slice(0, 20)
      .map((q) => `${q.name} (${q.symbol}): $${q.price.toFixed(2)} (${q.changePct >= 0 ? '+' : ''}${q.changePct}%)`)
      .join(' | ');
    const treasuryContext = liveSnapshot.treasuryRates
      .slice(0, 5)
      .map((t) => `${t.securityDesc}: ${t.avgInterestRateAmt.toFixed(2)}% (as of ${t.recordDate})`)
      .join(' | ');
    const polymarketContext = liveSnapshot.polymarkets
      .slice(0, 5)
      .map((p) => `${p.question} -> YES ${Math.round(p.yesPrice * 100)}¢ ($${Math.round(p.volume24hr).toLocaleString()} 24h vol)`)
      .join('\n');
    const sourceContext = activeSources
      .map((s) => `[${s.id}] (${s.domain}) ${s.title} — ${s.snippet || ''}`)
      .join('\n');

    if (isGeminiReady()) {
      send({
        type: 'status',
        step: 'search',
        label: `Synthesizing ${exaResp.results.length > 0 ? 'Exa AI web search + ' : ''}${liveSnapshot.activeSourcesSucceeded} live financial feeds…`,
      });

      const convo = history.map((m) => `${m.role === 'user' ? 'User' : 'Sentinel'}: ${m.text}`).join('\n');
      const prompt = `${convo ? `Conversation so far:\n${convo}\n\n` : ''}Today's date: ${new Date().toDateString()}.
Research focus: ${ASK_FOCUS_LABELS[focus]}.

LIVE MARKET SNAPSHOT (Yahoo Finance & Coinbase):
${liveQuotesContext || 'Unavailable'}

LIVE US TREASURY BOND RATES (Official Fiscal Data API):
${treasuryContext || 'N/A'}

LIVE POLYMARKET ACTIVE MARKETS:
${polymarketContext || 'N/A'}

EXA AI WEB RESULTS & MATCHING LIVE FINANCIAL HEADLINES (cite ONLY using [1]..[${activeSources.length}]):
${sourceContext}

User Question: ${query}

Remember: speak conversationally like a trusted research partner. Explain how you're reading the live event above, how you'd narrow down 2–4 specific watchlist tickers (and why you'd skip noisier ones), cite exact source numbers [1]..[${activeSources.length}], and close with risks plus a helpful follow-up question.`;

      let accumulated = '';
      let wroteStatus = false;

      const streamResult = await streamTextInteraction({
        input: prompt,
        systemInstruction: COMPLIANCE_SYSTEM_INSTRUCTION,
        isClosed: () => closed,
        onDelta: (piece) => {
          if (!wroteStatus) {
            send({
              type: 'status',
              step: 'write',
              label: `Walking you through my take from ${activeSources.length} live sources…`,
            });
            wroteStatus = true;
          }
          accumulated += piece;
          send({ type: 'answer', text: applyComplianceFilter(accumulated).text });
        },
      });

      if (streamResult?.text.trim()) {
        const filtered = applyComplianceFilter(streamResult.text);
        send({ type: 'answer', text: filtered.text, final: true });
        const related = (await generateRelatedLive(query, filtered.text)) || buildRelatedQuestions(query, focus);
        return finish(related, 'live', streamResult.modelUsed, filtered.flags);
      }
    }

    // Aligned Live Multi-Source Conversational Fallback (if Gemini is momentarily overloaded)
    send({
      type: 'status',
      step: 'read',
      label: `Building a walkthrough from ${activeSources.length} live ${exaResp.results.length > 0 ? 'Exa AI & ' : ''}market sources…`,
    });

    const exaSectionMd = exaResp.results
      .slice(0, 5)
      .map((item) => {
        const srcRef = activeSources.find((s) => s.url === item.url);
        const cite = srcRef ? ` [${srcRef.id}]` : '';
        return `- **${item.title} (${item.domain}):** ${item.summary.slice(0, 200)}${cite}`;
      })
      .join('\n');

    const topStoriesMd = matchedLeads
      .slice(0, 5)
      .map((s) => {
        const srcRef = activeSources.find((fs) => fs.url === s.url);
        const cite = srcRef ? ` [${srcRef.id}]` : '';
        return `- **${s.source} (${s.publishedAt}):** ${s.title}${s.summary ? ` — ${s.summary.slice(0, 150)}` : ''}${cite}`;
      })
      .join('\n');

    const moversMd = Object.values(liveSnapshot.quotes)
      .slice(0, 6)
      .map((q) => {
        const moveWord = q.changePct > 0.4 ? 'catching a bid' : q.changePct < -0.4 ? 'pulling back' : 'holding steady';
        return `- **${q.name} (${q.symbol}):** trading at $${q.price.toFixed(2)} (${q.changePct >= 0 ? '+' : ''}${q.changePct}% today — ${moveWord})`;
      })
      .join('\n');

    const treasuryMd = liveSnapshot.treasuryRates
      .slice(0, 3)
      .map((t) => `- **${t.securityDesc}:** ${t.avgInterestRateAmt.toFixed(2)}% (as of ${t.recordDate})`)
      .join('\n');

    // Align lead story with exact top source (Exa first if present, else matched RSS)
    const primaryExa = exaResp.results[0];
    const primaryRss = matchedLeads[0];
    const leadSourceRef = primaryExa
      ? activeSources.find((s) => s.url === primaryExa.url)
      : primaryRss
      ? activeSources.find((s) => s.url === primaryRss.url)
      : activeSources[0];
    const leadCite = leadSourceRef ? ` [${leadSourceRef.id}]` : '';

    const leadIntro = primaryExa
      ? `Here's how I'm processing **"${query.slice(0, 140)}"** right now. The top lead surfacing on Exa AI web search is from **${primaryExa.domain}**: *"${primaryExa.title}"*${leadCite}. When an event like this hits the tape, I check what's already priced into broad benchmarks and bond yields before narrowing down any watchlist candidates.`
      : primaryRss
      ? `Here's how I'm processing **"${query.slice(0, 140)}"** right now. The main headline catching my attention is from **${primaryRss.source}**: *"${primaryRss.title}"*${leadCite}. When an event like this hits the tape, I look first at what's already priced into broad benchmarks and bond yields before narrowing down any watchlist candidates.`
      : `Here's how I'm reading **"${query.slice(0, 140)}"** right now across ${liveSnapshot.activeSourcesSucceeded} live financial feeds.`;

    const liveFallbackAnswer = `${leadIntro}
${exaSectionMd ? `\n## What Exa AI Web Search Surfaced\n${exaSectionMd}\n` : ''}
## How I'm Reading the Live Wire
${topStoriesMd || '- Live feeds are refreshing; try broadening your topic and I will pull a fresh pass.'}

## How I'm Checking the Market Tape & Watchlist Context
Before I put any ticker on a shortlist, I check whether the move is already crowded or still developing:
${moversMd || '- Live quotes are updating.'}
${treasuryMd ? `\n## The Bond & Rate Backdrop (US Treasury)\n${treasuryMd}` : ''}

## What Could Go Wrong
- Headlines and intraday prices shift fast — always click through the primary sources above before acting on any single story.
- Crowded moves can snap back quickly, and past correlations don't guarantee how the next session trades.
- If you want to practice sizing around this without risking real cash, test it in your Paper Portfolio first or talk through personal decisions with a licensed advisor.

Want me to zoom in on one of these tickers, compare an ETF vs. individual stocks, or walk through the bear case?`;

    const full = applyComplianceFilter(liveFallbackAnswer);
    send({ type: 'answer', text: full.text, final: true });
    return finish(buildRelatedQuestions(query, focus), 'live', 'live-multi-source-synthesis', full.flags);
  } catch {
    send({ type: 'error', message: 'Something went wrong while researching. Please try again.' });
    if (!closed) res.end();
  }
});

// POST /api/gemini/chat — Conversational Q&A grounded on Exa AI + Top-100 RSS + Live Quotes
askRouter.post('/api/gemini/chat', async (req, res) => {
  try {
    const { history, newMessage } = req.body || {};
    if (!newMessage || typeof newMessage !== 'string') {
      return res.status(400).json({ error: 'newMessage is required' });
    }

    const [liveSnapshot, exaResp] = await Promise.all([
      getLiveMarketSnapshot(),
      searchExaWeb({ query: newMessage, numResults: 4, daysBack: 30 }),
    ]);

    const matchedLeads = searchLiveLeadsForQuery(liveSnapshot, newMessage, 5);
    const liveQuotesStr = Object.values(liveSnapshot.quotes)
      .slice(0, 12)
      .map((q) => `${q.symbol}: $${q.price.toFixed(2)} (${q.changePct >= 0 ? '+' : ''}${q.changePct}%)`)
      .join(', ');
    const exaStr = exaResp.results
      .map((r, i) => `[E${i + 1}] (${r.domain}) ${r.title}: ${r.summary.slice(0, 140)}`)
      .join('\n');
    const liveLeadsStr = matchedLeads
      .map((s, i) => `[${i + 1}] ${s.source} (${s.publishedAt}): ${s.title}`)
      .join('\n');

    const contextPrompt = `Today is ${new Date().toDateString()}.
Live Market Quotes: ${liveQuotesStr}
Exa AI Web Results:
${exaStr || 'None'}
Matching Live Headlines:
${liveLeadsStr}

CONVERSATION SO FAR:
${Array.isArray(history) ? history.slice(-6).map((m: any) => `${(m.role || 'USER').toUpperCase()}: ${m.text || ''}`).join('\n') : ''}

USER MESSAGE:
${newMessage}`;

    const aiResp = await generateTextInteraction({
      input: contextPrompt,
      systemInstruction: COMPLIANCE_SYSTEM_INSTRUCTION,
      timeoutMs: 16000,
    });

    let text = aiResp?.text || '';
    if (!text) {
      const topLead = exaResp.results[0]?.title || matchedLeads[0]?.title || '';
      const headlinesList = matchedLeads
        .slice(0, 4)
        .map((s) => `• ${s.title} (${s.source}, ${s.publishedAt})`)
        .join('\n');
      text = `Here is how I'm reading this right now across ${liveSnapshot.activeSourcesSucceeded} live feeds.\n\n${
        topLead
          ? `The main story catching my eye is "${topLead}". When something like this hits, I check whether prices have already moved before adding anything to a shortlist.\n\n`
          : ''
      }What I'm watching in the live wire:\n${headlinesList}\n\nQuick market pulse: ${liveQuotesStr || 'Refreshing live quotes'}.\n\nAlways weigh the downside first and test sizing in your paper portfolio before risking real cash. Want me to zoom in on one ticker or walk through the bear case?`;
    }

    return res.json({ text: applyComplianceFilter(text).text, disclosure: SENTINEL_DISCLOSURE });
  } catch {
    return res.json({
      text: 'Unable to reach live feeds right now. Please retry your question in a moment.',
    });
  }
});

// GET /api/compliance — Compliance & live capabilities metadata for the UI
askRouter.get('/api/compliance', (_req, res) => {
  res.json({
    disclosure: SENTINEL_DISCLOSURE,
    liveResearch: Boolean(ai),
    exaSearch: isExaConfigured(),
    model: ai ? PRIMARY_MODEL : isExaConfigured() ? 'exa-neural-search' : 'live-rss-feeds',
    rateLimitPerMinute: ASK_RATE_LIMIT_PER_MIN,
  });
});
