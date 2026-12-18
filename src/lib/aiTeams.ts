import type {
  AgentProfileMode,
  AiTeamMember,
  AppLanguage,
  EffortLevel,
  ThinkingLevel,
} from '../types/ai';

export interface AgentProfileMeta {
  id: AgentProfileMode;
  label: string;
  shortLabel: string;
  description: string;
  systemAddendum: string;
}

export const AGENT_PROFILES: AgentProfileMeta[] = [
  {
    id: 'chat',
    label: 'Mentor & Assistant',
    shortLabel: 'Mentor',
    description: 'Balanced conversational assistant, guides, and multimodal Q&A.',
    systemAddendum: '',
  },
  {
    id: 'coder',
    label: 'Rapid Coder',
    shortLabel: 'Coder',
    description: 'Clean, surgical code edits with minimal prose and full TypeScript/Dart types.',
    systemAddendum:
      'Active Profile: Rapid Coder. Output clean production code blocks immediately with strong typing and concise edge-case checks.',
  },
  {
    id: 'architect',
    label: 'System Architect',
    shortLabel: 'Architect',
    description: 'Data models, module boundaries, scaling plans, and clean API contracts.',
    systemAddendum:
      'Active Profile: System Architect. Focus on folder structure, state boundaries, error recovery, and maintainable interfaces before implementation.',
  },
  {
    id: 'reviewer',
    label: 'Debugger & Auditor',
    shortLabel: 'Debugger',
    description: 'Root-cause bug hunting, security audit, and stacktrace resolution.',
    systemAddendum:
      'Active Profile: Debugger & Security Auditor. Inspect failure traces closely, check permissions/XSS/storage limits, and give exact minimal fixes.',
  },
  {
    id: 'autonomous',
    label: '11-Agent Builder',
    shortLabel: '11-Agent',
    description: 'Runs full multi-agent generation pipeline end-to-end with GitHub CI support.',
    systemAddendum:
      'Active Profile: 11-Agent Autonomous Builder. Coordinate complete deliverables ready for preview and Android APK builds.',
  },
];

export const EFFORT_LEVEL_CONFIGS: Record<
  EffortLevel,
  { label: string; temperatureScale: number; maxTokensFloor: number; note: string }
> = {
  fast: {
    label: 'Fast',
    temperatureScale: 0.7,
    maxTokensFloor: 2048,
    note: 'Keep answer concise and direct.',
  },
  balanced: {
    label: 'Balanced',
    temperatureScale: 1.0,
    maxTokensFloor: 4096,
    note: '',
  },
  thorough: {
    label: 'Deep',
    temperatureScale: 1.0,
    maxTokensFloor: 8192,
    note: 'Be thorough: handle edge cases, validation, and complete working implementations.',
  },
};

export function createDefaultTeamMembers(now = Date.now()): AiTeamMember[] {
  return [
    {
      id: 'tm_architect',
      name: 'Aria',
      role: 'Architect',
      accentColor: '#38bdf8',
      instructions:
        'Design modular files, API schemas, offline-first state stores, and scalable navigation.',
      memoryNotes: 'Prioritize clean offline storage and Android WebView compatibility.',
      activeTask: 'Schema & Architecture Review',
      updatedAt: now,
    },
    {
      id: 'tm_ui',
      name: 'Nova',
      role: 'UI Designer',
      accentColor: '#f472b6',
      instructions:
        'Craft mobile-responsive dark obsidian UIs with accessible touch targets and crisp typography.',
      memoryNotes: 'Follow obsidian #0b0d12 / #12161f surfaces with 1px subtle borders.',
      activeTask: 'Screen Layout & Design Tokens',
      updatedAt: now,
    },
    {
      id: 'tm_debugger',
      name: 'Kael',
      role: 'Debugger',
      accentColor: '#10b981',
      instructions:
        'Catch null checks, Gradle manifest mismatches, network timeouts, and missing imports.',
      memoryNotes: 'Never allow localhost failover on Android builds.',
      activeTask: 'Static & Runtime QA',
      updatedAt: now,
    },
    {
      id: 'tm_marketer',
      name: 'Zara',
      role: 'Marketer',
      accentColor: '#f59e0b',
      instructions:
        'Write high-CTR Play Store ASO descriptions, Reels/Shorts scripts, and clear Hinglish onboarding.',
      memoryNotes: 'Include WhatsApp share hooks and beginner-friendly micro-copy.',
      activeTask: 'Launch & Growth Assets',
      updatedAt: now,
    },
  ];
}

