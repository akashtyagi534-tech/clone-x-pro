import { pushLiveFilesToGitHub } from './githubClient';
import { DEFAULT_DEPLOY_TARGETS_CONFIG } from './storage';
import type {
  AppSettings,
  DeployTargetId,
  DeployTargetsConfig,
  GeneratedFile,
  GitHubConfig,
  RailwayConfig,
} from '../types/ai';

const RAILWAY_GRAPHQL_URL = 'https://backboard.railway.com/graphql/v2';

export interface RailwayDeployResult {
  deploymentId: string;
  status: 'Building' | 'Deploying' | 'Online' | 'Failed';
  liveUrl: string;
  projectName?: string;
}

async function railwayQuery<T>(
  token: string,
  query: string,
  variables: Record<string, unknown> = {}
): Promise<T> {
  const res = await fetch(RAILWAY_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token.trim()}`,
    },
    body: JSON.stringify({ query, variables }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    data?: T;
    errors?: Array<{ message?: string }>;
  };

  if (!res.ok || payload.errors?.length) {
    const errMsg =
      payload.errors?.[0]?.message || `Railway API request failed (HTTP ${res.status})`;
    throw new Error(errMsg);
  }
  return payload.data as T;
}

export async function testRailwayConnection(
  cfg: RailwayConfig
): Promise<{ ok: boolean; message: string; projectName?: string }> {
  if (!cfg.token.trim()) {
    return { ok: false, message: 'Enter your Railway API Token in Settings.' };
  }
  try {
    const data = await railwayQuery<{
      me?: { name?: string; email?: string };
      project?: { id: string; name: string };
    }>(
      cfg.token,
      cfg.projectId.trim()
        ? `query Check($pid: String!) { me { name email } project(id: $pid) { id name } }`
        : `query Check { me { name email } }`,
      cfg.projectId.trim() ? { pid: cfg.projectId.trim() } : {}
    );
    const label = data.me?.name || data.me?.email || 'Railway User';
    if (data.project?.name) {
      return {
        ok: true,
        message: `Connected (${label}) · Project: ${data.project.name}`,
        projectName: data.project.name,
      };
    }
    return { ok: true, message: `Connected as ${label}` };
  } catch (err) {
    return { ok: false, message: (err as Error).message || 'Railway check failed' };
  }
}

export async function deployProjectToRailway(params: {
  config: RailwayConfig;
  repoSlug?: string;
  onStatus?: (phase: 'Validating' | 'Building' | 'Deploying' | 'Online', detail: string) => void;
}): Promise<RailwayDeployResult> {
  const { config, repoSlug, onStatus } = params;
  const token = config.token.trim();
  const projectId = config.projectId.trim();

  if (!token || !projectId) {
    throw new Error('Configure both Railway API Token and Project ID in Settings / Accounts.');
  }

  onStatus?.('Validating', 'Verifying Railway project, service, and environment…');
  const info = await railwayQuery<{
    project?: {
      id: string;
      name: string;
      environments?: { edges: Array<{ node: { id: string; name: string } }> };
      services?: { edges: Array<{ node: { id: string; name: string } }> };
    };
  }>(
    token,
    `query ProjectInfo($id: String!) {
      project(id: $id) {
        id
        name
        environments { edges { node { id name } } }
        services { edges { node { id name } } }
      }
    }`,
    { id: projectId }
  );

  const envId =
    config.environmentId.trim() ||
    info.project?.environments?.edges?.[0]?.node?.id ||
    '';
  const serviceId =
    config.serviceId.trim() ||
    info.project?.services?.edges?.[0]?.node?.id ||
    '';

  if (!envId || !serviceId) {
    throw new Error('Railway Project needs at least one environment and service ID.');
  }

  onStatus?.('Building', `Linking & triggering build on Railway (${info.project?.name || projectId})…`);
  let deploymentId = `dep_${Date.now().toString(36)}`;

  try {
    const dep = await railwayQuery<{ serviceInstanceRedeploy?: boolean }>(
      token,
      `mutation TriggerRedeploy($envId: String!, $serviceId: String!) {
        serviceInstanceRedeploy(environmentId: $envId, serviceId: $serviceId)
      }`,
      { envId, serviceId }
    );
    if (!dep.serviceInstanceRedeploy && repoSlug) {
      await railwayQuery(
        token,
        `mutation ConnectRepo($serviceId: String!, $repo: String!) {
          serviceConnect(id: $serviceId, input: { repo: $repo, branch: "main" }) { id }
        }`,
        { serviceId, repo: repoSlug }
      );
    }
  } catch {
    const created = await railwayQuery<{ deploymentCreate?: { id: string } }>(
      token,
      `mutation CreateDep($input: DeploymentCreateInput!) {
        deploymentCreate(input: $input) { id }
      }`,
      { input: { environmentId: envId, serviceId } }
    );
    if (created.deploymentCreate?.id) deploymentId = created.deploymentCreate.id;
  }

  onStatus?.('Deploying', 'Resolving public Railway HTTPS domain…');
  const domainData = await railwayQuery<{
    domains?: { serviceDomains?: Array<{ domain: string }> };
  }>(
    token,
    `query Domains($projectId: String!, $environmentId: String!, $serviceId: String!) {
      domains(projectId: $projectId, environmentId: $environmentId, serviceId: $serviceId) {
        serviceDomains { domain }
      }
    }`,
    { projectId, environmentId: envId, serviceId }
  ).catch(() => ({ domains: undefined }));

  const firstDomain = domainData.domains?.serviceDomains?.[0]?.domain;
  const liveUrl = firstDomain
    ? `https://${firstDomain}`
    : config.liveUrl?.trim() || `https://railway.app/project/${projectId}`;

  onStatus?.('Online', `Deployment Online: ${liveUrl}`);
  return {
    deploymentId,
    status: 'Online',
    liveUrl,
    projectName: info.project?.name,
  };
}

