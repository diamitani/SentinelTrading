// ============================================================================
// Sentinel Trading API Entrypoint (Express + Vercel Serverless Compatible)
// Cleanly composed from modular routers:
//   - quotesRouter : /api/feeds/live, /api/quotes, /api/ticker/:symbol, /api/search/exa
//   - askRouter    : /api/ask (SSE live Gemini + Exa AI), /api/gemini/chat, /api/compliance
//   - marketRouter : /api/gemini/analysis, /api/rostr/execute, /api/pal/intake, /api/growth/simulate
// ============================================================================
import express from 'express';
import { quotesRouter } from './quotesRouter.ts';
import { askRouter } from './askRouter.ts';
import { marketRouter } from './marketRouter.ts';
import { cloudRouter } from './cloudRouter.ts';

const app = express();

app.use(express.json({ limit: '2mb' }));

// Baseline security headers for every API response
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.use(quotesRouter);
app.use(askRouter);
app.use(marketRouter);
app.use(cloudRouter);

// Export for Vercel serverless & local server.ts
export default app;
