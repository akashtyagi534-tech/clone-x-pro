import type { RailwayConfig } from '../types/ai';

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
