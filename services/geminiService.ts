import {
  MarketReport,
  ChatMessage,
  PalThesisSession,
  HypothesisWizardConfig,
  RostrHarnessRun,
  LiveFeedsResponse,
  ExaSearchCategory,
  ExaSearchResponse,
} from '../types';

export interface LiveQuoteWithSparkline {
  symbol: string;
  name: string;
  price: number;
  changePct: number;
  currency: string;
  category: string;
  marketState?: string;
  dayHigh?: number;
  dayLow?: number;
  previousClose?: number;
  volume?: number;
  exchange?: string;
  sparkline: number[];
}

export interface TickerDetailResponse {
  symbol: string;
  name: string;
  price: number;
  previousClose: number;
  change: number;
  changePct: number;
  currency: string;
  exchange?: string;
  marketState?: string;
  dayHigh?: number;
  dayLow?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  volume?: number;
  range: '5d' | '1mo' | '3mo';
  points: Array<{ date: string; label: string; price: number; volume?: number }>;
  fetchedAt: string;
  exaConfigured: boolean;
  news: Array<{
    title: string;
    url: string;
    domain: string;
    source: string;
    publishedAt: string;
    summary: string;
  }>;
}

export const fetchLiveQuotesBatch = async (
  symbols: string[]
): Promise<{ fetchedAt: string; quotes: Record<string, LiveQuoteWithSparkline> }> => {
  const clean = Array.from(new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)));
  if (clean.length === 0) {
    return { fetchedAt: new Date().toISOString(), quotes: {} };
  }
  const response = await fetch(`/api/quotes?symbols=${encodeURIComponent(clean.join(','))}`);
  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error || 'Failed to fetch live market quotes');
  }
  return response.json();
};

export const fetchTickerDetail = async (
  symbol: string,
  range: '5d' | '1mo' | '3mo' = '1mo'
): Promise<TickerDetailResponse> => {
  const response = await fetch(
    `/api/ticker/${encodeURIComponent(symbol.trim().toUpperCase())}?range=${range}`
  );
  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error || `Unable to load live data for ${symbol}`);
  }
  return response.json();
};

export const searchExa = async (
  query: string,
  category?: ExaSearchCategory | 'all',
  numResults = 8,
  daysBack?: number
): Promise<ExaSearchResponse> => {
  const response = await fetch('/api/search/exa', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query,
      category: category && category !== 'all' ? category : undefined,
      numResults,
      daysBack,
    }),
  });
  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error || 'Failed to run Exa AI search');
  }
  return response.json();
};

export const fetchLiveFeeds = async (
  category?: string,
  query?: string,
  refresh = false
): Promise<LiveFeedsResponse> => {
  const params = new URLSearchParams();
  if (category && category !== 'All') params.set('category', category);
  if (query && query.trim()) params.set('q', query.trim());
  if (refresh) params.set('refresh', '1');
  const qs = params.toString();
  const response = await fetch(`/api/feeds/live${qs ? `?${qs}` : ''}`);
  if (!response.ok) {
    throw new Error('Failed to load live financial feeds');
  }
  return response.json();
};

export const fetchMarketAnalysis = async (
  thesisPrompt?: string,
  thesisLinks?: string[],
  wizardConfig?: Partial<HypothesisWizardConfig>
): Promise<MarketReport> => {
  const response = await fetch('/api/gemini/analysis', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      thesis: thesisPrompt,
      links: thesisLinks,
      wizardConfig,
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || `Server responded with ${response.status}`);
  }

  return response.json();
};

export const executeRostrHarness = async (
  wizardConfig: HypothesisWizardConfig
): Promise<{
  rostrRun: RostrHarnessRun;
  palSession: PalThesisSession;
  wizardConfig: HypothesisWizardConfig;
  recommendations: any[];
  secondOrderChains: any[];
  omnichannelNodes: any[];
}> => {
  const response = await fetch('/api/rostr/execute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wizardConfig }),
  });

  if (!response.ok) {
    throw new Error('Could not update research preferences');
  }

  return response.json();
};

export const submitPalThesis = async (
  prompt: string,
  links: string[],
  riskTolerance: string,
  capitalBudget: number
): Promise<PalThesisSession> => {
  const response = await fetch('/api/pal/intake', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, links, riskTolerance, capitalBudget }),
  });

  if (!response.ok) {
    throw new Error('Could not update research guides');
  }

  const resJson = await response.json();
  return resJson.palSession;
};

export const queryReportAgent = async (
  report: MarketReport,
  history: ChatMessage[],
  newMessage: string
): Promise<string> => {
  try {
    const response = await fetch('/api/gemini/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ report, history, newMessage }),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      return err.text || 'Unable to reach Sentinel research right now.';
    }

    const data = await response.json();
    return data.text || 'Ready for your next question.';
  } catch (error) {
    console.error('Chat Agent Request Error:', error);
    return 'Unable to reach Sentinel research right now.';
  }
};

export const fetchGrowthSimulation = async (
  initialCapital = 100,
  monthlyContribution = 50,
  annualRatePct = 9,
  timeframeMonths = 12
): Promise<any> => {
  const response = await fetch('/api/growth/simulate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      initialCapital,
      monthlyContribution,
      annualRatePct,
      timeframeMonths,
    }),
  });
  if (!response.ok) {
    throw new Error('Failed to run growth simulation');
  }
  return response.json();
};