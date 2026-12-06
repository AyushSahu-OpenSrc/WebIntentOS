import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ACTORS } from '../shared/rbac.ts';
import type {
  AuditEntry,
  ChaosMode,
  Payment,
  Permission,
  Product,
  ReportData,
  ReportPeriod,
  RoleId,
} from '../shared/types.ts';
import { SEED_PAYMENTS, SEED_PRODUCTS } from './seed.ts';

interface PersistedData {
  products: Product[];
  payments: Payment[];
  reports: ReportData[];
  auditTrail: AuditEntry[];
  auditHashVersion?: number;
  chaosMode: ChaosMode;
  snapshots?: Record<string, Payment[]>;
  idempotencyRecords?: Record<string, StoredMutationResult>;
}

const AUDIT_HASH_VERSION = 3;

interface StoredMutationResult {
  operation: string;
  paymentId: string;
  snapshotId: string;
  result: {
    ok: boolean;
    before?: Payment;
    after?: Payment;
    error?: string;
    snapshotId?: string;
  };
}

export function computeAuditHash(
  entry: Omit<AuditEntry, 'hash'>
): string {
  const payload = JSON.stringify({
    id: entry.id,
    index: entry.index,
    timestamp: entry.timestamp,
    actorRole: entry.actorRole,
    actorName: entry.actorName,
    workflowId: entry.workflowId ?? null,
    intentText: entry.intentText,
    actionType: entry.actionType,
    summary: entry.summary,
    status: entry.status,
    permissionsChecked: entry.permissionsChecked,
    stateDiff: entry.stateDiff,
    prevHash: entry.prevHash,
    durationMs: entry.durationMs,
    replayable: entry.replayable,
    snapshotId: entry.snapshotId ?? null,
  });
  return createHash('sha256').update(payload).digest('hex');
}

export class WorkspaceStore {
  private data: PersistedData;
  private snapshots = new Map<string, Payment[]>();
  private idempotencyRecords = new Map<string, StoredMutationResult>();
  private transientFailuresLeft = new Map<string, number>();
  private readonly storePath: string;

  constructor(
    dataDirectory =
      process.env.WEBINTENT_DATA_DIR ?? path.resolve(process.cwd(), 'server', 'data')
  ) {
    if (!fs.existsSync(dataDirectory)) {
      fs.mkdirSync(dataDirectory, { recursive: true });
    }
    this.storePath = path.join(dataDirectory, 'store.json');
    this.data = this.loadOrSeed();
  }

  private createInitialState(): PersistedData {
    const payments = structuredClone(SEED_PAYMENTS);
    const products = structuredClone(SEED_PRODUCTS);

    const genesisBase: Omit<AuditEntry, 'hash'> = {
      id: 'aud_genesis',
      index: 0,
      timestamp: '2026-12-01T09:00:00.000Z',
      actorRole: 'admin',
      actorName: ACTORS.admin.name,
      intentText: 'System Bootstrap & Seed Ledger Verification',
      actionType: 'intent_workflow',
      summary: 'Initialized NexusOps product catalog (8 SKUs) and verified payment ledger (14 records).',
      status: 'success',
      permissionsChecked: ['catalog:read', 'payments:read', 'audit:read'],
      stateDiff: {
        before: { products: 0, payments: 0 },
        after: { products: products.length, payments: payments.length },
      },
      prevHash: '0000000000000000000000000000000000000000000000000000000000000000',
      durationMs: 42,
      replayable: false,
    };
    const genesisEntry: AuditEntry = {
      ...genesisBase,
      hash: computeAuditHash(genesisBase),
    };

    const lastMonthReport = this.buildReportFromPayments(payments, 'last_month', 'System Bootstrap');

    return {
      products,
      payments,
      reports: [lastMonthReport],
      auditTrail: [genesisEntry],
      auditHashVersion: AUDIT_HASH_VERSION,
      chaosMode: 'none',
    };
  }

