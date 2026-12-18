import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  closedPaperTrades,
  paperPortfolios,
  paperPositions,
  researchThreads,
  users,
} from './schema.ts';

export interface CloudPaperPosition {
  id: string;
  ticker: string;
  name: string;
  action: 'BUY' | 'SELL' | 'CALL' | 'PUT';
  shares: number;
  avgEntryPrice: number;
  currentPrice: number;
  dayChangePct?: number;
  sparkline?: number[];
  openedAt: string;
}

export interface CloudClosedTrade {
  id: string;
  ticker: string;
  name: string;
  action: 'BUY' | 'SELL' | 'CALL' | 'PUT';
  shares: number;
  entryPrice: number;
  exitPrice: number;
  realizedPnL: number;
  realizedPnLPct: number;
  closedAt: string;
}

export interface CloudPaperPortfolio {
  startingBudget: number;
  cashBalance: number;
  linkedBroker: string;
  positions: CloudPaperPosition[];
  closedTrades: CloudClosedTrade[];
  budgetChosen?: boolean;
  lastUpdated: string;
}

export interface CloudResearchThread {
  id: string;
  title: string;
  turns: any[];
  updatedAt: number;
}

const VALID_ACTIONS = new Set(['BUY', 'SELL', 'CALL', 'PUT']);
const sanitizeAction = (raw: unknown): 'BUY' | 'SELL' | 'CALL' | 'PUT' => {
  const up = String(raw || 'BUY').toUpperCase();
  return (VALID_ACTIONS.has(up) ? up : 'BUY') as 'BUY' | 'SELL' | 'CALL' | 'PUT';
};

export async function getOrCreateUser(
  uid: string,
  email: string,
  defaults?: { fullName?: string; plan?: string; startingBudget?: number }
) {
  try {
    const cleanEmail = (email || '').trim().toLowerCase();
    const fallbackName = defaults?.fullName?.trim() || cleanEmail.split('@')[0] || 'Trader';
    const result = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        fullName: fallbackName,
        plan: defaults?.plan || 'beginner',
        startingBudget:
          typeof defaults?.startingBudget === 'number' && defaults.startingBudget >= 25
            ? defaults.startingBudget
            : 1000,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: cleanEmail,
          updatedAt: new Date(),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Unable to sync user profile right now.', { cause: error });
  }
}

export async function updateUserProfileByUid(
  uid: string,
  patch: { fullName?: string; plan?: string; startingBudget?: number }
) {
  try {
    const setObj: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (typeof patch.fullName === 'string' && patch.fullName.trim()) {
      setObj.fullName = patch.fullName.trim().slice(0, 120);
    }
    if (typeof patch.plan === 'string' && patch.plan.trim()) {
      setObj.plan = patch.plan.trim().slice(0, 40);
    }
    if (
      typeof patch.startingBudget === 'number' &&
      Number.isFinite(patch.startingBudget) &&
      patch.startingBudget >= 25 &&
      patch.startingBudget <= 5_000_000
    ) {
      setObj.startingBudget = patch.startingBudget;
    }

    const updated = await db
      .update(users)
      .set(setObj)
      .where(eq(users.uid, uid))
      .returning();
    return updated[0] || null;
  } catch (error) {
    console.error('Database user profile update failed:', error);
    throw new Error('Unable to update profile right now.', { cause: error });
  }
}

export async function getPaperPortfolioForUid(uid: string): Promise<CloudPaperPortfolio | null> {
  try {
    const rows = await db
      .select({
        portfolio: paperPortfolios,
      })
      .from(paperPortfolios)
      .innerJoin(users, eq(paperPortfolios.userId, users.id))
      .where(eq(users.uid, uid))
      .limit(1);

    const row = rows[0]?.portfolio;
    if (!row) return null;

    const [posRows, closedRows] = await Promise.all([
      db.select().from(paperPositions).where(eq(paperPositions.portfolioId, row.id)),
      db.select().from(closedPaperTrades).where(eq(closedPaperTrades.portfolioId, row.id)),
    ]);

    return {
      startingBudget: row.startingBudget,
      cashBalance: row.cashBalance,
      linkedBroker: row.linkedBroker,
      budgetChosen: true,
      lastUpdated: row.updatedAt.toISOString(),
      positions: posRows.map((p) => ({
        id: p.positionKey,
        ticker: p.ticker,
        name: p.name,
        action: sanitizeAction(p.action),
        shares: p.shares,
        avgEntryPrice: p.avgEntryPrice,
        currentPrice: p.currentPrice,
        dayChangePct: p.dayChangePct ?? undefined,
        sparkline: Array.isArray(p.sparkline) ? p.sparkline : undefined,
        openedAt: p.openedAt,
      })),
      closedTrades: closedRows.map((c) => ({
        id: c.tradeKey,
        ticker: c.ticker,
        name: c.name,
        action: sanitizeAction(c.action),
        shares: c.shares,
        entryPrice: c.entryPrice,
        exitPrice: c.exitPrice,
        realizedPnL: c.realizedPnL,
        realizedPnLPct: c.realizedPnLPct,
        closedAt: c.closedAt,
      })),
    };
  } catch (error) {
    console.error('Database portfolio query failed:', error);
    throw new Error('Unable to load saved paper portfolio right now.', { cause: error });
  }
}

