// Unified persistence client for Sentinel Trading:
//   1. Supabase Postgres (when VITE_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL + ANON_KEY are set)
//   2. Built-in Cloud SQL PostgreSQL (when signed in via Google / Firebase Auth)
//   3. Graceful no-op fallback to localStorage for guest or browser-only accounts
import { auth, authFetch } from '../src/lib/firebase';
import { supabase } from './supabaseClient';
import type { PaperPortfolioState } from './paperPortfolioService';

export interface CloudProfileDTO {
  id: string;
  email: string;
  fullName: string;
  plan: string;
  startingBudget: number;
  createdAt: string;
}

export interface CloudResearchThreadDTO {
  id: string;
  title: string;
  turns: any[];
  updatedAt: number;
}

async function getSupabaseUserId(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id || null;
}

function hasFirebaseUser(): boolean {
  return Boolean(auth.currentUser);
}

export async function fetchCloudWorkspace(): Promise<{
  profile: CloudProfileDTO;
  portfolio: PaperPortfolioState | null;
  threads: CloudResearchThreadDTO[];
} | null> {
  // Path 1: Supabase Postgres
  if (supabase) {
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData.session?.user;
    if (!user) return null;

    const meta = (user.user_metadata || {}) as Record<string, unknown>;
    const [profileRes, portfolioRes, threadsRes] = await Promise.all([
      supabase.from('sentinel_profiles').select('*').eq('id', user.id).maybeSingle(),
      supabase.from('sentinel_portfolios').select('*').eq('user_id', user.id).maybeSingle(),
      supabase
        .from('sentinel_research_threads')
        .select('*')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false })
        .limit(30),
    ]);

    const pRow = profileRes.data;
    const profile: CloudProfileDTO = {
      id: user.id,
      email: pRow?.email || user.email || '',
      fullName: pRow?.full_name || String(meta.full_name || user.email?.split('@')[0] || 'Trader'),
      plan: pRow?.plan || String(meta.plan || 'beginner'),
      startingBudget: Number(pRow?.starting_budget ?? meta.starting_budget ?? 1000) || 1000,
      createdAt: pRow?.created_at || user.created_at || new Date().toISOString(),
    };

    const portRow = portfolioRes.data;
    const portfolio: PaperPortfolioState | null = portRow
      ? {
          startingBudget: Number(portRow.starting_budget) || 1000,
          cashBalance: Number(portRow.cash_balance) || 0,
          linkedBroker: String(portRow.linked_broker || 'Paper Practice Account'),
          positions: Array.isArray(portRow.positions) ? portRow.positions : [],
          closedTrades: Array.isArray(portRow.closed_trades) ? portRow.closed_trades : [],
          budgetChosen: true,
          lastUpdated: portRow.updated_at || new Date().toISOString(),
        }
      : null;

    const threads: CloudResearchThreadDTO[] = Array.isArray(threadsRes.data)
      ? threadsRes.data.map((r: any) => ({
          id: r.thread_id,
          title: r.title,
          turns: Array.isArray(r.turns) ? r.turns : [],
          updatedAt: new Date(r.updated_at).getTime() || Date.now(),
        }))
      : [];

    return { profile, portfolio, threads };
  }

  // Path 2: Built-in Cloud SQL PostgreSQL (when signed in via Google)
  if (hasFirebaseUser()) {
    const res = await authFetch('/api/cloud/me');
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Unable to load saved workspace.');
    }
    return res.json();
  }

  return null;
}

export async function updateCloudProfile(patch: {
  fullName?: string;
  plan?: string;
  startingBudget?: number;
}): Promise<CloudProfileDTO | null> {
  if (supabase) {
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData.session?.user;
    if (!user) return null;

    const row: Record<string, any> = {
      id: user.id,
      email: user.email || '',
      updated_at: new Date().toISOString(),
    };
    if (patch.fullName !== undefined) row.full_name = patch.fullName;
    if (patch.plan !== undefined) row.plan = patch.plan;
    if (patch.startingBudget !== undefined) row.starting_budget = patch.startingBudget;

    await supabase.from('sentinel_profiles').upsert(row, { onConflict: 'id' });
    await supabase.auth.updateUser({
      data: {
        ...(patch.fullName !== undefined ? { full_name: patch.fullName } : {}),
        ...(patch.plan !== undefined ? { plan: patch.plan } : {}),
        ...(patch.startingBudget !== undefined ? { starting_budget: patch.startingBudget } : {}),
      },
    });
    return {
      id: user.id,
      email: user.email || '',
      fullName: patch.fullName || String(user.user_metadata?.full_name || 'Trader'),
      plan: patch.plan || String(user.user_metadata?.plan || 'beginner'),
      startingBudget: patch.startingBudget ?? (Number(user.user_metadata?.starting_budget) || 1000),
      createdAt: user.created_at || new Date().toISOString(),
    };
  }

  if (hasFirebaseUser()) {
    const res = await authFetch('/api/cloud/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Unable to update profile.');
    }
    const data = await res.json();
    return data.profile;
  }

  return null;
}

