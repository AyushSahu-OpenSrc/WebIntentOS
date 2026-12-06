# WebIntentOS Hackathon Demo Narration

Approximate runtime: four minutes with scene holds and pauses. The demo roles and payment records are seeded; the application does not connect to a real payment gateway.

## Scene 1 · 0:00–0:20 · Intent, not menus

Hi, welcome to WebIntentOS, an intent-based operations demo. Websites make people navigate menus and filters; people think in goals. State the outcome, and the app checks permissions, runs the workflow, verifies the state, and records the action.

## Scene 2 · 0:20–0:55 · Clarify, then compare

I’ll ask it to compare three products without naming them. The app does not guess; it pauses and asks me to choose. I select three seeded catalog items, and the more specific workflow continues. The comparison matrix puts price, throughput, latency, service level, and value side by side. These selections change application state. The visible plan shows the steps, permission checks, and verification.

## Scene 3 · 0:55–1:30 · Permissions before action

Next, I’ll diagnose and refund PAY-8942 as an Operations Analyst. This role has no refund permission, so the pre-flight gate blocks that step. I can still run the permitted diagnosis and inspect the payment’s seeded gateway trace and root cause. The server also validates the plan and enforces permissions; changing the browser cannot grant refund permission. The safe steps remain available.

## Scene 4 · 1:30–2:10 · Approval and verification

For the same request, I’ll switch to the Finance Lead demo role, which is permitted to refund this seeded amount. The action pauses for approval and previews the current and proposed states. I’ll approve it in the demo. This is an application control, not a separately authenticated second person. The server executes the refund, then verifies PAY-8942 changed from failed to refunded. The completed step shows the expected and actual state, the attempt count, and its duration.

## Scene 5 · 2:10–2:50 · Recover from faults

These controls inject simulated faults. A transient 503 during diagnosis retries with backoff and recovers. A persistent 500 stops diagnosis before any change, so no rollback is needed. After reset, verification drift follows a successful payment flag. The report check catches the mismatch, and the server restores the snapshot from before the flag. Rollback affects only the demo store, never an external payment.

## Scene 6 · 2:50–3:15 · Reports from a goal

I’ll request last month’s report and CSV. The workflow opens Reports, aggregates November’s seeded ledger, verifies totals and transaction count, and downloads nexusops-report-last_month.csv. One goal replaced several clicks.

## Scene 7 · 3:15–3:40 · Audit and replay

Finally, I’ll verify the audit chain and open an entry. It records the demo actor, permissions checked, state changes, and time. Entries link with SHA-256, so tampering in this demo store can be detected. This is tamper-evident, not an immutable compliance ledger. Eligible intents can be replayed.

## Scene 8 · 3:40–4:00 · Close

WebIntentOS turns goals into permission-checked, verified workflows with a tamper-evident audit trail. Intent parsing is rule-based; roles and data are seeded. No real payments run. Explore the repository and live demo. Thank you.