  private loadOrSeed(): PersistedData {
    if (fs.existsSync(this.storePath)) {
      let parsed: PersistedData;
      try {
        parsed = JSON.parse(fs.readFileSync(this.storePath, 'utf8')) as PersistedData;
      } catch (error) {
        throw new Error(
          `Unable to read workspace data at ${this.storePath}: ${
            error instanceof Error ? error.message : 'invalid JSON'
          }`
        );
      }

      if (
        !Array.isArray(parsed.products) ||
        !Array.isArray(parsed.payments) ||
        !Array.isArray(parsed.reports) ||
        !Array.isArray(parsed.auditTrail) ||
        (parsed.payments.length > 0 && parsed.payments[0]?.currency !== 'INR')
      ) {
        throw new Error(`Workspace data at ${this.storePath} has an invalid or unsupported structure.`);
      }

      if (parsed.snapshots) {
        for (const [k, v] of Object.entries(parsed.snapshots)) {
          this.snapshots.set(k, v);
        }
        if (parsed.idempotencyRecords) {
          for (const [key, record] of Object.entries(parsed.idempotencyRecords)) {
            this.idempotencyRecords.set(key, record);
          }
        }
      }
      if (parsed.auditHashVersion !== AUDIT_HASH_VERSION) {
        this.rehashLegacyAuditTrail(parsed);
        parsed.auditHashVersion = AUDIT_HASH_VERSION;
        this.data = parsed;
        this.persist(parsed);
      }
      return parsed;
    }

    const initial = this.createInitialState();
    this.persist(initial);
    return initial;
  }

  private persist(target: PersistedData = this.data): void {
    const serialized: PersistedData = {
      ...target,
      auditHashVersion: AUDIT_HASH_VERSION,
      snapshots: Object.fromEntries(this.snapshots.entries()),
      idempotencyRecords: Object.fromEntries(this.idempotencyRecords.entries()),
    };
    const temporaryPath = `${this.storePath}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryPath, JSON.stringify(serialized, null, 2), 'utf8');
    fs.renameSync(temporaryPath, this.storePath);
  }

  private rehashLegacyAuditTrail(data: PersistedData): void {
    let previousHash = '0000000000000000000000000000000000000000000000000000000000000000';
    const chronological = [...data.auditTrail].sort((a, b) => a.index - b.index);
    for (const entry of chronological) {
      const base = { ...entry, prevHash: previousHash };
      entry.prevHash = previousHash;
      entry.hash = computeAuditHash(base);
      previousHash = entry.hash;
    }
    data.auditTrail = chronological.reverse();
  }

  getState() {
    return {
      products: this.data.products,
      payments: this.data.payments,
      reports: this.data.reports,
      auditTrail: this.data.auditTrail,
      chaosMode: this.data.chaosMode,
      auditChainValid: this.verifyAuditChain().valid,
      actors: Object.values(ACTORS),
      referenceDate: '2026-12-02',
    };
  }

  setChaosMode(mode: ChaosMode): ChaosMode {
    this.data.chaosMode = mode;
    this.transientFailuresLeft.clear();
    this.persist();
    return this.data.chaosMode;
  }

  shouldInjectChaos(operationKey: string): { fail: boolean; status: number; code: string; message: string } {
    if (this.data.chaosMode === 'none') {
      return { fail: false, status: 200, code: 'OK', message: 'OK' };
    }
    if (this.data.chaosMode === 'persistent_500') {
      return {
        fail: true,
        status: 500,
        code: 'UPSTREAM_GATEWAY_DOWN',
        message: 'Simulated persistent upstream acquirer failure (HTTP 500). No mutation was applied.',
      };
    }
    if (this.data.chaosMode === 'transient_503') {
      const remaining = this.transientFailuresLeft.get(operationKey) ?? 1;
      if (remaining > 0) {
        this.transientFailuresLeft.set(operationKey, remaining - 1);
        return {
          fail: true,
          status: 503,
          code: 'TRANSIENT_503_BACKPRESSURE',
          message: 'Simulated transient 503 gateway rate-limit. Safe for automated exponential retry.',
        };
      }
      this.transientFailuresLeft.delete(operationKey);
      return { fail: false, status: 200, code: 'RECOVERED', message: 'Recovered on retry' };
    }
    return { fail: false, status: 200, code: 'OK', message: 'OK' };
  }

  getChaosMode(): ChaosMode {
    return this.data.chaosMode;
  }

  createSnapshot(): string {
    const snapId = `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    this.snapshots.set(snapId, structuredClone(this.data.payments));
    return snapId;
  }

