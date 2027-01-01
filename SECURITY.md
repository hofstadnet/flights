# Security

## Reporting a security issue

Do not open a public issue. Use **Report a vulnerability** under this repository's **Security** tab, so only the
maintainers see the report. Describe what you found, how to reproduce it and what it affects. This is a personal
project, so replies may take a few days. The same contact is published at
https://flights.hofstad.net/.well-known/security.txt.

## Scope

- The site at https://flights.hofstad.net and the code in this repository.
- The Worker API under `/api/`, including the token-based `/api/v1/` and `/api/mcp`.
- The Cloudflare configuration in `infra/` and `wrangler.jsonc`.

## What is in place

- Cloudflare Access in front of the sign-in and the API under `/api/`, with Google as the only identity provider and
  a policy that admits any Google account. The Worker verifies the Access JWT (signature, issuer, audience, expiry) on
  every API request, and only lets in the owner and the people the shared account service (Konto) allows. If Konto
  fails or does not answer, only the owner gets in. `/api/v1/` and `/api/mcp` bypass Access and require a personal
  bearer token from Konto instead (old site tokens keep working for the owner until they expire, and tokens without an
  expiry are refused).
- Owner administration (club, registry, places, competitions, users) only works on the site's own address. Requests
  forwarded by the unified site carry `X-HN-App`, and the Worker refuses owner administration for them with 403
  (`src/appguard.js`). The one exception is `GET /api/v1/health`, which is open and only returns whether each scheduled job
  is ok, failed or late. The landing page, the privacy page and the app's static files are public and hold no user
  data.
- A strict Content-Security-Policy: scripts, styles and fonts from the site's own origin only, no inline code or
  style attributes, and Trusted Types with a default policy that sanitizes all HTML with DOMPurify. A separate `xml` policy, closed
  inside `security.js`, is used only to parse track files (KML, GPX) as XML documents that are never inserted.
- Third-party libraries are pinned npm packages served from the site itself, never from a CDN.
- Worker logs contain no IP addresses, user agents, query strings or request content.
- All changes to `main` go through a pull request with required checks. Actions are pinned to commit SHAs, npm
  packages are installed from the lockfile with install scripts disabled, and registry signatures are verified.
- Dependabot proposes updates monthly, at least 7 days after release (30 for npm majors). Patch and minor updates of GitHub
  Actions merge on their own when the required checks pass. npm packages, the OpenTofu provider and majors are merged by hand.
- `npm install` only picks versions released at least 7 days ago, for transitive dependencies too (`min-release-age` in
  `.npmrc`, from npm 11.10). Dependabot security updates do not wait. An urgent fix added by hand exempts only that
  package, with `--min-release-age-exclude=<package>` (from npm 11.17).
- `overrides` in `package.json` raises `ws` in `miniflare` (through `wrangler`), which itself requires an older version.
  It is a minimum version (`^`), so the lockfile can move on without changing it. It is removed once `miniflare`
  itself requires at least that version.
- CodeQL runs on pull requests and `main`, and OpenSSF Scorecard runs every week.
- Secrets live in GitHub environments limited to `main`, never in the code. Cloudflare changes from OpenTofu require
  approval in the `cloudflare` environment.
