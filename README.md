<p align="center">
  <img src="docs/loadpilot-readme-banner.png" alt="LoadPilot AI — Autonomous Performance Investigator" width="900" />
</p>

# LoadPilot AI

**AI that investigates why your API is slow — using measured evidence, not guesses.**  
Meta Global AI Developer Hackathon 2026 · Indie Developer · Push the Frontier

> Status: **End-to-end demo implemented**: Muse Spark planning, bounded in-process experiments, measured comparison, evidence-verified AI diagnosis, an interactive Next.js dashboard with real local HTTP testing and JSON evidence downloads, descriptive repeat-trial adjudication with checksum evidence exports, **one-factor controlled bottleneck contrasts**, and a model-guided, explicitly authorized follow-up investigation. All of these workflows are merged into the main branch. History is in-memory only. Public production deployment is not supported. All project code was authored during the October 26–November 4, 2026 hackathon.

## Action-first evolution: propose a real patch, verify it, export code

**New (post-hackathon, v0):** [Repair Lab](docs/REPAIR_AGENT.md) gives Meta a substantive coding task: generate an optimized implementation for an approved source module. An operator explicitly approves an isolated Docker run; an independent correctness oracle and paired CPU benchmarks either reject the candidate or export a reviewable patched module, diff and evidence. No automatic repository edits or arbitrary targets. **This is a one-file repair lab, not yet a general autonomous code repair platform.** Live model effectiveness has not been benchmarked; CI evaluates explicitly labelled offline fixtures.

## Judge demo: real local HTTP, not just a synthetic benchmark

**Before → Investigation → Verified follow-up.** Start a separate Shop API locally, configure the fixed owner-consented GET endpoint, then use **Test your API** as the first screen. Capture the actual HTTP baseline, inspect measurements, make a deliberate change in the Shop API, and explicitly run a matched follow-up. Download the HTTP evidence JSON and optionally request an evidence-checked Muse Spark interpretation.

**Safety boundary:** Muse Spark may propose plans and explain evidence, but it **cannot execute tests**, select arbitrary target URLs, run shell commands or bypass deterministic limits. The HTTP runner accepts only owner-consented loopback GET traffic (maximum 10 req/s, 4 workers, 10 seconds; no redirects or Internet targets). A before/after comparison is measured evidence, **not causal proof**.

[Real HTTP setup](docs/LOCAL_APP_TESTING.md) · [Three-minute judge demo](docs/DEMO_SCRIPT.md) · [Implemented architecture](docs/ARCHITECTURE.md)

## The problem

Conventional load-testing tools report latency, throughput and errors, but developers still need to investigate *why* a service slows down. LoadPilot AI aims to use evidence-driven AI to plan safe experiments, interpret real measurements and guide validated follow-up tests.

## Proposed demo outcome

Given an **authorized local sample API with an intentional performance bottleneck**, LoadPilot AI should:
1. Convert a developer goal into a structured, safety-checked test plan.
2. Run a bounded performance experiment.
3. Collect and preserve latency, throughput, error counts and diagnostic evidence.
4. Use **Meta Model API** to formulate a cited, uncertainty-aware hypothesis.
5. Compare the baseline with a controlled retest following a proposed optimization.

No arbitrary Internet-target load testing. No claim of an improvement without supporting measurements.

## Repository layout

