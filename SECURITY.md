# Security and privacy

JARVIS is a read-only public website guide. It has no tools, credentials,
private-data access, code execution, URL browsing, or business-action capability.
The browser guide is the default and does not transmit typed questions.

Cloud-assisted chat is disabled by default. If enabled, a visitor must opt in;
the current typed message is sent to Cloudflare Workers AI after best-effort
sensitive-pattern screening in both browser and Worker. Do not submit personal,
financial, medical, or confidential information. These checks are not a
zero-PII guarantee or a safe channel for sensitive content. No chat or transcript
is intentionally persisted by this application.

Before enabling cloud chat publicly:

- Set an account-unique `CHAT_LIMITER` namespace and verify the binding works.
- Establish an independent spend/usage control. Cloudflare's per-location
  limiter is approximate and is not a global spend cap. Keep cloud chat disabled
  or gated until this is approved.
- Review Cloudflare account logging, retention, analytics, model, and privacy
  settings; test deployed static and API headers.
- Review public evidence for every claim and manually verify external links
  whose automated access is blocked.

Report a vulnerability privately to the repository maintainers. Do not include
sensitive personal information in a report.
