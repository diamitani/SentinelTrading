// ============================================================================
// Accounts: instant guest access + Supabase Auth (email/password) + Google Sign-In.
//
//  • GUEST MODE: instant one-click access with no account required.
//  • SUPABASE MODE: active automatically whenever VITE_SUPABASE_URL /
//    NEXT_PUBLIC_SUPABASE_URL + ANON_KEY are set. Real email/password accounts
//    and Supabase Postgres sync on Supabase's free tier (no GCP billing needed).
//  • LOCAL EMAIL + OPTIONAL GOOGLE SIGN-IN: when Supabase env vars aren't set
//    yet, personal email/password accounts save in this browser right away,
//    and Google Sign-In is also available in AI Studio.
// ============================================================================
import { type User as SupabaseUser } from '@supabase/supabase-js';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, signInWithGooglePopup, firebaseLogOut } from '../src/lib/firebase';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { PlanId, DEFAULT_PLAN, isPlanId } from '../config/plans';
import {
  loadPaperPortfolio,
  migratePaperPortfolio,
  savePaperPortfolio,
} from './paperPortfolioService';
import {
  fetchCloudWorkspace,
  saveCloudPortfolio,
  updateCloudProfile,
} from './cloudSyncService';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  plan: PlanId;
  createdAt: string;
  isGuest?: boolean;
  startingBudget?: number;
}

export const AUTH_MODE: 'supabase' | 'local' = isSupabaseConfigured ? 'supabase' : 'local';

type Listener = (user: UserProfile | null) => void;

const ACCOUNTS_KEY = 'sentinel_preview_accounts_v1';
const SESSION_KEY = 'sentinel_preview_session_v1';
const GUEST_KEY = 'sentinel_guest_session_v1';
const listeners = new Set<Listener>();

type StoredAccount = UserProfile & { passwordHash: string };

const notify = (user: UserProfile | null) => {
  listeners.forEach((fn) => fn(user));
};

const friendlyError = (message: string): string => {
  const m = String(message || '').toLowerCase();
  if (m.includes('invalid login') || m.includes('invalid credentials')) {
    return 'That email and password don’t match. Try again.';
  }
  if (m.includes('already registered') || m.includes('already exists')) {
    return 'An account with this email already exists. Try logging in instead.';
  }
  if (m.includes('email not confirmed')) {
    return 'Please confirm your email first. Check your inbox for the confirmation link.';
  }
  if (m.includes('password') && m.includes('at least')) {
    return 'Your password needs at least 8 characters.';
  }
  if (m.includes('rate limit')) {
    return 'Too many attempts. Please wait a minute and try again.';
  }
  if (m.includes('popup-closed')) {
    return 'Sign-in window was closed before finishing. Try again or use email & password.';
  }
  if (m.includes('popup-blocked')) {
    return 'Your browser blocked the sign-in popup. Allow popups or use email & password below.';
  }
  return message || 'Something went wrong. Please try again.';
};

const fromSupabaseUser = (u: SupabaseUser): UserProfile => {
  const meta = (u.user_metadata || {}) as Record<string, unknown>;
  const plan = String(meta.plan || '');
  const budget = Number(meta.starting_budget);
  return {
    id: u.id,
    email: u.email || '',
    fullName: String(meta.full_name || u.email?.split('@')[0] || 'Trader'),
    plan: isPlanId(plan) ? plan : DEFAULT_PLAN,
    createdAt: u.created_at,
    isGuest: false,
    startingBudget: Number.isFinite(budget) && budget >= 25 ? budget : 1000,
  };
};

const fromFirebaseUser = (u: FirebaseUser, overrides?: Partial<UserProfile>): UserProfile => ({
  id: u.uid,
  email: u.email || '',
  fullName: overrides?.fullName || u.displayName || u.email?.split('@')[0] || 'Trader',
  plan: overrides?.plan && isPlanId(overrides.plan) ? overrides.plan : DEFAULT_PLAN,
  createdAt: overrides?.createdAt || u.metadata?.creationTime || new Date().toISOString(),
  isGuest: false,
  startingBudget:
    typeof overrides?.startingBudget === 'number' && overrides.startingBudget >= 25
      ? overrides.startingBudget
      : 1000,
});

const readAccounts = (): Record<string, StoredAccount> => {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '{}');
  } catch {
    return {};
  }
};

const writeAccounts = (accounts: Record<string, StoredAccount>) => {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
};

const readPreviewSession = (): UserProfile | null => {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as UserProfile) : null;
  } catch {
    return null;
  }
};

const setPreviewSession = (user: UserProfile | null) => {
  try {
    if (user) localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore storage errors
  }
  notify(user);
};

const readGuestSession = (): UserProfile | null => {
  try {
    const raw = localStorage.getItem(GUEST_KEY);
    return raw ? (JSON.parse(raw) as UserProfile) : null;
  } catch {
    return null;
  }
};

