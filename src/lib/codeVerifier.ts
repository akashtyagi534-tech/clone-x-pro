import type { GeneratedFile, TargetStack, VerificationSummary } from '../types/ai';

export type SlashActionKind = 'plan' | 'build' | 'undo' | 'redo' | null;

export interface ParsedSlashAction {
  command: SlashActionKind;
  cleanPrompt: string;
}

/**
 * Parses explicit slash commands (/plan, /build, /undo) at the beginning of a chat prompt.
 */
export function parseSlashAction(rawInput: string): ParsedSlashAction {
  const trimmed = rawInput.trim();
  if (/^\/undo\b/i.test(trimmed)) {
    return {
      command: 'undo',
      cleanPrompt: trimmed.replace(/^\/undo\s*/i, '').trim(),
    };
  }
  if (/^\/redo\b/i.test(trimmed)) {
    return {
      command: 'redo',
      cleanPrompt: trimmed.replace(/^\/redo\s*/i, '').trim(),
    };
  }
  if (/^\/plan\b/i.test(trimmed)) {
    return {
      command: 'plan',
      cleanPrompt: trimmed.replace(/^\/plan\s*/i, '').trim(),
    };
  }
  if (/^\/build\b/i.test(trimmed)) {
    return {
      command: 'build',
      cleanPrompt: trimmed.replace(/^\/build\s*/i, '').trim(),
    };
  }
  return { command: null, cleanPrompt: trimmed };
}

