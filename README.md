# WebIntentOS — Intent-Based Web Navigation (`SNH-WD-05`)

**WebIntentOS** is a full-stack, intent-native Enterprise Commerce & FinOps Control Plane (**NexusOps**) that compiles natural-language operational goals into verified, shortest-path workflows that directly manipulate live application and server state.

## Why It Is Not a Chatbot Overlay
1. **Semantic Intent Compiler (`shared/intentCompiler.ts`)**: Extracts goals, temporal filters (`last month`, `last 7 days`), entities (`PAY-8942`, SKUs), budget constraints (`under $1000`), and ambiguity signals (`I need to compare these three products`).
2. **Shortest-Path Workflow Planner**: Generates the minimal state transition DAG given the user's *current* active view and state, skipping redundant navigation.
3. **Dual-Layer RBAC Gate (`shared/rbac.ts` + `server/index.ts`)**: Validates permissions in pre-flight AND enforces them on every Express API route via `x-actor-role` (`admin`, `finance_lead`, `ops_analyst`, `viewer`), supporting safe partial sub-workflow execution or role elevation.
4. **Live App State Mutation & Verification**: Physically navigates views, updates filter matrices, opens comparison tables, runs multi-hop payment forensics, and verifies `Expected vs Actual` post-conditions after every step.
5. **Failure Recovery & Saga Rollback**: Includes a live **Chaos Fault Injector** (`transient_503` auto-retry, `persistent_500` saga rollback, `verification_drift` assertion catch).
6. **SHA-256 Hash-Chained Audit Trail (`server/store.ts`)**: Every workflow, permission block, recovery, and manual action is chained (`prevHash -> hash`) with JSON before/after state diffs, one-click Replay, and Pre-Mutation Snapshot Rollback.

## Demo Scope and Security Boundary

This repository is a local demonstration backed by a JSON file, seeded data, and simulated actor roles. The selected role is sent in the `x-actor-role` header so the server can demonstrate permission checks; it is **not authentication** and must not be used as an authorization mechanism for a public or production deployment. A production deployment needs an authenticated identity provider, server-verified roles, durable transactional storage, and an audit-chain head anchored outside the writable application store.

The audit chain detects changes to its entries and links. It is tamper-evident within the local demo store, not an immutable or independently notarized ledger.

## Running Locally

```bash
npm install
npm run dev
```

- Frontend (Vite + React 19 + Tailwind CSS): `http://localhost:5173`
- Backend API (Express + TypeScript): `http://localhost:3001`

Run the test suite with:

```bash
npm test
```

### Production Build & Single-Server Start

```bash
npm run build
npm start
```

## 3-Minute Hackathon Demo Script
1. **Ambiguity & Clarification**: Click `Ambiguous Compare (Clarify)` → WebIntentOS detects missing product selection, opens the inline Clarification Picker, select 3 SKUs, and watch it navigate directly to `Catalog & Compare` and compute the Value Winner Matrix.
2. **RBAC Pre-Flight & Safe Sub-Workflow**: Keep role on `Operations Analyst (Marcus Wu)` and run `Diagnose + Refund PAY-8942` → RBAC Gate blocks `payments:refund` (`403` enforced on server too!), then click **Run Permitted Steps Only** to diagnose root cause safely, or **Elevate to Admin** to complete the refund.
3. **Fault Tolerance & Saga Rollback**: Switch Chaos Mode to `Transient 503 (Auto-Retry)` and run `Why PAY-8942 Failed?` → watch HTTP 503 trigger exponential retry and recover cleanly. Switch to `Persistent 500` or `Post-Condition Drift` to watch Saga Rollback restore prior state automatically.
4. **Real Data Report & CSV Export**: Run `Last Month Report + CSV` → computes November 2026 metrics directly from live payment rows and downloads a verified CSV file.
5. **Cryptographic Audit & Time-Travel Undo**: Open `Audit & Replay` (or run `Verify Audit Chain`) → verify the SHA-256 chain, expand state diffs, and test Snapshot Rollback.

`npm start` serves the production frontend only after `npm run build` has created `dist/`. During development, use `npm run dev` so the Vite frontend and API are both running.
