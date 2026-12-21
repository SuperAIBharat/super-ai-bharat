# Super AI Bharat

Official portfolio site for Super AI Bharat and JARVIS, its read-only public
website guide. The site is static-first: project information remains visible
without JavaScript, and the guide answers from a bundled public knowledge file.
Optional Cloudflare Workers AI chat is disabled by default.

## Requirements and local development

Use Node.js 24 LTS and npm 11. From the repository root:

```sh
npm ci
npm run dev
npm run check
```

`npm run dev` starts Wrangler's local Worker and static asset server.
`npm run check` runs TypeScript validation and the mocked unit suite.
`npm run test:e2e` runs the browser smoke tests (install Chromium first with
`npx playwright install chromium`). Inference and rate limiting are mocked in
CI; real provider smoke tests are manual on staging only. No CI test calls live
inference.

Wrangler's Workers AI binding connects to remote resources even during local
development. `ENABLE_CLOUD_CHAT` is false by default; keep it false locally
unless you intentionally want to exercise the provider and accept its usage.

## Updating public facts

Edit `public/assets/knowledge.json` to add or change assistant facts. Every
source ID must be unique and point to a known source record. Keep descriptions
public, concise, and evidence-backed; never add credentials, private data,
unpublished evidence, or secrets. The portfolio's primary content also appears
in `public/index.html`, so update that semantic static content alongside the
knowledge file.

Claims marked `founder-reported` remain that way until supporting evidence is
reviewed and attached. The Startup India BHASKAR registry ID is not a separate
DPIIT recognition or government endorsement. The NCFE challenge URL is a
challenge reference, not proof of placement. External URLs are flagged for
manual review when a crawler cannot verify them; verify all links before
release.

Nagarik Shield intentionally has a hidden, pending content record in the
knowledge base and is not shown as a project or demo. Publish it only after the
owner provides a confirmed description and artifact URL, evidence is reviewed,
and the record's `contentStatus`, `visible`, description, and `sourceIds` are
updated. Add the supported facts to the static portfolio at the same time.

## Cloudflare deployment

1. In Cloudflare, connect the selected GitHub repository to **Workers Builds**,
   select `main`, and configure the build/deploy command to run from the
   repository root. This project deploys with `npm ci` followed by
   `npm run deploy`; do not add a second automatic deployment workflow.
2. Set `ENABLE_CLOUD_CHAT=false` for staging previews. Check the portfolio,
   mobile/keyboard behavior, privacy notice, API responses, and deployed static
   and API security headers.
3. Keep cloud chat disabled until the owner approves a cost-control plan and
   privacy settings. To enable it, configure the Workers AI binding, set an
   account-unique `CHAT_LIMITER` namespace in `wrangler.toml`, review the
   approximate per-location limit, and add an independent spend/usage control.
   Then set `ENABLE_CLOUD_CHAT=true` and deploy. Cloudflare's limiter is not a
   global spend cap. Review account logging, retention, analytics, model, and
   provider settings before public use.
4. The visitor must separately opt in on the page. Only the current approved
   typed message is sent; audio and chat history are never sent. Sensitive
   pattern screening is best effort, not a guarantee.

Disable inference by setting `ENABLE_CLOUD_CHAT=false` and deploying; the
static site and browser guide remain available. Roll back by selecting the
previous known-good deployment in Cloudflare's deployment controls and
confirming its static and API behavior.

## Architecture

- `public/`: semantic static site, local styles/scripts, and public knowledge.
- `src/`: TypeScript Worker, strict chat boundary, knowledge validation, prompt.
- `tests/`: mocked Worker and knowledge tests plus Playwright smoke tests.
- `wrangler.toml`: Workers Static Assets, AI binding, and documented limiter.

The enterprise diagram is a reference design, not proof every project
implements it. The website guide does not inherit the enterprise architecture's
PII controls. Deployment considerations include the UAE Personal Data
Protection Law, relevant GCC jurisdictions, and EU GDPR where applicable;
implementation controls do not establish certification or blanket compliance.
