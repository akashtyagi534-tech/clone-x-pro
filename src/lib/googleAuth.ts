import { Capacitor, registerPlugin } from '@capacitor/core';
import type { GoogleAccountProfile, ProviderConfig } from '../types/ai';

export const GOOGLE_AI_STUDIO_KEY_URL = 'https://aistudio.google.com/apikey';
const GOOGLE_ACCOUNT_STORAGE_KEY = 'clonex_pro_google_account_v1';

interface GoogleAuthPluginInterface {
  pickGoogleAccount(): Promise<{
    email: string;
    name?: string;
    accountType?: string;
  }>;
  prepareLoopbackServer(): Promise<{
    port: number;
    redirectUri: string;
  }>;
  awaitOAuthCallback(options: { authUrl: string }): Promise<{
    code?: string;
    state?: string;
    error?: string;
  }>;
}

const NativeGoogleAuth = registerPlugin<GoogleAuthPluginInterface>('GoogleAuth');

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (cfg: {
            client_id: string;
            scope: string;
            hint?: string;
            callback: (resp: {
              access_token?: string;
              expires_in?: number;
              scope?: string;
              error?: string;
            }) => void;
          }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
        };
      };
    };
  }
}

export function loadGoogleAccount(): GoogleAccountProfile | null {
  try {
    const raw = localStorage.getItem(GOOGLE_ACCOUNT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GoogleAccountProfile;
    if (parsed && typeof parsed.email === 'string' && parsed.email.includes('@')) {
      return parsed;
    }
  } catch {
    // Ignore parse/storage errors
  }
  return null;
}

export function saveGoogleAccount(profile: GoogleAccountProfile | null): void {
  try {
    if (!profile) {
      localStorage.removeItem(GOOGLE_ACCOUNT_STORAGE_KEY);
    } else {
      localStorage.setItem(GOOGLE_ACCOUNT_STORAGE_KEY, JSON.stringify(profile));
    }
  } catch {
    // Ignore storage errors
  }
}

export function isGeminiReady(
  googleConfig?: ProviderConfig,
  googleAccount?: GoogleAccountProfile | null
): boolean {
  const hasSavedApiKey = Boolean(
    googleConfig?.keys?.some((k) => k.enabled && k.key.trim().length > 0)
  );
  const hasValidOAuth =
    googleConfig?.authMode === 'sign_in' &&
    Boolean(googleConfig.oauthToken?.trim()) &&
    (!googleAccount?.expiresAt || googleAccount.expiresAt > Date.now() + 10_000);
  if (!hasSavedApiKey && !hasValidOAuth) return false;

  // Never claim "Ready" for a model the app already knows is unavailable/deprecated.
  if (googleConfig?.lastModelError) return false;

  // If the live model list was fetched, the selected model must actually exist in it.
  const selected = googleConfig?.selectedModelId;
  const discovered = googleConfig?.discoveredModels;
  if (
    selected &&
    discovered &&
    discovered.length > 0 &&
    !discovered.some((m) => m.id === selected)
  ) {
    return false;
  }
  return true;
}

export async function testGeminiOAuthScope(accessToken: string): Promise<boolean> {
  const token = accessToken.trim();
  if (!token) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      }
    );
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function generatePkcePair(): Promise<{
  codeVerifier: string;
  codeChallenge: string;
}> {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const codeVerifier = toBase64Url(randomBytes);
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(codeVerifier)
  );
  const codeChallenge = toBase64Url(new Uint8Array(digest));
  return { codeVerifier, codeChallenge };
}

async function loadGisScript(): Promise<void> {
  if (typeof window === 'undefined') throw new Error('Web environment unavailable.');
  if (window.google?.accounts?.oauth2) return;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-cx-gis="1"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In script.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.setAttribute('data-cx-gis', '1');
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Unable to load Google OAuth client script.'));
    document.head.appendChild(script);
  });
}