```text
apps/
  api/      Fastify TypeScript API; health endpoint and protected AI plan route
  web/      Next.js interactive dashboard and private API gateway

docs/
  MVP.md           Scope and acceptance criteria
  ARCHITECTURE.md  Implemented components and trust boundaries
  META_MODEL_API.md Server-side Meta planner setup and security constraints
  EXPERIMENTS.md    Local benchmark and comparison walkthrough
  DIAGNOSTICS.md    Evidence-citing Meta AI diagnosis and independent verification
  DASHBOARD.md      Codespaces setup, app workflow and security boundaries
  GUIDED_UI.md      Visual demo introduction, scenario presets and manual testing
  LOCAL_APP_TESTING.md  Owner-controlled real HTTP application tests and safeguards
  REPEATABILITY.md Repeat trials, transparent thresholds and evidence export
  CONTROLLED_INVESTIGATION.md  Isolation of serialization vs processing delay
  AI_HYPOTHESES.md            Muse-guided follow-ups and evidence verification
  SUBMISSION.md    Hackathon project description and disclosure copy
  DEMO_SCRIPT.md   Three-minute recording storyboard and narration
  FINAL_CHECKLIST.md Local preflight, evidence and portal steps
HACKATHON_CONTRIBUTIONS.md  Evidence log and third-party disclosure
```

## Capacity Discovery v1 — measured local request-rate ceiling

The dashboard now includes an **explicitly authorized, deterministic Capacity Discovery** workflow against the same fixed, owner-consented `127.0.0.1` GET target. It runs up to three stages (3, 6, 10 request starts/s; 10 seconds each, 4 workers), halts on failure or insufficient evidence, supports cancellation and reports only the **highest passing tested stage** against configurable p95/error thresholds. At most 190 request starts are scheduled. Results are exportable as an unsigned JSON snapshot with recorded metrics and limitations. **No model calls occur automatically.** It cannot measure an exact breaking point, public production capacity or number of real users.

[Capacity Discovery instructions and limits](docs/CAPACITY_DISCOVERY.md)

## Test a real application over HTTP

**New:** LoadPilot can test a real owner-controlled API over localhost HTTP, not only its in-process synthetic demo. Configure one exact **GET** endpoint in the backend's private environment, provide explicit ownership consent, and measure two genuine HTTP runs before and after a software change. The dashboard exposes actual p95, throughput, error rate, a matched comparison, **Download HTTP evidence JSON**, and optional evidence-checked Meta analysis. The local HTTP export is an unsigned snapshot; the separate in-process repeat-trial export has a SHA-256 checksum, not a signature. No user-supplied Internet URLs, custom headers or POST traffic are accepted. See [Local App Testing](docs/LOCAL_APP_TESTING.md).

Fastest demonstration: `node apps/api/scripts/sample-owned-app.mjs` starts a separate shop HTTP service on `127.0.0.1:4100`, then follow [the configuration and comparison steps](docs/LOCAL_APP_TESTING.md). This is local authorized testing, **not remote production load testing**.

## Local development

Prerequisites: Node.js 20+ and pnpm 9+.

```bash
pnpm install
pnpm dev
```

- Web: http://localhost:3000 (requires a separate dashboard access key; [setup](docs/DASHBOARD.md))
- API health: http://localhost:4000/health
- API readiness: http://localhost:4000/ai/status
- AI plan proposal: POST http://localhost:4000/ai/plan (private bearer token required)
- Run local experiment: POST http://localhost:4000/experiments/run (private bearer token required)
- Retrieve history: GET http://localhost:4000/experiments
- Compare two runs: POST http://localhost:4000/experiments/compare
- Adjudicate completed pairs: POST http://localhost:4000/experiments/adjudicate (2–3 distinct pairs)
- Evaluate controlled factors: POST http://localhost:4000/investigations/controlled (3 completed matched variants)
- Propose a Muse-guided follow-up: POST http://localhost:4000/ai/hypotheses (paid model call, no execution)
- Reassess a user-run follow-up: POST http://localhost:4000/ai/reassess (paid model call, independent evidence check)
- Diagnose compatible runs: POST http://localhost:4000/ai/diagnose (private bearer token required)
- Run tests: `pnpm test`
- Typecheck: `pnpm typecheck`
- Read-only recording preflight: `cd apps/api && node --env-file=.env scripts/demo-preflight.mjs` (no Meta calls or experiments)

