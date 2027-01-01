# Confera

Video meetings in the browser, built on [LiveKit](https://livekit.com). Hosts sign up; guests join from a link with just a name.

**[Open the live site](https://confera-ji0k.onrender.com)**. It runs on a free plan, so the first visit can take up to a minute to load. Password reset emails are not set up there yet; they work when you run Confera yourself.

![A call between a laptop and a phone, with chat](docs/images/call.gif)

| Before joining | People and host controls | On a phone |
|---|---|---|
| ![Lobby](docs/images/lobby.png) | ![People panel](docs/images/people.png) | ![A call on a phone](docs/images/phone.png) |

Join with a link, or type the meeting code on the home page. The two discs meet as the code is completed:

![Typing a meeting code on the home page](docs/images/home.gif)

## Features

- Join by link, or by a short meeting code shown at the top of every call
- Video, audio and screen sharing, with light or strong background blur and an office background
- Live chat that late joiners can read from the start
- Host controls: mute, remove, record, end for everyone
- A waiting room: hosts can approve guests, and it turns on by itself after someone is removed
- Email confirmation and password reset
- A recording indicator for everyone, and downloads for the host
- Attendance history, correct even when someone just closes the tab
- A same-room option, so two devices side by side don't echo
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

1. The host signs in and creates a meeting. The API saves it and returns a link and a code.
2. Someone joins. The API checks who they are, asks the host first if approval is on, and hands the browser a LiveKit pass that only opens that meeting.
3. The browser connects straight to LiveKit for video and sound. Media never passes through the API, so a small server is enough.
4. LiveKit tells the API who joined and left, using signed webhooks. That becomes the attendance list.

### What runs the live site

| Service | What it does | Why this one |
|---|---|---|
| [Render](https://render.com) | Runs the website and API as one container | Builds the `Dockerfile` and redeploys when `main` changes |
| [Neon](https://neon.tech) | PostgreSQL: accounts, meetings, chat and attendance | Managed PostgreSQL, in the same region as the API |
| [LiveKit Cloud](https://livekit.com) | Carries video and sound, and makes the recordings | Real-time media needs servers and open ports that web hosts don't offer |
| [Backblaze B2](https://www.backblaze.com/cloud-storage) | Stores the recorded MP4 files in a private bucket | Works with the S3 API, which LiveKit Cloud needs for saving files |
| [GitHub Actions](https://github.com/features/actions) | Runs the tests and builds the container | Checks every pull request and every change to `main` |

None of these are tied to the code: the app needs only a PostgreSQL address, a LiveKit server and, for recording, S3-compatible storage or a folder.

### How recording works

![Part of a recording made on the live site, on a laptop and a phone](docs/images/recording.gif)

1. The host clicks **Record**. The API checks that they are the host and asks LiveKit to start.
2. LiveKit's recorder, called Egress, joins the call as a hidden viewer and films the grid. Everyone sees a **Recording** label.
3. When the host stops, LiveKit saves the MP4 to the private bucket and tells the API it is ready.
4. The host downloads it from **Details** through a link that expires after 5 minutes.

**Docker is not needed to use the live site or to record there,** because LiveKit Cloud runs the recorder. The recorder needs Docker only when you run everything on your own computer. Render also uses the `Dockerfile`, but it builds that on its own servers.

### Design decisions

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

The end-to-end tests put several real browsers in one call on a real LiveKit server. They check video, chat, moderation, attendance, the Back button, same-room joining and phone layout. Set `TEST_DATABASE_URL` to also run the API tests that use a real PostgreSQL server; CI does this on every pull request.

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

## Problems solved

| Problem | How the cause was found | Fix |
|---|---|---|
| A call between a laptop and a phone howled loudly | The recording's sound was almost one pure tone that jumped between pitches. That is feedback: each microphone was picking up the other device's speaker, which browser echo cancelling can't remove. | A same-room option that joins with the microphone and meeting sound off, and a button to turn the sound off during a call |
| Local recordings showed "Recording" but made no file | LiveKit's logs showed the recorder joining but never connecting to the media. LiveKit only offered it `127.0.0.1`, which inside a container means the container itself. | LiveKit now also offers its internal network address |
| On the live site, all visitors shared one sign-in limit | The rate limit headers showed the same key for different visitors, and it matched a Render proxy's address | The app now trusts the right number of proxies, so it sees each visitor's own address |
| A removed guest could keep a spare pass | An attack script joined twice, was removed once, and could still read the chat | Removing someone cancels every guest pass that isn't in use |

## Using the live site

Two things to know, both caused by the free hosting plan:

| Problem | Why it happens | How to handle it |
|---|---|---|
| The first visit can take up to a minute | Render's free plan [puts the site to sleep](https://render.com/docs/free) after 15 minutes without visitors | Open the site a few minutes before a call or demo. A paid plan keeps it awake. |
| Forgotten passwords can't be reset yet | Password reset is built and tested, but the live site has no email service connected. Render's free plan also blocks the usual email ports (25, 465 and 587). | Keep your password somewhere safe. To turn resets on, set `SMTP_URL` and `MAIL_FROM` using an email provider that offers another port, such as 2525. |

## Known limits

- Meetings hold up to 100 people by default (`MAX_PARTICIPANTS`). The largest one tested had 51, on a single laptop; the real limit depends on the LiveKit server.
- Recording on the live site stops when LiveKit's free monthly minutes run out.
- Two devices in the same room will howl unless one has both its microphone and the meeting sound off. Browsers can only cancel the echo of their own speaker.
- An unconfirmed email address only shows a reminder; it doesn't block hosting.
- Sign-up says when an email already has an account, which lets someone check whether an address is registered.
- Rate limits are kept in memory, so they apply per server and reset when it restarts.