  getLatestSnapshotId(): string | undefined {
    return Array.from(this.snapshots.keys()).at(-1);
  }

  getSnapshotSummary(snapshotId: string): Record<string, string> | undefined {
    const snapshot = this.snapshots.get(snapshotId);
    return snapshot ? this.summarizeStatuses(snapshot) : undefined;
  }

  getPaymentStatusSummary(): Record<string, string> {
    return this.summarizeStatuses(this.data.payments);
  }

  restoreSnapshot(snapshotId: string, actorRole: RoleId): { restored: boolean; error?: string } {
    const snap = this.snapshots.get(snapshotId);
    if (!snap) {
      return { restored: false, error: `Snapshot ${snapshotId} no longer exists in memory.` };
    }
    const beforeSummary = this.summarizeStatuses(this.data.payments);
    this.data.payments = structuredClone(snap);
    const afterSummary = this.summarizeStatuses(this.data.payments);

    this.appendAudit({
      actorRole,
      intentText: `Rollback to snapshot ${snapshotId}`,
      actionType: 'rollback',
      summary: `Restored payment ledger state to pre-mutation snapshot ${snapshotId}.`,
      status: 'rolled_back',
      permissionsChecked: ['system:rollback'],
      stateDiff: { before: beforeSummary, after: afterSummary },
      durationMs: 18,
      replayable: false,
    });
    this.persist();
    return { restored: true };
  }

  private summarizeStatuses(payments: Payment[]) {
    return payments.reduce<Record<string, string>>((acc, p) => {
      acc[p.id] = p.status;
      return acc;
    }, {});
  }

  getPayment(id: string): Payment | undefined {
    return this.data.payments.find((p) => p.id === id);
  }

  getIdempotentMutation(
    operation: 'retry' | 'refund',
    key: string,
    paymentId: string
  ):
    | { found: false }
    | { found: true; conflict: true }
    | {
        found: true;
        conflict: false;
        result: StoredMutationResult['result'];
        snapshotId: string;
      } {
    const cached = this.idempotencyRecords.get(`${operation}:${key}`);
    if (!cached) return { found: false };
    if (cached.paymentId !== paymentId) return { found: true, conflict: true };
    return {
      found: true,
      conflict: false,
      result: structuredClone(cached.result),
      snapshotId: cached.snapshotId,
    };
  }

