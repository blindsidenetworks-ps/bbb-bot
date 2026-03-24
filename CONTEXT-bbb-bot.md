# CONTEXT.md — bbb-bot

## Where this fits

bbb-bot is the lowest layer of the plugin-ai-participant system. It is a
TypeScript library that implements a headless BigBlueButton 3.0 client.

Full system architecture: see ARCHITECTURE.md in the project root or at
https://github.com/your-org/plugin-ai-participant (update this URL).

## Dependency position

```
plugin-ai-participant  (browser plugin)
        |
  bbb-ai-bot           (AI service)  ← imports this library
        |
    bbb-bot            ← YOU ARE HERE
        |
  BigBlueButton 3.0    (external)
```

## Single responsibility

bbb-bot knows how to be a BBB 3.0 user. That is all it does.

It joins a meeting via the BBB HTTP API, authenticates through the
bbb-graphql-middleware WebSocket, subscribes to chat message streams,
and sends chat messages. It has no AI, no persona, no opinions about
what the bot should say or when.

## What belongs here

- BBB HTTP API calls (/join, checksum generation)
- WebSocket connection to bbb-graphql-middleware (graphql-ws protocol)
- GraphQL subscriptions for chat messages (public and private)
- GraphQL mutations for sending messages (public and private)
- Session token lifecycle and keepalive
- Connection event emission (connected, disconnected, error)
- Message deduplication (filter own messages by userId)
- Outgoing message rate limiting

## What does NOT belong here

If you are about to add any of the following, stop. It belongs in bbb-ai-bot.

- LLM calls or AI provider integration
- Prompt building or context management
- Skill loading or persona configuration
- Decision logic about whether to respond
- Session registry or multi-session management
- Webhook receiver or HTTP server

## Consuming this library

```typescript
import { BotClient, ChatMessage } from 'bbb-bot'

const bot = new BotClient({
  bbbApiUrl: 'https://your-server/bigbluebutton/api',
  bbbSecret: 'your-secret',
  meetingId: 'meeting-123',
  botName: 'Prism',
  role: 'viewer'
})

await bot.join()

bot.onPublicMessage((msg: ChatMessage) => {
  // handle incoming public message
})

bot.onPrivateMessage((msg: ChatMessage) => {
  // handle incoming private message
})

await bot.sendPublicMessage('hello')
await bot.sendPrivateMessage(userId, 'hello privately')
await bot.leave()
```

## BBB 3.0 protocol notes

BBB 3.0 replaced Meteor/MongoDB with a GraphQL stack. The wire protocol
is entirely different from pre-3.0. None of the old Socket.io or DDP
protocol applies here.

Key services this library connects to:
- bbb-web (Java/Scala): HTTP API — /join, /create, checksum validation
- bbb-graphql-middleware (Go, port 8378, proxied by nginx): WebSocket
  endpoint. This is what the browser connects to. We connect to the same.
- bbb-graphql-server (Hasura, port 8085): query and subscription execution
- bbb-graphql-actions (Node.js, port 8093): mutation handling → Redis → Akka

We connect only to nginx (port 443). Everything else is internal to BBB.

## Join flow

1. Call /join with meetingID, fullName, password, checksum (SHA256)
2. Follow the redirect chain — response sets session cookie + auth token
3. Present session cookie + auth token in WebSocket connection_init message
4. Middleware validates token against Akka-apps and opens the session
5. Bot appears as a real user in the participant list

## GraphQL operations (confirmed from BBB 3.0 source)

All operation strings live as named constants in src/types.ts.
Do not inline them in method calls.
Confirm exact field names against BBB source before any changes:
  bigbluebutton-html5/imports/ui/core/graphql/

## Key constraints

- Minimum 1000ms between outgoing messages (configurable)
- Filter own messages using the bot's userId to prevent response loops
- Do not access Redis, Postgres, or Akka directly — ever
- Do not log message content — log event metadata only (messageId, userId)
