export type RoleId = 'admin' | 'finance_lead' | 'ops_analyst' | 'viewer';

export type Permission =
  | 'catalog:read'
  | 'catalog:compare'
  | 'payments:read'
  | 'payments:diagnose'
  | 'payments:flag'
  | 'payments:retry'
  | 'payments:refund'
  | 'reports:generate'
  | 'reports:export'
  | 'audit:read'
  | 'system:rollback';

export interface ActorProfile {
  role: RoleId;
  name: string;
  email: string;
  title: string;
  badgeColor: string;
  maxRefundAmount: number;
  permissions: Permission[];
}

export type AppView = 'overview' | 'catalog' | 'payments' | 'reports' | 'audit';

export type ChaosMode = 'none' | 'transient_503' | 'persistent_500' | 'verification_drift';

export type ReportPeriod = 'last_month' | 'this_month' | 'last_7_days' | 'all_time';

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: 'Compute' | 'Networking' | 'Security' | 'Analytics' | 'Storage';
  price: number;
  rating: number;
  latencyMs: number;
  throughputGbps: number;
  slaPercent: number;
  powerWatts: number;
  warrantyMonths: number;
  stock: number;
  deploymentTier: 'Edge' | 'Core' | 'Enterprise';
  summary: string;
  highlights: string[];
}

export interface GatewayHop {
  stage: string;
  service: string;
  status: 'ok' | 'warn' | 'error';
  durationMs: number;
  detail: string;
}

export type PaymentStatus = 'succeeded' | 'failed' | 'refunded' | 'flagged';

export interface Payment {
  id: string;
  orderId: string;
  customer: string;
  customerTier: 'Enterprise' | 'Growth' | 'Starter';
  amount: number;
  currency: string;
  status: PaymentStatus;
  date: string;
  monthKey: string;
  method: string;
  region: string;
  gateway: string;
  failureCode?: string;
  failureReason?: string;
  rootCause?: string;
  recommendation?: string;
  retryable: boolean;
  refundable: boolean;
  hops: GatewayHop[];
  notes?: string[];
}

export interface ReportData {
  id: string;
  title: string;
  period: ReportPeriod;
  periodLabel: string;
  generatedAt: string;
  generatedBy: string;
  totalGrossVolume: number;
  settledVolume: number;
  failedVolume: number;
  refundedVolume: number;
  flaggedVolume: number;
  successRate: number;
  transactionCount: number;
  settledCount: number;
  failedCount: number;
  refundedCount: number;
  topFailureReasons: { reason: string; count: number; amount: number }[];
  dailySeries: { label: string; settled: number; failed: number }[];
  rows: Payment[];
}

export type WorkflowStepKind =
  | 'permission_check'
  | 'navigate'
  | 'filter'
  | 'select'
  | 'execute_api'
  | 'verify'
  | 'export'
  | 'rollback';

export type WorkflowStepStatus =
  | 'pending'
  | 'running'
  | 'passed'
  | 'blocked'
  | 'retrying'
  | 'recovered'
  | 'pending_approval'
  | 'failed'
  | 'rolled_back'
  | 'skipped';

export interface StepVerification {
  expected: string;
  actual: string;
  passed: boolean;
}

export interface WorkflowStep {
  id: string;
  order: number;
  title: string;
  description: string;
  kind: WorkflowStepKind;
  targetView?: AppView;
  requiredPermission?: Permission;
  actionKey: string;
  params: Record<string, unknown>;
  expectedAssertion: string;
  status: WorkflowStepStatus;
  attempts: number;
  durationMs?: number;
  detail?: string;
  verification?: StepVerification;
  recoverable?: boolean;
}

export interface ClarificationOption {
  id: string;
  label: string;
  sublabel: string;
  meta?: string;
}

export interface ClarificationRequest {
  reason: string;
  field: 'productIds' | 'paymentId' | 'period';
  minSelect: number;
  maxSelect: number;
  options: ClarificationOption[];
}

export interface ParsedIntent {
  rawInput: string;
  normalizedInput: string;
  primaryGoal: string;
  detectedIntents: string[];
  confidence: number;
  entities: {
    productIds: string[];
    paymentIds: string[];
    period?: ReportPeriod;
    maxPrice?: number;
    minAmount?: number;
    statusFilter?: PaymentStatus | 'all';
    categoryFilter?: Product['category'] | 'all';
    exportFormat?: 'csv' | 'json';
    compareLimit?: number;
  };
  clarification?: ClarificationRequest;
  traditionalManualSteps: number;
  estimatedTimeSavedSec: number;
}

export interface PermissionSummary {
  allowed: boolean;
  checkedPermissions: Permission[];
  deniedPermissions: Permission[];
  partialSafeAvailable: boolean;
  reason?: string;
}

export interface WorkflowPlan {
  id: string;
  rawInput: string;
  parsed: ParsedIntent;
  actorRole: RoleId;
  permissionSummary: PermissionSummary;
  steps: WorkflowStep[];
  createdAt: string;
}

export type WorkflowRunStatus =
  | 'queued'
  | 'running'
  | 'awaiting_client'
  | 'pending_approval'
  | 'success'
  | 'recovered'
  | 'blocked'
  | 'failed'
  | 'rolled_back'
  | 'rejected';

export interface WorkflowRun {
  id: string;
  actorRole: RoleId;
  status: WorkflowRunStatus;
  plan: WorkflowPlan;
  safeOnly: boolean;
  cursor: number;
  uiEffects: Array<{
    stepId: string;
    patch: Partial<UIStateContext>;
    download?: { period: ReportPeriod; format: 'csv' | 'json' };
  }>;
  pendingApproval?: {
    stepId: string;
    requestedBy: RoleId;
    requestedAt: string;
    requiredPermission: Permission;
    preview: { before: Record<string, unknown>; after: Record<string, unknown> };
  };
  lastApproverRole?: RoleId;
  snapshotId?: string;
  recovered?: boolean;
  error?: string;
  summary?: string;
}

export interface AuditEntry {
  id: string;
  index: number;
  timestamp: string;
  actorRole: RoleId;
  actorName: string;
  workflowId?: string;
  intentText: string;
  actionType:
    | 'intent_workflow'
    | 'permission_denied'
    | 'failure_recovery'
    | 'manual_action'
    | 'rollback';
  summary: string;
  status: 'success' | 'blocked' | 'recovered' | 'rolled_back' | 'failed';
  permissionsChecked: Permission[];
  stateDiff: {
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  };
  prevHash: string;
  hash: string;
  durationMs: number;
  replayable: boolean;
  snapshotId?: string;
}

export interface UIStateContext {
  activeView: AppView;
  selectedProductIds: string[];
  comparedProductIds: string[];
  catalogCategoryFilter: Product['category'] | 'all';
  catalogMaxPrice: number | null;
  paymentsStatusFilter: PaymentStatus | 'all';
  paymentsPeriodFilter: ReportPeriod;
  paymentsMinAmount: number | null;
  activePaymentId: string | null;
  reportPeriod: ReportPeriod;
}

export interface WorkspacePayload {
  products: Product[];
  payments: Payment[];
  reports: ReportData[];
  auditTrail: AuditEntry[];
  actors: ActorProfile[];
  chaosMode: ChaosMode;
  auditChainValid: boolean;
  referenceDate: string;
}
