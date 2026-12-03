import { formatINR } from './format.ts';
import { getMissingPermissions } from './rbac.ts';
import type {
  AppView,
  ClarificationRequest,
  ParsedIntent,
  Payment,
  PaymentStatus,
  Permission,
  Product,
  ReportPeriod,
  RoleId,
  UIStateContext,
  WorkflowPlan,
  WorkflowStep,
} from './types.ts';

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^\w\s$.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text: string): string[] {
  return normalizeText(text)
    .split(' ')
    .filter((t) => t.length > 1);
}

function fuzzyScoreProduct(queryNorm: string, product: Product): number {
  const nameNorm = normalizeText(product.name);
  const skuNorm = normalizeText(product.sku);
  const idNorm = normalizeText(product.id);
  const queryTokens = new Set(tokenize(queryNorm));

  if (queryNorm.includes(nameNorm) || queryNorm.includes(skuNorm) || queryNorm.includes(idNorm)) {
    return 1.0;
  }

  const nameTokens = tokenize(product.name).filter((t) => t.length > 2);
  if (nameTokens.length === 0) return 0;

  let hits = 0;
  for (const tok of nameTokens) {
    if (queryTokens.has(tok)) {
      hits += 1;
    }
  }

  return hits / nameTokens.length;
}

function detectPeriod(norm: string): ReportPeriod | undefined {
  if (
    norm.includes('last month') ||
    norm.includes('previous month') ||
    norm.includes('november') ||
    norm.includes('nov ')
  ) {
    return 'last_month';
  }
  if (
    norm.includes('this month') ||
    norm.includes('current month') ||
    norm.includes('december') ||
    norm.includes('dec ')
  ) {
    return 'this_month';
  }
  if (norm.includes('7 days') || norm.includes('last week') || norm.includes('past week')) {
    return 'last_7_days';
  }
  if (norm.includes('all time') || norm.includes('overall') || norm.includes('full history')) {
    return 'all_time';
  }
  return undefined;
}