export async function savePaperPortfolioForUid(
  uid: string,
  email: string,
  state: CloudPaperPortfolio,
  fullName?: string
): Promise<CloudPaperPortfolio> {
  try {
    const userRow = await getOrCreateUser(uid, email, {
      fullName,
      startingBudget: state.startingBudget,
    });

    const startingBudget = Math.max(25, Math.min(5_000_000, Number(state.startingBudget) || 1000));
    const cashBalance = Math.max(0, Math.min(50_000_000, Number(state.cashBalance) || 0));
    const linkedBroker = String(state.linkedBroker || 'Paper Practice Account').slice(0, 80);
    const now = new Date();

    await db.transaction(async (tx) => {
      const [portfolioRow] = await tx
        .insert(paperPortfolios)
        .values({
          userId: userRow.id,
          startingBudget,
          cashBalance,
          linkedBroker,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: paperPortfolios.userId,
          set: {
            startingBudget,
            cashBalance,
            linkedBroker,
            updatedAt: now,
          },
        })
        .returning();

      await tx.delete(paperPositions).where(eq(paperPositions.portfolioId, portfolioRow.id));
      const cleanPositions = (state.positions || []).slice(0, 100);
      if (cleanPositions.length > 0) {
        await tx.insert(paperPositions).values(
          cleanPositions.map((p) => ({
            portfolioId: portfolioRow.id,
            positionKey: String(p.id || `${p.ticker}_${Date.now()}`).slice(0, 80),
            ticker: String(p.ticker || '').toUpperCase().slice(0, 24),
            name: String(p.name || p.ticker || '').slice(0, 160),
            action: sanitizeAction(p.action),
            shares: Number(p.shares) || 0,
            avgEntryPrice: Number(p.avgEntryPrice) || 0,
            currentPrice: Number(p.currentPrice) || 0,
            dayChangePct: typeof p.dayChangePct === 'number' ? p.dayChangePct : null,
            sparkline: Array.isArray(p.sparkline) ? p.sparkline.slice(0, 30) : null,
            openedAt: String(p.openedAt || now.toISOString()).slice(0, 40),
          }))
        );
      }

      await tx.delete(closedPaperTrades).where(eq(closedPaperTrades.portfolioId, portfolioRow.id));
      const cleanClosed = (state.closedTrades || []).slice(0, 100);
      if (cleanClosed.length > 0) {
        await tx.insert(closedPaperTrades).values(
          cleanClosed.map((c) => ({
            portfolioId: portfolioRow.id,
            tradeKey: String(c.id || `cls_${Date.now()}`).slice(0, 80),
            ticker: String(c.ticker || '').toUpperCase().slice(0, 24),
            name: String(c.name || c.ticker || '').slice(0, 160),
            action: sanitizeAction(c.action),
            shares: Number(c.shares) || 0,
            entryPrice: Number(c.entryPrice) || 0,
            exitPrice: Number(c.exitPrice) || 0,
            realizedPnL: Number(c.realizedPnL) || 0,
            realizedPnLPct: Number(c.realizedPnLPct) || 0,
            closedAt: String(c.closedAt || now.toISOString()).slice(0, 40),
          }))
        );
      }

      await tx
        .update(users)
        .set({ startingBudget, updatedAt: now })
        .where(eq(users.id, userRow.id));
    });

    return {
      ...state,
      startingBudget,
      cashBalance,
      linkedBroker,
      lastUpdated: now.toISOString(),
    };
  } catch (error) {
    console.error('Database portfolio save failed:', error);
    throw new Error('Unable to save paper portfolio right now.', { cause: error });
  }
}

export async function getResearchThreadsForUid(uid: string): Promise<CloudResearchThread[]> {
  try {
    const rows = await db
      .select({
        threadKey: researchThreads.threadKey,
        title: researchThreads.title,
        turns: researchThreads.turns,
        updatedAt: researchThreads.updatedAt,
      })
      .from(researchThreads)
      .innerJoin(users, eq(researchThreads.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(researchThreads.updatedAt))
      .limit(30);

    return rows.map((r) => ({
      id: r.threadKey,
      title: r.title,
      turns: Array.isArray(r.turns) ? r.turns : [],
      updatedAt: r.updatedAt.getTime(),
    }));
  } catch (error) {
    console.error('Database threads query failed:', error);
    throw new Error('Unable to load research history right now.', { cause: error });
  }
}

export async function upsertResearchThreadForUid(
  uid: string,
  email: string,
  thread: CloudResearchThread,
  fullName?: string
): Promise<CloudResearchThread> {
  try {
    const userRow = await getOrCreateUser(uid, email, { fullName });
    const now = new Date();
    const threadKey = String(thread.id || '').slice(0, 80);
    const title = String(thread.title || 'Research thread').slice(0, 200);
    const turns = Array.isArray(thread.turns) ? thread.turns.slice(0, 30) : [];

    await db
      .insert(researchThreads)
      .values({
        userId: userRow.id,
        threadKey,
        title,
        turns,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [researchThreads.userId, researchThreads.threadKey],
        set: {
          title,
          turns,
          updatedAt: now,
        },
      });

    return {
      id: threadKey,
      title,
      turns,
      updatedAt: now.getTime(),
    };
  } catch (error) {
    console.error('Database thread upsert failed:', error);
    throw new Error('Unable to save research thread right now.', { cause: error });
  }
}

export async function deleteResearchThreadForUid(uid: string, threadKey: string): Promise<void> {
  try {
    const [userRow] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1);
    if (!userRow) return;

    await db
      .delete(researchThreads)
      .where(
        and(eq(researchThreads.userId, userRow.id), eq(researchThreads.threadKey, threadKey))
      );
  } catch (error) {
    console.error('Database thread delete failed:', error);
    throw new Error('Unable to delete research thread right now.', { cause: error });
  }
}
