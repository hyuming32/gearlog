/**
 * Google 登入（Google Identity Services token model）。
 *
 * TODO:
 * - 載入 https://accounts.google.com/gsi/client
 * - 用 google.accounts.oauth2.initTokenClient 取得 access token
 * - scope：https://www.googleapis.com/auth/drive.file（只能存取本 App 建立或使用者選取的檔案）
 *   團隊共用資料夾需透過 Google Picker 讓使用者選取一次，才能在 drive.file 範圍內存取
 * - token 過期（約 1 小時）時靜默重取
 * - Client ID 放在 .env：VITE_GOOGLE_CLIENT_ID
 */

export interface AuthState {
  signedIn: boolean;
  email?: string;
  accessToken?: string;
  expiresAt?: number;
}

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

let state: AuthState = { signedIn: false };

export function getAuthState(): AuthState {
  return state;
}

export async function signIn(): Promise<AuthState> {
  // TODO: 實作 GIS token client
  throw new Error('Google 登入尚未實作（見 src/sync/auth.ts TODO）');
}

export async function signOut(): Promise<void> {
  // TODO: google.accounts.oauth2.revoke
  state = { signedIn: false };
}