  mutatePaymentStatus(
    paymentId: string,
    nextStatus: Payment['status'],
    note: string,
    idempotency?: { operation: 'retry' | 'refund'; key: string }
  ): {
    ok: boolean;
    before?: Payment;
    after?: Payment;
    error?: string;
    replayed?: boolean;
    snapshotId?: string;
  } {
    const idempotencyRecordKey = idempotency
      ? `${idempotency.operation}:${idempotency.key}`
      : undefined;
    if (idempotencyRecordKey) {
      const cached = this.idempotencyRecords.get(idempotencyRecordKey);
      if (cached) {
        if (cached.paymentId !== paymentId) {
          return { ok: false, error: 'Idempotency key was already used for a different payment.' };
        }
        return { ...structuredClone(cached.result), replayed: true, snapshotId: cached.snapshotId };
      }
    }

    const idx = this.data.payments.findIndex((p) => p.id === paymentId);
    if (idx === -1) {
      return { ok: false, error: `Payment ${paymentId} not found.` };
    }
    const before = structuredClone(this.data.payments[idx]);
    const allowedTransitions: Record<Payment['status'], Payment['status'][]> = {
      failed: ['flagged', 'succeeded', 'refunded'],
      succeeded: ['flagged', 'refunded'],
      flagged: ['refunded'],
      refunded: [],
    };
    if (!allowedTransitions[before.status].includes(nextStatus)) {
      return {
        ok: false,
        error: `Payment ${paymentId} cannot transition from "${before.status}" to "${nextStatus}".`,
      };
    }
    if (nextStatus === 'succeeded' && !before.retryable) {
      return { ok: false, error: `Payment ${paymentId} is not eligible for retry.` };
    }
    if (nextStatus === 'refunded' && !before.refundable) {
      return { ok: false, error: `Payment ${paymentId} is not eligible for refund.` };
    }
    const snapshotId = idempotency ? this.createSnapshot() : undefined;
    const updated: Payment = {
      ...before,
      status: nextStatus,
      retryable: nextStatus === 'failed',
      refundable: nextStatus === 'succeeded' || nextStatus === 'flagged',
      notes: [...(before.notes ?? []), note],
    };
    if (nextStatus === 'succeeded') {
      updated.hops = [
        ...before.hops,
        {
          stage: 'Backup Acquirer Retry',
          service: 'adyen-backup-gw',
          status: 'ok',
          durationMs: 312,
          detail: 'Idempotent reprocess settled via backup route',
        },
      ];
    }
    if (nextStatus === 'refunded') {
      updated.hops = [
        ...before.hops,
        {
          stage: 'Refund Settlement',
          service: 'ledger-refund-engine',
          status: 'ok',
          durationMs: 245,
          detail: 'Full refund issued & pre-auth hold released',
        },
      ];
    }
    if (nextStatus === 'flagged') {
      updated.hops = [
        ...before.hops,
        {
          stage: 'Risk Quarantine',
          service: 'ops-compliance-hold',
          status: 'warn',
          durationMs: 19,
          detail: 'Placed on compliance review queue',
        },
      ];
    }

    this.data.payments[idx] = updated;
    const result = { ok: true, before, after: updated, ...(snapshotId ? { snapshotId } : {}) };
    if (idempotencyRecordKey && idempotency && snapshotId) {
      this.idempotencyRecords.set(idempotencyRecordKey, {
        operation: idempotency.operation,
        paymentId,
        snapshotId,
        result,
      });
    }
    this.persist();
    return result;
  }

  buildReportFromPayments(
    payments: Payment[],
    period: ReportPeriod,
    generatedBy: string
  ): ReportData {
    const filtered = payments.filter((p) => {
      if (period === 'last_month') return p.monthKey === '2026-11';
      if (period === 'this_month') return p.monthKey === '2026-12';
      if (period === 'last_7_days') return p.date >= '2026-11-26';
      return true;
    });

    const periodLabels: Record<ReportPeriod, string> = {
      last_month: 'November 2026 (Last Month)',
      this_month: 'December 2026 (Current Month)',
      last_7_days: 'Last 7 Days (Nov 26 – Dec 02, 2026)',
      all_time: 'All Recorded Ledger History',
    };

    const sumBy = (status: Payment['status']) =>
      filtered.filter((p) => p.status === status).reduce((sum, p) => sum + p.amount, 0);

    const totalGrossVolume = filtered.reduce((sum, p) => sum + p.amount, 0);
    const settledVolume = sumBy('succeeded');
    const failedVolume = sumBy('failed');
    const refundedVolume = sumBy('refunded');
    const flaggedVolume = sumBy('flagged');
    const settledCount = filtered.filter((p) => p.status === 'succeeded').length;
    const failedCount = filtered.filter((p) => p.status === 'failed').length;
    const refundedCount = filtered.filter((p) => p.status === 'refunded').length;

    const reasonMap = new Map<string, { count: number; amount: number }>();
    for (const p of filtered) {
      if (p.status === 'failed' || p.status === 'flagged') {
        const key = p.failureCode ?? 'unspecified_decline';
        const cur = reasonMap.get(key) ?? { count: 0, amount: 0 };
        reasonMap.set(key, { count: cur.count + 1, amount: cur.amount + p.amount });
      }
    }

    const dailyMap = new Map<string, { settled: number; failed: number }>();
    const sortedRows = [...filtered].sort((a, b) => a.date.localeCompare(b.date));
    for (const p of sortedRows) {
      const label = p.date.slice(5);
      const cur = dailyMap.get(label) ?? { settled: 0, failed: 0 };
      if (p.status === 'succeeded') cur.settled += p.amount;
      if (p.status === 'failed' || p.status === 'flagged') cur.failed += p.amount;
      dailyMap.set(label, cur);
    }

    return {
      id: `rep_${period}_${Date.now().toString(36)}`,
      title: `Financial Operations Report — ${periodLabels[period]}`,
      period,
      periodLabel: periodLabels[period],
      generatedAt: new Date().toISOString(),
      generatedBy,
      totalGrossVolume,
      settledVolume,
      failedVolume,
      refundedVolume,
      flaggedVolume,
      successRate:
        filtered.length > 0 ? Number(((settledCount / filtered.length) * 100).toFixed(1)) : 0,
      transactionCount: filtered.length,
      settledCount,
      failedCount,
      refundedCount,
      topFailureReasons: Array.from(reasonMap.entries()).map(([reason, stats]) => ({
        reason,
        ...stats,
      })),
      dailySeries: Array.from(dailyMap.entries()).map(([label, vals]) => ({
        label,
        ...vals,
      })),
      rows: sortedRows,
    };
  }

