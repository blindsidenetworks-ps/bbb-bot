// Bot configuration
export interface BotConfig {
  bbbApiUrl: string;
  bbbSecret: string;
  meetingId: string;
  botName: string;
  role?: 'viewer' | 'moderator';
  sendRateLimitMs?: number;
  debug?: boolean;
}

// Session data returned from /join flow
export interface SessionData {
  sessionToken: string;
  authToken: string | null;
  meetingId: string;
  visitorId: string | null;
  graphqlUrl: string;
  logoutUrl: string;
  cookieHeader: string | null;
}

// Chat message received from subscriptions
export interface ChatMessage {
  messageId: string;
  chatId: string;
  message: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  messageType: string;
  createdAt: string;
  messageMetadata: string | null;
}

// Events emitted by BotClient
export type BotEventMap = {
  connected: [];
  disconnected: [];
  publicMessage: [ChatMessage];
  privateMessage: [ChatMessage];
  error: [Error];
};

// Public chat ID constant
export const PUBLIC_CHAT_ID = 'MAIN-PUBLIC-GROUP-CHAT';

// GraphQL Operations

export const CHAT_MESSAGE_PUBLIC_STREAM = `
  subscription Patched_chatMessagesPublic($createdAt: timestamptz!) {
    chat_message_public_stream(
      cursor: { initial_value: { createdAt: $createdAt }, ordering: ASC },
      batch_size: 10
    ) {
      chatId
      createdAt
      message
      messageId
      messageMetadata
      messageType
      senderName
      senderRole
      senderId
    }
  }
`;

export const CHAT_MESSAGE_PRIVATE_STREAM = `
  subscription Patched_chatMessagesPrivate($createdAt: timestamptz!) {
    chat_message_private_stream(
      cursor: { initial_value: { createdAt: $createdAt }, ordering: ASC },
      batch_size: 10
    ) {
      chatId
      createdAt
      message
      messageId
      messageMetadata
      messageType
      senderName
      senderRole
      senderId
    }
  }
`;

export const CHAT_SEND_MESSAGE = `
  mutation ChatSendMessage($chatId: String!, $chatMessageInMarkdownFormat: String!, $replyToMessageId: String) {
    chatSendMessage(
      chatId: $chatId,
      chatMessageInMarkdownFormat: $chatMessageInMarkdownFormat,
      replyToMessageId: $replyToMessageId
    )
  }
`;

export const CHAT_CREATE_WITH_USER = `
  mutation ChatCreateWithUser($userId: String!) {
    chatCreateWithUser(userId: $userId)
  }
`;

export const USER_JOIN_MEETING = `
  mutation UserJoin($authToken: String!, $clientType: String!, $clientIsMobile: Boolean!) {
    userJoinMeeting(
      authToken: $authToken,
      clientType: $clientType,
      clientIsMobile: $clientIsMobile,
    )
  }
`;

export const USER_SET_CONNECTION_ALIVE = `
  mutation UpdateConnectionAliveAt($serverRequestId: String!, $clientSessionUUID: String!, $networkRttInMs: Float!, $applicationRttInMs: Float, $traceLog: String) {
    userSetConnectionAlive(
      serverRequestId: $serverRequestId
      clientSessionUUID: $clientSessionUUID
      networkRttInMs: $networkRttInMs
      applicationRttInMs: $applicationRttInMs
      traceLog: $traceLog
    )
  }
`;

export const CURRENT_USER_MINIMAL_SUBSCRIPTION = `
  subscription userCurrentSubscription {
    user_current {
      authToken
      userId
      joined
      currentlyInMeeting
    }
  }
`;

export const USER_SET_PRESENTER = `
  mutation UserSetPresenter($userId: String!) {
    userSetPresenter(userId: $userId)
  }
`;

export const USERS_SUBSCRIPTION = `
  subscription UsersSubscription {
    user {
      userId
      name
      role
      presenter
      joined
      credentials {
        userId
      }
    }
  }
`;