export async function fetchCloudPortfolio(): Promise<PaperPortfolioState | null> {
  if (supabase) {
    const uid = await getSupabaseUserId();
    if (!uid) return null;
    const { data, error } = await supabase
      .from('sentinel_portfolios')
      .select('*')
      .eq('user_id', uid)
      .maybeSingle();
    if (error || !data) return null;
    return {
      startingBudget: Number(data.starting_budget) || 1000,
      cashBalance: Number(data.cash_balance) || 0,
      linkedBroker: String(data.linked_broker || 'Paper Practice Account'),
      positions: Array.isArray(data.positions) ? data.positions : [],
      closedTrades: Array.isArray(data.closed_trades) ? data.closed_trades : [],
      budgetChosen: true,
      lastUpdated: data.updated_at || new Date().toISOString(),
    };
  }

  if (hasFirebaseUser()) {
    const res = await authFetch('/api/cloud/portfolio');
    if (!res.ok) return null;
    const data = await res.json();
    return data.portfolio || null;
  }

  return null;
}

export async function saveCloudPortfolio(
  portfolio: PaperPortfolioState
): Promise<PaperPortfolioState> {
  if (supabase) {
    const uid = await getSupabaseUserId();
    if (!uid) return portfolio;
    const now = new Date().toISOString();
    const { error } = await supabase.from('sentinel_portfolios').upsert(
      {
        user_id: uid,
        starting_budget: portfolio.startingBudget,
        cash_balance: portfolio.cashBalance,
        linked_broker: portfolio.linkedBroker,
        positions: portfolio.positions,
        closed_trades: portfolio.closedTrades,
        updated_at: now,
      },
      { onConflict: 'user_id' }
    );
    if (error) {
      console.error('Supabase portfolio save error:', error.message);
    }
    return { ...portfolio, lastUpdated: now };
  }

  if (hasFirebaseUser()) {
    const res = await authFetch('/api/cloud/portfolio', {
      method: 'PUT',
      body: JSON.stringify({ portfolio }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Unable to save paper portfolio.');
    }
    const data = await res.json();
    return data.portfolio || portfolio;
  }

  return portfolio;
}

export async function fetchCloudThreads(): Promise<CloudResearchThreadDTO[]> {
  if (supabase) {
    const uid = await getSupabaseUserId();
    if (!uid) return [];
    const { data, error } = await supabase
      .from('sentinel_research_threads')
      .select('*')
      .eq('user_id', uid)
      .order('updated_at', { ascending: false })
      .limit(30);
    if (error || !Array.isArray(data)) return [];
    return data.map((r: any) => ({
      id: r.thread_id,
      title: r.title,
      turns: Array.isArray(r.turns) ? r.turns : [],
      updatedAt: new Date(r.updated_at).getTime() || Date.now(),
    }));
  }

  if (hasFirebaseUser()) {
    const res = await authFetch('/api/cloud/threads');
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.threads) ? data.threads : [];
  }

  return [];
}

export async function upsertCloudThread(thread: CloudResearchThreadDTO): Promise<void> {
  if (supabase) {
    const uid = await getSupabaseUserId();
    if (!uid) return;
    const { error } = await supabase.from('sentinel_research_threads').upsert(
      {
        user_id: uid,
        thread_id: thread.id,
        title: thread.title,
        turns: thread.turns,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,thread_id' }
    );
    if (error) console.error('Supabase thread save error:', error.message);
    return;
  }

  if (hasFirebaseUser()) {
    const res = await authFetch(`/api/cloud/threads/${encodeURIComponent(thread.id)}`, {
      method: 'PUT',
      body: JSON.stringify({ thread }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Unable to save research thread.');
    }
  }
}

export async function deleteCloudThread(threadId: string): Promise<void> {
  if (supabase) {
    const uid = await getSupabaseUserId();
    if (!uid) return;
    await supabase
      .from('sentinel_research_threads')
      .delete()
      .eq('user_id', uid)
      .eq('thread_id', threadId);
    return;
  }

  if (hasFirebaseUser()) {
    const res = await authFetch(`/api/cloud/threads/${encodeURIComponent(threadId)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Unable to delete research thread.');
    }
  }
}