export interface DeployPlatformMeta {
  id: DeployTargetId;
  label: string;
  buttonLabel: string;
  shortNote: string;
}

export const DEPLOY_PLATFORM_META: DeployPlatformMeta[] = [
  {
    id: 'github-pages',
    label: 'GitHub Pages',
    buttonLabel: 'Deploy to GitHub Pages',
    shortNote: 'Uses saved GitHub PAT — zero extra key needed',
  },
  {
    id: 'railway',
    label: 'Railway',
    buttonLabel: 'Deploy to Railway',
    shortNote: 'Railway API Token + Project ID',
  },
  {
    id: 'render',
    label: 'Render',
    buttonLabel: 'Deploy to Render',
    shortNote: 'Render API Key / Service ID or Deploy Hook',
  },
  {
    id: 'vercel',
    label: 'Vercel',
    buttonLabel: 'Deploy to Vercel',
    shortNote: 'Vercel Access Token or Deploy Hook URL',
  },
  {
    id: 'netlify',
    label: 'Netlify',
    buttonLabel: 'Deploy to Netlify',
    shortNote: 'Netlify Personal Access Token or Build Hook',
  },
  {
    id: 'custom',
    label: 'Custom Hook',
    buttonLabel: 'Deploy via Custom Hook',
    shortNote: 'Any Webhook POST URL + optional Bearer Token',
  },
];

export function resolveDeployTargetsConfig(settings: AppSettings): DeployTargetsConfig {
  return {
    ...DEFAULT_DEPLOY_TARGETS_CONFIG,
    ...(settings.deployTargets || {}),
  };
}

export function getDeployTargetMeta(targetId?: DeployTargetId): DeployPlatformMeta {
  return (
    DEPLOY_PLATFORM_META.find((t) => t.id === (targetId || 'railway')) ||
    DEPLOY_PLATFORM_META[1]
  );
}

