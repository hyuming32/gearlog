import { db } from '@/db/db';

/**
 * Google 登入（Google Identity Services token model）。
 * - 動態載入 https://accounts.google.com/gsi/client（只載一次）
 * - scope：https://www.googleapis.com/auth/drive.file（只能存取本 App 建立或使用者選取的檔案）
 * - token 過期（約 1 小時）或剩不到 5 分鐘時靜默重取
 * - Client ID 放在 .env：VITE_GOOGLE_CLIENT_ID
 */

export interface AuthState {
  signedIn: boolean;
  email?: string;
  accessToken?: string;
  expiresAt?: number;
  /** token 過期且靜默重取失敗時為 true，需由使用者點擊重新登入 */
  needsAuth?: boolean;
}

export class AuthRequiredError extends Error {
  constructor(message = 'Google 登入已過期，請重新登入') {
    super(message);
    this.name = 'AuthRequiredError';
  }
}

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const AUTH_STORAGE_KEY = 'gearlog.auth';
const CONSENTED_STORAGE_KEY = 'gearlog.auth.consented';
const GSI_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

/* ---------- 最小的 Google Identity Services 型別宣告 ---------- */

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface TokenClientError {
  type?: string;
  message?: string;
}

interface TokenClient {
  requestAccessToken(overrideConfig?: { prompt?: string; hint?: string }): void;
}

interface TokenClientConfig {
  client_id: string;
  scope: string;
  callback: (resp: TokenResponse) => void;
  error_callback?: (err: TokenClientError) => void;
}

interface GoogleOAuth2 {
  initTokenClient(config: TokenClientConfig): TokenClient;
  revoke(token: string, done?: () => void): void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleOAuth2;
      };
    };
  }
}

type AuthListener = (state: AuthState) => void;

interface StoredAuth {
  email?: string;
  accessToken?: string;
  expiresAt?: number;
}

/* ---------- 狀態與通知 ---------- */

const listeners = new Set<AuthListener>();
let state: AuthState = loadInitialState();
let gsiLoadPromise: Promise<void> | null = null;
let refreshPromise: Promise<string> | null = null;

function loadInitialState(): AuthState {
  if (typeof window === 'undefined') return { signedIn: false };
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return { signedIn: false };
    const parsed = JSON.parse(raw) as StoredAuth;
    if (!parsed.accessToken || !parsed.expiresAt) return { signedIn: false };
    if (Date.now() < parsed.expiresAt) {
      return {
        signedIn: true,
        email: parsed.email,
        accessToken: parsed.accessToken,
        expiresAt: parsed.expiresAt,
      };
    }
    // token 已過期，但保留 email 並標記需要重新登入，讓使用者可以一鍵重連
    return {
      signedIn: true,
      email: parsed.email,
      needsAuth: true,
    };
  } catch {
    return { signedIn: false };
  }
}

function saveState(next: AuthState): void {
  state = next;
  if (typeof window !== 'undefined') {
    try {
      if (next.signedIn) {
        const stored: StoredAuth = {
          email: next.email,
          accessToken: next.accessToken,
          expiresAt: next.expiresAt,
        };
        window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(stored));
      } else {
        window.localStorage.removeItem(AUTH_STORAGE_KEY);
      }
    } catch {
      // 忽略瀏覽器無痕模式等儲存錯誤
    }
  }
  listeners.forEach((fn) => fn(state));
}

export function getAuthState(): AuthState {
  return state;
}

export function subscribeAuth(fn: AuthListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/* ---------- 載入 Google Identity Services ---------- */

function getClientId(): string {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    throw new Error('尚未設定 VITE_GOOGLE_CLIENT_ID（請在專案根目錄 .env 填入 Google 用戶端 ID）');
  }
  return clientId;
}

function ensureGsiLoaded(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gsiLoadPromise) return gsiLoadPromise;

  gsiLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GSI_SCRIPT_URL}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gsiLoadPromise = null;
          reject(new Error('無法載入 Google 登入腳本，請檢查網路連線'));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GSI_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.oauth2) {
        resolve();
      } else {
        gsiLoadPromise = null;
        reject(new Error('Google 登入元件載入失敗'));
      }
    };
    script.onerror = () => {
      gsiLoadPromise = null;
      reject(new Error('無法載入 Google 登入腳本，請檢查網路連線'));
    };
    document.head.appendChild(script);
  });

  return gsiLoadPromise;
}

