# ABSOLUTE POLLING

A mobile-first, Neo-Brutalist public poll experience. The frontend is static HTML, CSS and JavaScript. Supabase provides authentication and the voting database.

## Product

- One poll: **Who do you vote for?**
- Exactly two choices: **Washington** and **Ezhuthachan**.
- Guests can view the poll and public aggregate results.
- A guest selecting a candidate is sent to Google sign-in; the selected option is carried through the redirect and shown for confirmation.
- A vote is submitted only after the signed-in user confirms.
- One vote per account is enforced by the database unique constraint and `submit_vote` RPC.
- Public aggregate results refresh every 20 seconds while the page is visible.
- Closed polls show final results and do not accept new votes.
- Individual vote records and voter identities are never shown publicly.

## Supabase project

The frontend uses the existing project:

- Project URL: `https://kghjfmjesteazykhiglw.supabase.co`
- Project ref: `kghjfmjesteazykhiglw`
- Public browser key is stored in `supabase-config.js`.

Only a Supabase publishable key belongs in browser code. Never add a service-role key or Supabase secret key to this repository or any browser-visible environment variable.

Existing database objects used by the application:

- `polls`, `poll_options`, `profiles`, `votes`
- `has_user_voted(p_poll_id)`
- `submit_vote(p_poll_id, p_option_id)`
- `poll_public_results` — aggregate-only rows readable by public visitors under RLS.

The guest scoreboard reads only `poll_public_results`. It does not call the authenticated-only `get_poll_results` function and does not read `votes`. The aggregate table contains option labels and counts only. A private-schema trigger function updates the aggregate after a successful vote insert. Do not grant anon access to `votes` or loosen its RLS.

The production aggregate-results setup is documented in `database/public-results.sql`.

## Google OAuth configuration

In Supabase Dashboard → Authentication → URL Configuration:

- Set the Site URL to `https://absolute-polling.pages.dev` if this is the canonical production site.
- Add `https://absolute-polling.pages.dev/**` to Redirect URLs.
- For local testing only, add `http://localhost:3000/**`.

In Google Cloud OAuth settings:

- Authorized JavaScript origin: `https://absolute-polling.pages.dev`
- Authorized redirect URI: `https://kghjfmjesteazykhiglw.supabase.co/auth/v1/callback`

The Google OAuth Client ID and Client Secret must be configured in Supabase Dashboard → Authentication → Providers → Google. Never place the Client Secret in frontend code, GitHub, or Cloudflare browser-visible variables. If the secret has ever been exposed, rotate it.

## Cloudflare Pages deployment

This is a static site:

- Build command: leave blank.
- Build output directory: `/` (repository root, depending on the Pages UI use `.`).
- No framework preset is required.
- If Cloudflare Pages is connected to this GitHub repository and branch, new commits to that branch trigger deployments.

The privacy page is served from `/privacy/` via `privacy/index.html`.

## Local testing

Run a static server from the repository root:

```bash
python -m http.server 3000
```

Open `http://localhost:3000`.

## Image credits

- George Washington — Gilbert Stuart portrait hosted on Wikimedia Commons; public-domain work.
- Thunchaththu Ezhuthachan — portrait by Rjwarrier, Wikimedia Commons, CC BY-SA 4.0. Attribution is included on the page.