async function fetchGoogleUserInfo(accessToken: string): Promise<{
  email: string;
  name?: string;
  picture?: string;
}> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Unable to read Google profile (HTTP ${res.status})`);
  }
  const json = (await res.json()) as {
    email?: string;
    name?: string;
    picture?: string;
  };
  if (!json.email) throw new Error('Google profile did not include an email address.');
  return {
    email: json.email,
    name: json.name,
    picture: json.picture,
  };
}

export interface GoogleSignInResult {
  profile: GoogleAccountProfile;
  geminiOAuthReady: boolean;
}

export async function signInWithGoogleOAuth(params: {
  oauthClientId?: string;
  includeGeminiScope?: boolean;
  loginHint?: string;
}): Promise<GoogleSignInResult> {
  const clientId = (params.oauthClientId || '').trim();
  const baseScopes = [
    'openid',
    'email',
    'profile',
    ...(params.includeGeminiScope
      ? ['https://www.googleapis.com/auth/generative-language.retriever']
      : []),
  ].join(' ');

  // 1. Native Android OAuth 2.0 PKCE via loopback listener when Client ID is configured
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('GoogleAuth')) {
    if (clientId) {
      const { redirectUri } = await NativeGoogleAuth.prepareLoopbackServer();
      const { codeVerifier, codeChallenge } = await generatePkcePair();
      const state = `cx_${Date.now().toString(36)}`;
      const authUrl =
        'https://accounts.google.com/o/oauth2/v2/auth?' +
        new URLSearchParams({
          client_id: clientId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: baseScopes,
          code_challenge: codeChallenge,
          code_challenge_method: 'S256',
          state,
          access_type: 'offline',
          prompt: 'consent select_account',
          ...(params.loginHint ? { login_hint: params.loginHint } : {}),
        }).toString();

      const cb = await NativeGoogleAuth.awaitOAuthCallback({ authUrl });
      if (cb.error || !cb.code) {
        throw new Error(cb.error || 'Google OAuth authorization cancelled.');
      }

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: cb.code,
          client_id: clientId,
          code_verifier: codeVerifier,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }).toString(),
      });
      const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
        access_token?: string;
        expires_in?: number;
        error_description?: string;
      };
      if (!tokenRes.ok || !tokenJson.access_token) {
        throw new Error(
          tokenJson.error_description || 'Google token exchange failed.'
        );
      }

      const info = await fetchGoogleUserInfo(tokenJson.access_token);
      const hasGeminiScope = params.includeGeminiScope
        ? await testGeminiOAuthScope(tokenJson.access_token)
        : false;
      const profile: GoogleAccountProfile = {
        email: info.email,
        name: info.name,
        avatarUrl: info.picture,
        accessToken: tokenJson.access_token,
        expiresAt: tokenJson.expires_in
          ? Date.now() + tokenJson.expires_in * 1000
          : undefined,
        hasGeminiOAuthScope: hasGeminiScope,
        oauthClientId: clientId,
        signedInAt: Date.now(),
        authMethod: 'oauth2',
      };
      saveGoogleAccount(profile);
      return { profile, geminiOAuthReady: hasGeminiScope };
    }

    // 2. Native Android official Google AccountManager Chooser (works zero-config on phone)
    const picked = await NativeGoogleAuth.pickGoogleAccount();
    const profile: GoogleAccountProfile = {
      email: picked.email,
      name: picked.name || picked.email.split('@')[0],
      signedInAt: Date.now(),
      authMethod: 'android-account',
    };
    saveGoogleAccount(profile);
    return { profile, geminiOAuthReady: false };
  }

  // 3. Web Google Identity Services (GIS) popup token flow when Client ID is configured
  if (!clientId) {
    throw new Error('GOOGLE_CLIENT_ID_REQUIRED');
  }
  await loadGisScript();
  const accessToken = await new Promise<string>((resolve, reject) => {
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      reject(new Error('Google Identity Services failed to initialize.'));
      return;
    }
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: baseScopes,
      hint: params.loginHint,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error || 'Google Sign-In popup dismissed.'));
          return;
        }
        resolve(resp.access_token);
      },
    });
    client.requestAccessToken({ prompt: 'select_account' });
  });

  const info = await fetchGoogleUserInfo(accessToken);
  const hasGeminiScope = params.includeGeminiScope
    ? await testGeminiOAuthScope(accessToken)
    : false;
  const profile: GoogleAccountProfile = {
    email: info.email,
    name: info.name,
    avatarUrl: info.picture,
    accessToken,
    expiresAt: Date.now() + 3500 * 1000,
    hasGeminiOAuthScope: hasGeminiScope,
    oauthClientId: clientId,
    signedInAt: Date.now(),
    authMethod: 'web-gis',
  };
  saveGoogleAccount(profile);
  return { profile, geminiOAuthReady: hasGeminiScope };
}

export async function connectFreeGeminiForAccount(params: {
  account: GoogleAccountProfile | null;
  googleConfig?: ProviderConfig;
  onActivateOAuthToken: (accessToken: string) => void;
  onActivateExistingKey: () => void;
}): Promise<{
  connected: boolean;
  method?: 'saved-key' | 'oauth';
  needsApiKeyPrompt?: boolean;
  message: string;
}> {
  const { account, googleConfig, onActivateOAuthToken, onActivateExistingKey } = params;

  // 1. Check if a saved Gemini API key is already present for this user
  const hasKey = Boolean(googleConfig?.keys?.some((k) => k.enabled && k.key.trim().length > 0));
  if (hasKey) {
    onActivateExistingKey();
    return {
      connected: true,
      method: 'saved-key',
      message: 'Gemini Ready ✓ Using your saved Gemini API key.',
    };
  }

  // 2. Test whether the signed-in Google account already holds a working generativelanguage OAuth token
  if (account?.accessToken && (!account.expiresAt || account.expiresAt > Date.now() + 10_000)) {
    const scopeOk = await testGeminiOAuthScope(account.accessToken);
    if (scopeOk) {
      const updated = { ...account, hasGeminiOAuthScope: true };
      saveGoogleAccount(updated);
      onActivateOAuthToken(account.accessToken);
      return {
        connected: true,
        method: 'oauth',
        message: `Gemini Ready ✓ Connected via Google OAuth (${account.email}).`,
      };
    }
  }

  // 3. OAuth scope not enabled -> guide cleanly to 1-tap AI Studio key + Paste & Save
  return {
    connected: false,
    needsApiKeyPrompt: true,
    message: 'Tap "Get Free Gemini Key (1-Tap)", copy your key, then tap "Paste & Save".',
  };
}
