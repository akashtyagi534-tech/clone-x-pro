import type {
  CompanionPetState,
  CustomToolPlugin,
  GeneratedFile,
  InterceptedNetworkRequest,
  McpToolDefinition,
  McpToolId,
  TargetStack,
} from '../types/ai';

const MCP_ENABLED_KEY = 'clonex_pro_mcp_enabled_v1';
const CUSTOM_PLUGINS_KEY = 'clonex_pro_custom_plugins_v1';
const NETWORK_LOG_KEY = 'clonex_pro_network_interceptor_v1';

/**
 * 14 Built-in MCP-Style Tool Modules matching AntiGem v2.0.9 feature parity.
 * Each module can be toggled independently inside Tools / Settings and contributes
 * lightweight IDE capabilities and safe prompt context.
 */
export const BUILT_IN_MCP_TOOLS: McpToolDefinition[] = [
  {
    id: 'browser-automation',
    name: 'Browser Automation',
    shortLabel: 'Browser',
    category: 'runtime',
    description: 'DOM inspection, console/error capture, and preview UI assertions.',
    defaultEnabled: true,
    promptHint: 'You may propose DOM assertions and viewport checks for Preview testing.',
  },
  {
    id: 'terminal-console',
    name: 'Terminal Console',
    shortLabel: 'Terminal',
    category: 'runtime',
    description: 'Live execution logs, timestamped events, command history, and export.',
    defaultEnabled: true,
    promptHint: 'Emit concise diagnostic steps suitable for live Terminal tracing.',
  },
  {
    id: 'android-bridge',
    name: 'Android Bridge',
    shortLabel: 'Android',
    category: 'runtime',
    description: 'Capacitor device runtime, InstalledAppsPlugin, TTS/STT, and APK builder.',
    defaultEnabled: true,
    promptHint: 'Use Capacitor native plugins and AndroidManifest permissions cleanly.',
  },
  {
    id: 'notes-todos',
    name: 'Notes & To-dos',
    shortLabel: 'Notes',
    category: 'productivity',
    description: 'Persistent per-project notes, architecture decisions, and checklist items.',
    defaultEnabled: true,
    promptHint: 'Organize follow-up tasks as concise actionable checklist items.',
  },
  {
    id: 'theme-studio',
    name: 'Theme Studio',
    shortLabel: 'Themes',
    category: 'design',
    description: 'Live CSS custom properties, 18 presets, and custom wallpaper overlays.',
    defaultEnabled: true,
    promptHint: 'Support CSS variable theming (--bg-canvas, --bg-panel, --accent-primary).',
  },
  {
    id: 'jarvis-voice',
    name: 'Jarvis Voice Engine',
    shortLabel: 'Jarvis',
    category: 'productivity',
    description: 'Always-ready Hindi / Hinglish / English voice command & TTS readback loop.',
    defaultEnabled: false,
    promptHint: 'Keep spoken summaries crisp and friendly for hands-free TTS readback.',
  },
  {
    id: 'i18n-manager',
    name: 'Language / i18n Manager',
    shortLabel: 'i18n',
    category: 'design',
    description: 'Auto-scaffold English, Hindi, and Hinglish locale dictionaries & switchers.',
    defaultEnabled: true,
    promptHint: 'Provide clean EN/HI/Hinglish string keys when building user-facing UIs.',
  },
  {
    id: 'network-interceptor',
    name: 'Network Interceptor',
    shortLabel: 'Net Inspect',
    category: 'runtime',
    description: 'Inspect, edit headers/body, and replay outgoing REST requests from Preview & API Tester.',
    defaultEnabled: true,
    promptHint: 'Flag API endpoint status codes, headers, and retry behavior clearly.',
  },
  {
    id: 'ai-companion',
    name: 'AI Companion / Status Pet',
    shortLabel: 'Companion',
    category: 'productivity',
    description: 'Compact animated companion reacting to idle, thinking, building, error, and done states.',
    defaultEnabled: true,
    promptHint: 'Track clear status milestones across turns.',
  },
  {
    id: 'stitch-composer',
    name: 'Stitch (UI Composer)',
    shortLabel: 'Stitch UI',
    category: 'design',
    description: 'Rapid multi-screen wireframe-to-code generator for mobile apps.',
    defaultEnabled: true,
    promptHint: 'Compose modular screens with shared navigation and dark obsidian tokens.',
  },
  {
    id: 'rea-assistant',
    name: 'REA (Reverse Engineering Assistant)',
    shortLabel: 'REA',
    category: 'runtime',
    description: 'Client-side APK / ZIP / Flutter / React Native blueprint & manifest unpacker.',
    defaultEnabled: true,
    promptHint: 'Perform clean-room re-architecture from extracted manifest/screen blueprints.',
  },
  {
    id: 'plugin-developer',
    name: 'Plugin Developer',
    shortLabel: 'Plugin Dev',
    category: 'extensibility',
    description: 'Author, validate, and test custom JS/JSON MCP tool manifests inside the IDE.',
    defaultEnabled: true,
    promptHint: 'Follow structured JSON tool manifest schemas.',
  },
  {
    id: 'mini-app-developer',
    name: 'Mini App Developer',
    shortLabel: 'Mini Apps',
    category: 'extensibility',
    description: 'Bundle and launch self-contained HTML5/JS mini apps directly in Preview.',
    defaultEnabled: true,
    promptHint: 'Emit single-entry HTML5/CSS/JS bundles runnable inside sandboxed iframe preview.',
  },
  {
    id: 'custom-plugin-loader',
    name: 'Custom Plugin Loader',
    shortLabel: 'Plugins',
    category: 'extensibility',
    description: 'Import, enable, or remove user-defined JSON/JS tool manifests safely.',
    defaultEnabled: true,
    promptHint: 'Respect active custom plugin commands when listed.',
  },
];

