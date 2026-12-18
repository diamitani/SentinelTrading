// ============================================================================
// Protected Cloud SQL Persistence Router (Authenticated via Firebase ID Tokens)
//   GET    /api/cloud/me                 -> Upsert user & return profile + portfolio + threads
//   PATCH  /api/cloud/profile            -> Update plan, fullName, startingBudget
//   GET    /api/cloud/portfolio          -> Load saved virtual paper portfolio
//   PUT    /api/cloud/portfolio          -> Save virtual paper portfolio & positions/trades
//   GET    /api/cloud/threads            -> Load saved Ask Sentinel research history
//   PUT    /api/cloud/threads/:threadKey -> Upsert a research thread
//   DELETE /api/cloud/threads/:threadKey -> Delete a research thread
// ============================================================================
import express from 'express';
import { requireAuth, type AuthRequest } from '../src/middleware/auth.ts';
import {
  deleteResearchThreadForUid,
  getOrCreateUser,
  getPaperPortfolioForUid,
  getResearchThreadsForUid,
  savePaperPortfolioForUid,
  updateUserProfileByUid,
  upsertResearchThreadForUid,
  type CloudPaperPortfolio,
  type CloudResearchThread,
} from '../src/db/users.ts';

export const cloudRouter = express.Router();

// GET /api/cloud/me — Sync authenticated Google/Firebase user & load persisted workspace
cloudRouter.get('/api/cloud/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? '';
    const name = typeof req.user!.name === 'string' ? req.user!.name : undefined;

    const profile = await getOrCreateUser(uid, email, { fullName: name });
    const [portfolio, threads] = await Promise.all([
      getPaperPortfolioForUid(uid),
      getResearchThreadsForUid(uid),
    ]);

    return res.json({
      profile: {
        id: profile.uid,
        email: profile.email,
        fullName: profile.fullName,
        plan: profile.plan,
        startingBudget: profile.startingBudget,
        createdAt: profile.createdAt.toISOString(),
      },
      portfolio,
      threads,
    });
  } catch (error: unknown) {
    console.error('GET /api/cloud/me error:', error);
    const message = error instanceof Error ? error.message : 'Unable to load your saved account.';
    return res.status(500).json({ error: message });
  }
});

// PATCH /api/cloud/profile — Update personal profile preferences (plan, name, budget)
cloudRouter.patch('/api/cloud/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? '';
    const name = typeof req.user!.name === 'string' ? req.user!.name : undefined;

    await getOrCreateUser(uid, email, { fullName: name });

    const { fullName, plan, startingBudget } = req.body || {};
    const updated = await updateUserProfileByUid(uid, {
      fullName: typeof fullName === 'string' ? fullName : undefined,
      plan: typeof plan === 'string' ? plan : undefined,
      startingBudget: typeof startingBudget === 'number' ? startingBudget : undefined,
    });

    if (!updated) {
      return res.status(404).json({ error: 'Profile not found.' });
    }

    return res.json({
      profile: {
        id: updated.uid,
        email: updated.email,
        fullName: updated.fullName,
        plan: updated.plan,
        startingBudget: updated.startingBudget,
        createdAt: updated.createdAt.toISOString(),
      },
    });
  } catch (error: unknown) {
    console.error('PATCH /api/cloud/profile error:', error);
    const message = error instanceof Error ? error.message : 'Unable to update your profile.';
    return res.status(500).json({ error: message });
  }
});

// GET /api/cloud/portfolio — Load persisted paper portfolio
cloudRouter.get('/api/cloud/portfolio', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? '';
    const name = typeof req.user!.name === 'string' ? req.user!.name : undefined;
    await getOrCreateUser(uid, email, { fullName: name });

    const portfolio = await getPaperPortfolioForUid(uid);
    return res.json({ portfolio });
  } catch (error: unknown) {
    console.error('GET /api/cloud/portfolio error:', error);
    const message = error instanceof Error ? error.message : 'Unable to load paper portfolio.';
    return res.status(500).json({ error: message });
  }
});

// PUT /api/cloud/portfolio — Save full paper portfolio state transactionally
cloudRouter.put('/api/cloud/portfolio', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? '';
    const name = typeof req.user!.name === 'string' ? req.user!.name : undefined;
    const payload = req.body?.portfolio as CloudPaperPortfolio | undefined;

    if (!payload || typeof payload !== 'object') {
      return res.status(400).json({ error: 'Missing portfolio payload.' });
    }

    const saved = await savePaperPortfolioForUid(uid, email, payload, name);
    return res.json({ portfolio: saved });
  } catch (error: unknown) {
    console.error('PUT /api/cloud/portfolio error:', error);
    const message = error instanceof Error ? error.message : 'Unable to save paper portfolio.';
    return res.status(500).json({ error: message });
  }
});

// GET /api/cloud/threads — Load saved Ask Sentinel research history
cloudRouter.get('/api/cloud/threads', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? '';
    const name = typeof req.user!.name === 'string' ? req.user!.name : undefined;
    await getOrCreateUser(uid, email, { fullName: name });

    const threads = await getResearchThreadsForUid(uid);
    return res.json({ threads });
  } catch (error: unknown) {
    console.error('GET /api/cloud/threads error:', error);
    const message = error instanceof Error ? error.message : 'Unable to load research history.';
    return res.status(500).json({ error: message });
  }
});

// PUT /api/cloud/threads/:threadKey — Upsert a research thread
cloudRouter.put('/api/cloud/threads/:threadKey', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? '';
    const name = typeof req.user!.name === 'string' ? req.user!.name : undefined;
    const threadKey = String(req.params.threadKey || '').trim();
    const thread = req.body?.thread as CloudResearchThread | undefined;

    if (!threadKey || !thread || typeof thread !== 'object') {
      return res.status(400).json({ error: 'Invalid research thread payload.' });
    }

    const saved = await upsertResearchThreadForUid(
      uid,
      email,
      { ...thread, id: threadKey },
      name
    );
    return res.json({ thread: saved });
  } catch (error: unknown) {
    console.error('PUT /api/cloud/threads error:', error);
    const message = error instanceof Error ? error.message : 'Unable to save research thread.';
    return res.status(500).json({ error: message });
  }
});

// DELETE /api/cloud/threads/:threadKey — Delete a research thread
cloudRouter.delete('/api/cloud/threads/:threadKey', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const threadKey = String(req.params.threadKey || '').trim();
    if (!threadKey) {
      return res.status(400).json({ error: 'Missing thread ID.' });
    }
    await deleteResearchThreadForUid(uid, threadKey);
    return res.json({ ok: true });
  } catch (error: unknown) {
    console.error('DELETE /api/cloud/threads error:', error);
    const message = error instanceof Error ? error.message : 'Unable to delete research thread.';
    return res.status(500).json({ error: message });
  }
});