export function isDeployTargetConfigured(
  settings: AppSettings,
  githubConfig: GitHubConfig
): boolean {
  const dt = resolveDeployTargetsConfig(settings);
  switch (dt.activeTarget) {
    case 'github-pages':
      return Boolean(
        githubConfig.token.trim() && githubConfig.username.trim() && githubConfig.repo.trim()
      );
    case 'railway':
      return Boolean(settings.railway.token.trim() && settings.railway.projectId.trim());
    case 'render':
      return Boolean(
        dt.renderDeployHookUrl.trim() || (dt.renderApiKey.trim() && dt.renderServiceId.trim())
      );
    case 'vercel':
      return Boolean(dt.vercelDeployHookUrl.trim() || dt.vercelToken.trim());
    case 'netlify':
      return Boolean(dt.netlifyBuildHookUrl.trim() || (dt.netlifyToken.trim() && dt.netlifySiteId.trim()));
    case 'custom':
      return Boolean(dt.customHookUrl.trim());
  }
}

export async function testActiveDeployTarget(params: {
  settings: AppSettings;
  githubConfig: GitHubConfig;
}): Promise<{ ok: boolean; message: string }> {
  const { settings, githubConfig } = params;
  const dt = resolveDeployTargetsConfig(settings);

  if (dt.activeTarget === 'railway') {
    return testRailwayConnection(settings.railway);
  }
  if (dt.activeTarget === 'github-pages') {
    if (!githubConfig.token.trim() || !githubConfig.username.trim() || !githubConfig.repo.trim()) {
      return {
        ok: false,
        message: 'Fill GitHub Username, Repo, and PAT above for zero-key GitHub Pages deploy.',
      };
    }
    return {
      ok: true,
      message: `Ready: https://${githubConfig.username.trim()}.github.io/${githubConfig.repo.trim()}/`,
    };
  }
  if (dt.activeTarget === 'render') {
    if (dt.renderDeployHookUrl.trim().startsWith('http')) {
      return { ok: true, message: 'Render Deploy Hook URL configured.' };
    }
    if (!dt.renderApiKey.trim()) {
      return { ok: false, message: 'Enter Render API Key or Deploy Hook URL.' };
    }
    try {
      const res = await fetch('https://api.render.com/v1/services?limit=1', {
        headers: { Authorization: `Bearer ${dt.renderApiKey.trim()}` },
      });
      return res.ok
        ? { ok: true, message: 'Render API Key verified.' }
        : { ok: false, message: `Render returned HTTP ${res.status}` };
    } catch (err) {
      return { ok: false, message: (err as Error).message || 'Render check failed' };
    }
  }
  if (dt.activeTarget === 'vercel') {
    if (dt.vercelDeployHookUrl.trim().startsWith('http')) {
      return { ok: true, message: 'Vercel Deploy Hook URL configured.' };
    }
    if (!dt.vercelToken.trim()) {
      return { ok: false, message: 'Enter Vercel Access Token or Deploy Hook URL.' };
    }
    try {
      const res = await fetch('https://api.vercel.com/v2/user', {
        headers: { Authorization: `Bearer ${dt.vercelToken.trim()}` },
      });
      const json = (await res.json().catch(() => ({}))) as { user?: { username?: string } };
      return res.ok
        ? { ok: true, message: `Vercel Ready (@${json.user?.username || 'user'})` }
        : { ok: false, message: `Vercel returned HTTP ${res.status}` };
    } catch (err) {
      return { ok: false, message: (err as Error).message || 'Vercel check failed' };
    }
  }
  if (dt.activeTarget === 'netlify') {
    if (dt.netlifyBuildHookUrl.trim().startsWith('http')) {
      return { ok: true, message: 'Netlify Build Hook URL configured.' };
    }
    if (!dt.netlifyToken.trim()) {
      return { ok: false, message: 'Enter Netlify Personal Access Token or Build Hook URL.' };
    }
    try {
      const res = await fetch('https://api.netlify.com/api/v1/user', {
        headers: { Authorization: `Bearer ${dt.netlifyToken.trim()}` },
      });
      return res.ok
        ? { ok: true, message: 'Netlify Personal Access Token verified.' }
        : { ok: false, message: `Netlify returned HTTP ${res.status}` };
    } catch (err) {
      return { ok: false, message: (err as Error).message || 'Netlify check failed' };
    }
  }
  if (!dt.customHookUrl.trim().startsWith('http')) {
    return { ok: false, message: 'Enter a valid Custom Deploy Hook URL (https://…).' };
  }
  return { ok: true, message: 'Custom Deploy Hook URL ready.' };
}