const writeGuestSession = (guest: UserProfile | null) => {
  try {
    if (guest) localStorage.setItem(GUEST_KEY, JSON.stringify(guest));
    else localStorage.removeItem(GUEST_KEY);
  } catch {
    // ignore storage errors
  }
};

const hashPassword = async (password: string): Promise<string> => {
  const bytes = new TextEncoder().encode('sentinel:' + password);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
};

const strip = ({ passwordHash: _ignored, ...profile }: StoredAccount): UserProfile => profile;

async function syncGuestPortfolioToCloud(guestId: string, guestBudget: number, targetUserId: string) {
  const guestPortfolio = loadPaperPortfolio(guestId, guestBudget || 1000);
  migratePaperPortfolio(guestId, targetUserId);
  writeGuestSession(null);

  try {
    const ws = await fetchCloudWorkspace();
    const hasCloudPositions = Boolean(
      ws?.portfolio && (ws.portfolio.positions.length > 0 || ws.portfolio.closedTrades.length > 0)
    );
    const hasGuestProgress =
      guestPortfolio.positions.length > 0 ||
      guestPortfolio.closedTrades.length > 0 ||
      guestPortfolio.startingBudget !== 1000;

    if (!ws?.portfolio || (!hasCloudPositions && hasGuestProgress)) {
      await saveCloudPortfolio(guestPortfolio);
      savePaperPortfolio(targetUserId, guestPortfolio);
    }
  } catch (err) {
    console.error('Guest portfolio sync notice:', err);
  }
}

/* ------------------------------ Public API ------------------------------- */

export async function getCurrentUser(): Promise<UserProfile | null> {
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user) {
      const base = fromSupabaseUser(data.session.user);
      try {
        const ws = await fetchCloudWorkspace();
        if (ws?.portfolio) savePaperPortfolio(base.id, ws.portfolio);
        if (ws?.profile) {
          return {
            ...base,
            fullName: ws.profile.fullName || base.fullName,
            plan: isPlanId(ws.profile.plan) ? ws.profile.plan : base.plan,
            startingBudget: ws.profile.startingBudget || base.startingBudget,
          };
        }
      } catch {
        // table may not be created yet; fall back cleanly to auth metadata
      }
      return base;
    }
    return readGuestSession();
  }

  // Local browser email/password session takes precedence if present
  const localAccount = readPreviewSession();
  if (localAccount) return localAccount;

  // Or existing Google sign-in session (if user clicked Continue with Google)
  try {
    await auth.authStateReady();
    if (auth.currentUser) {
      return fromFirebaseUser(auth.currentUser);
    }
  } catch {
    // ignore
  }

  return readGuestSession();
}

export function onAuthChange(fn: Listener): () => void {
  listeners.add(fn);

  if (supabase) {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        fn(fromSupabaseUser(session.user));
      } else {
        fn(readGuestSession());
      }
    });
    return () => {
      listeners.delete(fn);
      data.subscription.unsubscribe();
    };
  }

  const unsubFb = onAuthStateChanged(auth, (fbUser) => {
    if (fbUser) {
      fn(fromFirebaseUser(fbUser));
    }
  });

  return () => {
    listeners.delete(fn);
    unsubFb();
  };
}

/** Instant frictionless guest entry — no email or password needed. */
export function enterGuestMode(startingBudget = 1000, plan: PlanId = DEFAULT_PLAN): UserProfile {
  const existing = readGuestSession();
  if (existing && existing.isGuest) {
    const updated: UserProfile = {
      ...existing,
      plan: plan || existing.plan,
      startingBudget: startingBudget || existing.startingBudget || 1000,
    };
    writeGuestSession(updated);
    notify(updated);
    return updated;
  }

  const guest: UserProfile = {
    id:
      'guest_' +
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID().slice(0, 10)
        : Math.random().toString(36).slice(2, 10)),
    email: '',
    fullName: 'Guest Trader',
    plan,
    createdAt: new Date().toISOString(),
    isGuest: true,
    startingBudget,
  };
  writeGuestSession(guest);
  notify(guest);
  return guest;
}

export function updateProfileBudget(user: UserProfile, startingBudget: number): UserProfile {
  const updated: UserProfile = { ...user, startingBudget };
  if (user.isGuest) {
    writeGuestSession(updated);
    notify(updated);
    return updated;
  }

  if (supabase || auth.currentUser) {
    void updateCloudProfile({ startingBudget }).catch((err) =>
      console.error('Profile budget sync notice:', err)
    );
    notify(updated);
  } else {
    setPreviewSession(updated);
  }
  return updated;
}

export interface SignUpInput {
  email: string;
  password: string;
  fullName: string;
  plan: PlanId;
  startingBudget?: number;
}

