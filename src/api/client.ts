import type {
  AuditEntry,
  ChaosMode,
  Payment,
  Permission,
  ReportData,
  ReportPeriod,
  RoleId,
  UIStateContext,
  WorkflowPlan,
  WorkflowRun,
  WorkspacePayload,
} from '../../shared/types.ts';

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: {
    error: string;
    message: string;
    requiredPermission?: Permission;
    auditEntry?: AuditEntry;
  };
}

const PERMISSIONS: Permission[] = [
  'catalog:read',
  'catalog:compare',
  'payments:read',
  'payments:diagnose',
  'payments:flag',
  'payments:retry',
  'payments:refund',
  'reports:generate',
  'reports:export',
  'audit:read',
  'system:rollback',
];

function getApiError(value: unknown, fallbackMessage: string): ApiResult<never>['error'] {
  if (typeof value === 'object' && value !== null) {
    const body = value as Record<string, unknown>;
    if (typeof body.message === 'string') {
      const requiredPermission = PERMISSIONS.find((permission) => permission === body.requiredPermission);
      return {
        error: typeof body.error === 'string' ? body.error : 'REQUEST_FAILED',
        message: body.message,
        ...(requiredPermission ? { requiredPermission } : {}),
      };
    }
  }
  return { error: 'REQUEST_FAILED', message: fallbackMessage };
}

async function request<T>(
  url: string,
  _role: RoleId,
  options: RequestInit = {}
): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
      },
    });

    const text = await res.text();
    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text) : undefined;
    } catch {
      parsed = undefined;
    }

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: getApiError(parsed, res.statusText || `Request failed (HTTP ${res.status})`),
      };
    }

    if (parsed === undefined) {
      return {
        ok: false,
        status: 502,
        error: {
          error: 'INVALID_API_RESPONSE',
          message: `The API returned a successful but invalid JSON response for ${url}.`,
        },
      };
    }

    return {
      ok: true,
      status: res.status,
      data: parsed as T,
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: {
        error: 'API_UNAVAILABLE',
        message:
          error instanceof Error
            ? `Unable to reach the API: ${error.message}`
            : 'Unable to reach the API.',
      },
    };
  }
}