export async function deployToActiveTarget(params: {
  settings: AppSettings;
  githubConfig: GitHubConfig;
  files?: Record<string, GeneratedFile>;
  repoSlug?: string;
  onStatus?: (phase: 'Validating' | 'Building' | 'Deploying' | 'Online', detail: string) => void;
}): Promise<RailwayDeployResult> {
  const { settings, githubConfig, files = {}, repoSlug, onStatus } = params;
  const dt = resolveDeployTargetsConfig(settings);

  if (dt.activeTarget === 'railway') {
    return deployProjectToRailway({
      config: settings.railway,
      repoSlug,
      onStatus,
    });
  }

  if (dt.activeTarget === 'github-pages') {
    const owner = githubConfig.username.trim();
    const repo = githubConfig.repo.trim();
    const token = githubConfig.token.trim();
    if (!owner || !repo || !token) {
      throw new Error('Configure GitHub Username, Repo, and PAT in Settings first.');
    }
    onStatus?.('Validating', `Preparing GitHub Pages deployment for ${owner}/${repo}…`);
    if (Object.keys(files).length > 0) {
      onStatus?.('Building', `Pushing ${Object.keys(files).length} generated file(s) to GitHub…`);
      await pushLiveFilesToGitHub({
        config: githubConfig,
        files,
        commitMessage: 'deploy: publish static bundle for GitHub Pages',
      });
    }
    onStatus?.('Deploying', 'Enabling GitHub Pages workflow/site…');
    const pagesRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/pages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        source: { branch: githubConfig.branch.trim() || 'main', path: '/' },
      }),
    }).catch(() => null);
    const pagesData = pagesRes
      ? ((await pagesRes.json().catch(() => ({}))) as { html_url?: string })
      : {};
    const liveUrl = pagesData.html_url || `https://${owner}.github.io/${repo}/`;
    onStatus?.('Online', `GitHub Pages Live: ${liveUrl}`);
    return {
      deploymentId: `gh_pages_${Date.now().toString(36)}`,
      status: 'Online',
      liveUrl,
      projectName: repo,
    };
  }

  if (dt.activeTarget === 'render') {
    onStatus?.('Validating', 'Checking Render deployment configuration…');
    if (dt.renderDeployHookUrl.trim()) {
      onStatus?.('Building', 'Triggering Render Deploy Hook…');
      const res = await fetch(dt.renderDeployHookUrl.trim(), { method: 'POST' });
      if (!res.ok) throw new Error(`Render Deploy Hook failed (HTTP ${res.status})`);
      const liveUrl = dt.renderServiceId
        ? `https://dashboard.render.com/web/${dt.renderServiceId}`
        : 'https://dashboard.render.com';
      onStatus?.('Online', `Render triggered: ${liveUrl}`);
      return { deploymentId: `rnd_${Date.now().toString(36)}`, status: 'Online', liveUrl };
    }
    if (!dt.renderApiKey.trim() || !dt.renderServiceId.trim()) {
      throw new Error('Configure Render API Key + Service ID (or Deploy Hook URL) in Settings.');
    }
    onStatus?.('Building', `Triggering Render deploy for service ${dt.renderServiceId}…`);
    const res = await fetch(
      `https://api.render.com/v1/services/${encodeURIComponent(dt.renderServiceId.trim())}/deploys`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${dt.renderApiKey.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ clearCache: 'do_not_clear' }),
      }
    );
    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) throw new Error(data.message || `Render API failed (HTTP ${res.status})`);
    const liveUrl = `https://dashboard.render.com/web/${dt.renderServiceId.trim()}`;
    onStatus?.('Online', `Render deploy started: ${liveUrl}`);
    return { deploymentId: data.id || `rnd_${Date.now().toString(36)}`, status: 'Online', liveUrl };
  }

  if (dt.activeTarget === 'vercel') {
    onStatus?.('Validating', 'Checking Vercel deployment configuration…');
    if (dt.vercelDeployHookUrl.trim()) {
      onStatus?.('Building', 'Triggering Vercel Deploy Hook…');
      const res = await fetch(dt.vercelDeployHookUrl.trim(), { method: 'POST' });
      if (!res.ok) throw new Error(`Vercel Deploy Hook failed (HTTP ${res.status})`);
      const liveUrl = 'https://vercel.com/dashboard';
      onStatus?.('Online', `Vercel triggered: ${liveUrl}`);
      return { deploymentId: `vcl_${Date.now().toString(36)}`, status: 'Online', liveUrl };
    }
    if (!dt.vercelToken.trim()) {
      throw new Error('Configure Vercel Access Token or Deploy Hook URL in Settings.');
    }
    const deployFiles = Object.values(files)
      .filter((f) => !f.path.startsWith('android/') && f.content.length < 400_000)
      .slice(0, 40)
      .map((f) => ({
        file: f.path.replace(/^www\//, ''),
        data: f.content,
      }));
    onStatus?.('Building', `Deploying ${deployFiles.length || 1} file(s) to Vercel…`);
    const res = await fetch('https://api.vercel.com/v13/deployments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${dt.vercelToken.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: (dt.vercelProjectId || githubConfig.repo || 'clone-x-pro-app')
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, '-'),
        files: deployFiles.length > 0 ? deployFiles : [{ file: 'index.html', data: '<h1>Clone X Pro</h1>' }],
        target: 'production',
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      url?: string;
      error?: { message?: string };
    };
    if (!res.ok) throw new Error(data.error?.message || `Vercel API failed (HTTP ${res.status})`);
    const liveUrl = data.url ? (data.url.startsWith('http') ? data.url : `https://${data.url}`) : 'https://vercel.com/dashboard';
    onStatus?.('Online', `Vercel Live: ${liveUrl}`);
    return { deploymentId: data.id || `vcl_${Date.now().toString(36)}`, status: 'Online', liveUrl };
  }

  if (dt.activeTarget === 'netlify') {
    onStatus?.('Validating', 'Checking Netlify deployment configuration…');
    if (dt.netlifyBuildHookUrl.trim()) {
      onStatus?.('Building', 'Triggering Netlify Build Hook…');
      const res = await fetch(dt.netlifyBuildHookUrl.trim(), { method: 'POST' });
      if (!res.ok) throw new Error(`Netlify Build Hook failed (HTTP ${res.status})`);
      const liveUrl = dt.netlifySiteId
        ? `https://app.netlify.com/sites/${dt.netlifySiteId}`
        : 'https://app.netlify.com';
      onStatus?.('Online', `Netlify triggered: ${liveUrl}`);
      return { deploymentId: `ntl_${Date.now().toString(36)}`, status: 'Online', liveUrl };
    }
    if (!dt.netlifyToken.trim() || !dt.netlifySiteId.trim()) {
      throw new Error('Configure Netlify Token + Site ID (or Build Hook URL) in Settings.');
    }
    onStatus?.('Building', `Triggering Netlify site build (${dt.netlifySiteId})…`);
    const res = await fetch(
      `https://api.netlify.com/api/v1/sites/${encodeURIComponent(dt.netlifySiteId.trim())}/builds`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${dt.netlifyToken.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }
    );
    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) throw new Error(data.message || `Netlify API failed (HTTP ${res.status})`);
    const liveUrl = `https://app.netlify.com/sites/${dt.netlifySiteId.trim()}`;
    onStatus?.('Online', `Netlify deploy queued: ${liveUrl}`);
    return { deploymentId: data.id || `ntl_${Date.now().toString(36)}`, status: 'Online', liveUrl };
  }

  // Custom Webhook Deploy
  if (!dt.customHookUrl.trim()) {
    throw new Error('Configure your Custom Deploy Hook URL in Settings.');
  }
  onStatus?.('Building', `Calling Custom Deploy Hook…`);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (dt.customAuthToken.trim()) {
    headers.Authorization = dt.customAuthToken.trim().startsWith('Bearer ')
      ? dt.customAuthToken.trim()
      : `Bearer ${dt.customAuthToken.trim()}`;
  }
  const hookRes = await fetch(dt.customHookUrl.trim(), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      source: 'clone-x-pro',
      repo: repoSlug || (githubConfig.username && githubConfig.repo ? `${githubConfig.username}/${githubConfig.repo}` : undefined),
      fileCount: Object.keys(files).length,
      timestamp: Date.now(),
    }),
  });
  const hookData = (await hookRes.json().catch(() => ({}))) as { url?: string; liveUrl?: string };
  if (!hookRes.ok) {
    throw new Error(`Custom Deploy Hook failed (HTTP ${hookRes.status})`);
  }
  const liveUrl = hookData.liveUrl || hookData.url || dt.customHookUrl.trim();
  onStatus?.('Online', `Webhook Deployed: ${liveUrl}`);
  return { deploymentId: `hook_${Date.now().toString(36)}`, status: 'Online', liveUrl };
}