export function getDefaultEnabledMcpToolIds(): McpToolId[] {
  return BUILT_IN_MCP_TOOLS.filter((t) => t.defaultEnabled).map((t) => t.id);
}

export function loadEnabledMcpTools(): McpToolId[] {
  const validIds = new Set<string>(BUILT_IN_MCP_TOOLS.map((t) => t.id));
  try {
    const raw = localStorage.getItem(MCP_ENABLED_KEY);
    if (!raw) return getDefaultEnabledMcpToolIds();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return getDefaultEnabledMcpToolIds();
    return parsed.filter((id): id is McpToolId => typeof id === 'string' && validIds.has(id));
  } catch {
    return getDefaultEnabledMcpToolIds();
  }
}

export function saveEnabledMcpTools(ids: McpToolId[]): void {
  try {
    localStorage.setItem(MCP_ENABLED_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // Ignore storage quota
  }
}

export function toggleMcpToolId(current: McpToolId[], toolId: McpToolId): McpToolId[] {
  const exists = current.includes(toolId);
  const next = exists ? current.filter((id) => id !== toolId) : [...current, toolId];
  saveEnabledMcpTools(next);
  return next;
}

export function loadCustomToolPlugins(): CustomToolPlugin[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PLUGINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CustomToolPlugin[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomToolPlugins(plugins: CustomToolPlugin[]): void {
  try {
    localStorage.setItem(CUSTOM_PLUGINS_KEY, JSON.stringify(plugins.slice(0, 40)));
  } catch {
    // Ignore storage quota
  }
}

export function parseAndRegisterCustomPlugin(rawManifestJson: string): CustomToolPlugin {
  const parsed = JSON.parse(rawManifestJson) as Partial<CustomToolPlugin>;
  const name = String(parsed.name || '').trim();
  const description = String(parsed.description || '').trim();
  if (!name || name.length < 2) {
    throw new Error('Plugin manifest must include a valid "name" field.');
  }
  const cleanId =
    String(parsed.id || name)
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-|-$/g, '') || `plugin_${Date.now().toString(36)}`;

  return {
    id: cleanId,
    name: name.slice(0, 48),
    version: String(parsed.version || '1.0.0').slice(0, 16),
    description: (description || 'Custom user MCP tool module').slice(0, 180),
    commandHint: String(parsed.commandHint || `Use custom plugin "${name}"`).slice(0, 160),
    entryCode: String(parsed.entryCode || '// Custom tool hook').slice(0, 4000),
    enabled: parsed.enabled !== false,
    createdAt: Date.now(),
  };
}

export function loadInterceptedRequests(): InterceptedNetworkRequest[] {
  try {
    const raw = localStorage.getItem(NETWORK_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as InterceptedNetworkRequest[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendInterceptedRequest(
  entry: Omit<InterceptedNetworkRequest, 'id' | 'timestamp'>
): InterceptedNetworkRequest[] {
  const full: InterceptedNetworkRequest = {
    id: `net_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    ...entry,
  };
  const next = [full, ...loadInterceptedRequests()].slice(0, 50);
  try {
    localStorage.setItem(NETWORK_LOG_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota
  }
  return next;
}

export function clearInterceptedRequests(): void {
  try {
    localStorage.removeItem(NETWORK_LOG_KEY);
  } catch {
    // Ignore
  }
}

export function computeCompanionPetState(params: {
  isStreaming: boolean;
  isPipelineRunning: boolean;
  hasError: boolean;
  cooldownSeconds: number;
  lastCompletedAt?: number;
}): { state: CompanionPetState; label: string; emoji: string } {
  if (params.hasError) {
    return { state: 'error', label: 'Hit snag — ready to auto-fix', emoji: '!' };
  }
  if (params.cooldownSeconds > 0) {
    return { state: 'thinking', label: `Cooling ${params.cooldownSeconds}s`, emoji: 'zz' };
  }
  if (params.isPipelineRunning) {
    return { state: 'building', label: '11-Agent Building', emoji: '⚡' };
  }
  if (params.isStreaming) {
    return { state: 'thinking', label: 'Thinking...', emoji: '✦' };
  }
  if (params.lastCompletedAt && Date.now() - params.lastCompletedAt < 45_000) {
    return { state: 'done', label: 'Ready & Verified', emoji: '✓' };
  }
  return { state: 'idle', label: 'Standby', emoji: '●' };
}

/**
 * Generates Stitch UI Composer starter wireframe files for rapid mobile prototyping.
 */
export function generateStitchWireframeFiles(
  screenNamesRaw: string,
  stack: TargetStack
): GeneratedFile[] {
  const screens = screenNamesRaw
    .split(/[,\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6);
  const finalScreens = screens.length > 0 ? screens : ['Home', 'Explore', 'Detail', 'Settings'];
  const now = Date.now();

  if (stack === 'flutter') {
    const tabsCode = finalScreens
      .map(
        (s, idx) =>
          `        NavigationDestination(icon: Icon(Icons.layers_outlined), label: '${s.replace(/'/g, '')}'), // Tab ${idx + 1}`
      )
      .join('\n');
    const bodyCards = finalScreens
      .map(
        (s) =>
          `      Center(child: Text('${s.replace(/'/g, '')} Screen (Stitch UI)', style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold))),`
      )
      .join('\n');
    return [
      {
        path: 'lib/stitch_wireframe.dart',
        updatedAt: now,
        agentName: 'Stitch (UI Composer)',
        content: `import 'package:flutter/material.dart';

class StitchWireframeShell extends StatefulWidget {
  const StitchWireframeShell({super.key});
  @override
  State<StitchWireframeShell> createState() => _StitchWireframeShellState();
}

class _StitchWireframeShellState extends State<StitchWireframeShell> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    final views = <Widget>[
${bodyCards}
    ];
    return Scaffold(
      appBar: AppBar(title: Text('${finalScreens[0]} · Stitch Wireframe')),
      body: views[_index],
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: const [
${tabsCode}
        ],
      ),
    );
  }
}
`,
      },
    ];
  }

  return [
    {
      path: 'index.html',
      updatedAt: now,
      agentName: 'Stitch (UI Composer)',
      content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>Stitch Multi-Screen Mini App</title>
  <style>
    body { margin:0; font-family: system-ui, sans-serif; background:#0b0d12; color:#f8fafc; display:flex; flex-direction:column; min-height:100vh; }
    header { padding:14px 16px; border-bottom:1px solid #1e2433; font-weight:700; display:flex; justify-content:space-between; align-items:center; }
    main { flex:1; padding:18px; }
    .card { background:#12161f; border:1px solid #1e2433; border-radius:12px; padding:16px; }
    nav { display:flex; border-top:1px solid #1e2433; background:#12161f; }
    nav button { flex:1; padding:12px 6px; background:none; border:none; color:#94a3b8; font-weight:600; cursor:pointer; }
    nav button.active { color:#38bdf8; border-top:2px solid #38bdf8; }
  </style>
</head>
<body>
  <header><span>Stitch Multi-Screen UI</span><span style="color:#10b981;font-size:12px;">LIVE</span></header>
  <main id="screenRoot"></main>
  <nav id="tabBar"></nav>
  <script>
    const screens = ${JSON.stringify(finalScreens)};
    let active = 0;
    function render() {
      document.getElementById('screenRoot').innerHTML =
        '<div class="card"><h2 style="margin-top:0;color:#38bdf8">' + screens[active] + '</h2>' +
        '<p style="color:#cbd5e1">Interactive Stitch UI wireframe ready to customize inside Clone X Pro.</p></div>';
      document.getElementById('tabBar').innerHTML = screens.map((name, i) =>
        '<button class="' + (i === active ? 'active' : '') + '" onclick="active=' + i + ';render()">' + name + '</button>'
      ).join('');
    }
    render();
  </script>
</body>
</html>
`,
    },
  ];
}

export function generateI18nScaffoldFile(): GeneratedFile {
  return {
    path: 'assets/i18n/translations.json',
    updatedAt: Date.now(),
    agentName: 'Language / i18n Manager',
    content: JSON.stringify(
      {
        en: { appTitle: 'Clone X Pro App', welcome: 'Welcome! Build anything cleanly.', actionBuild: 'Build Now' },
        hi: { appTitle: 'क्लोन एक्स प्रो ऐप', welcome: 'स्वागत है! अपना ऐप आसानी से बनाएं।', actionBuild: 'अभी बनाएं' },
        hinglish: { appTitle: 'Clone X Pro App', welcome: 'Swagat hai! Apna app aasani se banayein.', actionBuild: 'Abhi Banayein' },
      },
      null,
      2
    ),
  };
}

/**
 * Builds concise MCP tool context for AI agents. Explicitly never touches Private Space secrets.
 */
export function buildMcpActiveSystemContext(
  enabledToolIds: McpToolId[],
  customPlugins: CustomToolPlugin[],
  projectNotesCount = 0
): string {
  const activeBuiltIns = BUILT_IN_MCP_TOOLS.filter((t) => enabledToolIds.includes(t.id));
  const activePlugins = customPlugins.filter((p) => p.enabled);
  if (activeBuiltIns.length === 0 && activePlugins.length === 0) return '';

  const lines: string[] = [
    `Active IDE MCP Modules (${activeBuiltIns.length}/14): ${activeBuiltIns.map((t) => t.shortLabel).join(', ')}.`,
  ];
  if (projectNotesCount > 0 && enabledToolIds.includes('notes-todos')) {
    lines.push(`Workspace has ${projectNotesCount} project notes/todos saved.`);
  }
  if (activePlugins.length > 0 && enabledToolIds.includes('custom-plugin-loader')) {
    lines.push(
      `Custom Plugins Active: ${activePlugins.map((p) => `${p.name} (${p.commandHint})`).join('; ')}.`
    );
  }
  return lines.join(' ');
}
