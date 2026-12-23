/*
 * This file is part of bbb-bot - https://github.com/blindsidenetworks-ps/bbb-ai-participant
 *
 * bbb-bot is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Lesser General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * bbb-bot is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Lesser General Public License for more details.
 *
 * You should have received a copy of the GNU Lesser General Public License
 * along with bbb-bot.  If not, see <https://www.gnu.org/licenses/>.
 *
 * SPDX-License-Identifier: LGPL-3.0-or-later
 */

/**
 * Shared types of the bbb-bot library (configuration, session data, chat messages, events).
 *
 * @package   bbb-bot
 * @copyright 2026 onwards, Blindside Networks Inc
 * @license   https://www.gnu.org/licenses/lgpl-3.0.html GNU LGPL v3 or later
 * @author    Jesus Federico (jesus [at] blindsidenetworks [dt] com)
 */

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
    }
  }
`;
