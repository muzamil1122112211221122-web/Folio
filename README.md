# Blinga Pages

A minimalist, modern living encyclopedia reader powered by Wikipedia knowledge, with reader profiles, stories, direct messaging, media/voice notes, GIFs, and WebRTC audio/video calling.

## Tech Stack

- **Frontend:** React 19, Vite 8, Tailwind CSS v4, TypeScript
- **Server:** Express 4 (`server.ts`) for serving the app and proxying `/api/giphy/*`
- **Backend / Realtime / Storage:** Supabase (Auth, Postgres, Realtime, Storage)
- **Calling:** WebRTC with STUN/TURN (`VITE_TURN_*`)

## Environment Variables (Required for Deployment)

Configure these in your hosting platform's **Environment Variables** / **Secrets** settings (do **not** commit real secret values to Git):

| Variable | Scope | Description |
| --- | --- | --- |
| `GIPHY_API_KEY` | Server | GIPHY API key used by `/api/giphy/trending` and `/api/giphy/search` |
| `VITE_SUPABASE_URL` | Client | Your Supabase Project URL (`https://<project-ref>.supabase.co`) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Client | Your Supabase anon / publishable key |
| `VITE_TURN_URLS` | Client | Comma-separated TURN server URLs (e.g. `turn:global.relay.metered.ca:80,turn:global.relay.metered.ca:80?transport=tcp,turn:global.relay.metered.ca:443,turns:global.relay.metered.ca:443?transport=tcp`) |
| `VITE_TURN_USERNAME` | Client | TURN server username |
| `VITE_TURN_CREDENTIAL` | Client | TURN server credential / password |

> **Security note:** Never put `SUPABASE_SECRET_KEY` in client code, `README.md`, or Git. This app does not require `SUPABASE_SECRET_KEY` at runtime.

## Database Setup (Supabase)

Run the SQL schema once in your Supabase Dashboard (**SQL Editor**):

- File: `supabase/schema.sql`

This creates the required tables (`profiles`, `saved_articles`, `friend_requests`, `follows`, `chats`, `messages`, `message_reactions`, `story_activity`, `message_deletions`), Realtime publication entries, and hardened `chat-media` Storage policies.

## Local Development & Build

```bash
npm install
npm run dev      # Starts Express + Vite dev server on port 3000
npm run lint     # Runs TypeScript type-check (tsc --noEmit)
npm run build    # Builds production frontend into dist/
npm start        # Runs server.ts in production (Node 22+)
```

## Notes for v0 / Vercel Deployment

- Add all variables listed in **Environment Variables** above to your project settings before deploying.
- Make sure `NODE_ENV=production` is set when running `npm start` so Express serves the built `dist/` bundle alongside `/api/giphy/*`.
- Use Node.js 22+ (required for running `node server.ts` directly) or run `tsx server.ts`.
