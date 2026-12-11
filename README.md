# ABSOLUTE POLLING

A mobile-first, Neo-Brutalist public poll experience. The interface is a static HTML/CSS/JavaScript frontend; Supabase remains the authentication and data backend from the supplied MVP.

## What is included

- ABSOLUTE POLLING branding and the agreed visual direction: mostly Neo-Brutalist with a small retro accent.
- Two square, side-by-side candidate image cards (including on narrow mobile screens).
- Google sign-in through the existing Supabase Auth project.
- A guest can view the poll and public aggregate results without signing in.
- A guest clicking a candidate is sent to Google sign-in; the chosen candidate is carried through the redirect and shown for confirmation after sign-in.
- Signed-in users confirm their choice before the vote is submitted.
- One vote per account per poll continues to be enforced by the existing Supabase `submit_vote` RPC/database rules.
- Public percentages, total votes, and a moving leader ticker. Aggregate results refresh every 20 seconds while the page is visible.
- Existing privacy page retained and rebranded.

## Backend connections preserved

The frontend continues to use the same Supabase project and the same database objects/RPC calls found in the supplied MVP:

- `polls` — published polls.
- `poll_options` — the poll choices.
- `has_user_voted({ p_poll_id })` — authenticated vote-status check.
- `submit_vote({ p_poll_id, p_option_id })` — vote submission.
- `get_poll_results({ p_poll_id })` — aggregate result rows.

The browser uses only the existing Supabase publishable key in `supabase-config.js`. It must never contain a service-role/secret key. No direct client write to individual vote records has been added.

### Public-results backend requirement

The frontend calls the existing `get_poll_results` RPC while signed out so that the scoreboard can be public. The provided ZIP did not include database SQL or the Supabase project configuration, so the function's current anonymous permissions cannot be verified or changed here. In Supabase, make sure:

1. `get_poll_results` is executable by the `anon` and `authenticated` roles.
2. It returns aggregate counts and option labels only, never individual vote records or voter identifiers.
3. Published poll and option metadata can be read by anonymous visitors under the existing Row Level Security policies.

If the guest scoreboard shows “Public results are temporarily unavailable”, check the anonymous execute permission and the function's RLS-safe implementation. Do not expose the `votes` table directly to the browser to solve this.

## Run locally

Requires a modern browser and Python 3 (for the local static server).

```bash
py -m http.server 3000
```

Then open <http://localhost:3000>.

On systems where `py` is unavailable, use:

```bash
python -m http.server 3000
```

## Google OAuth / Supabase URL configuration

In Supabase Dashboard → Authentication → URL Configuration, add the local URL to the allowed redirect URLs:

- `http://localhost:3000/**`

After deployment, add the production site URL and its redirect pattern. Keep the Google OAuth redirect URI pointed at the Supabase callback URL shown under Authentication → Providers → Google. The login page uses the same OAuth provider and project as the original MVP.

## Deploy on Vercel

Import the folder as a static project. No framework build is required. `vercel.json` keeps the project as a static site with clean URLs.

## Candidate images and attribution

- George Washington: Gilbert Stuart portrait hosted on Wikimedia Commons; public-domain work.
- Thunchaththu Ezhuthachan: portrait by Rjwarrier, Wikimedia Commons, CC BY-SA 4.0. Attribution is included in the page footer and on the image card.

Images are loaded from Wikimedia's public image host; an internet connection is required to display them.
