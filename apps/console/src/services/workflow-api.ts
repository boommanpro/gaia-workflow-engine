/**
 * Gaia Workflow API Service
 * Communicates with the Spring Boot backend at /api/*
 * Uses getApiBaseUrl() for dynamic server address configuration
 */

import { handleUnauthorized, isUnauthorizedGate } from '../utils/auth-gate';
import { getApiBaseUrl, getAbsoluteApiUrl } from '../utils/apiConfig';

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  if (!response.ok) {
    if (await isUnauthorizedGate(response)) {
      handleUnauthorized();
    }
    throw new Error(await extractError(response));
  }
  return response.json();
}

/** 优先提取后端错误信息（{ message | error | msg }），拿不到再退回 HTTP 状态描述 */
async function extractError(response: Response): Promise<string> {
  const fallback = `API Error: ${response.status} ${response.statusText}`;
  try {
    const text = await response.text();
    if (!text) return fallback;
    const body = JSON.parse(text);
    const message = body?.message ?? body?.error ?? body?.msg;
    return typeof message === 'string' && message.trim() ? message : fallback;
  } catch {
    return fallback;
  }
}

export interface GaiaWorkflow {
  id?: number;
  workflowCode: string;
  workflowName: string;
  workflowDesc?: string;
  currentVersionId?: number;
  templateCode?: string;
  /** 所属项目（agent_work_folder.id）；null=未分组。会话落版新建的工作流自动继承会话所在项目 */
  folderId?: number | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface GaiaWorkflowTemplate {
  id?: number;
  templateCode: string;
  templateName: string;
  templateDesc?: string;
  templateData?: string;
  /** 分类（模板中心筛选用；2026-12-12 模板中心提案） */
  category?: string;
  /** 来源：user=用户创建，imported=外部导入（内置模板不入库，走 BuiltinTemplate 列表） */
  source?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** 内置模板条目（GET /template/builtin，只读资源目录，不含 templateData 全文） */
export interface BuiltinTemplate {
  templateCode: string;
  templateName: string;
  templateDesc?: string;
  category?: string;
  nodeCount?: number;
  source: 'builtin';
}

/** 模板导入结果 / 错误（POST /template/import） */
export interface TemplateImportResult {
  success?: boolean;
  templateId?: number;
  templateCode?: string;
  error?: 'INVALID_URL' | 'INVALID_JSON' | 'INVALID_DSL' | 'CREDENTIAL_HIT' | 'FETCH_FAILED';
  detail?: string;
  findings?: Array<{ nodeId: string; fieldPath: string; kind: string }>;
}

/** 从工作流另存为模板的结果（POST /template/save-from-workflow） */
export interface TemplateSaveResult {
  success?: boolean;
  templateId?: number;
  templateCode?: string;
  /** 剥离的凭证命中处数 */
  stripped?: number;
  message?: string;
}

export interface GaiaWorkflowVersion {
  id?: number;
  workflowCode: string;
  versionNumber: string;
  versionDesc?: string;
  workflowData?: string;
  createdBy?: string;
  createdAt?: string;
  isCurrent?: number;
  /** 与上一生效版本的差异（后端实体直出，列表接口会带上） */
  diffJson?: string;
  /** 产出该版本的会话 key：仅会话页「保存为版本」有值，编辑器直接落版为空 */
  sourceSession?: string;
}

/** 子流程节点可嵌入的工作流选项（GET /workflow/subflow-options） */
export interface SubflowOption {
  code: string;
  name: string;
  description?: string;
  currentVersionId?: number;
  /** 工作流入参 schema（来自 start 节点 outputs） */
  inputs?: {
    type?: string;
    properties?: Record<
      string,
      {
        type?: string;
        title?: string;
        description?: string;
        /** start 节点定义的默认值（定时任务未填参数时兜底） */
        default?: unknown;
      }
    >;
  };
  /** 工作流出参 schema（来自 end 节点 inputs） */
  outputs?: {
    type?: string;
    properties?: Record<string, { type?: string; title?: string }>;
  };
}

/** 版本差异响应（GET /workflow-version/diff/{id}）：diff 数组是 id/边键列表，标题看 nodeTitles */
export interface WorkflowVersionDiffResponse {
  /** 版本不存在时的错误标记 */
  error?: string;
  workflowCode: string;
  versionNumber: string;
  previousVersionNumber?: string | null;
  diff: {
    nodes: { added?: string[]; removed?: string[]; changed?: string[] };
    edges: { added?: string[]; removed?: string[] };
  };
  nodeTitles?: Record<string, string>;
}

/** 运行历史记录（GET /task/runs，第一档 B：持久化的试运行实例） */
export interface WorkflowRunRecord {
  id: number;
  taskId: string;
  workflowCode?: string | null;
  status: string;
  errorMessage?: string | null;
  inputsJson?: string | null;
  outputsJson?: string | null;
  nodeCount?: number | null;
  durationMs?: number | null;
  triggerChannel?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  createdAt?: string | null;
}

/** 节点级执行明细（GET /task/runs/{taskId} 的 nodes 项） */
export interface WorkflowNodeRunRecord {
  id: number;
  runTaskId: string;
  nodeId: string;
  nodeType?: string | null;
  title?: string | null;
  status?: string | null;
  errorMessage?: string | null;
  inputsJson?: string | null;
  outputJson?: string | null;
  timeCostMs?: number | null;
}

/** 运行详情响应 */
export interface WorkflowRunDetailResponse {
  run: WorkflowRunRecord;
  nodes: WorkflowNodeRunRecord[];
}

/** 定时任务行（GET /schedule/list）：附目标工作流名与生效版本标记 */
export interface WorkflowScheduleRecord {
  id: number;
  scheduleName: string;
  workflowCode: string;
  workflowName?: string | null;
  workflowHasCurrent: boolean;
  cronExpression: string;
  timezone: string;
  status: 'enabled' | 'disabled' | string;
  misfirePolicy: 'skip' | 'run_once' | string;
  inputs: Record<string, unknown>;
  nextFireTime?: string | null;
  lastFireTime?: string | null;
  lastRunTaskId?: string | null;
  lastRunStatus?: string | null;
  lastError?: string | null;
  missCount?: number | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

/** 定时任务保存载荷（create / update/{id}） */
export interface ScheduleSavePayload {
  scheduleName: string;
  workflowCode: string;
  cronExpression: string;
  timezone?: string;
  misfirePolicy?: string;
  inputs?: Record<string, unknown>;
}

/** cron 预览响应（GET /schedule/preview） */
export interface CronPreview {
  valid: boolean;
  error?: string;
  normalized?: string;
  timezone?: string;
  times?: string[];
}

export interface GaiaWorkflowLog {
  id?: number;
  workflowCode: string;
  versionNumber: string;
  executionId: string;
  startTime?: string;
  endTime?: string;
  status: string;
  inputParams?: string;
  outputParams?: string;
  errorMessage?: string;
  executionDuration?: number;
  createdAt?: string;
}

/** 对外发布的 API 元信息（前端文档/看板消费） */
export interface GaiaApiMeta {
  workflowCode: string;
  apiName?: string;
  apiDesc?: string;
  versionNumber?: string;
  apiPath?: string;
  status?: 'published' | 'draft';
  apiKey?: string; // 仅发布/重置时返回明文
  apiKeyMasked?: string;
  requestSchema?: {
    type: string;
    properties?: Record<string, { type?: string; description?: string }>;
  };
  responseSchema?: any;
  errorCodes?: Array<{ code: string; message: string; description: string }>;
  createdAt?: string;
  updatedAt?: string;
}

/** 调用看板统计 */
export interface ApiStats {
  totalCalls: number;
  successCalls: number;
  failedCalls: number;
  successRate: number;
  avgDurationMs: number;
  p95DurationMs: number;
  trend: Array<{
    date: string;
    calls: number;
    success: number;
    failed: number;
    avgDurationMs: number;
  }>;
  failureDistribution: Array<{ reason: string; count: number }>;
  /** 统计窗口（近 N 天）与起止日期，由后端回传，便于前端确认过滤口径 */
  days?: number;
  from?: string;
  to?: string;
}

/** 看板的单条调用记录 */
export interface RecentCall {
  id?: number;
  executionId?: string;
  workflowCode?: string;
  versionNumber?: string;
  status?: string;
  durationMs?: number;
  errorMessage?: string;
  apiKeyPrefix?: string;
  startTime?: string;
  createdAt?: string;
}

export interface ApprovalContent {
  content?: string;
  prompt?: string;
  allowEditInput?: boolean;
}

export interface ApprovalPendingItem {
  approvalId: string;
  taskId: string;
  nodeId: string;
  workflowCode?: string;
  title?: string;
  prompt?: string;
  content?: ApprovalContent;
  status?: string;
  allowEditInput?: boolean;
  timeoutSeconds?: number;
  timeoutPolicy?: string;
  expiresAt?: string;
  createdAt?: string;
}

export interface ApprovalPendingResponse {
  items: ApprovalPendingItem[];
  total: number;
}

export interface ApprovalPageResponse {
  records?: ApprovalPendingItem[];
  total?: number;
  current?: number;
  pages?: number;
}

export interface ApprovalDecisionResponse {
  status?: string;
  approvalId?: string;
  resumedTaskId?: string;
}

export const workflowApi = {
  // ==================== HITL 审批（2026-12-12 审批节点提案） ====================
  /** 待审批项（审批中心 / 试跑面板审批卡数据源） */
  approvalPending: () => request<ApprovalPendingResponse>('/approval/pending'),
  approvalList: (status?: string, page = 1, size = 20) =>
    request<ApprovalPageResponse>(
      `/approval?${new URLSearchParams({
        ...(status ? { status } : {}),
        page: String(page),
        size: String(size),
      })}`
    ),
  /** 审批决策（幂等；成功返回 resumedTaskId = 续跑任务） */
  approvalDecide: (
    approvalId: string,
    body: { decision: 'approve' | 'reject'; comment?: string; editedInput?: string }
  ) =>
    request<ApprovalDecisionResponse>(`/approval/${approvalId}/decision`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Workflow CRUD
  listWorkflows: () => request<GaiaWorkflow[]>('/workflow/list'),
  getWorkflowById: (id: number) => request<GaiaWorkflow>(`/workflow/${id}`),
  getWorkflowByCode: (code: string) => request<GaiaWorkflow>(`/workflow/code/${code}`),
  /** 子流程（workflow 节点）可选清单：含当前生效版的入参(start.outputs)/出参(end.inputs) schema */
  listSubflowOptions: () => request<SubflowOption[]>('/workflow/subflow-options'),
  createWorkflow: (workflow: GaiaWorkflow) =>
    request<boolean>('/workflow/create', {
      method: 'POST',
      body: JSON.stringify(workflow),
    }),
  /**
   * 新建表单 AI 一键填写：由工作流名称生成编码（英文小驼峰）与描述。
   * AI 只起草，结果填进可编辑表单；编码唯一性仍由 create 校验。
   */
  aiSuggestFields: (workflowName: string) =>
    request<{
      success: boolean;
      workflowCode?: string;
      workflowDesc?: string;
      error?: string;
    }>('/workflow/ai-suggest-fields', {
      method: 'POST',
      body: JSON.stringify({ workflowName }),
    }),
  updateWorkflow: (workflow: GaiaWorkflow) =>
    request<boolean>('/workflow/update', {
      method: 'PUT',
      body: JSON.stringify(workflow),
    }),
  deleteWorkflow: (id: number) => request<boolean>(`/workflow/delete/${id}`, { method: 'DELETE' }),

  // Template CRUD
  listTemplates: () => request<GaiaWorkflowTemplate[]>('/template/list'),
  getTemplateById: (id: number) => request<GaiaWorkflowTemplate>(`/template/${id}`),
  createTemplate: (template: GaiaWorkflowTemplate) =>
    request<boolean>('/template/create', {
      method: 'POST',
      body: JSON.stringify(template),
    }),
  updateTemplate: (template: GaiaWorkflowTemplate) =>
    request<boolean>('/template/update', {
      method: 'PUT',
      body: JSON.stringify(template),
    }),
  deleteTemplate: (id: number) => request<boolean>(`/template/delete/${id}`, { method: 'DELETE' }),

  // 模板中心（2026-12-12 提案）：内置目录 / 使用模板 / 导入导出 / 另存为模板
  listBuiltinTemplates: () => request<BuiltinTemplate[]>('/template/builtin'),
  getBuiltinTemplate: (templateCode: string) =>
    request<Record<string, unknown>>(`/template/builtin/${encodeURIComponent(templateCode)}`),
  // 使用模板统一走 createWorkflow：内置模板 templateCode 传 `builtin:<code>`，
  // 用户模板传模板原编码（GaiaWorkflowController 既有链路，不另起平行端点）
  importTemplate: (payload: { source: 'json'; json: string } | { source: 'url'; url: string }) =>
    request<TemplateImportResult>('/template/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  saveWorkflowAsTemplate: (payload: {
    workflowCode: string;
    templateName?: string;
    templateDesc?: string;
    category?: string;
  }) =>
    request<TemplateSaveResult>('/template/save-from-workflow', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  /** 导出为下载 URL（keepCredentials=true 需用户显式确认） */
  exportTemplateUrl: (id: number, keepCredentials = false) =>
    getAbsoluteApiUrl(`/template/${id}/export${keepCredentials ? '?keepCredentials=true' : ''}`),

  // MCP 服务面（2026-12-12 提案）：已发布工作流 = MCP 工具
  getMcpInfo: () =>
    request<{ endpoint: string; authConfigured: boolean }>('/workflow-api/mcp-info'),

  // Version CRUD
  listVersions: (workflowCode: string) =>
    request<GaiaWorkflowVersion[]>(`/workflow-version/list/${workflowCode}`),
  getVersionById: (id: number) => request<GaiaWorkflowVersion>(`/workflow-version/${id}`),
  /** 版本差异（与上一版对比）：后端落版时已算好存 diff_json，旧版本现场计算 */
  getVersionDiff: (id: number) =>
    request<WorkflowVersionDiffResponse>(`/workflow-version/diff/${id}`),
  createVersion: (version: GaiaWorkflowVersion) =>
    request<boolean>('/workflow-version/create', {
      method: 'POST',
      body: JSON.stringify(version),
    }),
  updateVersion: (version: GaiaWorkflowVersion) =>
    request<boolean>('/workflow-version/update', {
      method: 'PUT',
      body: JSON.stringify(version),
    }),
  deleteVersion: (id: number) =>
    request<boolean>(`/workflow-version/delete/${id}`, { method: 'DELETE' }),
  setCurrentVersion: (id: number) =>
    request<boolean>(`/workflow-version/set-current/${id}`, { method: 'PUT' }),

  // Log CRUD
  listLogs: (workflowCode: string) =>
    request<GaiaWorkflowLog[]>(`/workflow-log/list/${workflowCode}`),
  getLogById: (id: number) => request<GaiaWorkflowLog>(`/workflow-log/${id}`),
  deleteLog: (id: number) => request<boolean>(`/workflow-log/delete/${id}`, { method: 'DELETE' }),

  // 运行历史（持久化的试运行记录，第一档 B）
  listTaskRuns: async (
    workflowCode?: string,
    page = 1,
    size = 20
  ): Promise<WorkflowRunRecord[]> => {
    const qs = new URLSearchParams({ page: String(page), size: String(size) });
    if (workflowCode) qs.set('workflowCode', workflowCode);
    const res = await request<{
      records?: WorkflowRunRecord[];
      total?: number;
    }>(`/task/runs?${qs.toString()}`);
    return res?.records ?? [];
  },
  getTaskRunDetail: (taskId: string) => request<WorkflowRunDetailResponse>(`/task/runs/${taskId}`),

  /**
   * AI 一次成型通道：把整份 DSL 直接写成一个新版本并设为生效版本。
   * 对应后端 POST /api/workflow-version/apply/{workflowCode}
   */
  applyDsl: (
    workflowCode: string,
    dsl: unknown,
    options: {
      workflowName?: string;
      workflowDesc?: string;
      versionDesc?: string;
      createIfMissing?: boolean;
    } = {}
  ) =>
    request<Record<string, any>>(`/workflow-version/apply/${workflowCode}`, {
      method: 'POST',
      body: JSON.stringify({
        dsl,
        workflowName: options.workflowName,
        workflowDesc: options.workflowDesc,
        versionDesc: options.versionDesc,
        createIfMissing: options.createIfMissing ?? true,
      }),
    }),

  // Execute workflow
  executeWorkflow: (workflowCode: string, inputs: Record<string, any>) =>
    request<{ success: boolean; data?: any; message: string }>(`/execute/${workflowCode}`, {
      method: 'POST',
      body: JSON.stringify(inputs),
    }),

  // ---------- 对话创建 API 模式 ----------
  /** 发布为 API。sessionKey 可选：由 AI 会话产物走出来的发布传入，成功后在会话里落 release 产物卡 */
  publishApi: (
    workflowCode: string,
    apiName?: string,
    apiDesc?: string,
    sessionKey?: string | null
  ) =>
    request<GaiaApiMeta>('/workflow-api/publish', {
      method: 'POST',
      body: JSON.stringify({
        workflowCode,
        apiName,
        apiDesc,
        sessionKey: sessionKey || undefined,
      }),
    }),
  /** 下架 API */
  unpublishApi: (workflowCode: string) =>
    request<{ success: boolean }>(`/workflow-api/unpublish/${workflowCode}`, {
      method: 'POST',
    }),
  /** 重新生成 API Key（返回明文） */
  regenerateApiKey: (workflowCode: string) =>
    request<GaiaApiMeta>(`/workflow-api/regenerate-key/${workflowCode}`, {
      method: 'POST',
    }),
  /** 已发布 API 列表 */
  listApis: () => request<GaiaApiMeta[]>('/workflow-api/list'),
  /** 单个 API 元信息（未发布时返回 { published:false }） */
  getApiMeta: (workflowCode: string) =>
    request<GaiaApiMeta & { published?: boolean }>(`/workflow-api/${workflowCode}`),
  /** 调用看板：全部 API 聚合（days = 近 N 天） */
  getApiStatsOverview: (days = 30) =>
    request<ApiStats>(`/workflow-api/stats/overview?days=${days}`),
  /** 调用看板：单个 API */
  getApiStats: (workflowCode: string, days = 30) =>
    request<ApiStats>(`/workflow-api/stats/${workflowCode}?days=${days}`),
  /** 调用看板：最近调用明细（支持按 API / 时间窗口 / 状态过滤） */
  getRecentCalls: (
    params: {
      workflowCode?: string;
      days?: number;
      status?: string;
      limit?: number;
    } = {}
  ) => {
    const q = new URLSearchParams();
    if (params.workflowCode) q.set('workflowCode', params.workflowCode);
    q.set('days', String(params.days ?? 30));
    if (params.status) q.set('status', params.status);
    q.set('limit', String(params.limit ?? 50));
    return request<RecentCall[]>(`/workflow-api/recent-calls?${q.toString()}`);
  },

  // ---------- 定时任务（/automations 页） ----------
  /** 定时任务列表（附目标工作流名与生效版本标记） */
  listSchedules: () => request<WorkflowScheduleRecord[]>('/schedule/list'),
  /** 新建定时任务（cron 由后端规范化并计算 next_fire_time） */
  createSchedule: (payload: ScheduleSavePayload) =>
    request<{ success: boolean; message: string; id?: number }>('/schedule/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  /** 编辑定时任务（全量覆盖式） */
  updateSchedule: (id: number, payload: ScheduleSavePayload) =>
    request<{ success: boolean; message: string }>(`/schedule/update/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  /** 删除定时任务（运行历史保留） */
  deleteSchedule: (id: number) =>
    request<{ success: boolean; message: string }>(`/schedule/delete/${id}`, {
      method: 'DELETE',
    }),
  /** 启用/停用切换 */
  toggleSchedule: (id: number) =>
    request<{ success: boolean; message: string }>(`/schedule/toggle/${id}`, {
      method: 'PUT',
    }),
  /** 立即运行一次（不影响定时节奏） */
  runScheduleNow: (id: number) =>
    request<{ success: boolean; message: string; taskId?: string }>(`/schedule/run/${id}`, {
      method: 'POST',
    }),
  /** cron 预览：校验表达式并返回未来 N 次触发时间（权威计算在后端） */
  previewCron: (cron: string, timezone?: string, count = 5) => {
    const qs = new URLSearchParams({
      cron,
      timezone: timezone ?? 'Asia/Shanghai',
      count: String(count),
    });
    return request<CronPreview>(`/schedule/preview?${qs.toString()}`);
  },
  /** 单个定时任务的运行历史（workflow_run 按 schedule_id 过滤） */
  listScheduleRuns: async (id: number, page = 1, size = 20): Promise<WorkflowRunRecord[]> => {
    const res = await request<{
      records?: WorkflowRunRecord[];
      total?: number;
    }>(`/schedule/${id}/runs?page=${page}&size=${size}`);
    return res?.records ?? [];
  },

  // Health check
  health: () => request<{ status: string; message: string; timestamp: number }>('/health'),
};
