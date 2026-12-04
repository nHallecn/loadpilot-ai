# Capacity Discovery v1 — authorized local HTTP capacity stages

## Scope and approval

Capacity Discovery uses the **same private, operator-configured literal `127.0.0.1` GET endpoint** as Test Your API. Do not target a system you do not own or have explicit written authorization to test. The server must have `LOADPILOT_APP_TEST_URL`, `LOADPILOT_APP_TEST_NAME` and `LOADPILOT_APP_TEST_CONSENT=I_OWN_THIS_LOCAL_API` set privately as described in [LOCAL_APP_TESTING.md](LOCAL_APP_TESTING.md).

The dashboard requires a separate manual click on **Authorize & run capacity discovery**. That one click explicitly authorizes a fixed maximum three-stage investigation. Merely connecting the dashboard, viewing target status or asking Meta a question **never executes traffic**. There are no arbitrary destinations, externally supplied URLs, redirects, custom headers, credentials, request bodies, state-changing methods, remote hosts, distributed workers or k6 integration.

## Fixed stage progression

| Stage | Requested starts/s | Planned duration | Maximum request starts | Workers |
| --- | ---: | ---: | ---: | ---: |
| 1 | 3 | 10 seconds | 30 | 4 |
| 2 | 6 | 10 seconds | 60 | 4 |
| 3 | 10 | 10 seconds | 100 | 4 |
| **Maximum** | — | **30 nominal seconds** | **190** | **4** |

A deterministic backend controller owns the *entire* authorization. The individual HTTP tests use the existing `runBoundedExperiment` scheduler and exact fixed owner-authorized GET target. Each request has a two-second timeout and cannot follow redirects. Cancellation aborts in-flight requests and prevents subsequent stages. During a capacity investigation, other local or synthetic performance experiments are rejected with HTTP 409; no intervening run is admitted between stages.

Stage progression happens only when the previous stage **passes**. A fail, cancellation or insufficient evidence terminates progression.

## Acceptance criteria

The dashboard defaults to **p95 < 500 ms** and **error rate < 1%**. Both are configurable before a run. The backend independently validates finite numeric thresholds (p95 1–5,000 ms, error rate 0.01–100%) and rejects extra fields or unauthorized requests.

The evaluation is intentionally conservative:

1. A cancelled stage is `cancelled`, never a pass.
2. Fewer than `max(10, ceil(0.8 × requestedRate × 10 seconds))` completed requests is `insufficient_evidence`, not a pass.
3. A sufficiently sampled completed stage is `pass` only when **both** measured p95 and error rate are strictly below the configured thresholds; otherwise `fail`.
4. The highest passing stage is reported only from actually completed passing stages. If all stages pass, the claim is: *This local endpoint passed the configured criteria up to 10 request starts/s in this test*. This does **not** estimate an exact failure point or number of real users.

A requested rate is the **request-start schedule**. Four workers bound concurrent in-flight requests; they are not four real users. One real user may make many requests over a session. Observed throughput can differ from the requested rate because of response time, generator contention, failures and timeouts. This prototype does not model realistic multi-endpoint sessions.

## API operations

All endpoints require the existing private backend bearer token. The public browser calls only the Next.js same-origin allowlisted gateway using its separate dashboard token.

- `POST /applications/capacity/run`: executes stages after explicit authorization.
- `GET /applications/capacity/status`: read-only progress and last result.
- `DELETE /applications/active`: cancellation shared with existing local application tests.

Approved request:

```json
{
  "targetId": "my-local-api",
  "authorization": "I_AUTHORIZE_LOCAL_CAPACITY_TEST",
  "thresholds": {
    "p95Ms": 500,
    "errorRatePercent": 1
  }
}
```

The request **cannot** specify a URL, HTTP method, port, rate schedule, worker count, or test length. Both the API and the gateway validate authorization; the API enforces the limits independently of the interface.

## Exported evidence and limitations

Click **Download capacity evidence JSON** after a run. The evidence includes the actual target **display name and path only** (no full URL), threshold settings, limits, timestamps, stage verdicts, reasons, measured p50/p95/p99, observed requests/s, error counts/rate, individual latency samples, total request count, conclusion and caveats.

History and the latest report are kept only in server memory. This is an unsigned snapshot, not a cryptographically authenticated or peer-reviewed capacity benchmark. Results may vary due to CPU contention, warm-up, timing, scheduling, and sample sizes. End-to-end wall time can slightly exceed 30 seconds while in-flight requests drain; 30 seconds is the nominal scheduled load window.

No Meta Model API calls are triggered by Capacity Discovery. The existing **separate, explicitly triggered** two-run AI diagnostic remains available elsewhere in the dashboard; it requires matching plans and cannot be used to fabricate a multi-stage capacity result.

## Validation

The API tests cover strict consent, unsafe input rejection, no-request invalid paths, strict thresholds, insufficient evidence, cancellation, run-level mutual exclusion, early failure stopping, cumulative request caps, and a successful three-stage local HTTP progression. Browser integration exercises the actual UI, private gateway, backend scheduler and JSON evidence export using the safe bundled Shop API; all model outputs in browser CI remain mock fixtures.

Follow-up production work requires independently validated remote staging ownership, SSRF/DNS/IP controls, durable audit logs, per-organization quotas, representative workload replay, and larger repeated trials.
