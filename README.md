# WebIntentOS — Intent-Based Web Navigation (`SNH-WD-05`)

**WebIntentOS** is a full-stack, intent-native Enterprise Commerce & FinOps Control Plane (**NexusOps**) that compiles supported natural-language operational goals into validated, server-owned workflows that act on application and server state.

**Live demo:** [https://webintentos-demo.onrender.com](https://webintentos-demo.onrender.com)

## Why It Is Not a Chatbot Overlay
1. **Semantic Intent Compiler (`shared/intentCompiler.ts`)**: Extracts goals, temporal filters (`last month`, `last 7 days`), entities (`PAY-8942`, SKUs), budget constraints (`under $1000`), and ambiguity signals (`I need to compare these three products`).
2. **Shortest-Path Workflow Planner**: Generates the minimal state transition DAG given the user's *current* active view and state, skipping redundant navigation.
3. **Signed session and server-side RBAC (`server/auth.ts`, `shared/rbac.ts`)**: The API accepts a signed HS256 JWT in an `HttpOnly`, `SameSite=Strict` cookie, derives the actor role from its verified claims, and ignores `x-actor-role`. The demo roles are `admin`, `finance_lead`, `ops_analyst`, and `viewer`.
4. **Server-owned workflow runs (`server/workflowRuns.ts`)**: The server validates an allow-listed, typed plan, caps it at 15 steps, checks referenced entities and permissions, executes API actions, tracks progress, and verifies post-conditions. The browser only applies server-requested UI state changes and acknowledges them.
5. **Approval and mutation safety**: Refunds and rollbacks pause for approval; retries at or above ₹10,000 require approval by default. Payment transitions are checked in the store, and retry/refund mutations require idempotency keys.
6. **Failure recovery**: The demo **Chaos Fault Injector** exercises bounded 503 retries, persistent 500 failure handling, verification-drift detection, and rollback of supported payment mutations.
7. **Server-owned SHA-256 audit trail (`server/store.ts`)**: Workflow outcomes, approvals, permission blocks, recovery, and supported manual actions are chained (`prevHash -> hash`) with state diffs. The chain is verifiable and tamper-evident within the store; it is not an immutable external ledger.

## Demo Scope and Security Boundary

This repository is a demonstration backed by seeded data and a JSON file. It now issues signed sessions and enforces roles on the server, but its built-in demo quick-login intentionally lets a visitor select a seeded role when `DEMO_AUTH_ENABLED=true`. The Render demo explicitly enables that mode so reviewers can try every role; it is **not a real identity system**. In deployments where quick-login is disabled, configure a distinct `WEBINTENT_PASSWORD_<ROLE>` for each seeded login (for example `WEBINTENT_PASSWORD_ADMIN`) and a stable `WEBINTENT_JWT_SECRET`. The local-only sample passwords are `demo-admin`, `demo-finance_lead`, `demo-ops_analyst`, and `demo-viewer`.

The API uses Helmet headers, a same-origin/restricted-origin policy, a 16 KB JSON body limit, and general plus mutation rate limits. These are baseline protections, not a substitute for a production threat model, external identity provider, secret rotation, durable transactional storage, or operational monitoring. Workflows are held in server memory while running; demo data and sessions can be lost when the service restarts.

The audit chain detects changes to its entries and links. It is tamper-evident within the local demo store, not an immutable or independently notarized ledger. Sensitive workflow actions require server-side approval, but this demo does not implement a separate enterprise approver identity or an external approval policy engine.

## Public Demo Deployment

The repository includes a Render Blueprint in [`render.yaml`](./render.yaml). To deploy the interactive full-stack demo:

1. Open [Render's Blueprint dashboard](https://dashboard.render.com/blueprint/new?repo=https%3A%2F%2Fgithub.com%2FAyushSahu-OpenSrc%2FWebIntentOS) and sign in.
2. Connect `AyushSahu-OpenSrc/WebIntentOS`, keep the `main` branch and `render.yaml` Blueprint path, and review the service configuration.
3. Choose **Deploy Blueprint**. After its deploy is live, open the generated `*.onrender.com` service URL; Render checks `/api/health`.

The Blueprint uses Render's free web-service plan. Free services can sleep when idle, so the first visit may take a little time to wake up. Its JSON demo store is deliberately placed in ephemeral `/tmp` storage and can reset after a restart or redeploy. Do not put real customer, payment, or secret data in this demo. For durable production service, replace the JSON store with a transactional database and an authenticated identity system before enabling real operations.

The public Blueprint explicitly sets `DEMO_AUTH_ENABLED=true`; anyone can therefore choose a demo role, including Admin. This is solely for the public sample application. Set it to `false` and configure per-role passwords plus `WEBINTENT_JWT_SECRET` before using password login in a private deployment. Locally, sign-in supports usernames `admin`, `finance_lead`, `ops_analyst`, and `viewer` with the sample passwords listed above.

Every push to `main` also runs the GitHub Actions workflow in [`.github/workflows/ci.yml`](./.github/workflows/ci.yml), which runs the tests and production build.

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
3. **Fault Tolerance & Saga Rollback**: Switch Chaos Mode to `Transient 503 (Auto-Retry)` and run `Why PAY-8942 Failed?` → watch HTTP 503 trigger exponential retry and recover cleanly. `Persistent 500` demonstrates fail-fast behavior before a mutation; `Post-Condition Drift` after a successful mutation demonstrates Saga Rollback restoring the prior state.
4. **Real Data Report & CSV Export**: Run `Last Month Report + CSV` → computes November 2026 metrics directly from live payment rows and downloads a verified CSV file.
5. **Cryptographic Audit & Time-Travel Undo**: Open `Audit & Replay` (or run `Verify Audit Chain`) → verify the SHA-256 chain, expand state diffs, and test Snapshot Rollback.

## Recorded Hackathon Demo

The reproducible four-minute Chromium recording, narration, captions, and video deliverables are in [`demo/`](./demo/). With Chrome/Chromium, ffmpeg, Python, and Edge TTS installed, run `npm run demo`; see [`demo/README.md`](./demo/README.md) for recording setup, output specs, and QA details.

`npm start` serves the production frontend only after `npm run build` has created `dist/`. During development, use `npm run dev` so the Vite frontend and API are both running.

## Project Submission

Submit the live Render service URL together with the [GitHub repository](https://github.com/AyushSahu-OpenSrc/WebIntentOS) using the [project submission form](https://snh.hiringspectov.com/submission/). Include the demo walkthrough above so reviewers can quickly exercise clarification, RBAC, recovery, reporting, and audit verification.