  generateAndStoreReport(period: ReportPeriod, actorRole: RoleId): ReportData {
    const report = this.buildReportFromPayments(this.data.payments, period, ACTORS[actorRole].name);
    const existingIdx = this.data.reports.findIndex((r) => r.period === period);
    if (existingIdx >= 0) {
      this.data.reports[existingIdx] = report;
    } else {
      this.data.reports.unshift(report);
    }
    this.persist();
    return report;
  }

  appendAudit(input: {
    actorRole: RoleId;
    workflowId?: string;
    intentText: string;
    actionType: AuditEntry['actionType'];
    summary: string;
    status: AuditEntry['status'];
    permissionsChecked: Permission[];
    stateDiff: AuditEntry['stateDiff'];
    durationMs: number;
    replayable: boolean;
    snapshotId?: string;
  }): AuditEntry {
    const prev = this.data.auditTrail[0];
    const nextIndex = prev ? prev.index + 1 : 0;
    const prevHash = prev
      ? prev.hash
      : '0000000000000000000000000000000000000000000000000000000000000000';

    const base: Omit<AuditEntry, 'hash'> = {
      id: `aud_${Date.now().toString(36)}_${nextIndex}`,
      index: nextIndex,
      timestamp: new Date().toISOString(),
      actorRole: input.actorRole,
      actorName: ACTORS[input.actorRole].name,
      workflowId: input.workflowId,
      intentText: input.intentText,
      actionType: input.actionType,
      summary: input.summary,
      status: input.status,
      permissionsChecked: input.permissionsChecked,
      stateDiff: input.stateDiff,
      prevHash,
      durationMs: input.durationMs,
      replayable: input.replayable,
      snapshotId: input.snapshotId,
    };

    const fullEntry: AuditEntry = {
      ...base,
      hash: computeAuditHash(base),
    };
    // Newest first in UI list; prevHash points to previous chronological entry
    this.data.auditTrail.unshift(fullEntry);
    this.persist();
    return fullEntry;
  }

  verifyAuditChain(): { valid: boolean; checkedCount: number; brokenEntryId?: string } {
    if (this.data.auditHashVersion !== AUDIT_HASH_VERSION) {
      return {
        valid: false,
        checkedCount: this.data.auditTrail.length,
        brokenEntryId: this.data.auditTrail.at(-1)?.id,
      };
    }
    const chronological = [...this.data.auditTrail].sort((a, b) => a.index - b.index);
    let expectedPrev = '0000000000000000000000000000000000000000000000000000000000000000';

    for (const entry of chronological) {
      if (entry.prevHash !== expectedPrev) {
        return { valid: false, checkedCount: chronological.length, brokenEntryId: entry.id };
      }
      const { hash, ...rest } = entry;
      const recomputed = computeAuditHash(rest);
      if (recomputed !== hash) {
        return { valid: false, checkedCount: chronological.length, brokenEntryId: entry.id };
      }
      expectedPrev = hash;
    }

    return { valid: true, checkedCount: chronological.length };
  }

  resetToSeed(): void {
    this.snapshots.clear();
    this.idempotencyRecords.clear();
    this.transientFailuresLeft.clear();
    this.data = this.createInitialState();
    this.persist();
  }
}
