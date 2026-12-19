import type { GeneratedFile } from '../types/ai';

/**
 * Lightweight symbol & import index over the project files.
 * Used to retrieve only the relevant files for a follow-up edit (smart token budgeting).
 */

export interface FileSymbolInfo {
  path: string;
  symbols: string[];
  imports: string[];
  sizeChars: number;
}

export interface ProjectIndex {
  byPath: Record<string, FileSymbolInfo>;
  symbolMap: Record<string, string[]>;
}

const JS_EXPORT_RE =
  /(?:export\s+(?:default\s+)?(?:async\s+)?(?:const|let|var|function|class|interface|type|enum)\s+([A-Za-z_$][\w$]*))|(?:export\s*\{([^}]+)\})/g;
const JS_DECL_RE =
  /\b(?:function|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g;
const DART_DECL_RE = /\b(?:class|mixin|enum|extension)\s+([A-Za-z_]\w*)/g;
const HTML_ID_RE = /\bid=["']([^"']+)["']/g;
const CSS_SELECTOR_RE = /(?:^|\n)\s*([.#][A-Za-z_][\w-]*)\s*(?:,|\{)/g;
const IMPORT_RE = /(?:import|require|part)\s*(?:[^'"`\n]*from\s*)?['"]([^'"]+)['"]/g;

/** Extracts symbols (functions/classes/components/routes/selectors) and imports from a file. */
export function extractSymbols(
  content: string,
  filePath: string
): { symbols: string[]; imports: string[] } {
  const symbols = new Set<string>();
  const imports = new Set<string>();
  const lower = filePath.toLowerCase();

  let match: RegExpExecArray | null;
  while ((match = IMPORT_RE.exec(content)) !== null) imports.add(match[1]);
  IMPORT_RE.lastIndex = 0;

  if (/\.(ts|tsx|js|jsx|mjs)$/.test(lower)) {
    while ((match = JS_EXPORT_RE.exec(content)) !== null) {
      if (match[1]) symbols.add(match[1]);
      if (match[2]) {
        for (const part of match[2].split(',')) {
          const name = part.trim().split(/\s+as\s+/).pop()?.trim();
          if (name && /^[A-Za-z_$][\w$]*$/.test(name)) symbols.add(name);
        }
      }
    }
    JS_EXPORT_RE.lastIndex = 0;
    while ((match = JS_DECL_RE.exec(content)) !== null) symbols.add(match[1]);
    JS_DECL_RE.lastIndex = 0;
  } else if (/\.dart$/.test(lower)) {
    while ((match = DART_DECL_RE.exec(content)) !== null) symbols.add(match[1]);
    DART_DECL_RE.lastIndex = 0;
    const widgetRe = /\b(?:class|Widget)\s+([A-Z]\w*)/g;
    while ((match = widgetRe.exec(content)) !== null) symbols.add(match[1]);
  } else if (/\.html?$/.test(lower)) {
    while ((match = HTML_ID_RE.exec(content)) !== null) symbols.add(`#${match[1]}`);
    HTML_ID_RE.lastIndex = 0;
  } else if (/\.css$/.test(lower)) {
    while ((match = CSS_SELECTOR_RE.exec(content)) !== null) symbols.add(match[1]);
    CSS_SELECTOR_RE.lastIndex = 0;
  } else if (/\.(json|ya?ml)$/.test(lower)) {
    const topKeyRe = /^["']?([A-Za-z][\w.-]*)["']?\s*:/gm;
    while ((match = topKeyRe.exec(content)) !== null) symbols.add(match[1]);
    topKeyRe.lastIndex = 0;
  }

  return { symbols: Array.from(symbols).slice(0, 80), imports: Array.from(imports).slice(0, 60) };
}

export function buildProjectIndex(files: Record<string, GeneratedFile>): ProjectIndex {
  const byPath: Record<string, FileSymbolInfo> = {};
  const symbolMap: Record<string, string[]> = {};

  for (const [path, file] of Object.entries(files)) {
    const { symbols, imports } = extractSymbols(file.content || '', path);
    byPath[path] = { path, symbols, imports, sizeChars: (file.content || '').length };
    for (const symbol of symbols) {
      if (!symbolMap[symbol]) symbolMap[symbol] = [];
      symbolMap[symbol].push(path);
    }
  }

  return { byPath, symbolMap };
}

export interface RetrievalResult {
  files: Record<string, string>;
  symbolHits: string[];
  truncated: boolean;
  includedPaths: string[];
}

/**
 * Retrieves only the files relevant to `query` (symbol/file mentions) within a character
 * budget, so huge projects can be edited without resending everything.
 */
export function retrieveRelevantFiles(params: {
  index: ProjectIndex;
  files: Record<string, GeneratedFile>;
  query: string;
  maxFiles?: number;
  maxChars?: number;
  pinnedPaths?: string[];
}): RetrievalResult {
  const { index, files, query, maxFiles = 6, maxChars = 12_000, pinnedPaths = [] } = params;
  const terms = (query || '')
    .toLowerCase()
    .split(/[^a-z0-9_$#./-]+/)
    .filter((t) => t.length >= 2)
    .slice(0, 40);

  const scores = new Map<string, number>();
  const symbolHits = new Set<string>();

  for (const [path, info] of Object.entries(index.byPath)) {
    let score = 0;
    const lowerPath = path.toLowerCase();
    for (const term of terms) {
      if (lowerPath.includes(term)) score += 4;
      if (info.symbols.some((sym) => sym.toLowerCase().includes(term))) {
        score += 6;
        const hit = info.symbols.find((sym) => sym.toLowerCase().includes(term));
        if (hit) symbolHits.add(hit);
      }
      if (info.imports.some((imp) => imp.toLowerCase().includes(term))) score += 2;
    }
    if (pinnedPaths.includes(path)) score += 100;
    if (score > 0) scores.set(path, score);
  }

  // Entry files are always useful context even without a direct match.
  for (const entry of ['index.html', 'src/App.tsx', 'App.tsx', 'lib/main.dart']) {
    if (index.byPath[entry] && !scores.has(entry)) scores.set(entry, 1);
  }

  const ranked = Array.from(scores.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, maxFiles)
    .map(([path]) => path);

  const result: Record<string, string> = {};
  const includedPaths: string[] = [];
  let used = 0;
  let truncated = false;

  for (const path of ranked) {
    const file = files[path];
    if (!file) continue;
    const remaining = maxChars - used;
    if (remaining <= 200) {
      truncated = true;
      break;
    }
    const content =
      file.content.length > remaining
        ? `${file.content.slice(0, remaining - 80)}\n…[trimmed for token budget]`
        : file.content;
    result[path] = content;
    includedPaths.push(path);
    used += content.length;
    if (content.length < file.content.length) truncated = true;
  }

  return { files: result, symbolHits: Array.from(symbolHits), truncated, includedPaths };
}

/** Parses `@file` mentions (e.g. `@index.html fix the button`) into pinned paths. */
export function parseAtFileMentions(
  text: string,
  knownPaths: string[]
): { pinnedPaths: string[]; cleanText: string } {
  const pinned: string[] = [];
  let cleanText = text;
  for (const path of knownPaths) {
    const re = new RegExp(`@${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
    if (re.test(cleanText)) {
      pinned.push(path);
      cleanText = cleanText.replace(re, '').replace(/\s{2,}/g, ' ').trim();
    }
  }
  return { pinnedPaths: pinned, cleanText };
}
