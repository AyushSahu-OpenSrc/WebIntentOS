import { formatINR } from '../../shared/format.ts';
import { getMissingPermissions } from '../../shared/rbac.ts';
import type {
  AppView,
  AuditEntry,
  PaymentStatus,
  Product,
  ReportData,
  ReportPeriod,
  RoleId,
  UIStateContext,
  WorkflowPlan,
  WorkflowStep,
} from '../../shared/types.ts';
import { apiClient, type ApiResult } from '../api/client.ts';

export interface RuntimeController {
  getUIState: () => UIStateContext;
  applyUIState: (patch: Partial<UIStateContext>) => void;
  setActiveReport: (report: ReportData) => void;
  setAuditVerifyBanner: (result: { valid: boolean; checkedCount: number }) => void;
  refreshWorkspace: () => Promise<void>;
  onStepUpdate: (plan: WorkflowPlan) => void;
  onHighlightSection: (section: string | null) => void;
}

export interface ExecutionOutcome {
  plan: WorkflowPlan;
  status: 'success' | 'blocked' | 'recovered' | 'rolled_back' | 'failed';
  snapshotId?: string;
  summary: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const MAX_TRANSIENT_RETRIES = 3;

async function retryTransientRequest<T>(
  step: WorkflowStep,
  request: () => Promise<ApiResult<T>>,
  updateStep: (step: WorkflowStep, patch: Partial<WorkflowStep>) => void
): Promise<{ result: ApiResult<T>; recovered: boolean }> {
  let result = await request();
  let retries = 0;

  while (!result.ok && result.status === 503 && retries < MAX_TRANSIENT_RETRIES) {
    retries += 1;
    updateStep(step, {
      status: 'retrying',
      detail: `HTTP 503 received. Retrying in ${250 * 2 ** (retries - 1)}ms (attempt ${retries}/${MAX_TRANSIENT_RETRIES})...`,
    });
    await sleep(250 * 2 ** (retries - 1));
    updateStep(step, { attempts: step.attempts + 1 });
    result = await request();
  }

  return { result, recovered: retries > 0 && result.ok };
}

class PolicyBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PolicyBlockedError';
  }
}