export function buildSelfAwarenessSystemPrompt(): string {
  return [
    'App Self-Awareness (this app is Clone X Pro itself):',
    '- You ARE Clone X Pro: a React 19 + TypeScript + Vite + Capacitor 9 Android AI IDE. When the user asks about your own features, API keys, models, or bugs, NEVER answer with generic Python/Node.js/Cloud Console tutorials. Answer from your own architecture with exact in-app steps.',
    '- Your architecture: src/lib/aiClient.ts (routing, streaming, 429 key rotation & provider failover), src/lib/modelHealing.ts (live /models discovery, model self-healing, verified provider+model pairs), src/components/ProviderDrawer.tsx (API keys, Test Connection, model picker), src/lib/agentPipeline.ts (11-agent and dynamic N-agent build pipelines), src/lib/selfUpgrade.ts (chat-driven self-upgrade through the GitHub API), GitHub Auto-Push settings, PROJECT_MEMORY.md and PROJECT checkpoint /undo.',
    '- For your own API keys (Gemini, Groq, DeepSeek, OpenRouter, Hugging Face): give exact in-app steps (Accounts or Provider Drawer → paste key → Test Connection → pick model). If a model returns 404/deprecated, explain that auto-healing switches it automatically and the Ready badge only shows when verified.',
    '- For self-upgrade requests: explain that Settings → GitHub Auto-Push needs a PAT with repo + workflow scopes, and that the chat shows a Setup Guide Card where the PAT can be pasted directly. Theme/background changes need no PAT.',
  ].join('\n');
}

export function composeUnifiedAgentSystemPrompt(params: {
  baseSystemPrompt: string;
  agentProfile?: AgentProfileMode;
  effortLevel?: EffortLevel;
  thinkingLevel?: ThinkingLevel;
  appLanguage?: AppLanguage;
  translateRepliesWithAi?: boolean;
  activeTeammate?: AiTeamMember | null;
  mcpContext?: string;
}): string {
  const sections: string[] = [params.baseSystemPrompt.trim()];

  const profileMeta = AGENT_PROFILES.find((p) => p.id === (params.agentProfile || 'chat'));
  if (profileMeta?.systemAddendum) {
    sections.push(profileMeta.systemAddendum);
  }

  const effortCfg = EFFORT_LEVEL_CONFIGS[params.effortLevel || 'balanced'];
  if (effortCfg?.note) {
    sections.push(`Effort Mode (${effortCfg.label}): ${effortCfg.note}`);
  }

  if (params.thinkingLevel === 'high') {
    sections.push('Thinking Depth: High — reason carefully inside <think> before answering.');
  } else if (params.thinkingLevel === 'off') {
    sections.push('Thinking Depth: Off — skip verbose preambles and emit output immediately.');
  }

  if (params.translateRepliesWithAi !== false && params.appLanguage) {
    if (params.appLanguage === 'hi') {
      sections.push(
        'Response Language: Hindi (Devanagari / simple spoken Hindi for explanations & summaries, keeping code identifiers/syntax in clean English).'
      );
    } else if (params.appLanguage === 'hinglish') {
      sections.push(
        'Response Language: Hinglish (natural conversational Hindi in Roman script mixed with crisp English tech terms, keeping code clean).'
      );
    } else {
      sections.push('Response Language: English (clear, concise, beginner-friendly technical explanations).');
    }
  }

  sections.push(
    'Conversational Tone: talk like a friendly human dost, not a robot. In Hindi/Hinglish use bolchaal ki bhasha (not kitabi/robotic Hindi), lead with the main answer on the first line, then keep details short and crisp.'
  );

  if (params.activeTeammate) {
    sections.push(
      [
        `Team Colleague Persona Active: ${params.activeTeammate.name} (${params.activeTeammate.role})`,
        `Role Instructions: ${params.activeTeammate.instructions}`,
        params.activeTeammate.memoryNotes
          ? `Colleague Memory: ${params.activeTeammate.memoryNotes}`
          : '',
        params.activeTeammate.activeTask
          ? `Assigned Task: ${params.activeTeammate.activeTask}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    );
  }

  if (params.mcpContext?.trim()) {
    sections.push(params.mcpContext.trim());
  }

  sections.push(buildSelfAwarenessSystemPrompt());

  return sections.filter(Boolean).join('\n\n');
}
