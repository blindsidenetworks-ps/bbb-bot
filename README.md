# bbb-bot

A TypeScript library that implements a headless [BigBlueButton](https://bigbluebutton.org/) 3.0 and 4.0 client for chat. It joins a BBB meeting as a named user, subscribes to public and private chat messages, and sends chat messages — exactly as the browser HTML5 client does, but without a UI.

This library has **no AI in it**. It is a pure BBB 3.0 protocol client. AI or persona logic belongs in a separate component that imports this.

---

## How it works

BBB 3.0 replaced the legacy Meteor/MongoDB stack with a GraphQL layer. bbb-bot replicates the full HTML5 client join sequence:

1. Calls the BBB HTTP API `/join` with a SHA-256-signed checksum to obtain an `auth_token`, `session_token`, and HTTP session cookie.
2. Primes the HTML5 session by fetching the `/html5client/` page (required to establish a valid server-side session).
3. Reads the `graphqlWebsocketUrl` from the BBB API index response.
4. Opens a WebSocket to `bbb-graphql-middleware` using the `graphql-transport-ws` protocol, authenticating via `connection_init` headers (`X-Session-Token`, `X-ClientSessionUUID`, `X-ClientType`, `X-ClientIsMobile`) and the HTTP session cookie.
5. Calls the `userJoinMeeting` GraphQL mutation with the `auth_token` to register the bot as a meeting participant.
6. Waits for BBB's Akka-apps to issue a `ForceUserGraphqlReconnectionSysMsg` (which refreshes the Hasura session to the `bbb_client` role), then registers streaming GraphQL subscriptions for public and private chat.
7. Responds to incoming messages and sends outgoing messages via GraphQL mutations.

---

## Requirements

- **Node.js 20 LTS** or later
- A running **BigBlueButton 3.0 or 4.0** server (not compatible with BBB 2.x)
- The BBB server's **shared secret** (found in `/etc/bigbluebutton/bbb-web.properties` as `securitySalt`, or via `bbb-conf --secret`)
- A **meeting must already exist** before the bot joins — create one via the BBB HTTP API or through Greenlight/Moodle

---

## Installation

bbb-bot is published on npm:

```bash
npm install bbb-bot
```

The package holds the compiled JavaScript (`dist/`) and its type declarations. It needs Node.js 20
or later and nothing else on the system.

### From source

```bash
npm ci
npm run build
```

`npm pack` builds `dist/` first and writes `bbb-bot-<version>.tgz`, which installs like the
published package (`npm install ./bbb-bot-<version>.tgz`).

### Production helper script

`deploy.sh` builds the library and copies it to `/usr/local/bbb-ai-participant/bbb-bot`, the
layout older bbb-ai-participant deployments expect. New consumers install it from npm instead.

```bash
./deploy.sh          # or ./deploy.sh --reset for a clean install
```

### Releases

CI (`.github/workflows/npm.yml`) typechecks, packs and smoke-tests the package on every push and
pull request. A `v*` tag also publishes it to npm, after checking that the tag equals
`v<package.json version>`. To release:

1. Set `version` in `package.json` (for example `0.2.0-2`) and add the changes to `CHANGES.md`.
2. Push `main`, then push the tag: `git tag v0.2.0-2 && git push origin v0.2.0-2`.

Versions such as `0.2.0-1` are prereleases to npm; CI publishes every release under the `latest`
dist-tag, so `npm install bbb-bot` gets the newest one. Publishing needs the repository secret
`NPM_TOKEN` (an npm automation token for the `bbb-bot` package).

---

## Configuration

Create an `.env` file (see `examples/.env` for a template):

```dotenv
BBB_API_URL=https://your-bbb-server/bigbluebutton/api
BBB_SECRET=your-shared-secret
BBB_MEETING_ID=your-meeting-id
BBB_BOT_ROLE=moderator
```

| Variable | Description |
|---|---|
| `BBB_API_URL` | Full URL to the BBB HTTP API, e.g. `https://bbb.example.com/bigbluebutton/api` |
| `BBB_SECRET` | BBB shared secret used to sign API checksums |
| `BBB_MEETING_ID` | The `meetingID` of the meeting to join (the external ID, not the internal one) |
| `BBB_BOT_ROLE` | `moderator` or `viewer`. Use `moderator` to bypass the guest lobby |

> **Important:** Use `BBB_BOT_ROLE=moderator` if you don't want the bot to wait in the guest anteroom for approval. A moderator bot joins immediately.

---

## Usage

```typescript
import { BotClient } from 'bbb-bot';

const bot = new BotClient({
  bbbApiUrl: 'https://your-bbb-server/bigbluebutton/api',
  bbbSecret: 'your-shared-secret',
  meetingId: 'meeting-id-123',
  botName: 'MyBot',
  role: 'moderator',        // 'viewer' | 'moderator'
  sendRateLimitMs: 1000,    // minimum ms between outgoing messages (default: 1000)
  debug: false,             // enable verbose debug logging (default: false)
});

// Events
bot.on('connected', () => console.log('Bot joined'));
bot.on('disconnected', () => console.log('Bot disconnected'));
bot.on('error', (err) => console.error('Error:', err.message));

// Subscribe to chat
bot.onPublicMessage(async (msg) => {
  console.log(`[${msg.senderName}]: ${msg.message}`);
  if (msg.message.toLowerCase() === 'ping') {
    await bot.sendPublicMessage('pong');
  }
});

bot.onPrivateMessage(async (msg) => {
  await bot.sendPrivateMessage(msg.senderId, 'pong');
});

// Join and run
await bot.join();

// Graceful shutdown
process.on('SIGINT', async () => {
  await bot.leave();
  process.exit(0);
});
```

Run the example:

```bash
npm run example
```

---

## API

### `new BotClient(config: BotConfig)`

| Field | Type | Required | Description |
|---|---|---|---|
| `bbbApiUrl` | `string` | ✓ | BBB HTTP API base URL |
| `bbbSecret` | `string` | ✓ | BBB shared secret |
| `meetingId` | `string` | ✓ | Meeting external ID |
| `botName` | `string` | ✓ | Display name shown in the participants list |
| `role` | `'viewer' \| 'moderator'` | | Default: `'viewer'` |
| `sendRateLimitMs` | `number` | | Minimum ms between sends. Default: `1000` |
| `debug` | `boolean` | | Log join flow details. Default: `false` |

### Methods

| Method | Description |
|---|---|
| `bot.join()` | Executes the full join flow. Resolves when subscriptions are active. |
| `bot.leave()` | Unsubscribes, closes the WebSocket, and logs out. |
| `bot.onPublicMessage(handler)` | Register a handler for incoming public chat messages. |
| `bot.onPrivateMessage(handler)` | Register a handler for incoming private chat messages. |
| `bot.sendPublicMessage(text)` | Send a message to the public chat. |
| `bot.sendPrivateMessage(userId, text)` | Send a private message to a specific user. |

### `ChatMessage` shape

```typescript
interface ChatMessage {
  messageId: string;
  chatId: string;
  message: string;
  senderId: string;      // BBB user ID of the sender
  senderName: string;
  senderRole: string;
  messageType: string;
  createdAt: string;     // ISO 8601 timestamp
  messageMetadata: string | null;
}
```

---

## Integration test

The ping-pong test joins as a named bot, listens for the word `ping` in the public chat, and replies `pong`. It exits 0 on success and 1 on timeout.

```bash
npm test
```

With a meeting open, send `ping` in the public chat. The bot will reply `pong` and exit.

---

## BBB server prerequisites

No server-side modifications are required. bbb-bot uses only the public BBB HTTP API and the standard `bbb-graphql-middleware` WebSocket endpoint that the browser HTML5 client already uses.

The following standard BBB services must be running and reachable:

| Service | Default port | Purpose |
|---|---|---|
| `bbb-web` (Grails) | 8090 (behind nginx) | HTTP API `/join`, session management |
| `bbb-graphql-middleware` | 8378 (proxied as `/graphql`) | GraphQL WebSocket endpoint |
| `bbb-graphql-server` (Hasura) | 8085 | GraphQL query/subscription execution |
| `bbb-graphql-actions` | 8093 | Mutation routing (chat send, join) |
| Akka-apps (Apache Pekko) | internal | Meeting state, auth token validation |

The bot connects to nginx at the standard HTTPS/WSS port. No direct access to internal ports is needed.

### nginx

The BBB default nginx config already proxies:
- `/bigbluebutton/api` → `bbb-web`
- `/graphql` → `bbb-graphql-middleware`
- `/html5client/` → the HTML5 static assets

No nginx changes are required.

### Firewall / network

The machine running bbb-bot must be able to reach the BBB server on ports 443 (HTTPS + WSS). No inbound ports need to be opened on the bot host.

### Guest policy

If the meeting has `guestPolicy=ALWAYS_ACCEPT` or the bot joins as `moderator`, it enters immediately. If the meeting has `guestPolicy=ASK_MODERATOR`, a viewer-role bot will wait in the anteroom until a human moderator approves it. Set `BBB_BOT_ROLE=moderator` to avoid this.

---

## Project structure

```
src/
  index.ts              — public exports
  BotClient.ts          — main class, public API
  BBBApiClient.ts       — HTTP API: /join, checksum generation, session priming
  GraphQLTransport.ts   — graphql-ws wrapper: connect, subscribe, mutate
  ChatSubscription.ts   — streaming subscriptions for public and private chat
  ChatMutation.ts       — send messages with rate limiting
  SessionManager.ts     — keepalive and logout
  types.ts              — shared types and GraphQL operation constants
tests/
  ping-pong.ts          — integration test
examples/
  basic.ts              — minimal working example
  .env                  — environment configuration template
```

---

## License

LGPL-3.0-or-later, the same license family as BigBlueButton. See [LICENSE](LICENSE).

Releases before this change were published under the MIT license; those copies remain available under MIT.