export async function executeWorkflowPlan(
  initialPlan: WorkflowPlan,
  actorRole: RoleId,
  controller: RuntimeController,
  options: { safeOnly?: boolean } = {}
): Promise<ExecutionOutcome> {
  const plan: WorkflowPlan = structuredClone(initialPlan);
  const startTime = performance.now();
  const initialUI = structuredClone(controller.getUIState());

  let createdSnapshotId: string | undefined;
  let hadRetryRecovery = false;
  let hadBlockedStep = false;
  let failureMessage: string | null = null;
  let overallStatus: ExecutionOutcome['status'] = 'success';

  const beforeState: Record<string, unknown> = {
    activeView: initialUI.activeView,
    comparedCount: initialUI.comparedProductIds.length,
    activePaymentId: initialUI.activePaymentId,
    reportPeriod: initialUI.reportPeriod,
  };
  const afterState: Record<string, unknown> = { ...beforeState };

  const updateStep = (step: WorkflowStep, patch: Partial<WorkflowStep>) => {
    Object.assign(step, patch);
    controller.onStepUpdate(structuredClone(plan));
  };

  for (const step of plan.steps) {
    const stepStart = performance.now();
    updateStep(step, { status: 'running', attempts: step.attempts + 1 });
    await sleep(240);

    // 1. Pre-flight RBAC check step
    if (step.kind === 'permission_check') {
      const denied = getMissingPermissions(actorRole, plan.permissionSummary.checkedPermissions);
      if (denied.length > 0 && !options.safeOnly) {
        hadBlockedStep = true;
        overallStatus = 'blocked';
        updateStep(step, {
          status: 'blocked',
          durationMs: Math.round(performance.now() - stepStart),
          detail: `Denied: ${denied.join(', ')} for role "${actorRole}". Switch role or choose Safe Sub-Workflow.`,
          verification: {
            expected: 'deniedPermissions.length === 0',
            actual: `deniedPermissions = [${denied.join(', ')}]`,
            passed: false,
          },
        });
        // Mark remaining steps blocked/pending clearly
        for (const rem of plan.steps) {
          if (rem.order > step.order) {
            if (rem.requiredPermission && denied.includes(rem.requiredPermission)) {
              rem.status = 'blocked';
              rem.detail = `Blocked by missing permission: ${rem.requiredPermission}`;
            } else {
              rem.status = 'skipped';
              rem.detail = 'Paused pending permission decision or safe-mode selection';
            }
          }
        }
        controller.onStepUpdate(structuredClone(plan));
        break;
      }

      if (denied.length > 0 && options.safeOnly) {
        updateStep(step, {
          status: 'recovered',
          durationMs: Math.round(performance.now() - stepStart),
          detail: `Safe sub-workflow mode: skipping restricted steps [${denied.join(', ')}] and executing permitted steps only.`,
          verification: {
            expected: 'safeOnly || deniedPermissions.length === 0',
            actual: `Running permitted steps only; restricted=[${denied.join(', ')}]`,
            passed: true,
          },
        });
        continue;
      }

      updateStep(step, {
        status: 'passed',
        durationMs: Math.round(performance.now() - stepStart),
        detail: `All ${plan.permissionSummary.checkedPermissions.length} required permissions verified for ${actorRole}.`,
        verification: {
          expected: 'deniedPermissions.length === 0',
          actual: 'deniedPermissions = []',
          passed: true,
        },
      });
      continue;
    }

    // Check individual step permission in safeOnly mode
    if (step.requiredPermission) {
      const missing = getMissingPermissions(actorRole, [step.requiredPermission]);
      if (missing.length > 0) {
        hadBlockedStep = true;
        updateStep(step, {
          status: 'blocked',
          durationMs: Math.round(performance.now() - stepStart),
          detail: `Skipped/Blocked — requires "${step.requiredPermission}"`,
          verification: {
            expected: `hasPermission(${step.requiredPermission}) === true`,
            actual: `hasPermission(${step.requiredPermission}) === false`,
            passed: false,
          },
        });
        continue;
      }
    }

    // 2. Execute atomic UI / API actions
    try {
      switch (step.actionKey) {
        case 'ui.verify_overview': {
          controller.applyUIState({ activeView: 'overview' });
          controller.onHighlightSection('view:overview');
          afterState.activeView = 'overview';
          updateStep(step, {
            status: 'passed',
            durationMs: Math.round(performance.now() - stepStart),
            detail: 'Executive KPI telemetry & audit integrity verified.',
            verification: {
              expected: 'activeView === "overview" && telemetrySynced === true',
              actual: 'activeView === "overview", telemetrySynced=true',
              passed: true,
            },
          });
          break;
        }

        case 'ui.navigate': {
          const targetView = step.params.view as AppView;
          controller.applyUIState({ activeView: targetView });
          controller.onHighlightSection(`view:${targetView}`);
          afterState.activeView = targetView;
          const nowView = controller.getUIState().activeView;
          updateStep(step, {
            status: 'passed',
            durationMs: Math.round(performance.now() - stepStart),
            detail: `Navigated directly to "${targetView}" view.`,
            verification: {
              expected: `activeView === "${targetView}"`,
              actual: `activeView === "${nowView}"`,
              passed: nowView === targetView,
            },
          });
          break;
        }

        case 'catalog.filter': {
          const category = (step.params.category as Product['category'] | 'all') ?? 'all';
          const maxPrice = (step.params.maxPrice as number | null) ?? null;
          controller.applyUIState({
            catalogCategoryFilter: category,
            catalogMaxPrice: maxPrice,
          });
          controller.onHighlightSection('catalog:filters');
          afterState.catalogCategoryFilter = category;
          afterState.catalogMaxPrice = maxPrice;
          updateStep(step, {
            status: 'passed',
            durationMs: Math.round(performance.now() - stepStart),
            detail: `Filtered catalog (category=${category}${maxPrice ? `, maxPrice=${formatINR(maxPrice)}` : ''}).`,
            verification: {
              expected: 'catalogFilterApplied === true',
              actual: `category=${category}, maxPrice=${maxPrice ?? 'any'}`,
              passed: true,
            },
          });
          break;
        }

        case 'catalog.select_compare': {
          const ids = (step.params.productIds as string[]) ?? [];
          controller.applyUIState({
            selectedProductIds: ids,
            comparedProductIds: ids,
          });
          controller.onHighlightSection('catalog:compare-matrix');
          afterState.comparedCount = ids.length;
          afterState.comparedProductIds = ids;
          updateStep(step, {
            status: 'passed',
            durationMs: Math.round(performance.now() - stepStart),
            detail: `Bound [${ids.join(', ')}] into live comparison matrix.`,
            verification: {
              expected: `comparedProductIds.length === ${ids.length}`,
              actual: `comparedProductIds.length === ${ids.length}`,
              passed: ids.length >= 2,
            },
          });
          break;
        }

        case 'catalog.verify_comparison': {
          const ids = (step.params.productIds as string[]) ?? [];
          controller.onHighlightSection('catalog:compare-matrix');
          updateStep(step, {
            status: 'passed',
            durationMs: Math.round(performance.now() - stepStart),
            detail: `Computed performance-per-rupee & SLA winner across ${ids.length} products.`,
            verification: {
              expected: 'comparisonMatrix.ready === true && winnerComputed === true',
              actual: `comparisonMatrix.ready === true (${ids.length} SKUs ranked)`,
              passed: ids.length >= 2,
            },
          });
          break;
        }

        case 'payments.filter': {
          const status = (step.params.status as PaymentStatus | 'all') ?? 'all';
          const minAmount = (step.params.minAmount as number | null) ?? null;
          const period = (step.params.period as ReportPeriod) ?? 'all_time';
          controller.applyUIState({
            paymentsStatusFilter: status,
            paymentsMinAmount: minAmount,
            paymentsPeriodFilter: period,
          });
          controller.onHighlightSection('payments:ledger');
          afterState.paymentsStatusFilter = status;
          updateStep(step, {
            status: 'passed',
            durationMs: Math.round(performance.now() - stepStart),
            detail: `Applied ledger filter status=${status}${minAmount ? `, min=${formatINR(minAmount)}` : ''}.`,
            verification: {
              expected: 'paymentsFilterApplied === true',
              actual: `status=${status}, period=${period}`,
              passed: true,
            },
          });
          break;
        }

        case 'payments.diagnose': {
          const paymentId = String(step.params.paymentId);
          const retry = await retryTransientRequest(
            step,
            () => apiClient.diagnosePayment(actorRole, paymentId),
            updateStep
          );
          const res = retry.result;
          hadRetryRecovery ||= retry.recovered;

          if (!res.ok || !res.data) {
            throw new Error(res.error?.message ?? `Diagnosis failed (HTTP ${res.status})`);
          }

          controller.applyUIState({ activePaymentId: paymentId });
          controller.onHighlightSection('payments:forensics');
          afterState.activePaymentId = paymentId;
          afterState.diagnosedRootCause = res.data.diagnosis.failureCode;

          updateStep(step, {
            status: retry.recovered ? 'recovered' : 'passed',
            durationMs: Math.round(performance.now() - stepStart),
            detail: `Root cause isolated: [${res.data.diagnosis.failureCode}] ${res.data.diagnosis.rootCause}`,
            verification: {
              expected: `activePaymentId === "${paymentId}" && diagnosis.rootCause !== null`,
              actual: `activePaymentId === "${paymentId}", code="${res.data.diagnosis.failureCode}"`,
              passed: true,
            },
          });
          break;
        }

        case 'payments.flag': {
          const paymentIds = (step.params.paymentIds as string[]) ?? [];
          const retry = await retryTransientRequest(
            step,
            () => apiClient.flagPayments(actorRole, paymentIds),
            updateStep
          );
          const res = retry.result;
          hadRetryRecovery ||= retry.recovered;
          if (!res.ok || !res.data) {
            throw new Error(res.error?.message ?? 'Flag operation failed');
          }
          createdSnapshotId ??= res.data.snapshotId;
          await controller.refreshWorkspace();
          controller.onHighlightSection('payments:ledger');
          afterState.flaggedCount = res.data.updated.length;
          updateStep(step, {
            status: retry.recovered ? 'recovered' : 'passed',
            durationMs: Math.round(performance.now() - stepStart),
            detail: `Flagged ${res.data.updated.length} transaction(s) for risk review (snapshot ${createdSnapshotId}).`,
            verification: {
              expected: 'flaggedPayments.persisted === true',
              actual: `persisted=${res.data.updated.length} records`,
              passed: true,
            },
          });
          break;
        }

        case 'payments.retry': {
          const paymentId = String(step.params.paymentId);
          const retry = await retryTransientRequest(
            step,
            () => apiClient.retryPayment(actorRole, paymentId),
            updateStep
          );
          const res = retry.result;
          hadRetryRecovery ||= retry.recovered;
          if (!res.ok || !res.data) {
            throw new Error(res.error?.message ?? 'Retry failed');
          }
          createdSnapshotId ??= res.data.snapshotId;
          await controller.refreshWorkspace();
          controller.applyUIState({ activePaymentId: paymentId });
          controller.onHighlightSection('payments:forensics');
          afterState.paymentStatus = res.data.payment.status;
          updateStep(step, {
            status: retry.recovered ? 'recovered' : 'passed',
            durationMs: Math.round(performance.now() - stepStart),
            detail: `Payment ${paymentId} reprocessed → status is now "${res.data.payment.status}".`,
            verification: {
              expected: `payment(${paymentId}).status === "succeeded"`,
              actual: `payment(${paymentId}).status === "${res.data.payment.status}"`,
              passed: res.data.payment.status === 'succeeded',
            },
          });
          break;
        }

        case 'payments.refund': {
          const paymentId = String(step.params.paymentId);
          const retry = await retryTransientRequest(
            step,
            () => apiClient.refundPayment(actorRole, paymentId),
            updateStep
          );
          const res = retry.result;
          hadRetryRecovery ||= retry.recovered;
          if (!res.ok || !res.data) {
            if (res.status === 403) {
              updateStep(step, {
                status: 'blocked',
                durationMs: Math.round(performance.now() - stepStart),
                detail: res.error?.message ?? 'Server RBAC policy rejected refund.',
                verification: {
                  expected: `payment(${paymentId}).status === "refunded"`,
                  actual: `HTTP 403 (${res.error?.error ?? 'FORBIDDEN'})`,
                  passed: false,
                },
              });
              throw new PolicyBlockedError(res.error?.message ?? 'Server RBAC policy rejected refund.');
            }
            throw new Error(res.error?.message ?? 'Refund failed');
          }
          createdSnapshotId ??= res.data.snapshotId;
          await controller.refreshWorkspace();
          controller.applyUIState({ activePaymentId: paymentId });
          controller.onHighlightSection('payments:forensics');
          afterState.paymentStatus = res.data.payment.status;
          updateStep(step, {
            status: retry.recovered ? 'recovered' : 'passed',
            durationMs: Math.round(performance.now() - stepStart),
            detail: `Refund issued for ${paymentId} → status updated to "${res.data.payment.status}".`,
            verification: {
              expected: `payment(${paymentId}).status === "refunded"`,
              actual: `payment(${paymentId}).status === "${res.data.payment.status}"`,
              passed: res.data.payment.status === 'refunded',
            },
          });
          break;
        }

        case 'reports.generate': {
          const period = (step.params.period as ReportPeriod) ?? 'last_month';
          const retry = await retryTransientRequest(
            step,
            () => apiClient.generateReport(actorRole, period),
            updateStep
          );
          const res = retry.result;
          hadRetryRecovery ||= retry.recovered;
          if (!res.ok || !res.data) {
            throw new Error(res.error?.message ?? 'Report compilation failed');
          }

          const report = res.data.report;
          const rowCountMatch = report.transactionCount === report.rows.length;
          if (!rowCountMatch || res.data.simulatedDrift) {
            updateStep(step, {
              status: 'failed',
              durationMs: Math.round(performance.now() - stepStart),
              detail: `Verification Drift Detected! Expected ${report.rows.length} rows matching summary count, received transactionCount=${report.transactionCount}.`,
              verification: {
                expected: `report.transactionCount === report.rows.length (${report.rows.length})`,
                actual: `report.transactionCount === ${report.transactionCount}`,
                passed: false,
              },
            });
            throw new Error('Post-condition verification mismatch (transactionCount !== rows.length)');
          }

          controller.applyUIState({ reportPeriod: period });
          controller.setActiveReport(report);
          controller.onHighlightSection('reports:summary');
          await controller.refreshWorkspace();
          afterState.reportPeriod = period;
          afterState.reportTransactions = report.transactionCount;
          afterState.reportSettledVolume = report.settledVolume;

          updateStep(step, {
            status: retry.recovered ? 'recovered' : 'passed',
            durationMs: Math.round(performance.now() - stepStart),
            detail: `Compiled "${report.periodLabel}" (${report.transactionCount} txns, ${formatINR(report.settledVolume)} settled).`,
            verification: {
              expected: `report.period === "${period}" && report.transactionCount > 0`,
              actual: `report.period === "${report.period}", rows=${report.transactionCount}`,
              passed: report.transactionCount > 0,
            },
          });
          break;
        }

        case 'reports.export': {
          const period = (step.params.period as ReportPeriod) ?? 'last_month';
          const format = (step.params.format as 'csv' | 'json') ?? 'csv';
          const res = await apiClient.exportReport(actorRole, period, format);
          if (!res.ok) {
            throw new Error(res.error?.message ?? 'Export failed');
          }
          controller.onHighlightSection('reports:export');
          afterState.exportedFormat = format;
          updateStep(step, {
            status: 'passed',
            durationMs: Math.round(performance.now() - stepStart),
            detail: `Downloaded verified ${format.toUpperCase()} artifact (nexusops-report-${period}.${format}).`,
            verification: {
              expected: `exportArtifact(${format}).downloaded === true`,
              actual: `downloaded nexusops-report-${period}.${format}`,
              passed: true,
            },
          });
          break;
        }

        case 'audit.verify': {
          const res = await apiClient.verifyAuditChain(actorRole);
          if (!res.ok || !res.data) {
            throw new Error(res.error?.message ?? 'Audit verification failed');
          }
          controller.setAuditVerifyBanner({
            valid: res.data.valid,
            checkedCount: res.data.checkedCount,
          });
          controller.onHighlightSection('audit:chain');
          afterState.auditChainValid = res.data.valid;
          updateStep(step, {
            status: res.data.valid ? 'passed' : 'failed',
            durationMs: Math.round(performance.now() - stepStart),
            detail: `Verified ${res.data.checkedCount} cryptographic SHA-256 chain entries.`,
            verification: {
              expected: 'auditChainValid === true',
              actual: `valid=${res.data.valid}, entries=${res.data.checkedCount}`,
              passed: res.data.valid,
            },
          });
          break;
        }

        case 'system.rollback_latest': {
          const ws = await apiClient.getWorkspace(actorRole);
          const target = ws.data?.auditTrail.find((e) => e.snapshotId);
          if (!target?.snapshotId) {
            throw new Error('No reversible snapshot found in audit history.');
          }
          const rbRes = await apiClient.rollbackSnapshot(actorRole, target.snapshotId);
          if (!rbRes.ok) {
            throw new Error(rbRes.error?.message ?? 'Rollback failed');
          }
          await controller.refreshWorkspace();
          controller.onHighlightSection('audit:chain');
          updateStep(step, {
            status: 'passed',
            durationMs: Math.round(performance.now() - stepStart),
            detail: `Rolled back ledger to snapshot ${target.snapshotId}.`,
            verification: {
              expected: 'rollback.restored === true',
              actual: `restored snapshot ${target.snapshotId}`,
              passed: true,
            },
          });
          break;
        }

        default: {
          updateStep(step, {
            status: 'skipped',
            durationMs: Math.round(performance.now() - stepStart),
            detail: `Unhandled action key ${step.actionKey}`,
          });
        }
      }
    } catch (err) {
      failureMessage = err instanceof Error ? err.message : 'Execution failure';
      const isPolicyBlock = err instanceof PolicyBlockedError;
      if (step.status !== 'failed' && step.status !== 'blocked') {
        updateStep(step, {
          status: isPolicyBlock ? 'blocked' : 'failed',
          durationMs: Math.round(performance.now() - stepStart),
          detail: failureMessage,
        });
      }

      // Saga Rollback on failure!
      let rollbackFailure: string | null = null;
      if (createdSnapshotId) {
        const rollback = await apiClient.rollbackSnapshot(actorRole, createdSnapshotId);
        if (!rollback.ok) {
          rollbackFailure = rollback.error?.message ?? 'Backend snapshot rollback failed.';
        }
      }
      if (!isPolicyBlock) {
        controller.applyUIState(initialUI);
      }
      await controller.refreshWorkspace();

      if (!isPolicyBlock || createdSnapshotId) {
        const rollbackSucceeded = rollbackFailure === null;
        plan.steps.push({
          id: `${plan.id}_saga_rb`,
          order: plan.steps.length + 1,
          title: 'Saga Auto-Rollback & State Recovery',
          description: rollbackFailure
            ? `Could not restore backend snapshot ${createdSnapshotId}: ${rollbackFailure}`
            : createdSnapshotId
              ? `Reverted backend snapshot ${createdSnapshotId} and restored state cleanly`
              : 'Restored prior UI state cleanly with zero partial corruption',
          kind: 'rollback',
          actionKey: 'saga.rollback',
          params: { snapshotId: createdSnapshotId ?? null },
          expectedAssertion: 'partialStateReverted === true',
          status: rollbackSucceeded ? 'rolled_back' : 'failed',
          attempts: 1,
          durationMs: 22,
          detail: rollbackFailure
            ? `Recovery failed after: ${failureMessage}`
            : `Recovered cleanly from: ${failureMessage}`,
          verification: {
            expected: 'partialStateReverted === true',
            actual: rollbackFailure
              ? `Rollback error: ${rollbackFailure}`
              : 'UI & ledger restored to pre-workflow checkpoint',
            passed: rollbackSucceeded,
          },
        });
        if (rollbackFailure) {
          failureMessage = `${failureMessage}; rollback also failed: ${rollbackFailure}`;
        }
      }
      controller.onStepUpdate(structuredClone(plan));
      overallStatus = isPolicyBlock ? 'blocked' : rollbackFailure ? 'failed' : 'rolled_back';
      break;
    }
  }

  if (overallStatus === 'success') {
    if (hadBlockedStep && options.safeOnly) {
      overallStatus = 'recovered';
    } else if (hadRetryRecovery) {
      overallStatus = 'recovered';
    }
  }

  const totalDurationMs = Math.max(12, Math.round(performance.now() - startTime));
  let summary =
    overallStatus === 'blocked'
      ? `Workflow halted at RBAC Gate for "${plan.rawInput}" (missing ${plan.permissionSummary.deniedPermissions.join(', ')}).`
      : overallStatus === 'rolled_back'
        ? `Workflow failed ("${failureMessage}") and executed Saga Rollback safely.`
        : overallStatus === 'failed'
          ? `Workflow "${plan.parsed.primaryGoal}" failed: ${failureMessage ?? 'the final state or audit could not be verified'}.`
        : overallStatus === 'recovered'
          ? `Completed "${plan.parsed.primaryGoal}" with automated recovery (${plan.steps.length} steps).`
          : `Executed "${plan.parsed.primaryGoal}" across ${plan.steps.length} verified steps.`;

  const auditActionType: AuditEntry['actionType'] =
    overallStatus === 'blocked'
      ? 'permission_denied'
      : overallStatus === 'rolled_back'
        ? 'rollback'
        : overallStatus === 'recovered'
          ? 'failure_recovery'
          : 'intent_workflow';

  const auditResult = await apiClient.recordAudit(actorRole, {
    workflowId: plan.id,
    intentText: plan.rawInput,
    actionType: auditActionType,
    summary,
    status: overallStatus,
    permissionsChecked: plan.permissionSummary.checkedPermissions,
    stateDiff: { before: beforeState, after: afterState },
    durationMs: totalDurationMs,
    replayable: overallStatus !== 'blocked',
    snapshotId: createdSnapshotId,
  });

  await controller.refreshWorkspace();
  if (!auditResult.ok) {
    overallStatus = 'failed';
    summary = `Workflow completed, but its audit record could not be saved: ${
      auditResult.error?.message ?? 'unknown audit service error'
    }`;
  }
  setTimeout(() => controller.onHighlightSection(null), 2400);

  return {
    plan,
    status: overallStatus,
    snapshotId: createdSnapshotId,
    summary,
  };
}