export interface SignUpResult {
  user: UserProfile | null;
  needsEmailConfirmation: boolean;
}

export async function signUp(input: SignUpInput): Promise<SignUpResult> {
  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();
  if (input.password.length < 8) {
    throw new Error('Your password needs at least 8 characters.');
  }

  const activeGuest = readGuestSession();
  const budget = input.startingBudget || activeGuest?.startingBudget || 1000;

  if (supabase) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password: input.password,
      options: {
        data: { full_name: fullName, plan: input.plan, starting_budget: budget },
        emailRedirectTo: `${window.location.origin}/app`,
      },
    });
    if (error) throw new Error(friendlyError(error.message));
    if (data.user && data.user.identities && data.user.identities.length === 0) {
      throw new Error(friendlyError('already registered'));
    }
    if (!data.session) {
      if (data.user && activeGuest) {
        migratePaperPortfolio(activeGuest.id, data.user.id);
      }
      return { user: null, needsEmailConfirmation: true };
    }

    const created = fromSupabaseUser(data.session.user);
    void updateCloudProfile({ fullName: created.fullName, plan: created.plan, startingBudget: budget }).catch(
      () => {}
    );
    if (activeGuest) {
      await syncGuestPortfolioToCloud(activeGuest.id, activeGuest.startingBudget || budget, created.id);
    } else {
      writeGuestSession(null);
    }
    notify(created);
    return { user: created, needsEmailConfirmation: false };
  }

  // Local browser account (zero billing or external keys required)
  const accounts = readAccounts();
  if (accounts[email]) throw new Error(friendlyError('already registered'));
  const account: StoredAccount = {
    id: 'usr_' + crypto.randomUUID().slice(0, 12),
    email,
    fullName: fullName || email.split('@')[0],
    plan: input.plan,
    createdAt: new Date().toISOString(),
    isGuest: false,
    startingBudget: budget,
    passwordHash: await hashPassword(input.password),
  };
  accounts[email] = account;
  writeAccounts(accounts);
  if (activeGuest) {
    migratePaperPortfolio(activeGuest.id, account.id);
    writeGuestSession(null);
  }
  const user = strip(account);
  setPreviewSession(user);
  return { user, needsEmailConfirmation: false };
}

export async function logIn(emailInput: string, password: string): Promise<UserProfile> {
  const email = emailInput.trim().toLowerCase();
  const activeGuest = readGuestSession();

  if (supabase) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(friendlyError(error.message));
    const loggedIn = fromSupabaseUser(data.user);
    if (activeGuest) {
      await syncGuestPortfolioToCloud(activeGuest.id, activeGuest.startingBudget || 1000, loggedIn.id);
    } else {
      writeGuestSession(null);
    }
    notify(loggedIn);
    return loggedIn;
  }

  const account = readAccounts()[email];
  if (!account || account.passwordHash !== (await hashPassword(password))) {
    throw new Error(friendlyError('invalid login'));
  }
  if (activeGuest) {
    migratePaperPortfolio(activeGuest.id, account.id);
    writeGuestSession(null);
  }
  const user = strip(account);
  setPreviewSession(user);
  return user;
}

export async function signInWithGoogle(options?: {
  plan?: PlanId;
  startingBudget?: number;
}): Promise<UserProfile> {
  const activeGuest = readGuestSession();
  try {
    const cred = await signInWithGooglePopup();
    const fbUser = cred.user;
    let profile = fromFirebaseUser(fbUser, {
      plan: options?.plan,
      startingBudget: options?.startingBudget || activeGuest?.startingBudget,
    });

    try {
      const ws = await fetchCloudWorkspace();
      if (ws?.profile) {
        profile = {
          ...profile,
          fullName: ws.profile.fullName || profile.fullName,
          plan: isPlanId(ws.profile.plan) ? ws.profile.plan : profile.plan,
          startingBudget: ws.profile.startingBudget || profile.startingBudget,
        };
      }
      if (options?.plan && isPlanId(options.plan)) {
        await updateCloudProfile({
          plan: options.plan,
          startingBudget: options.startingBudget || activeGuest?.startingBudget || profile.startingBudget,
        });
      }
    } catch (err) {
      console.error('Workspace sync notice:', err);
    }

    if (activeGuest) {
      await syncGuestPortfolioToCloud(activeGuest.id, activeGuest.startingBudget || 1000, fbUser.uid);
    }

    notify(profile);
    return profile;
  } catch (err: any) {
    throw new Error(friendlyError(err?.code || err?.message || 'Unable to sign in with Google.'));
  }
}

export async function logOut(): Promise<void> {
  writeGuestSession(null);
  if (supabase) {
    await supabase.auth.signOut();
  }
  if (auth.currentUser) {
    try {
      await firebaseLogOut();
    } catch {
      // ignore
    }
  }
  setPreviewSession(null);
}
