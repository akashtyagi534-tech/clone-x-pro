import type { GeneratedFile } from '../types/ai';
import { checkCodeDelimiters } from './codeVerifier';

/**
 * Strict "No File = No Ready" gate.
 * A build is only successful when at least one real entry file exists, is non-empty and
 * passes completeness checks. Used before enabling Play / Preview or a 100% state.
 */

export const ENTRY_FILE_CANDIDATES = [
  'index.html',
  'src/App.tsx',
  'App.tsx',
  'lib/main.dart',
  'www/index.html',
  'public/index.html',
];

export const MIN_ENTRY_FILE_CHARS = 120;

export interface BuildGateResult {
  ok: boolean;
  filesCount: number;
  entryPath?: string;
  reasons: string[];
}

function findEntryFile(files: Record<string, GeneratedFile>): [string, GeneratedFile] | null {
  for (const candidate of ENTRY_FILE_CANDIDATES) {
    if (files[candidate]?.content?.trim()) return [candidate, files[candidate]];
  }
  for (const [path, file] of Object.entries(files)) {
    if (/(^|\/)(index\.html|App\.tsx|main\.dart)$/i.test(path) && file.content?.trim()) {
      return [path, file];
    }
  }
  return null;
}

export function validateBuildOutput(files: Record<string, GeneratedFile>): BuildGateResult {
  const list = Object.values(files).filter((f) => f && f.content && f.content.trim().length > 0);
  const reasons: string[] = [];

  if (list.length < 1) reasons.push('No files generated');

  const entry = findEntryFile(files);
  if (!entry) {
    reasons.push('No entry file (index.html / App.tsx / main.dart)');
    return { ok: false, filesCount: list.length, reasons };
  }

  const [entryPath, entryFile] = entry;
  const content = entryFile.content;

  if (content.trim().length < MIN_ENTRY_FILE_CHARS) {
    reasons.push(
      `Entry file too small (${content.trim().length} < ${MIN_ENTRY_FILE_CHARS} chars)`
    );
  }

  if (/\.html?$/i.test(entryPath)) {
    if (/<html[\s>]/i.test(content) && !/<\/html>/i.test(content)) {
      reasons.push('Unclosed </html> in entry file');
    }
    const openScripts = (content.match(/<script\b/gi) || []).length;
    const closeScripts = (content.match(/<\/script>/gi) || []).length;
    if (openScripts !== closeScripts) {
      reasons.push(`Unbalanced <script> tags (${openScripts} open / ${closeScripts} closed)`);
    }
    const openStyles = (content.match(/<style\b/gi) || []).length;
    const closeStyles = (content.match(/<\/style>/gi) || []).length;
    if (openStyles !== closeStyles) {
      reasons.push(`Unbalanced <style> tags (${openStyles} open / ${closeStyles} closed)`);
    }
  } else {
    const delimiterIssue = checkCodeDelimiters(content);
    if (delimiterIssue) reasons.push(`Entry file ${delimiterIssue}`);
  }

  if (/\/\/\s*TODO|\/\*\s*TODO|\.\.\.\s*existing\s+code/i.test(content)) {
    reasons.push('Entry file still contains TODO / placeholder markers');
  }

  return {
    ok: reasons.length === 0,
    filesCount: list.length,
    entryPath,
    reasons,
  };
}
