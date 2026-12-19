import type { GeneratedFile } from '../types/ai';

/**
 * Offline preview bundler + runtime telemetry shim.
 * The shim is injected into the preview document ONLY (saved source files are untouched):
 * it reports errors, unhandled rejections, console errors, blank screens, overflow and
 * broken images to the host app via postMessage.
 */

export const RUNTIME_EVENT_TYPE = 'CLONEX_RUNTIME_EVENT';

export interface PreviewRuntimeEvent {
  type: string;
  level?: string;
  message?: string;
  stack?: string;
  line?: number;
  file?: string;
  meta?: Record<string, unknown>;
}

export function parseRuntimeEvent(data: unknown): PreviewRuntimeEvent | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as { type?: string; payload?: Record<string, unknown> };
  if (obj.type !== RUNTIME_EVENT_TYPE || !obj.payload) return null;
  const payload = obj.payload;
  return {
    type: String(payload.type || 'event'),
    level: payload.level ? String(payload.level) : undefined,
    message: payload.message ? String(payload.message) : undefined,
    stack: payload.stack ? String(payload.stack) : undefined,
    line: typeof payload.line === 'number' ? payload.line : undefined,
    file: payload.file ? String(payload.file) : undefined,
    meta:
      payload.meta && typeof payload.meta === 'object'
        ? (payload.meta as Record<string, unknown>)
        : undefined,
  };
}

export function buildTelemetryShim(): string {
  return `<script>
(function () {
  var TYPE = '${RUNTIME_EVENT_TYPE}';
  function send(type, payload) {
    try {
      window.parent.postMessage({ type: TYPE, payload: Object.assign({ type: type }, payload || {}) }, '*');
    } catch (e) {}
  }
  window.addEventListener('error', function (ev) {
    send('error', {
      level: 'error',
      message: String(ev.message || 'Runtime error'),
      stack: ev.error && ev.error.stack ? String(ev.error.stack) : '',
      line: ev.lineno || 0,
      file: ev.filename || ''
    });
  });
  window.addEventListener('unhandledrejection', function (ev) {
    var reason = ev.reason;
    send('unhandledrejection', {
      level: 'error',
      message: reason && reason.message ? String(reason.message) : String(reason),
      stack: reason && reason.stack ? String(reason.stack) : ''
    });
  });
  var origConsoleError = console.error;
  console.error = function () {
    try {
      send('console-error', {
        level: 'error',
        message: Array.prototype.slice.call(arguments).map(String).join(' ')
      });
    } catch (e) {}
    return origConsoleError.apply(console, arguments);
  };
  function audit() {
    try {
      var bodyLen = (document.body ? document.body.innerHTML : '').trim().length;
      if (bodyLen < 20) {
        send('blank-screen', { level: 'error', message: 'Blank screen: body has ' + bodyLen + ' chars' });
      }
      var doc = document.documentElement;
      var overflowPx = doc ? doc.scrollWidth - (doc.clientWidth || window.innerWidth) : 0;
      if (overflowPx > 2) {
        send('overflow', { level: 'warn', message: 'Horizontal overflow ' + overflowPx + 'px', meta: { overflowPx: overflowPx } });
      }
      var imgs = document.querySelectorAll('img');
      var broken = 0;
      imgs.forEach(function (img) { if (!img.complete || img.naturalWidth === 0) broken++; });
      if (broken > 0) {
        send('broken-images', { level: 'warn', message: broken + ' broken image(s)', meta: { broken: broken } });
      }
      var interactive = document.querySelectorAll('button,a,[onclick],input,select,textarea').length;
      send('audit', { level: 'info', message: 'Audit: ' + interactive + ' interactive elements', meta: { interactive: interactive, nodes: document.querySelectorAll('*').length } });
    } catch (e) {}
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(audit, 800); });
  } else {
    setTimeout(audit, 800);
  }
})();
</script>`;
}

export interface PreviewBundle {
  html: string;
  entryPath: string | null;
  bundledAssets: number;
  missingAssets: string[];
}

/**
 * Bundles the project's index.html with local CSS/JS/assets inlined so relative paths work
 * offline inside the sandboxed iframe.
 */
export function bundlePreviewHtml(
  files: Record<string, GeneratedFile>,
  options: { appName?: string; enableTelemetry?: boolean } = {}
): PreviewBundle {
  const entryPath =
    ['index.html', 'www/index.html', 'public/index.html'].find((p) => files[p]) || null;
  const missingAssets: string[] = [];
  let bundledAssets = 0;

  if (!entryPath) {
    return { html: '', entryPath: null, bundledAssets: 0, missingAssets };
  }

  let html = files[entryPath].content;

  // Inline <link rel="stylesheet" href="local.css">
  html = html.replace(
    /<link[^>]+href=["']([^"']+\.css)["'][^>]*>/gi,
    (full, href: string) => {
      const clean = href.replace(/^\.?\//, '');
      const file =
        files[clean] ||
        files[`src/${clean}`] ||
        files[`www/${clean}`] ||
        files[`public/${clean}`];
      if (!file) {
        missingAssets.push(href);
        return full;
      }
      bundledAssets += 1;
      return `<style>\n${file.content}\n</style>`;
    }
  );

  // Inline <script src="local.js">
  html = html.replace(
    /<script([^>]*)\ssrc=["']([^"']+\.m?js)["']([^>]*)><\/script>/gi,
    (full, before: string, src: string, after: string) => {
      const clean = src.replace(/^\.?\//, '');
      const file =
        files[clean] ||
        files[`src/${clean}`] ||
        files[`www/${clean}`] ||
        files[`public/${clean}`];
      if (!file) {
        missingAssets.push(src);
        return full;
      }
      bundledAssets += 1;
      return `<script${before}${after}>\n${file.content}\n</script>`;
    }
  );

  // Common companion files when the HTML does not reference them explicitly.
  const cssCompanion = files['src/index.css'] || files['www/style.css'] || files['style.css'];
  if (cssCompanion && !html.includes(cssCompanion.content.slice(0, 32))) {
    html = /<\/head>/i.test(html)
      ? html.replace(/<\/head>/i, `<style>\n${cssCompanion.content}\n</style></head>`)
      : `<style>\n${cssCompanion.content}\n</style>${html}`;
    bundledAssets += 1;
  }
  const jsCompanion = files['www/app.js'] || files['app.js'] || files['src/app.js'];
  if (jsCompanion && !html.includes(jsCompanion.content.slice(0, 32))) {
    html = /<\/body>/i.test(html)
      ? html.replace(/<\/body>/i, `<script>\n${jsCompanion.content}\n</script></body>`)
      : `${html}<script>\n${jsCompanion.content}\n</script>`;
    bundledAssets += 1;
  }

  if (options.enableTelemetry !== false) {
    html = /<head[^>]*>/i.test(html)
      ? html.replace(/<head([^>]*)>/i, `<head$1>${buildTelemetryShim()}`)
      : `${buildTelemetryShim()}${html}`;
  }

  return { html, entryPath, bundledAssets, missingAssets };
}