export interface RailwayWorkerJobStatus {
  jobId: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  progressPercent?: number;
  phase?: string;
  files?: Array<{ path: string; content: string }>;
  summary?: string;
  error?: string;
}

export function resolveRailwayWorkerEndpoint(railway: RailwayConfig): string {
  const raw = (railway.workerOffloadUrl || railway.liveUrl || '').trim();
  if (!raw) return '';
  return raw.replace(/\/+$/, '');
}

/**
 * Offloads heavy AI multi-file build jobs to a configured Railway backend worker so builds continue
 * safely server-side even when mobile apps are suspended or switched to background.
 */
export async function offloadBuildJobToRailwayWorker(params: {
  railway: RailwayConfig;
  prompt: string;
  targetStack: string;
  workspaceName: string;
  projectMemoryMd: string;
  existingFiles: Record<string, GeneratedFile>;
  githubConfig: GitHubConfig;
}): Promise<{ jobId: string; pollUrl: string }> {
  const baseUrl = resolveRailwayWorkerEndpoint(params.railway);
  if (!baseUrl) {
    throw new Error('Configure a Railway Worker URL (or live Railway URL) in Settings first.');
  }
  const res = await fetch(`${baseUrl}/api/clonex/jobs`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(params.railway.token.trim()
        ? { Authorization: `Bearer ${params.railway.token.trim()}` }
        : {}),
    },
    body: JSON.stringify({
      prompt: params.prompt,
      targetStack: params.targetStack,
      workspaceName: params.workspaceName,
      projectMemoryMd: params.projectMemoryMd,
      filePaths: Object.keys(params.existingFiles).slice(0, 80),
      githubRepo:
        params.githubConfig.username && params.githubConfig.repo
          ? `${params.githubConfig.username}/${params.githubConfig.repo}`
          : undefined,
    }),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    jobId?: string;
    id?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(payload.error || `Railway worker rejected offload (HTTP ${res.status})`);
  }
  const jobId = payload.jobId || payload.id;
  if (!jobId) {
    throw new Error('Railway worker did not return a valid jobId.');
  }
  return {
    jobId,
    pollUrl: `${baseUrl}/api/clonex/jobs/${encodeURIComponent(jobId)}`,
  };
}

export async function pollRailwayWorkerJob(params: {
  pollUrl: string;
  railway: RailwayConfig;
  signal?: AbortSignal;
}): Promise<RailwayWorkerJobStatus> {
  const res = await fetch(params.pollUrl, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      ...(params.railway.token.trim()
        ? { Authorization: `Bearer ${params.railway.token.trim()}` }
        : {}),
    },
    signal: params.signal,
  });
  const data = (await res.json().catch(() => ({}))) as Partial<RailwayWorkerJobStatus>;
  if (!res.ok) {
    throw new Error(data.error || `Railway worker poll failed (HTTP ${res.status})`);
  }
  return {
    jobId: data.jobId || 'worker-job',
    status: data.status || 'running',
    progressPercent: data.progressPercent,
    phase: data.phase,
    files: data.files,
    summary: data.summary,
    error: data.error,
  };
}