function formatGsiError(err: TokenClientError): string {
  if (err.type === 'popup_closed') return '已取消 Google 登入';
  if (err.type === 'popup_failed_to_open') return '無法開啟 Google 登入視窗，請允許彈出視窗後再試';
  return err.message || 'Google 登入失敗';
}

async function requestToken(prompt: 'consent' | ''): Promise<{ accessToken: string; expiresAt: number }> {
  const clientId = getClientId();
  await ensureGsiLoaded();

  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google 登入元件尚未就緒');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          finish(() => reject(new Error(resp.error_description || resp.error || '未取得 Google 存取權杖')));
          return;
        }
        const expiresInSec = typeof resp.expires_in === 'number' ? resp.expires_in : 3600;
        const expiresAt = Date.now() + expiresInSec * 1000;
        finish(() => resolve({ accessToken: resp.access_token!, expiresAt }));
      },
      error_callback: (err) => {
        finish(() => reject(new Error(formatGsiError(err))));
      },
    });

    try {
      client.requestAccessToken({ prompt, hint: state.email });
    } catch (e) {
      finish(() => reject(e instanceof Error ? e : new Error('無法啟動 Google 授權流程')));
    }
  });
}

async function fetchUserEmail(accessToken: string): Promise<string | undefined> {
  const res = await fetch(
    'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) return undefined;
  const data = (await res.json()) as { user?: { emailAddress?: string; displayName?: string } };
  return data.user?.emailAddress || data.user?.displayName;
}

/* ---------- 公開 API ---------- */

/** 使用者點擊「使用 Google 登入」或重新授權 */
export async function signIn(): Promise<AuthState> {
  const hasConsented =
    typeof window !== 'undefined' && window.localStorage.getItem(CONSENTED_STORAGE_KEY) === '1';
  const { accessToken, expiresAt } = await requestToken(hasConsented ? '' : 'consent');

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CONSENTED_STORAGE_KEY, '1');
    } catch {
      // 忽略儲存錯誤
    }
  }

  let email = state.email;
  try {
    email = (await fetchUserEmail(accessToken)) ?? email;
  } catch {
    // 取得 email 失敗不阻斷登入
  }

  const next: AuthState = {
    signedIn: true,
    email,
    accessToken,
    expiresAt,
    needsAuth: false,
  };
  saveState(next);
  return next;
}

/** 強制靜默重取 access token（供剩餘時間不足或 401 重試使用） */
export async function forceRefreshToken(): Promise<string> {
  if (!state.signedIn) {
    throw new AuthRequiredError('尚未登入 Google 帳號');
  }
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const { accessToken, expiresAt } = await requestToken('');
      saveState({
        ...state,
        signedIn: true,
        accessToken,
        expiresAt,
        needsAuth: false,
      });
      return accessToken;
    } catch {
      saveState({
        ...state,
        signedIn: true,
        accessToken: undefined,
        expiresAt: undefined,
        needsAuth: true,
      });
      throw new AuthRequiredError();
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

/** 取得可用的 access token；剩不到 5 分鐘時會嘗試靜默重取 */
export async function getAccessToken(): Promise<string> {
  if (!state.signedIn) {
    throw new AuthRequiredError('尚未登入 Google 帳號');
  }
  if (state.accessToken && state.expiresAt && state.expiresAt - Date.now() > REFRESH_MARGIN_MS) {
    return state.accessToken;
  }
  return forceRefreshToken();
}

/** 登出：撤銷 token、清除 localStorage 與帳號相關同步紀錄（保留物品資料） */
export async function signOut(): Promise<void> {
  const token = state.accessToken;
  if (token) {
    try {
      await ensureGsiLoaded();
      await new Promise<void>((resolve) => {
        const oauth2 = window.google?.accounts?.oauth2;
        if (!oauth2) {
          resolve();
          return;
        }
        oauth2.revoke(token, () => resolve());
      });
    } catch {
      // 撤銷失敗仍繼續清除本機狀態
    }
  }

  saveState({ signedIn: false });

  try {
    await db.syncRecords.bulkDelete(['root/personal', 'changes/personal']);
    await db.settings.delete('sync.startPageToken');
  } catch (e) {
    console.error('清除帳號同步紀錄失敗', e);
  }
}