For local setup, configure `apps/api/.env` and run the Fastify server using `node --env-file=.env --import tsx src/server.ts` from `apps/api`. Configure `apps/web/.env.local` with **server-only** `LOADPILOT_BACKEND_TOKEN` (the API demo token) and a **different** `DASHBOARD_ACCESS_TOKEN` (minimum 24 characters), then run `pnpm dev` from `apps/web`. The web dashboard only uses a same-origin Next.js gateway and keeps secrets server-side. Follow the full [dashboard setup guide](docs/DASHBOARD.md). Never commit secrets or expose the demo backend publicly.

The model issues **proposals only**; deterministic runners execute either the bounded bundled in-process demo or the separately owner-consented, fixed loopback GET endpoint. Neither model nor browser can supply arbitrary Internet URLs. Run `node --env-file=.env scripts/demo-experiments.mjs` from `apps/api` to compare slow and optimized variants; add `--with-ai` to pay for one live Meta-generated plan, `--diagnose` to pay for an evidence-checked Meta finding, and/or `--repeat` to repeat the bounded demo twice and export a JSON evidence report without additional AI calls. Use `node --env-file=.env scripts/controlled-investigation.mjs` to run the two one-factor contrasts **without model credits**, or `node --env-file=.env scripts/ai-hypothesis-demo.mjs` to request a paid AI hypothesis, review its plan and explicitly authorize a bounded follow-up before a second paid AI reassessment. See [Controlled investigation](docs/CONTROLLED_INVESTIGATION.md), [Experiment runner](docs/EXPERIMENTS.md) and [AI diagnosis](docs/DIAGNOSTICS.md). The live Meta API connection was manually validated during development; CI uses mocked Meta responses. Avoid publishing this demo backend without production-grade authentication and quotas.

## Hackathon integrity

Only functionality created during the event will be demonstrated or presented as new. Existing personal-project code is not copied into this repository. Third-party libraries are listed in package manifests; see [HACKATHON_CONTRIBUTIONS.md](HACKATHON_CONTRIBUTIONS.md).

## First-time dashboard experience

The homepage now prioritizes **Test Your API**: an authorized local endpoint can be measured over real HTTP. Optional sample scenarios and a schematic request-to-evidence flow help first-time visitors understand how the evidence-based investigation works. Select a scenario, connect the private dashboard access key and run the actual sample experiments. The diagram displays actual measured p95 values only after completed runs; it does not invent demonstration results. See [Guided demo UI](docs/GUIDED_UI.md).

## Browser-level validation

GitHub Actions runs a **headless Chromium end-to-end test** of the real Next.js UI, private gateway, Fastify backend and bounded sample runner. AI output is injected as an explicit test fixture: **no Meta API credits are used** and screenshots from CI are **not live Muse Spark evidence**. The test exercises authentication, planning, two-run comparison, model diagnosis, repeat-trial JSON export/checksum, one-factor contrast, explicit follow-up approval and evidence review. See [Browser testing and live recording](docs/BROWSER_VALIDATION.md).

## Submission

Lead with **real owner-approved HTTP testing**, not the synthetic benchmark. See the [judge-friendly submission copy](docs/SUBMISSION.md) and [three-minute recording script](docs/DEMO_SCRIPT.md). The final video and official portal submission remain outstanding until verified.

The [submission copy](docs/SUBMISSION.md), [three-minute demonstration script](docs/DEMO_SCRIPT.md), and [final checklist](docs/FINAL_CHECKLIST.md) are prepared. **The video has not been recorded or uploaded and the official submission has not been made.** Confirm actual portal fields, judge access and deadlines before claiming submission.

- Team: **LoadPilot Labs** (working name)
- Track: **Indie Developer**
- Theme: **Push the Frontier**
- Public repository: this project
- Three-minute demo: _not recorded yet_
- Submission deadline: November 4, 2026, 9:00 PM US Eastern Time (November 5, 3:00 AM Cameroon time)
