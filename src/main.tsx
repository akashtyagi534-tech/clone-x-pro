import { StrictMode, Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { loadSettings } from './lib/storage';
import { applyThemeToDocument } from './lib/themes';
import './index.css';

try {
  const initialSettings = loadSettings();
  applyThemeToDocument(initialSettings.themePreset, initialSettings.customTheme);
} catch {
  // Default CSS theme variables remain active if localStorage is restricted
}

interface ErrorBoundaryState {
  error: Error | null;
}

class RootErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: '100dvh',
            padding: 20,
            background: '#14141C',
            color: '#F8FAFC',
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          <h2 style={{ margin: '0 0 8px', color: '#f87171', fontSize: 18 }}>
            Clone X Pro Render Error
          </h2>
          <pre
            style={{
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              background: '#0D0D12',
              border: '1px solid #262635',
              borderRadius: 10,
              padding: 12,
              fontSize: 12,
              color: '#fca5a5',
            }}
          >
            {this.state.error.stack || this.state.error.message}
          </pre>
          <button
            type="button"
            onClick={() => {
              try {
                localStorage.clear();
              } catch {
                // Ignore storage errors
              }
              window.location.reload();
            }}
            style={{
              marginTop: 12,
              padding: '10px 14px',
              borderRadius: 8,
              border: 'none',
              background: '#6366f1',
              color: '#ffffff',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Reset Local Data & Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootEl = document.getElementById('root')!;
rootEl.setAttribute('data-cx-mounted', '1');

createRoot(rootEl).render(
  <StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </StrictMode>
);