function extractNumberAfter(norm: string, regex: RegExp): number | undefined {
  const match = norm.match(regex);
  if (!match || !match[1]) return undefined;
  const parsed = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function detectCategory(norm: string): Product['category'] | undefined {
  const categories: Product['category'][] = [
    'Compute',
    'Networking',
    'Security',
    'Analytics',
    'Storage',
  ];
  for (const cat of categories) {
    if (norm.includes(cat.toLowerCase())) {
      return cat;
    }
  }
  return undefined;
}

function detectStatusFilter(norm: string): PaymentStatus | undefined {
  if (norm.includes('failed') || norm.includes('declined') || norm.includes('error')) {
    return 'failed';
  }
  if (norm.includes('flagged') || norm.includes('suspicious') || norm.includes('fraud')) {
    return 'flagged';
  }
  if (norm.includes('refunded')) {
    return 'refunded';
  }
  if (norm.includes('succeeded') || norm.includes('settled') || norm.includes('successful')) {
    return 'succeeded';
  }
  return undefined;
}

export function interpretIntent(
  rawInput: string,
  products: Product[],
  payments: Payment[],
  uiContext: UIStateContext
): ParsedIntent {
  const norm = normalizeText(rawInput);
  const queryTokens = new Set(tokenize(norm));

  // Extract explicit payment IDs like PAY-8942, or match by customer name (e.g. "Vanguard", "Helios")
  const paymentIdMatches = Array.from(
    rawInput.toUpperCase().matchAll(/\bPAY-\d{3,5}\b/g),
    (m) => m[0]
  );
  let validPaymentIds = paymentIdMatches.filter((id) => payments.some((p) => p.id === id));
  if (validPaymentIds.length === 0) {
    const customerMatches = payments.filter((p) => {
      const custTokens = tokenize(p.customer).filter(
        (t) => t.length > 3 && !['corp', 'labs', 'systems', 'energy', 'media', 'freight'].includes(t)
      );
      return custTokens.some((tok) => queryTokens.has(tok));
    });
    if (customerMatches.length > 0) {
      validPaymentIds = customerMatches.map((p) => p.id);
    }
  }

  // Extract explicit or fuzzy-matched products
  const scoredProducts = products
    .map((p) => ({ product: p, score: fuzzyScoreProduct(norm, p) }))
    .filter((item) => item.score >= 0.5)
    .sort((a, b) => b.score - a.score);
  const matchedProductIds = scoredProducts.map((item) => item.product.id);

  const period = detectPeriod(norm);
  const maxPrice = extractNumberAfter(
    norm,
    /(?:under|below|less than|max|<)\s*(?:₹|rs\.?|inr|rupees|\$)?\s*([\d,]+)/i
  );
  const minAmount = extractNumberAfter(
    norm,
    /(?:over|above|greater than|more than|>)\s*(?:₹|rs\.?|inr|rupees|\$)?\s*([\d,]+)/i
  );
  const categoryFilter = detectCategory(norm);
  const statusFilter = detectStatusFilter(norm);
  const exportFormat: 'csv' | 'json' | undefined = norm.includes('json')
    ? 'json'
    : norm.includes('csv') || norm.includes('export') || norm.includes('download')
      ? 'csv'
      : undefined;

  const countMatch = norm.match(/\b(two|three|four|2|3|4)\b/);
  const wordToNum: Record<string, number> = { two: 2, three: 3, four: 4 };
  const compareLimit = countMatch
    ? wordToNum[countMatch[1]] ?? Number(countMatch[1])
    : undefined;

  const detectedIntents: string[] = [];

  const wantsCompare =
    norm.includes('compare') ||
    norm.includes('comparison') ||
    norm.includes('side by side') ||
    norm.includes('versus') ||
    norm.includes(' vs ');

  const wantsDiagnose =
    norm.includes('why') ||
    norm.includes('fail') ||
    norm.includes('diagnose') ||
    norm.includes('investigate') ||
    norm.includes('root cause') ||
    norm.includes('reason');

  const wantsRefund = norm.includes('refund') || norm.includes('reimburse');
  const wantsRetry = norm.includes('retry') || norm.includes('reprocess') || norm.includes('re-run');
  const wantsFlag = norm.includes('flag') || norm.includes('hold') || norm.includes('escalate');

  const wantsReport =
    norm.includes('report') ||
    norm.includes('summary') ||
    norm.includes('revenue') ||
    norm.includes('statement') ||
    norm.includes('prepare');

  const wantsExport =
    norm.includes('export') || norm.includes('download') || norm.includes('csv') || norm.includes('json');

  const wantsAuditVerify =
    norm.includes('audit') || norm.includes('verify') || norm.includes('hash') || norm.includes('trail');

  const wantsRollback = norm.includes('rollback') || norm.includes('undo') || norm.includes('revert');

  const wantsOverview =
    (norm.includes('overview') || norm.includes('dashboard') || norm.includes('home')) &&
    !wantsCompare &&
    !wantsDiagnose &&
    !wantsReport &&
    !wantsAuditVerify;

  const wantsCatalogBrowse =
    !wantsCompare &&
    (norm.includes('product') ||
      norm.includes('catalog') ||
      norm.includes('hardware') ||
      Boolean(categoryFilter) ||
      Boolean(maxPrice));

  const wantsPaymentsBrowse =
    !wantsDiagnose &&
    !wantsRefund &&
    !wantsRetry &&
    !wantsFlag &&
    !wantsReport &&
    (norm.includes('payment') || norm.includes('transaction') || Boolean(statusFilter) || Boolean(minAmount));

  if (wantsOverview) detectedIntents.push('navigate_overview');
  if (wantsCompare) detectedIntents.push('compare_products');
  if (wantsCatalogBrowse) detectedIntents.push('browse_catalog');
  if (wantsDiagnose || validPaymentIds.length > 0) detectedIntents.push('diagnose_payment');
  if (wantsFlag) detectedIntents.push('flag_payment');
  if (wantsRetry) detectedIntents.push('retry_payment');
  if (wantsRefund) detectedIntents.push('refund_payment');
  if (wantsPaymentsBrowse) detectedIntents.push('filter_payments');
  if (wantsReport) detectedIntents.push('generate_report');
  if (wantsExport && (wantsReport || uiContext.activeView === 'reports')) {
    detectedIntents.push('export_report');
  }
  if (wantsAuditVerify) detectedIntents.push('verify_audit');
  if (wantsRollback) detectedIntents.push('rollback_workflow');

  // Deduplicate intents preserving execution order
  const uniqueIntents = Array.from(new Set(detectedIntents));

  // Determine product IDs for comparison
  let finalProductIds = [...matchedProductIds];
  let clarification: ClarificationRequest | undefined;

  if (wantsCompare) {
    if (finalProductIds.length < 2) {
      // Check if user specified filters like "top 3 security products under $1500"
      const hasAutoCriteria =
        norm.includes('top') ||
        norm.includes('best') ||
        norm.includes('cheapest') ||
        norm.includes('fastest') ||
        norm.includes('lowest latency') ||
        Boolean(categoryFilter) ||
        Boolean(maxPrice);

      if (hasAutoCriteria) {
        const preferCheapest = norm.includes('cheapest') || norm.includes('lowest') || norm.includes('budget');
        const preferFastest = norm.includes('fastest') || norm.includes('latency');
        const candidates = products
          .filter((p) => (!categoryFilter ? true : p.category === categoryFilter))
          .filter((p) => (maxPrice === undefined ? true : p.price <= maxPrice))
          .sort((a, b) =>
            preferFastest
              ? a.latencyMs - b.latencyMs || b.throughputGbps - a.throughputGbps
              : preferCheapest
                ? a.price - b.price || b.rating - a.rating
                : b.rating - a.rating || a.price - b.price
          );
        finalProductIds = candidates.slice(0, compareLimit ?? 3).map((p) => p.id);
      } else if (uiContext.selectedProductIds.length >= 2) {
        // Use currently selected products from UI state ("compare these three products")
        finalProductIds = uiContext.selectedProductIds.slice(0, compareLimit ?? 4);
      } else {
        clarification = {
          reason:
            uiContext.selectedProductIds.length === 1
              ? `Only 1 product (${uiContext.selectedProductIds[0]}) is currently selected. Select 2 to 4 products to compare.`
              : 'Your request mentions comparing products ("these products") without specifying which ones. Select 2 to 4 products below to continue compilation.',
          field: 'productIds',
          minSelect: 2,
          maxSelect: 4,
          options: products.map((p) => ({
            id: p.id,
            label: p.name,
            sublabel: `${p.category} • ${formatINR(p.price)} • ${p.rating}★`,
            meta: p.sku,
          })),
        };
      }
    }
  }

  // Determine payment IDs for payment diagnosis / mutation
  let finalPaymentIds = [...validPaymentIds];
  const needsSpecificPayment =
    (wantsDiagnose || wantsRefund || wantsRetry || wantsFlag) &&
    finalPaymentIds.length === 0 &&
    !norm.includes('all ') &&
    !norm.includes('payments');

  if (needsSpecificPayment) {
    if (uiContext.activePaymentId && (norm.includes('this') || norm.includes('selected') || norm.includes('current'))) {
      finalPaymentIds = [uiContext.activePaymentId];
    } else {
      const relevantPayments = payments.filter((p) =>
        wantsDiagnose || wantsRetry || wantsFlag ? p.status === 'failed' || p.status === 'flagged' : true
      );
      const isSingularTarget =
        !norm.includes('payments') &&
        !norm.includes('transactions') &&
        minAmount === undefined &&
        !period;
      if (
        (norm.includes('this payment') ||
          norm.includes('the payment') ||
          isSingularTarget ||
          wantsRefund ||
          wantsRetry) &&
        relevantPayments.length > 0
      ) {
        clarification = {
          reason:
            'Ambiguous payment target: no payment ID (e.g. PAY-8942) is currently focused or specified. Choose the target payment to construct an exact verified workflow.',
          field: 'paymentId',
          minSelect: 1,
          maxSelect: 1,
          options: relevantPayments.slice(0, 6).map((p) => ({
            id: p.id,
            label: `${p.id} — ${p.customer}`,
            sublabel: `${formatINR(p.amount)} • ${p.status.toUpperCase()} • ${p.failureCode ?? p.gateway}`,
            meta: p.date,
          })),
        };
      } else if (wantsDiagnose && !clarification) {
        // Multi-payment failure investigation (e.g., "Investigate failed payments over $500")
        const filtered = payments.filter((p) => {
          const matchesStatus = statusFilter ? p.status === statusFilter : p.status === 'failed' || p.status === 'flagged';
          const matchesAmount = minAmount !== undefined ? p.amount >= minAmount : true;
          const matchesPeriod =
            period === 'last_month'
              ? p.monthKey === '2026-11'
              : period === 'this_month'
                ? p.monthKey === '2026-12'
                : true;
          return matchesStatus && matchesAmount && matchesPeriod;
        });
        finalPaymentIds = filtered.map((p) => p.id);
      }
    }
  }

  // Handle ambiguous report period if "this report" without timeframe & not in reports
  const finalPeriod: ReportPeriod | undefined =
    period ?? (wantsReport ? uiContext.reportPeriod || 'last_month' : undefined);

  // Confidence calculation
  let confidence = 0.22;
  if (uniqueIntents.length > 0) {
    confidence = 0.78;
    if (finalProductIds.length >= 2 || finalPaymentIds.length >= 1 || period) confidence += 0.14;
    if (uniqueIntents.length >= 2) confidence += 0.04;
    if (clarification) confidence = Math.min(confidence, 0.72);
  }
  confidence = Math.min(0.99, Number(confidence.toFixed(2)));

  const primaryGoal =
    uniqueIntents.length === 0
      ? 'Unrecognized Objective'
      : uniqueIntents
          .map((intent) => {
            switch (intent) {
              case 'compare_products':
                return 'Compare Products Matrix';
              case 'browse_catalog':
                return 'Filter Product Catalog';
              case 'diagnose_payment':
                return 'Diagnose Payment Failure';
              case 'flag_payment':
                return 'Flag Transaction for Review';
              case 'retry_payment':
                return 'Reprocess Failed Payment';
              case 'refund_payment':
                return 'Execute Payment Refund';
              case 'filter_payments':
                return 'Filter Payment Ledger';
              case 'generate_report':
                return 'Compile Financial Report';
              case 'export_report':
                return 'Export Verified Report Artifact';
              case 'verify_audit':
                return 'Verify Hash-Chained Audit Log';
              case 'rollback_workflow':
                return 'Rollback Last Executed Workflow';
              case 'navigate_overview':
                return 'Open Command Overview';
              default:
                return intent;
            }
          })
          .join(' → ');

  const traditionalManualSteps = Math.max(
    4,
    uniqueIntents.length * 4 + (finalProductIds.length > 0 ? 3 : 0) + (wantsExport ? 2 : 0)
  );

  return {
    rawInput,
    normalizedInput: norm,
    primaryGoal,
    detectedIntents: uniqueIntents,
    confidence,
    entities: {
      productIds: finalProductIds,
      paymentIds: finalPaymentIds,
      period: finalPeriod,
      maxPrice,
      minAmount,
      statusFilter,
      categoryFilter,
      exportFormat,
      compareLimit,
    },
    clarification,
    traditionalManualSteps,
    estimatedTimeSavedSec: traditionalManualSteps * 6,
  };
}

export function buildWorkflowPlan(
  parsed: ParsedIntent,
  actorRole: RoleId,
  uiContext: UIStateContext
): WorkflowPlan {
  const planId = `wf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const steps: WorkflowStep[] = [];
  let order = 1;

  const pushStep = (
    step: Omit<WorkflowStep, 'id' | 'order' | 'status' | 'attempts'>
  ) => {
    steps.push({
      ...step,
      id: `${planId}_s${order}`,
      order: order++,
      status: 'pending',
      attempts: 0,
    });
  };

  const ensureView = (view: AppView, reason: string, perm: Permission) => {
    if (uiContext.activeView !== view) {
      pushStep({
        title: `Navigate to ${view.charAt(0).toUpperCase() + view.slice(1)}`,
        description: reason,
        kind: 'navigate',
        targetView: view,
        requiredPermission: perm,
        actionKey: 'ui.navigate',
        params: { view },
        expectedAssertion: `activeView === "${view}"`,
      });
    }
  };

  const intents = parsed.detectedIntents;

  // 0. Direct Overview Navigation
  if (intents.includes('navigate_overview')) {
    ensureView('overview', 'Jump directly to NexusOps Executive Overview', 'catalog:read');
    pushStep({
      title: 'Sync Executive KPI Telemetry',
      description: 'Verify live settled volume, payment exception count, and audit chain status',
      kind: 'verify',
      targetView: 'overview',
      requiredPermission: 'catalog:read',
      actionKey: 'ui.verify_overview',
      params: {},
      expectedAssertion: 'activeView === "overview" && telemetrySynced === true',
    });
  }

  // 1. Catalog / Product Comparison workflow
  if (intents.includes('compare_products')) {
    ensureView('catalog', 'Shortest-path jump directly to Product Catalog & Comparison Matrix', 'catalog:read');
    if (parsed.entities.categoryFilter || parsed.entities.maxPrice !== undefined) {
      pushStep({
        title: 'Apply Catalog Constraints',
        description: `Filter products by ${parsed.entities.categoryFilter ?? 'all categories'}${
          parsed.entities.maxPrice ? ` ≤ ${formatINR(parsed.entities.maxPrice)}` : ''
        }`,
        kind: 'filter',
        targetView: 'catalog',
        requiredPermission: 'catalog:read',
        actionKey: 'catalog.filter',
        params: {
          category: parsed.entities.categoryFilter ?? 'all',
          maxPrice: parsed.entities.maxPrice ?? null,
        },
        expectedAssertion: 'catalogFilterApplied === true',
      });
    }
    pushStep({
      title: `Select ${parsed.entities.productIds.length} Target Products`,
      description: `Bind entities [${parsed.entities.productIds.join(', ')}] into selection state`,
      kind: 'select',
      targetView: 'catalog',
      requiredPermission: 'catalog:compare',
      actionKey: 'catalog.select_compare',
      params: { productIds: parsed.entities.productIds },
      expectedAssertion: `comparedProductIds.length === ${parsed.entities.productIds.length}`,
    });
    pushStep({
      title: 'Compute Side-by-Side Value Matrix',
      description: 'Rank throughput, SLA, latency, and price-to-performance score across selected items',
      kind: 'verify',
      targetView: 'catalog',
      requiredPermission: 'catalog:compare',
      actionKey: 'catalog.verify_comparison',
      params: { productIds: parsed.entities.productIds },
      expectedAssertion: 'comparisonMatrix.ready === true && winnerComputed === true',
    });
  } else if (intents.includes('browse_catalog')) {
    ensureView('catalog', 'Open Product Catalog view', 'catalog:read');
    pushStep({
      title: 'Apply Catalog Filters',
      description: 'Filter product table using extracted category & budget constraints',
      kind: 'filter',
      targetView: 'catalog',
      requiredPermission: 'catalog:read',
      actionKey: 'catalog.filter',
      params: {
        category: parsed.entities.categoryFilter ?? 'all',
        maxPrice: parsed.entities.maxPrice ?? null,
      },
      expectedAssertion: 'catalog.filteredCount > 0',
    });
  }

  // 2. Payment Diagnosis / Filter / Retry / Flag / Refund workflow
  if (
    intents.includes('diagnose_payment') ||
    intents.includes('filter_payments') ||
    intents.includes('flag_payment') ||
    intents.includes('retry_payment') ||
    intents.includes('refund_payment')
  ) {
    ensureView('payments', 'Jump directly to Payments & Gateway Forensics Ledger', 'payments:read');

    const targetStatus =
      parsed.entities.statusFilter ??
      (intents.includes('diagnose_payment') && parsed.entities.paymentIds.length === 0 ? 'failed' : 'all');

    if (targetStatus !== 'all' || parsed.entities.minAmount !== undefined || parsed.entities.period) {
      pushStep({
        title: 'Filter Payment Ledger',
        description: `Apply status=${targetStatus}${
          parsed.entities.minAmount ? `, minAmount=${formatINR(parsed.entities.minAmount)}` : ''
        }${parsed.entities.period ? `, period=${parsed.entities.period}` : ''}`,
        kind: 'filter',
        targetView: 'payments',
        requiredPermission: 'payments:read',
        actionKey: 'payments.filter',
        params: {
          status: targetStatus,
          minAmount: parsed.entities.minAmount ?? null,
          period: parsed.entities.period ?? 'all_time',
        },
        expectedAssertion: 'paymentsFilterApplied === true',
      });
    }

    const primaryPaymentId = parsed.entities.paymentIds[0];

    if (intents.includes('diagnose_payment') && primaryPaymentId) {
      pushStep({
        title: `Run Gateway Forensics on ${primaryPaymentId}`,
        description: 'Inspect multi-hop gateway trace, error code, and deterministic root-cause classification',
        kind: 'execute_api',
        targetView: 'payments',
        requiredPermission: 'payments:diagnose',
        actionKey: 'payments.diagnose',
        params: { paymentId: primaryPaymentId },
        expectedAssertion: `activePaymentId === "${primaryPaymentId}" && diagnosis.rootCause !== null`,
        recoverable: true,
      });
    }

    if (intents.includes('flag_payment')) {
      const idsToFlag = parsed.entities.paymentIds;
      pushStep({
        title: `Flag ${idsToFlag.length > 0 ? idsToFlag.join(', ') : 'Matching Transactions'} for Risk Review`,
        description: 'Persist risk-hold status in backend ledger with pre-mutation snapshot',
        kind: 'execute_api',
        targetView: 'payments',
        requiredPermission: 'payments:flag',
        actionKey: 'payments.flag',
        params: { paymentIds: idsToFlag },
        expectedAssertion: 'flaggedPayments.persisted === true',
        recoverable: true,
      });
    }

    if (intents.includes('retry_payment') && primaryPaymentId) {
      pushStep({
        title: `Reprocess ${primaryPaymentId} via Backup Acquirer`,
        description: 'Submit idempotent retry transaction to secondary acquiring gateway',
        kind: 'execute_api',
        targetView: 'payments',
        requiredPermission: 'payments:retry',
        actionKey: 'payments.retry',
        params: { paymentId: primaryPaymentId },
        expectedAssertion: `payment(${primaryPaymentId}).status === "succeeded"`,
        recoverable: true,
      });
    }

    if (intents.includes('refund_payment') && primaryPaymentId) {
      pushStep({
        title: `Issue Refund for ${primaryPaymentId}`,
        description: 'Execute ledger refund mutation & create reversible state snapshot',
        kind: 'execute_api',
        targetView: 'payments',
        requiredPermission: 'payments:refund',
        actionKey: 'payments.refund',
        params: { paymentId: primaryPaymentId },
        expectedAssertion: `payment(${primaryPaymentId}).status === "refunded"`,
        recoverable: true,
      });
    }
  }

  // 3. Report Generation & Export workflow
  if (intents.includes('generate_report') || intents.includes('export_report')) {
    ensureView('reports', 'Navigate directly to Financial Reports Studio', 'reports:generate');

    const period = parsed.entities.period ?? 'last_month';
    pushStep({
      title: `Aggregate Ledger Data (${period.replace(/_/g, ' ')})`,
      description: 'Compile settled revenue, failure breakdown, and daily time-series from live store',
      kind: 'execute_api',
      targetView: 'reports',
      requiredPermission: 'reports:generate',
      actionKey: 'reports.generate',
      params: { period },
      expectedAssertion: `report.period === "${period}" && report.transactionCount > 0`,
      recoverable: true,
    });

    if (intents.includes('export_report') || parsed.entities.exportFormat) {
      const format = parsed.entities.exportFormat ?? 'csv';
      pushStep({
        title: `Export Verified ${format.toUpperCase()} Report`,
        description: `Generate signed downloadable ${format.toUpperCase()} artifact from compiled report`,
        kind: 'export',
        targetView: 'reports',
        requiredPermission: 'reports:export',
        actionKey: 'reports.export',
        params: { period, format },
        expectedAssertion: `exportArtifact(${format}).downloaded === true`,
      });
    }
  }

  // 4. Audit & Rollback workflows
  if (intents.includes('verify_audit')) {
    ensureView('audit', 'Navigate to Immutable Hash-Chained Audit Trail', 'audit:read');
    pushStep({
      title: 'Verify Cryptographic SHA-256 Chain',
      description: 'Recompute and validate every prevHash → hash link across all action records',
      kind: 'execute_api',
      targetView: 'audit',
      requiredPermission: 'audit:read',
      actionKey: 'audit.verify',
      params: {},
      expectedAssertion: 'auditChainValid === true',
    });
  }

  if (intents.includes('rollback_workflow')) {
    ensureView('audit', 'Navigate to Audit & Replay Console', 'audit:read');
    pushStep({
      title: 'Rollback Last Mutating Workflow',
      description: 'Restore backend database & UI state to pre-workflow snapshot',
      kind: 'rollback',
      targetView: 'audit',
      requiredPermission: 'system:rollback',
      actionKey: 'system.rollback_latest',
      params: {},
      expectedAssertion: 'rollback.restored === true',
    });
  }

  // Evaluate RBAC permissions across all generated steps
  const checkedPermissions = Array.from(
    new Set(
      steps
        .map((s) => s.requiredPermission)
        .filter((p): p is Permission => Boolean(p))
    )
  );
  const deniedPermissions = getMissingPermissions(actorRole, checkedPermissions);

  // Prepend an explicit Permission Pre-Flight step when there are steps
  if (steps.length > 0) {
    const preflightStep: WorkflowStep = {
      id: `${planId}_s0`,
      order: 0,
      title: 'Validate RBAC Policy & Actor Capabilities',
      description:
        deniedPermissions.length === 0
          ? `Verify ${actorRole} holds [${checkedPermissions.join(', ')}]`
          : `RBAC Gate flagged missing permissions: [${deniedPermissions.join(', ')}]`,
      kind: 'permission_check',
      actionKey: 'rbac.preflight',
      params: { actorRole, checkedPermissions, deniedPermissions },
      expectedAssertion: 'deniedPermissions.length === 0',
      status: 'pending',
      attempts: 0,
    };
    steps.unshift(preflightStep);
    steps.forEach((s, idx) => {
      s.order = idx + 1;
    });
  }

  // Determine whether partial safe execution is possible (some steps permitted, at least one blocked)
  const hasPermittedActions = steps.some(
    (s) => s.kind !== 'permission_check' && (!s.requiredPermission || !deniedPermissions.includes(s.requiredPermission))
  );

  return {
    id: planId,
    rawInput: parsed.rawInput,
    parsed,
    actorRole,
    permissionSummary: {
      allowed: deniedPermissions.length === 0,
      checkedPermissions,
      deniedPermissions,
      partialSafeAvailable: deniedPermissions.length > 0 && hasPermittedActions,
      reason:
        deniedPermissions.length > 0
          ? `Role "${actorRole}" lacks permission(s): ${deniedPermissions.join(', ')}.`
          : undefined,
    },
    steps,
    createdAt: new Date().toISOString(),
  };
}
