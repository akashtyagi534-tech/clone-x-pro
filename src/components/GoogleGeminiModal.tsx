import { useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  ExternalLink,
  KeyRound,
  LogIn,
  LogOut,
  RefreshCw,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { GOOGLE_AI_STUDIO_KEY_URL } from '../lib/googleAuth';
import type { GoogleAccountProfile } from '../types/ai';

interface GoogleGeminiModalProps {
  open: boolean;
  initialView?: 'account' | 'gemini';
  googleAccount: GoogleAccountProfile | null;
  geminiReady: boolean;
  oauthClientId: string;
  signingIn?: boolean;
  authMessage?: string | null;
  authError?: string | null;
  onUpdateOAuthClientId: (clientId: string) => void;
  onSignInGoogle: (includeGeminiScope?: boolean) => void;
  onSignOutGoogle: () => void;
  onConnectFreeGemini: () => void;
  onSaveGeminiKey: (apiKey: string) => void;
  onUseGeminiPrimary: () => void;
  onClose: () => void;
}

export function GoogleGeminiModal({
  open,
  initialView = 'account',
  googleAccount,
  geminiReady,
  oauthClientId,
  signingIn = false,
  authMessage = null,
  authError = null,
  onUpdateOAuthClientId,
  onSignInGoogle,
  onSignOutGoogle,
  onConnectFreeGemini,
  onSaveGeminiKey,
  onUseGeminiPrimary,
  onClose,
}: GoogleGeminiModalProps) {
  const [keyDraft, setKeyDraft] = useState('');
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [showClientIdField, setShowClientIdField] = useState(
    initialView === 'account' && Boolean(oauthClientId)
  );

  if (!open) return null;

  const handlePasteAndSave = async () => {
    setPasteNotice(null);
    let candidate = keyDraft.trim();
    if (!candidate && typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      try {
        candidate = (await navigator.clipboard.readText()).trim();
        if (candidate) setKeyDraft(candidate);
      } catch {
        setPasteNotice('Paste your Gemini key into the box first, then tap Paste & Save.');
        return;
      }
    }
    if (!candidate) {
      setPasteNotice('Paste your Gemini API key (AIza… or AQ.…) above first.');
      return;
    }
    onSaveGeminiKey(candidate);
    setKeyDraft('');
    setPasteNotice('Gemini key saved ✓ Model verify hote hi Ready badge update hoga.');
  };

  return (
    <div className="cx-backdrop" onClick={onClose}>
      <div
        className="cx-sheet"
        style={{ height: 'auto', maxHeight: 'min(90dvh, 720px)', maxWidth: 480 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cx-sheet-handle" />
        <div className="cx-sheet-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <img
              src="./logo.png"
              alt="Clone X Pro"
              style={{ width: 28, height: 28, borderRadius: 7, objectFit: 'cover' }}
            />
            <div>
              <h2 className="cx-sheet-title" style={{ margin: 0 }}>
                Gmail Account &amp; Free Gemini
              </h2>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                Google Sign-In &amp; 1-Tap Free Tier Connection
              </div>
            </div>
          </div>
          <button
            type="button"
            className="cx-icon-btn"
            style={{ width: 32, height: 32 }}
            onClick={onClose}
            aria-label="Close Google Account modal"
          >
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          {/* Section 1: Google Sign-In Status */}
          <div
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <UserCheck size={15} color="#38bdf8" /> Google / Gmail Account
              </span>
              <span className={`cx-badge ${googleAccount ? 'free' : 'muted'}`}>
                {googleAccount ? 'Signed In' : 'Not signed in'}
              </span>
            </div>

            {googleAccount ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                  {googleAccount.avatarUrl ? (
                    <img
                      src={googleAccount.avatarUrl}
                      alt={googleAccount.email}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '50%',
                        objectFit: 'cover',
                        flexShrink: 0,
                      }}
                    />
                  ) : (
                    <span
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '50%',
                        background: 'linear-gradient(135deg, #38bdf8, #10b981)',
                        color: '#05080d',
                        fontWeight: 800,
                        fontSize: 14,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {googleAccount.email.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {googleAccount.name || googleAccount.email.split('@')[0]}
                    </div>
                    <div
                      className="cx-mono"
                      style={{
                        fontSize: 11.5,
                        color: 'var(--text-secondary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {googleAccount.email}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="cx-secondary-btn"
                    style={{ padding: '5px 8px', fontSize: 11 }}
                    onClick={() => onSignInGoogle(true)}
                    disabled={signingIn}
                  >
                    <RefreshCw size={11} /> Switch
                  </button>
                  <button
                    type="button"
                    className="cx-secondary-btn"
                    style={{ padding: '5px 8px', fontSize: 11, color: '#f87171' }}
                    onClick={onSignOutGoogle}
                  >
                    <LogOut size={11} /> Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button
                  type="button"
                  className="cx-primary-btn"
                  style={{ width: '100%', justifyContent: 'center' }}
                  disabled={signingIn}
                  onClick={() => onSignInGoogle(true)}
                >
                  <LogIn size={15} />
                  {signingIn ? 'Signing in to Google…' : 'Sign in with Gmail / Google'}
                </button>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  Uses Android Google Account Picker or OAuth 2.0 to show your Gmail in header &amp; enable 1-tap Gemini setup.
                </div>
              </div>
            )}

            <button
              type="button"
              className="cx-copy-btn"
              style={{ alignSelf: 'flex-start', fontSize: 11 }}
              onClick={() => setShowClientIdField((v) => !v)}
            >
              {showClientIdField ? 'Hide OAuth 2.0 Client ID' : 'Configure Google OAuth 2.0 Client ID (Optional)'}
            </button>

            {showClientIdField && (
              <input
                className="cx-input cx-mono"
                style={{ fontSize: 11.5 }}
                placeholder="1234567890-abc....apps.googleusercontent.com"
                value={oauthClientId}
                onChange={(e) => onUpdateOAuthClientId(e.target.value)}
              />
            )}

            {authError && (
              <div className="cx-badge danger" style={{ whiteSpace: 'normal', padding: '6px 9px' }}>
                {authError}
              </div>
            )}
            {authMessage && (
              <div className="cx-badge free" style={{ whiteSpace: 'normal', padding: '6px 9px' }}>
                {authMessage}
              </div>
            )}
          </div>

          {/* Section 2: Seamless 1-Tap Free Gemini Connection */}
          <div
            style={{
              background: 'var(--bg-primary)',
              border: geminiReady
                ? '1px solid rgba(16, 185, 129, 0.45)'
                : '1px solid var(--accent-soft-border)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={15} color="#10b981" /> Free Gemini Tier (1-Tap)
              </span>
              <span className={`cx-badge ${geminiReady ? 'free' : 'warn'}`}>
                {geminiReady ? 'Gemini Ready ✓' : 'Connect Gemini'}
              </span>
            </div>

            {geminiReady ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, color: '#6ee7b7', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircle2 size={15} />
                  <span>Gemini 2.5 Flash is connected and ready for fast Q&amp;A and coding.</span>
                </div>
                <button
                  type="button"
                  className="cx-primary-btn"
                  onClick={() => {
                    onUseGeminiPrimary();
                    onClose();
                  }}
                >
                  <Sparkles size={14} /> Use Gemini 2.5 Flash Now
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  className="cx-primary-btn"
                  onClick={onConnectFreeGemini}
                >
                  <Sparkles size={14} /> Connect Free Gemini
                </button>

                <div
                  style={{
                    borderTop: '1px solid var(--border-subtle)',
                    paddingTop: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <a
                    href={GOOGLE_AI_STUDIO_KEY_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="cx-secondary-btn"
                    style={{ textDecoration: 'none', justifyContent: 'center' }}
                  >
                    <KeyRound size={13} color="#38bdf8" />
                    <span>Get Free Gemini Key (1-Tap)</span>
                    <ExternalLink size={12} />
                  </a>

                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="cx-input cx-mono"
                      type="password"
                      placeholder="Paste AIza… / AQ.… Gemini key here"
                      value={keyDraft}
                      onChange={(e) => setKeyDraft(e.target.value)}
                    />
                    <button
                      type="button"
                      className="cx-primary-btn"
                      style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                      onClick={() => void handlePasteAndSave()}
                    >
                      <ClipboardPaste size={13} /> Paste &amp; Save
                    </button>
                  </div>

                  {pasteNotice && (
                    <div className="cx-badge connected" style={{ fontSize: 11 }}>
                      {pasteNotice}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
