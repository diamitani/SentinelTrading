// ============================================================================
// Live Feeds, Batch Quotes, Ticker Detail (Chart + Exa News) & Exa Search Router
// ============================================================================
import express from 'express';
import {
  getLiveMarketSnapshot,
  searchLiveLeadsForQuery,
  TOP_100_FINANCIAL_SOURCES,
  fetchLiveQuotesBatch,
  fetchTickerHistory,
  sanitizeTickerSymbol,
} from './liveFinancialFeeds.ts';
import { isExaConfigured, searchExaWeb, type ExaCategory } from './exaSearch.ts';
import { clientIpOf, isRateLimited } from './geminiClient.ts';

export const quotesRouter = express.Router();

// GET /api/feeds/live — Top-100 Financial RSS Feeds, Yahoo Quotes, US Treasury Bonds & Polymarket
quotesRouter.get('/api/feeds/live', async (req, res) => {
  try {
    const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
    const category = typeof req.query?.category === 'string' ? req.query.category.trim() : '';
    const q = typeof req.query?.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const snapshot = await getLiveMarketSnapshot(forceRefresh);

    let stories = snapshot.stories;
    if (category && category !== 'All') {
      stories = stories.filter((s) => s.category === category);
    }
    if (q) {
      stories = stories.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          s.summary.toLowerCase().includes(q) ||
          s.source.toLowerCase().includes(q) ||
          s.category.toLowerCase().includes(q)
      );
    }

    return res.json({
      fetchedAt: snapshot.fetchedAt,
      stories,
      totalStories: snapshot.stories.length,
      quotes: snapshot.quotes,
      sectorEtfs: snapshot.sectorEtfs,
      treasuryRates: snapshot.treasuryRates,
      polymarkets: snapshot.polymarkets,
      secFilings: snapshot.secFilings,
      activeSourcesSucceeded: snapshot.activeSourcesSucceeded,
      totalCatalogSources: snapshot.totalCatalogSources,
      categoryCounts: snapshot.categoryCounts,
      catalog: TOP_100_FINANCIAL_SOURCES,
      exaConfigured: isExaConfigured(),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load live financial feeds' });
  }
});

// GET /api/quotes?symbols=NVDA,TLT,AAPL — Live Yahoo Finance quotes + 5D sparklines
quotesRouter.get('/api/quotes', async (req, res) => {
  const raw = typeof req.query?.symbols === 'string' ? req.query.symbols : '';
  const symbols = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (symbols.length === 0) {
    return res.status(400).json({ error: 'Provide at least one ticker symbol via ?symbols=NVDA,TLT' });
  }

  try {
    const quotes = await fetchLiveQuotesBatch(symbols);
    return res.json({
      fetchedAt: new Date().toISOString(),
      quotes,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to fetch live quotes' });
  }
});

// GET /api/ticker/:symbol?range=5d|1mo|3mo — Full ticker drawer payload (Chart + Quote + Exa & RSS News)
quotesRouter.get('/api/ticker/:symbol', async (req, res) => {
  const symbol = sanitizeTickerSymbol(req.params?.symbol);
  if (!symbol) {
    return res.status(400).json({ error: 'Invalid ticker symbol.' });
  }

  const rawRange = typeof req.query?.range === 'string' ? req.query.range : '1mo';
  const range: '5d' | '1mo' | '3mo' = rawRange === '5d' || rawRange === '3mo' ? rawRange : '1mo';

  try {
    const [history, liveSnapshot] = await Promise.all([
      fetchTickerHistory(symbol, range),
      getLiveMarketSnapshot(),
    ]);

    if (!history) {
      return res.status(404).json({ error: `No live market quote found for ${symbol}.` });
    }

    const searchQuery = `${symbol} ${history.name.replace(/,?\s*(Inc\.?|Corp\.?|Corporation|Ltd\.?|ETF)$/i, '')} stock news`;
    const [exaResp] = await Promise.all([
      searchExaWeb({
        query: searchQuery,
        category: 'news',
        numResults: 5,
        daysBack: 30,
      }),
    ]);

    const rssMatches = searchLiveLeadsForQuery(liveSnapshot, `${symbol} ${history.name}`, 4);
    const seenUrls = new Set<string>();
    const news: Array<{
      title: string;
      url: string;
      domain: string;
      source: string;
      publishedAt: string;
      summary: string;
    }> = [];

    for (const item of exaResp.results) {
      if (seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      news.push({
        title: item.title,
        url: item.url,
        domain: item.domain,
        source: 'Exa AI',
        publishedAt: item.publishedDate ? item.publishedDate.slice(0, 10) : 'Recent',
        summary: item.summary,
      });
    }

    for (const st of rssMatches) {
      if (seenUrls.has(st.url) || news.length >= 7) continue;
      seenUrls.add(st.url);
      news.push({
        title: st.title,
        url: st.url,
        domain: st.domain,
        source: st.source,
        publishedAt: st.publishedAt,
        summary: st.summary,
      });
    }

    return res.json({
      ...history,
      exaConfigured: exaResp.configured,
      news,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Unable to load ticker details' });
  }
});

// GET/POST /api/search/exa — Exa AI Neural Financial & Web Search
async function handleExaSearchRequest(req: express.Request, res: express.Response) {
  if (isRateLimited(clientIpOf(req))) {
    return res.status(429).json({ error: 'Too many search requests. Please wait a minute and try again.' });
  }

  const rawQuery = req.method === 'GET' ? req.query?.q : req.body?.query;
  const query = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (!query) {
    return res.status(400).json({ error: 'Please enter a search query.' });
  }
  if (query.length > 400) {
    return res.status(400).json({ error: 'Search queries are limited to 400 characters.' });
  }

  const rawCategory = req.method === 'GET' ? req.query?.category : req.body?.category;
  const category =
    typeof rawCategory === 'string' && rawCategory !== 'all' ? (rawCategory as ExaCategory) : undefined;
  const rawNum = req.method === 'GET' ? req.query?.numResults : req.body?.numResults;
  const numResults = Math.max(1, Math.min(12, Number(rawNum) || 8));
  const rawDays = req.method === 'GET' ? req.query?.daysBack : req.body?.daysBack;
  const daysBack = rawDays ? Math.max(1, Math.min(365, Number(rawDays) || 30)) : undefined;

  try {
    const result = await searchExaWeb({ query, category, numResults, daysBack });
    return res.json(result);
  } catch {
    return res.status(500).json({ error: 'Exa search failed. Please try again.' });
  }
}

quotesRouter.get('/api/search/exa', handleExaSearchRequest);
quotesRouter.post('/api/search/exa', handleExaSearchRequest);
