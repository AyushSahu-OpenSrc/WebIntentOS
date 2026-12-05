import {
  BarChart3,
  Box,
  CheckCircle2,
  CreditCard,
  History,
  LayoutDashboard,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AppView,
  ChaosMode,
  ClarificationRequest,
  ReportData,
  ReportPeriod,
  RoleId,
  UIStateContext,
  WorkflowPlan,
  WorkflowRun,
  WorkspacePayload,
} from '../shared/types.ts';
import { apiClient } from './api/client.ts';
import { AuditView } from './components/AuditView.tsx';
import { CatalogView } from './components/CatalogView.tsx';
import { IntentCommandBar } from './components/IntentCommandBar.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { PaymentsView } from './components/PaymentsView.tsx';
import { PS05ChecklistModal, type PS05Progress } from './components/PS05ChecklistModal.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { TopControlBar } from './components/TopControlBar.tsx';
import { WorkflowExecutionRail } from './components/WorkflowExecutionRail.tsx';
import { executeWorkflowPlan, observeWorkflowRun } from './runtime/workflowExecutor.ts';

const NAV_TABS: { id: AppView; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'catalog', label: 'Catalog & Compare', icon: Box },
  { id: 'payments', label: 'Payments & Forensics', icon: CreditCard },
  { id: 'reports', label: 'Financial Reports', icon: BarChart3 },
  { id: 'audit', label: 'Audit & Replay', icon: History },
];

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [demoLoginEnabled, setDemoLoginEnabled] = useState(false);
  const [actorRole, setActorRole] = useState<RoleId>('ops_analyst');
  const [chaosMode, setChaosMode] = useState<ChaosMode>('none');
  const [intentInput, setIntentInput] = useState('Find why payment PAY-8942 failed');
  const [isRailOpen, setIsRailOpen] = useState(false);
  const [ps05Open, setPs05Open] = useState(false);
  const [ps05Progress, setPs05Progress] = useState<PS05Progress>({
    intentInterpretation: false,
    workflowGeneration: false,
    permissionValidation: false,
    stateExecution: false,
    stateVerification: false,
    failureAndClarification: false,
    auditTrail: false,
  });
  const [activePlan, setActivePlan] = useState<WorkflowPlan | null>(null);
  const [pendingApproval, setPendingApproval] = useState<WorkflowRun['pendingApproval']>();
  const [isCompiling, setIsCompiling] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [lastSnapshotId, setLastSnapshotId] = useState<string | undefined>(undefined);
  const [highlightSection, setHighlightSection] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<ReportData | null>(null);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [paymentActionFeedback, setPaymentActionFeedback] = useState<{
    type: 'ok' | 'error';
    message: string;
  } | null>(null);
  const [auditVerifyBanner, setAuditVerifyBanner] = useState<{
    valid: boolean;
    checkedCount: number;
  } | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'error'; message: string } | null>(null);

  const [uiState, setUIState] = useState<UIStateContext>({
    activeView: 'overview',
    selectedProductIds: [],
    comparedProductIds: [],
    catalogCategoryFilter: 'all',
    catalogMaxPrice: null,
    paymentsStatusFilter: 'all',
    paymentsPeriodFilter: 'all_time',
    paymentsMinAmount: null,
    activePaymentId: null,
    reportPeriod: 'last_month',
  });

  const uiStateRef = useRef(uiState);
  uiStateRef.current = uiState;

  const showToast = useCallback((type: 'ok' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const applyUIState = useCallback((patch: Partial<UIStateContext>) => {
    const next = { ...uiStateRef.current, ...patch };
    uiStateRef.current = next;
    setUIState(next);
  }, []);

  const fetchWorkspace = useCallback(
    async (role: RoleId = actorRole) => {
      const res = await apiClient.getWorkspace(role);
      if (res.ok && res.data) {
        setApiError(null);
        setWorkspace(res.data);
        setChaosMode(res.data.chaosMode);
        if (res.data.reports.length > 0) {
          setActiveReport((prev) => {
            const match = res.data!.reports.find(
              (r) => r.period === (prev?.period ?? uiStateRef.current.reportPeriod)
            );
            return match ?? res.data!.reports[0];
          });
        }
      } else {
        setApiError(res.error?.message ?? 'The API did not return workspace data.');
      }
    },
    [actorRole]
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      const session = await apiClient.getSession();
      if (!active) return;
      if (!session.ok || !session.data) {
        setApiError(session.error?.message ?? 'Unable to check the current sign-in session.');
        return;
      }
      setDemoLoginEnabled(session.data.demoLoginEnabled);
      setIsAuthenticated(session.data.authenticated);
      if (session.data.authenticated && session.data.role) {
        setActorRole(session.data.role);
        await fetchWorkspace(session.data.role);
      } else {
        setApiError('Sign in to load the workspace.');
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchWorkspace]);

  const compileIntent = useCallback(
    async (overrideInput?: string, roleOverride?: RoleId): Promise<WorkflowPlan | null> => {
      const raw = (overrideInput ?? intentInput).trim();
      if (!raw) return null;
      const effectiveRole = roleOverride ?? actorRole;
      if (!isAuthenticated) {
        showToast('error', 'Sign in before compiling an intent.');
        return null;
      }
      setIsCompiling(true);
      try {
        const res = await apiClient.planIntent(effectiveRole, raw, uiStateRef.current);
        if (res.ok && res.data) {
          setApiError(null);
          setActivePlan(res.data);
          setIsRailOpen(true);
          if (res.data.parsed.detectedIntents.length > 0) {
            setPs05Progress((prev) => ({
              ...prev,
              intentInterpretation: true,
              workflowGeneration: prev.workflowGeneration || res.data!.steps.length > 0,
              failureAndClarification:
                prev.failureAndClarification || Boolean(res.data!.parsed.clarification),
            }));
          }
          return res.data;
        }
        const message = res.error?.message ?? 'The API did not return a workflow plan.';
        setApiError(message);
        showToast('error', `Unable to compile intent: ${message}`);
        return null;
      } finally {
        setIsCompiling(false);
      }
    },
    [actorRole, intentInput, isAuthenticated, showToast]
  );

  const handleRoleChange = async (nextRole: RoleId) => {
    const res = await apiClient.demoLogin(nextRole);
    if (!res.ok || !res.data) {
      const message = res.error?.message ?? 'Demo quick-login failed.';
      showToast('error', message);
      return;
    }
    setActorRole(nextRole);
    setIsAuthenticated(true);
    setWorkspace(null);
    setPaymentActionFeedback(null);
    setExportError(null);
    await fetchWorkspace(nextRole);
    if (activePlan && !pendingApproval) {
      await compileIntent(activePlan.rawInput, nextRole);
    }
    showToast('ok', `Signed in to the demo as ${nextRole}.`);
  };

  const handleLogin = async (role: RoleId, password: string) => {
    const res = await apiClient.login(role, password);
    if (!res.ok || !res.data) {
      showToast('error', res.error?.message ?? 'Sign-in failed.');
      return;
    }
    setActorRole(res.data.role);
    setIsAuthenticated(true);
    setWorkspace(null);
    await fetchWorkspace(res.data.role);
    showToast('ok', `Signed in as ${res.data.role}.`);
  };

  const handleLogout = async () => {
    const res = await apiClient.logout();
    if (!res.ok) {
      showToast('error', res.error?.message ?? 'Sign-out failed.');
      return;
    }
    setIsAuthenticated(false);
    setWorkspace(null);
    setActivePlan(null);
    setIsRailOpen(false);
    setApiError('Sign in to load the workspace.');
  };

  const runPlan = async (
    plan: WorkflowPlan,
    options: { safeOnly?: boolean; roleOverride?: RoleId } = {}
  ) => {
    const activeExecRole = options.roleOverride ?? actorRole;
    setIsExecuting(true);
    setPendingApproval(undefined);
    setPaymentActionFeedback(null);
    setExportError(null);
    try {
      const outcome = await executeWorkflowPlan(
        plan,
        activeExecRole,
        {
          getUIState: () => uiStateRef.current,
          applyUIState,
          setActiveReport: (rep) => setActiveReport(rep),
          setAuditVerifyBanner: (res) => setAuditVerifyBanner(res),
          refreshWorkspace: () => fetchWorkspace(activeExecRole),
          onStepUpdate: (updatedPlan) => setActivePlan(updatedPlan),
          onHighlightSection: (sec) => setHighlightSection(sec),
        },
        options
      );

      if (outcome.snapshotId) {
        setLastSnapshotId(outcome.snapshotId);
      }
      setPendingApproval(outcome.pendingApproval);

      const verifiedCount = outcome.plan.steps.filter((s) => s.verification?.passed).length;
      setPs05Progress((prev) => ({
        ...prev,
        intentInterpretation: true,
        workflowGeneration: true,
        permissionValidation:
          prev.permissionValidation ||
          outcome.status === 'blocked' ||
          outcome.plan.permissionSummary.checkedPermissions.length > 0,
        stateExecution:
          prev.stateExecution || outcome.status === 'success' || outcome.status === 'recovered',
        stateVerification: prev.stateVerification || verifiedCount > 0,
        failureAndClarification:
          prev.failureAndClarification ||
          outcome.status === 'recovered' ||
          outcome.status === 'rolled_back',
        auditTrail:
          prev.auditTrail ||
          outcome.plan.parsed.detectedIntents.includes('verify_audit') ||
          outcome.status === 'success',
      }));

      showToast(
        outcome.status === 'blocked' || outcome.status === 'failed' || outcome.status === 'rejected' ||
          outcome.status === 'pending_approval'
          ? 'error'
          : 'ok',
        outcome.summary
      );
    } finally {
      setIsExecuting(false);
    }
  };

  const handleApprovalDecision = async (approved: boolean) => {
    if (!activePlan || !pendingApproval) return;
    setIsExecuting(true);
    try {
      const decision = approved
        ? await apiClient.approveWorkflow(actorRole, activePlan.id)
        : await apiClient.rejectWorkflow(actorRole, activePlan.id);
      if (!decision.ok || !decision.data) {
        showToast('error', decision.error?.message ?? 'Workflow approval decision failed.');
        return;
      }
      const outcome = await observeWorkflowRun(decision.data.run, actorRole, {
        getUIState: () => uiStateRef.current,
        applyUIState,
        setActiveReport: (report) => setActiveReport(report),
        setAuditVerifyBanner: (result) => setAuditVerifyBanner(result),
        refreshWorkspace: () => fetchWorkspace(actorRole),
        onStepUpdate: (plan) => setActivePlan(plan),
        onHighlightSection: (section) => setHighlightSection(section),
      });
      setPendingApproval(outcome.pendingApproval);
      if (outcome.snapshotId) setLastSnapshotId(outcome.snapshotId);
      showToast(
        outcome.status === 'failed' || outcome.status === 'blocked' || outcome.status === 'rejected'
          ? 'error'
          : 'ok',
        outcome.summary
      );
    } finally {
      setIsExecuting(false);
    }
  };

  const handleRunGuidedTest = async (config: {
    prompt: string;
    role?: RoleId;
    chaos?: ChaosMode;
    compileOnly?: boolean;
  }) => {
    const targetRole = config.role ?? actorRole;
    if (config.role && config.role !== actorRole) {
      await handleRoleChange(config.role);
    }
    if (config.chaos !== undefined) {
      await handleChangeChaos(config.chaos);
    }
    setIntentInput(config.prompt);
    const plan = await compileIntent(config.prompt, targetRole);
    if (plan && !config.compileOnly && !plan.parsed.clarification && plan.parsed.detectedIntents.length > 0) {
      await runPlan(plan, { roleOverride: targetRole });
    }
    if (config.chaos && config.chaos !== 'none') {
      await handleChangeChaos('none');
    }
  };

  const handleCompileAndRun = async (customText?: string) => {
    const plan = await compileIntent(customText);
    if (!plan) return;
    if (plan.parsed.clarification || plan.parsed.detectedIntents.length === 0) {
      return;
    }
    await runPlan(plan);
  };

  const handleResolveClarification = async (
    field: ClarificationRequest['field'],
    selectedIds: string[]
  ) => {
    if (!workspace || !activePlan) return;
    if (field === 'productIds') {
      const names = workspace.products
        .filter((p) => selectedIds.includes(p.id))
        .map((p) => p.name);
      const refined = `Compare ${names.join(', ')}`;
      setIntentInput(refined);
      applyUIState({ selectedProductIds: selectedIds });
      const plan = await compileIntent(refined);
      if (plan && !plan.parsed.clarification) {
        await runPlan(plan);
      }
    } else if (field === 'paymentId') {
      const payId = selectedIds[0];
      const baseLower = activePlan.rawInput.toLowerCase();
      const refined = baseLower.includes('refund')
        ? `Find why payment ${payId} failed and refund it`
        : baseLower.includes('retry')
          ? `Find why payment ${payId} failed and retry it`
          : `Find why payment ${payId} failed`;
      setIntentInput(refined);
      applyUIState({ activePaymentId: payId });
      const plan = await compileIntent(refined);
      if (plan && !plan.parsed.clarification) {
        await runPlan(plan);
      }
    }
  };

  const handleChangeChaos = async (mode: ChaosMode) => {
    const res = await apiClient.setChaosMode(actorRole, mode);
    if (res.ok && res.data) {
      setChaosMode(res.data.chaosMode);
      showToast('ok', `Simulation mode set to "${res.data.chaosMode}".`);
    }
  };

  const handleResetWorkspace = async () => {
    setIsResetting(true);
    try {
      const res = await apiClient.resetWorkspace(actorRole);
      if (res.ok && res.data) {
        setWorkspace(res.data.workspace);
        setChaosMode(res.data.workspace.chaosMode);
        setLastSnapshotId(undefined);
        setActivePlan(null);
        setIsRailOpen(false);
        setPaymentActionFeedback(null);
        setExportError(null);
        setAuditVerifyBanner(null);
        applyUIState({
          selectedProductIds: [],
          comparedProductIds: [],
          catalogCategoryFilter: 'all',
          catalogMaxPrice: null,
          paymentsStatusFilter: 'all',
          paymentsPeriodFilter: 'all_time',
          paymentsMinAmount: null,
          activePaymentId: null,
          reportPeriod: 'last_month',
        });
        showToast('ok', 'Demo dataset and audit chain reset to initial state.');
      }
    } finally {
      setIsResetting(false);
    }
  };

  const handleManualPaymentAction = async (
    action: 'diagnose' | 'retry' | 'flag' | 'refund',
    paymentId: string
  ) => {
    setPaymentActionFeedback(null);
    if (action === 'retry' || action === 'refund') {
      const prompt =
        action === 'retry'
          ? `Find why payment ${paymentId} failed and retry it`
          : `Find why payment ${paymentId} failed and refund it`;
      setIntentInput(prompt);
      const plan = await compileIntent(prompt);
      if (plan && !plan.parsed.clarification) await runPlan(plan);
      return;
    }
    let res;
    if (action === 'diagnose') res = await apiClient.diagnosePayment(actorRole, paymentId);
    else res = await apiClient.flagPayments(actorRole, [paymentId]);

    if (!res.ok) {
      const msg = res.error?.message ?? `Action "${action}" rejected (HTTP ${res.status}).`;
      setPaymentActionFeedback({ type: 'error', message: msg });
      showToast('error', msg);
      await fetchWorkspace(actorRole);
      return;
    }

    const snap =
      'snapshotId' in (res.data ?? {})
        ? (res.data as { snapshotId?: string }).snapshotId
        : undefined;
    if (snap) setLastSnapshotId(snap);

    const okMsg = `Successfully executed "${action}" on ${paymentId}.`;
    setPaymentActionFeedback({ type: 'ok', message: okMsg });
    showToast('ok', okMsg);
    await fetchWorkspace(actorRole);
  };

  const handlePeriodAndGenerateReport = async (period: ReportPeriod) => {
    applyUIState({ reportPeriod: period });
    setExportError(null);
    setIsGeneratingReport(true);
    try {
      const res = await apiClient.generateReport(actorRole, period);
      if (!res.ok || !res.data) {
        const msg = res.error?.message ?? 'Report compilation denied or failed.';
        setExportError(msg);
        showToast('error', msg);
        return;
      }
      setActiveReport(res.data.report);
      await fetchWorkspace(actorRole);
      showToast('ok', `Compiled report for ${res.data.report.periodLabel}.`);
    } finally {
      setIsGeneratingReport(false);
    }
  };

  const handleExportReport = async (format: 'csv' | 'json') => {
    setExportError(null);
    const res = await apiClient.exportReport(actorRole, uiState.reportPeriod, format);
    if (!res.ok) {
      const msg = res.error?.message ?? 'Export denied.';
      setExportError(msg);
      showToast('error', msg);
      await fetchWorkspace(actorRole);
      return;
    }
    await fetchWorkspace(actorRole);
    showToast('ok', `Downloaded verified ${format.toUpperCase()} report.`);
  };

  const handleRollbackSnapshot = async (snapshotId: string) => {
    const plan = await compileIntent(`Rollback last workflow snapshot ${snapshotId}`);
    if (plan && !plan.parsed.clarification) await runPlan(plan);
  };

  return (
    <div className="glass-canvas relative min-h-screen overflow-x-hidden transition-colors duration-300">
      {/* Ambient Floating Aurora Light Spheres behind Frosted Glass */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="animate-aurora absolute -left-24 top-16 h-80 w-80 rounded-full bg-indigo-500/20 blur-[96px]" />
        <div
          className="animate-aurora absolute right-0 top-1/3 h-96 w-96 rounded-full bg-cyan-500/15 blur-[110px]"
          style={{ animationDelay: '3.5s' }}
        />
        <div
          className="animate-aurora absolute bottom-0 left-1/3 h-80 w-80 rounded-full bg-emerald-500/12 blur-[110px]"
          style={{ animationDelay: '6s' }}
        />
      </div>

      <TopControlBar
        actorRole={actorRole}
        isAuthenticated={isAuthenticated}
        demoLoginEnabled={demoLoginEnabled}
        onChangeRole={handleRoleChange}
        onLogin={(role, password) => void handleLogin(role, password)}
        onLogout={() => void handleLogout()}
        chaosMode={chaosMode}
        onChangeChaos={handleChangeChaos}
        auditChainValid={workspace?.auditChainValid ?? true}
        onResetWorkspace={handleResetWorkspace}
        isResetting={isResetting}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        ps05Score={Object.values(ps05Progress).filter(Boolean).length}
        onOpenPS05Guide={() => setPs05Open(true)}
      />

      <IntentCommandBar
        input={intentInput}
        onChangeInput={setIntentInput}
        onCompile={(txt) => void compileIntent(txt)}
        onCompileAndRun={(txt) => void handleCompileAndRun(txt)}
        isCompiling={isCompiling}
        isExecuting={isExecuting}
        activePlan={activePlan}
        onResolveClarification={(field, ids) => void handleResolveClarification(field, ids)}
        isRailOpen={isRailOpen}
        onToggleRail={() => setIsRailOpen((prev) => !prev)}
      />

      <main className="relative z-10 mx-auto max-w-[1680px] px-4 py-6 sm:px-6">
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Main Workspace: Full Width (12 cols) when Rail closed, 8 cols when Rail open */}
          <div className={`space-y-5 ${isRailOpen ? 'xl:col-span-8' : 'xl:col-span-12'}`}>
            <nav className="glass-panel flex flex-wrap items-center gap-1.5 rounded-full p-1.5">
              {NAV_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = uiState.activeView === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => applyUIState({ activeView: tab.id })}
                    className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all duration-200 ${
                      active
                        ? 'bg-slate-900 text-white shadow-sm dark:bg-indigo-600'
                        : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {!workspace ? (
              <div
                className="glass-panel rounded-3xl p-8 text-center text-sm text-slate-600 dark:text-slate-300"
                role={apiError ? 'alert' : 'status'}
              >
                {apiError ? (
                  <>
                    <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      WebIntentOS API is unavailable
                    </h2>
                    <p className="mx-auto mt-2 max-w-2xl text-xs text-rose-700 dark:text-rose-300">
                      {apiError}
                    </p>
                    <p className="mx-auto mt-3 max-w-2xl text-xs text-slate-500 dark:text-slate-400">
                      Start the full-stack app from the project directory with{' '}
                      <code className="font-mono">npm install</code> and{' '}
                      <code className="font-mono">npm run dev</code>, then retry.
                    </p>
                    <button
                      type="button"
                      onClick={() => void fetchWorkspace(actorRole)}
                      className="mt-4 rounded-full bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                    >
                      Retry connection
                    </button>
                  </>
                ) : (
                  'Connecting to the WebIntentOS API...'
                )}
              </div>
            ) : (
              <div key={uiState.activeView}>
                {uiState.activeView === 'overview' && (
                  <OverviewView
                    products={workspace.products}
                    payments={workspace.payments}
                    auditTrail={workspace.auditTrail}
                    auditChainValid={workspace.auditChainValid}
                    isExecuting={isExecuting}
                    onNavigate={(view) => applyUIState({ activeView: view })}
                    onNavigatePaymentsWithFilter={(st) =>
                      applyUIState({ activeView: 'payments', paymentsStatusFilter: st })
                    }
                    onTriggerIntent={(prompt) => {
                      setIntentInput(prompt);
                      void handleCompileAndRun(prompt);
                    }}
                    highlightSection={highlightSection}
                  />
                )}

                {uiState.activeView === 'catalog' && (
                  <CatalogView
                    products={workspace.products}
                    selectedProductIds={uiState.selectedProductIds}
                    comparedProductIds={uiState.comparedProductIds}
                    categoryFilter={uiState.catalogCategoryFilter}
                    maxPrice={uiState.catalogMaxPrice}
                    highlightSection={highlightSection}
                    onToggleSelect={(id) =>
                      applyUIState({
                        selectedProductIds: uiState.selectedProductIds.includes(id)
                          ? uiState.selectedProductIds.filter((x) => x !== id)
                          : [...uiState.selectedProductIds, id].slice(-4),
                      })
                    }
                    onSelectMany={(ids) => applyUIState({ selectedProductIds: ids })}
                    onSetCategoryFilter={(cat) => applyUIState({ catalogCategoryFilter: cat })}
                    onSetMaxPrice={(price) => applyUIState({ catalogMaxPrice: price })}
                    onCompareSelected={(ids) => applyUIState({ comparedProductIds: ids })}
                    onClearComparison={() => applyUIState({ comparedProductIds: [] })}
                  />
                )}

                {uiState.activeView === 'payments' && (
                  <PaymentsView
                    payments={workspace.payments}
                    statusFilter={uiState.paymentsStatusFilter}
                    periodFilter={uiState.paymentsPeriodFilter}
                    minAmountFilter={uiState.paymentsMinAmount}
                    activePaymentId={uiState.activePaymentId}
                    highlightSection={highlightSection}
                    onSetStatusFilter={(st) => applyUIState({ paymentsStatusFilter: st })}
                    onSetPeriodFilter={(per) => applyUIState({ paymentsPeriodFilter: per })}
                    onSelectPayment={(id) => applyUIState({ activePaymentId: id })}
                    onManualAction={(act, id) => void handleManualPaymentAction(act, id)}
                    actionFeedback={paymentActionFeedback}
                  />
                )}

                {uiState.activeView === 'reports' && (
                  <ReportsView
                    report={activeReport}
                    period={uiState.reportPeriod}
                    highlightSection={highlightSection}
                    onChangePeriodAndGenerate={(per) => void handlePeriodAndGenerateReport(per)}
                    onExport={(fmt) => void handleExportReport(fmt)}
                    isGenerating={isGeneratingReport}
                    exportError={exportError}
                  />
                )}

                {uiState.activeView === 'audit' && (
                  <AuditView
                    auditTrail={workspace.auditTrail}
                    verifyBanner={auditVerifyBanner}
                    highlightSection={highlightSection}
                    onVerifyChain={async () => {
                      const res = await apiClient.verifyAuditChain(actorRole);
                      if (res.ok && res.data) {
                        setAuditVerifyBanner(res.data);
                        showToast(
                          res.data.valid ? 'ok' : 'error',
                          `SHA-256 verification checked ${res.data.checkedCount} entries.`
                        );
                      }
                    }}
                    onReplayIntent={(text) => {
                      setIntentInput(text);
                      void handleCompileAndRun(text);
                    }}
                    onRollbackSnapshot={(snapId) => void handleRollbackSnapshot(snapId)}
                  />
                )}
              </div>
            )}
          </div>

          {/* Right Rail (Opens smoothly when compiling/running or toggled via Plan button) */}
          {isRailOpen && (
            <div className="xl:col-span-4">
              <div className="xl:sticky xl:top-20">
                <WorkflowExecutionRail
                  plan={activePlan}
                  actorRole={actorRole}
                  pendingApproval={pendingApproval}
                  isExecuting={isExecuting}
                  lastSnapshotId={lastSnapshotId}
                  onExecuteFull={() => activePlan && void runPlan(activePlan)}
                  onExecuteSafeOnly={() =>
                    activePlan && void runPlan(activePlan, { safeOnly: true })
                  }
                  onEscalateRole={(role) => void handleRoleChange(role)}
                  onRollbackLast={() =>
                    lastSnapshotId && void handleRollbackSnapshot(lastSnapshotId)
                  }
                  onApprove={() => void handleApprovalDecision(true)}
                  onReject={() => void handleApprovalDecision(false)}
                />
              </div>
            </div>
          )}
        </div>
      </main>

      <PS05ChecklistModal
        open={ps05Open}
        onClose={() => setPs05Open(false)}
        progress={ps05Progress}
        onRunGuidedTest={(cfg) => void handleRunGuidedTest(cfg)}
      />

      {toast && (
        <div
          className={`glass-panel animate-toast-in fixed bottom-5 right-5 z-50 flex max-w-md items-start gap-2.5 rounded-2xl px-4 py-3 text-xs shadow-2xl ${
            toast.type === 'ok'
              ? 'border-emerald-400/40 text-slate-800 dark:text-slate-100'
              : 'border-rose-400/50 text-rose-900 dark:text-rose-100'
          }`}
        >
          {toast.type === 'ok' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
          ) : (
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
          )}
          <span className="flex-1 leading-relaxed font-medium">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
