# Confera

Video meetings in the browser, built on [LiveKit](https://livekit.com). Hosts sign up; guests join from a link with just a name.

**[Open the live site](https://confera-ji0k.onrender.com)**. It runs on a free plan, so the first visit can take up to a minute to load. Recording and password reset emails are not set up there; both work when you run Confera yourself.

![The home page: two discs that move together as you type a meeting code](docs/images/home.png)

![A three-person call with chat open](docs/images/call.png)

| Lobby | People and host controls | Phone |
|---|---|---|
| ![Lobby](docs/images/lobby.png) | ![People](docs/images/people.png) | ![Phone](docs/images/phone.png) |

## Features

- Video, audio and screen sharing, with light or strong background blur and an office background
- Live chat that late joiners can read from the start
- Host controls: mute, remove, record, end for everyone
- A waiting room: hosts can approve guests, and it turns on by itself after someone is removed
- Email confirmation and password reset
- A recording indicator for everyone, and downloads for the host
- Attendance history, correct even when someone just closes the tab
- Works on desktop and phone browsers

## How it works

```mermaid
flowchart LR
  B[Browser<br/>React] -- "/api (cookie session)" --> A[Express API]
  B <-- "audio, video, chat delivery" --> L[LiveKit server]
  A -- "tokens, moderation, chat broadcast" --> L
  L -- "signed webhooks" --> A
  A --> P[(PostgreSQL)]
  L --> E[LiveKit Egress] --> S[(Recordings)]
  A -- "download" --> S
```

Some decisions worth knowing:

- **Chat goes through the API, not between browsers.** The server knows who is sending, saves the message, then broadcasts it through LiveKit. Browsers have no permission to publish data, so nobody can pose as someone else.
- **Guests get a key for one meeting.** It is stored hashed, only opens that meeting's chat, and stops working when the host removes them.
- **The database prevents duplicate recordings.** A partial unique index allows one open recording per meeting, so simultaneous clicks can't start two.
- **Attendance comes from LiveKit webhooks.** Signatures are verified, and repeated or late events don't corrupt the data.
- **All LiveKit calls sit behind one interface** (`server/src/livekit.ts`), so API tests run without a media server.

## Run it locally

You need Node.js 22 or later and a LiveKit server. On Windows, put `livekit-server.exe` from the [LiveKit releases](https://github.com/livekit/livekit/releases) in `Livekit-server-windows/`; on macOS or Linux, [install it](https://docs.livekit.io/transport/self-hosting/local/).

```bash
npm install
cp .env.example .env
npm run livekit     # terminal 1
npm run dev         # terminal 2, then open http://localhost:5173
```

No database setup is needed: without `DATABASE_URL`, an embedded PostgreSQL stores data in `.data/`. Emails, such as password reset links, are printed in the terminal.

### Recording locally

The Record button needs LiveKit's recorder, which runs in [Docker](https://www.docker.com/products/docker-desktop/) together with Redis. With Docker running, use this in terminal 1 **instead of** `npm run livekit`:

```bash
npm run livekit:recording
```

Files are saved in `recordings/` and can be downloaded from the meeting's **Details** page.

## Tests

```bash
npm test                    # API and unit tests
npm run lint && npm run typecheck
npx playwright install chromium
npm run build && npm run test:e2e
```

The end-to-end tests put several real browsers in one call on a real LiveKit server. They check video, chat, moderation, attendance and phone layout. Set `TEST_DATABASE_URL` to also run the API tests that use a real PostgreSQL server; CI does this on every pull request.

## Deploy

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for LiveKit Cloud with a hosted app, or everything on your own server with Docker Compose.

## Project layout

```
server/   Express API; also serves the built web app
web/      React app (Vite)
e2e/      Playwright tests
infra/    Docker Compose, Caddy and local LiveKit config
```

## Security

- Passwords are hashed with scrypt; session, email-link and chat keys are stored only as hashes.
- Every host action is checked on the server. Guests' LiveKit passes last 10 minutes and carry no admin rights.
- Removing someone, or turning on guest approval, cancels every unused pass, so a spare one can't be used to slip back in.
- Sign-in, sign-up, email, joining, chat and meeting creation are rate limited.
- A strict Content Security Policy allows outside code from one folder only: the pinned background-effects library.

`server/test/security.test.ts` covers these rules.

## Known limits

- Meetings hold up to 100 people by default (`MAX_PARTICIPANTS`). The largest one tested had 51, on a single laptop; the real limit depends on the LiveKit server.
- An unconfirmed email address only shows a reminder; it doesn't block hosting.
- Sign-up says when an email already has an account, which lets someone check whether an address is registered.
- Rate limits are kept in memory, so they apply per server and reset when it restarts.