export const apiClient = {
  getSession() {
    return request<{
      authenticated: boolean;
      role?: RoleId;
      demoLoginEnabled: boolean;
    }>('/api/auth/session', 'viewer');
  },

  demoLogin(role: RoleId) {
    return request<{ authenticated: boolean; role: RoleId }>('/api/auth/demo-login', role, {
      method: 'POST',
      body: JSON.stringify({ role }),
    });
  },

  login(username: RoleId, password: string) {
    return request<{ authenticated: boolean; role: RoleId }>('/api/auth/login', username, {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },

  logout() {
    return request<{ authenticated: false }>('/api/auth/logout', 'viewer', { method: 'POST' });
  },

  getWorkspace(role: RoleId) {
    return request<WorkspacePayload>('/api/workspace', role);
  },

  planIntent(role: RoleId, input: string, uiContext: UIStateContext) {
    return request<WorkflowPlan>('/api/intent/plan', role, {
      method: 'POST',
      body: JSON.stringify({ input, uiContext }),
    });
  },

  validateWorkflow(role: RoleId, plan: WorkflowPlan, safeOnly: boolean) {
    return request<{ plan: WorkflowPlan }>('/api/workflows/validate', role, {
      method: 'POST',
      body: JSON.stringify({ plan, safeOnly }),
    });
  },

  startWorkflow(role: RoleId, workflowId: string) {
    return request<{ run: WorkflowRun }>(`/api/workflows/${encodeURIComponent(workflowId)}/run`, role, {
      method: 'POST',
    });
  },

  getWorkflowRun(role: RoleId, workflowId: string) {
    return request<{ run: WorkflowRun }>(`/api/workflows/${encodeURIComponent(workflowId)}`, role);
  },

  acknowledgeWorkflowUI(role: RoleId, workflowId: string, uiState: UIStateContext) {
    return request<{ run: WorkflowRun }>(`/api/workflows/${encodeURIComponent(workflowId)}/ack`, role, {
      method: 'POST',
      body: JSON.stringify({ uiState }),
    });
  },

  approveWorkflow(role: RoleId, workflowId: string) {
    return request<{ run: WorkflowRun }>(`/api/workflows/${encodeURIComponent(workflowId)}/approve`, role, {
      method: 'POST',
    });
  },

  rejectWorkflow(role: RoleId, workflowId: string) {
    return request<{ run: WorkflowRun }>(`/api/workflows/${encodeURIComponent(workflowId)}/reject`, role, {
      method: 'POST',
    });
  },

  diagnosePayment(role: RoleId, paymentId: string) {
    return request<{
      payment: Payment;
      diagnosis: {
        paymentId: string;
        status: string;
        failureCode: string;
        rootCause: string;
        recommendation: string;
        retryable: boolean;
        refundable: boolean;
      };
    }>(`/api/payments/${encodeURIComponent(paymentId)}/diagnose`, role, {
      method: 'POST',
    });
  },

  retryPayment(role: RoleId, paymentId: string) {
    return request<{
      payment: Payment;
      snapshotId: string;
      before: Record<string, unknown>;
      after: Record<string, unknown>;
    }>(`/api/payments/${encodeURIComponent(paymentId)}/retry`, role, {
      method: 'POST',
      headers: { 'Idempotency-Key': crypto.randomUUID() },
    });
  },

  refundPayment(role: RoleId, paymentId: string) {
    return request<{
      payment: Payment;
      snapshotId: string;
      before: Record<string, unknown>;
      after: Record<string, unknown>;
    }>(`/api/payments/${encodeURIComponent(paymentId)}/refund`, role, {
      method: 'POST',
      headers: { 'Idempotency-Key': crypto.randomUUID() },
    });
  },

  flagPayments(role: RoleId, paymentIds: string[]) {
    return request<{
      updated: Payment[];
      snapshotId: string;
    }>('/api/payments/flag', role, {
      method: 'POST',
      body: JSON.stringify({ paymentIds }),
    });
  },

  generateReport(role: RoleId, period: ReportPeriod) {
    return request<{ report: ReportData; simulatedDrift?: boolean }>('/api/reports/generate', role, {
      method: 'POST',
      body: JSON.stringify({ period }),
    });
  },

  async exportReport(_role: RoleId, period: ReportPeriod, format: 'csv' | 'json') {
    try {
      const res = await fetch(
        `/api/reports/${encodeURIComponent(period)}/export?format=${encodeURIComponent(format)}`,
        {
          headers: {
            Accept: format === 'json' ? 'application/json' : 'text/csv',
          },
        }
      );
      if (!res.ok) {
        const text = await res.text();
        let body: unknown;
        try {
          body = text ? JSON.parse(text) : undefined;
        } catch {
          body = undefined;
        }
        return {
          ok: false,
          status: res.status,
          error: getApiError(body, `Export failed (HTTP ${res.status}).`),
        };
      }

      const contentType = res.headers.get('content-type') ?? '';
      const expectedType = format === 'json' ? 'application/json' : 'text/csv';
      if (!contentType.toLowerCase().includes(expectedType)) {
        return {
          ok: false,
          status: 502,
          error: {
            error: 'INVALID_EXPORT_RESPONSE',
            message: `Expected ${expectedType} from the export endpoint, received ${contentType || 'an unknown content type'}.`,
          },
        };
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexusops-report-${period}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return { ok: true, status: res.status };
    } catch (error) {
      return {
        ok: false,
        status: 0,
        error: {
          error: 'API_UNAVAILABLE',
          message:
            error instanceof Error
              ? `Unable to reach the export API: ${error.message}`
              : 'Unable to reach the export API.',
        },
      };
    }
  },

  verifyAuditChain(role: RoleId) {
    return request<{ valid: boolean; checkedCount: number; brokenEntryId?: string }>(
      '/api/audit/verify',
      role
    );
  },

  rollbackSnapshot(role: RoleId, snapshotId: string) {
    return request<{ ok: boolean; workspace: WorkspacePayload }>(
      `/api/rollback/${encodeURIComponent(snapshotId)}`,
      role,
      { method: 'POST' }
    );
  },

  setChaosMode(role: RoleId, mode: ChaosMode) {
    return request<{ chaosMode: ChaosMode }>('/api/chaos', role, {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
  },

  resetWorkspace(role: RoleId) {
    return request<{ ok: boolean; workspace: WorkspacePayload }>('/api/reset', role, {
      method: 'POST',
    });
  },
};
