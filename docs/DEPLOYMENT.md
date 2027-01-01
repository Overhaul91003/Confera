# Deploying Confera

## Option 1: LiveKit Cloud and a hosted app

Good for a public demo: there is no media server to run. Check each provider's current free plan before you start.

1. **LiveKit Cloud:** create a project at [cloud.livekit.io](https://cloud.livekit.io). Copy its URL (`wss://….livekit.cloud`), API key and API secret.
2. **Database:** create a PostgreSQL database, for example on [Neon](https://neon.tech), and copy its connection string.
3. **App:** push this repository to GitHub. In [Render](https://render.com), choose **New > Blueprint** and select it. `render.yaml` asks for:

   | Setting | Value |
   |---|---|
   | `APP_URL` | the app's own address, such as `https://confera.onrender.com` |
   | `DATABASE_URL` | from step 2 |
   | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | from step 1 |

4. **Webhook:** in the LiveKit project settings, add a webhook to `https://<your app>/api/livekit/webhook`, signed with the same API key. Attendance stays empty without it.
5. **Recording (optional):** create a private bucket on S3-compatible storage such as Backblaze B2 or Cloudflare R2, with a key that can read and write only that bucket. Then set `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`. LiveKit Cloud can't save recordings anywhere else. `S3_ENDPOINT` must start with `https://`.
6. **Email (needed for password reset):** set `SMTP_URL` (for example `smtps://user:password@smtp.example.com`) and `MAIL_FROM` from any email provider. Render's free plan blocks ports 25, 465 and 587, so use a provider that offers another port, such as 2525. Without this, people can't reset their passwords.

If `APP_URL` doesn't exactly match the address in the browser, sign-in fails with "Cross-origin request refused".

## Option 2: Your own server

You need a Linux server with Docker and two DNS names pointing at it, one for the app and one for LiveKit. Recording needs about 4 CPUs and 4 GB of memory.

1. Open ports 80 and 443 (TCP), 7881 (TCP) and 7882 (UDP).
2. Copy `infra/.env.example` to `infra/.env` and fill it in.
3. Start everything:

   ```bash
   docker compose -f infra/docker-compose.yml up -d --build
   ```

Caddy gets the HTTPS certificates. Recordings are kept in the `recordings` volume, and webhooks are already configured.

Before relying on it, pin the `livekit/livekit-server` and `livekit/egress` images to a version, and back up the `postgres-data` and `recordings` volumes. People on networks that block UDP fall back to TCP port 7881; very strict company networks may also need [TURN over TLS](https://docs.livekit.io/transport/self-hosting/deployment/).

## Checks after deploying

- `/healthz` returns `{"status":"ok"}`.
- Two devices on different networks can see and hear each other.
- After both leave, the meeting's **Details** page shows both people with leave times.
- If recording is set up, a short recording reaches **Ready** and downloads.