const PLACEHOLDER_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: 'unfinished TODO comment', re: /\/\/\s*TODO\b|\/\*\s*TODO\b|#\s*TODO\b/i },
  {
    label: 'omitted code placeholder comment',
    re: /\/\/\s*(?:rest of (?:the )?code|remaining code|existing code|your code here|placeholder)/i,
  },
  {
    label: 'ellipsis omitted-code marker',
    re: /(?:\/\/|#)\s*\.{3}\s*(?:existing|unchanged|rest|more|omitted)/i,
  },
  {
    label: 'unimplemented stub exception',
    re: /throw\s+new\s+(?:Error\(['"]not implemented|UnimplementedError)/i,
  },
];

export function checkCodeDelimiters(code: string): string | null {
  const stack: string[] = [];
  const pairs: Record<string, string> = { '{': '}', '(': ')', '[': ']' };
  const closeToOpen: Record<string, string> = { '}': '{', ')': '(', ']': '[' };
  let quote: '"' | "'" | '`' | null = null;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch in pairs) {
      stack.push(ch);
    } else if (ch in closeToOpen) {
      const top = stack.pop();
      if (top !== closeToOpen[ch]) {
        return `mismatched delimiter '${ch}'`;
      }
    }
  }

  if (quote) return `unclosed string literal (${quote})`;
  if (stack.length > 0) {
    return `unclosed delimiter '${stack[stack.length - 1]}'`;
  }
  return null;
}

function validateJsModuleOrScript(code: string): string | null {
  const cleaned = code.trim();
  if (!cleaned) return null;
  const usesEsm =
    /\bimport\s+[\w*{'"`]/m.test(cleaned) ||
    /\bexport\s+(default|const|function|class|type|\{)/m.test(cleaned);
  if (!usesEsm) {
    try {
      // eslint-disable-next-line no-new-func
      new Function(cleaned);
    } catch (err) {
      return (err as Error).message || 'JavaScript syntax error';
    }
  }
  return checkCodeDelimiters(cleaned);
}

function normalizePosixJoin(baseFilePath: string, relativeRef: string): string {
  const baseParts = baseFilePath.split('/').slice(0, -1);
  const relParts = relativeRef.split('/');
  const combined = [...baseParts];
  for (const part of relParts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      combined.pop();
    } else {
      combined.push(part);
    }
  }
  return combined.join('/');
}

function checkRelativeImportsExist(
  filePath: string,
  content: string,
  allFileKeys: Set<string>
): string[] {
  if (allFileKeys.size <= 1) return [];
  const lower = filePath.toLowerCase();
  if (!/\.(js|mjs|jsx|ts|tsx|dart)$/.test(lower)) return [];

  const issues: string[] = [];
  const importRe =
    /(?:import\s+(?:[\s\S]*?\s+from\s+)?|export\s+[\s\S]*?\s+from\s+|import\s*\(|require\s*\()\s*['"](\.\.?\/[^'"]+)['"]/g;
  let match: RegExpExecArray | null;
  const exts = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.dart', '.css', '.json', '/index.ts', '/index.tsx', '/index.js'];

  while ((match = importRe.exec(content)) !== null) {
    const spec = match[1];
    const resolvedBase = normalizePosixJoin(filePath, spec);
    const exists = exts.some((ext) => allFileKeys.has(`${resolvedBase}${ext}`));
    if (!exists) {
      issues.push(`${filePath}: missing imported local module "${spec}" (expected ${resolvedBase})`);
    }
  }
  return issues;
}

export interface WorkspaceVerificationResult extends VerificationSummary {
  targetPaths: string[];
}

/**
 * Verifies generated/workspace code files for placeholders, missing relative imports,
 * JSON validity, HTML truncation, JS/TS syntax errors, and mismatched delimiters.
 */
export function verifyWorkspaceCodeFiles(
  files: Record<string, GeneratedFile>,
  onlyPaths?: string[]
): WorkspaceVerificationResult {
  const issues: string[] = [];
  const targetPaths = new Set<string>();
  const allFileKeys = new Set(Object.keys(files));
  const pathsToCheck = onlyPaths?.length
    ? onlyPaths.filter((p) => Boolean(files[p]))
    : Object.keys(files);

  let filesChecked = 0;

  for (const filePath of pathsToCheck) {
    const file = files[filePath];
    if (!file) continue;
    const lowerPath = filePath.toLowerCase();
    const content = file.content || '';
    const isCodeOrConfig = /\.(html?|js|mjs|jsx|ts|tsx|dart|css|json)$/.test(lowerPath);
    if (!isCodeOrConfig) continue;

    filesChecked += 1;

    for (const pat of PLACEHOLDER_PATTERNS) {
      if (pat.re.test(content)) {
        issues.push(`${filePath}: contains ${pat.label}`);
        targetPaths.add(filePath);
        break;
      }
    }

    if (lowerPath.endsWith('.json')) {
      try {
        JSON.parse(content);
      } catch (err) {
        issues.push(`${filePath}: invalid JSON (${(err as Error).message})`);
        targetPaths.add(filePath);
      }
      continue;
    }

    if (lowerPath.endsWith('.html') || lowerPath.endsWith('.htm')) {
      if (/<(html|!doctype)\b/i.test(content) && !/<\/html>/i.test(content)) {
        issues.push(`${filePath}: truncated HTML missing </html> closing tag`);
        targetPaths.add(filePath);
      }
      if (/<body\b/i.test(content) && !/<\/body>/i.test(content)) {
        issues.push(`${filePath}: truncated HTML missing </body> closing tag`);
        targetPaths.add(filePath);
      }
      const openScripts = (content.match(/<script\b/gi) || []).length;
      const closeScripts = (content.match(/<\/script>/gi) || []).length;
      if (openScripts !== closeScripts) {
        issues.push(`${filePath}: mismatched <script> tags (${openScripts} open, ${closeScripts} closed)`);
        targetPaths.add(filePath);
      }
      const inlineScriptRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
      let match: RegExpExecArray | null;
      let scriptIdx = 0;
      while ((match = inlineScriptRegex.exec(content)) !== null) {
        scriptIdx += 1;
        const attrs = (match[1] || '').toLowerCase();
        const body = match[2] || '';
        if (/\bsrc\s*=/.test(attrs)) continue;
        if (/\btype\s*=\s*["']([^"']+)["']/.test(attrs) && !/javascript|module|ecmascript/.test(attrs)) {
          continue;
        }
        const jsErr = validateJsModuleOrScript(body);
        if (jsErr) {
          issues.push(`${filePath} (inline <script> #${scriptIdx}): ${jsErr}`);
          targetPaths.add(filePath);
        }
      }
      continue;
    }

    const importIssues = checkRelativeImportsExist(filePath, content, allFileKeys);
    for (const impIssue of importIssues) {
      issues.push(impIssue);
      targetPaths.add(filePath);
    }

    if (lowerPath.endsWith('.js') || lowerPath.endsWith('.mjs')) {
      const jsErr = validateJsModuleOrScript(content);
      if (jsErr) {
        issues.push(`${filePath}: ${jsErr}`);
        targetPaths.add(filePath);
      }
    } else if (/\.(ts|tsx|jsx|dart|css)$/.test(lowerPath)) {
      const delimErr = checkCodeDelimiters(content);
      if (delimErr) {
        issues.push(`${filePath}: ${delimErr}`);
        targetPaths.add(filePath);
      }
    }
  }

  return {
    ok: issues.length === 0,
    filesChecked,
    issues,
    targetPaths: Array.from(targetPaths),
  };
}

export function buildPlanModeSystemPrompt(
  targetStack: TargetStack,
  projectMemoryMd: string
): string {
  return [
    `You are Clone X Pro Architect operating in explicit **PLAN Mode**.`,
    `DO NOT dump full implementation code files yet.`,
    `Inspect the project context below and output a crisp, actionable architectural plan containing:`,
    `1. **Files to Create / Modify** (exact paths tailored for \`${targetStack}\`)`,
    `2. **Component & Data Flow** (concise bullet breakdown)`,
    `3. **Build / Edge-Case Risks & Verification Checklist**`,
    projectMemoryMd ? `\n[Workspace Context / PROJECT_MEMORY.md]\n${projectMemoryMd}` : '',
    `\nEnd with a single short line inviting the user to tap Build or type \`/build\` to execute this plan.`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildStrictBuildSystemPrompt(
  targetStack: TargetStack,
  projectMemoryMd: string
): string {
  return [
    `You are Clone X Pro Principal Engineer operating in strict **BUILD Mode** targeting \`${targetStack}\`.`,
    `CRITICAL EXECUTION RULES:`,
    `1. First emit a brief 3-bullet plan in <think>...</think> (which files will change & why).`,
    `2. Emit 100% COMPLETE, RUNNABLE files wrapped in:`,
    `   <<<FILE path="exact/path.ext">>>`,
    `   ...complete file code...`,
    `   <<<END_FILE>>>`,
    `3. NEVER output // TODO, // rest of code stays the same, "...existing code", or skipped imports.`,
    `4. Verify every local import resolves to an existing or generated file and every brace/tag closes cleanly.`,
    `5. If the user asks to skip/remove an intro, onboarding, splash or gate screen, edit the routing entry file (index.html / App.tsx / main.dart), set the initial route to the requested screen (Login or Home), and remove dead imports, listeners and buttons so the app opens directly there.`,
    projectMemoryMd ? `\n[Workspace Context / PROJECT_MEMORY.md]\n${projectMemoryMd}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
