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
 * GraphQL chat subscriptions (public and private messages) for the bot.
 *
 * @package   bbb-bot
 * @copyright 2026 onwards, Blindside Networks Inc
 * @license   https://www.gnu.org/licenses/lgpl-3.0.html GNU LGPL v3 or later
 * @author    Jesus Federico (jesus [at] blindsidenetworks [dt] com)
 */

import { GraphQLTransport } from './GraphQLTransport.js';
import {
  ChatMessage,
  CHAT_MESSAGE_PUBLIC_STREAM,
  CHAT_MESSAGE_PRIVATE_STREAM,
} from './types.js';

interface PublicStreamResponse {
  chat_message_public_stream: ChatMessage[];
}

interface PrivateStreamResponse {
  chat_message_private_stream: ChatMessage[];
}

export class ChatSubscription {
  private readonly transport: GraphQLTransport;
  private readonly ownUserId: string;
  private publicUnsubscribe: (() => void) | null = null;
  private privateUnsubscribe: (() => void) | null = null;
  private readonly debug: boolean;

  // Store handlers for re-subscription after reconnect
  private publicHandler: ((message: ChatMessage) => void) | null = null;
  private publicErrorHandler: ((error: Error) => void) | null = null;
  private privateHandler: ((message: ChatMessage) => void) | null = null;
  private privateErrorHandler: ((error: Error) => void) | null = null;

  constructor(transport: GraphQLTransport, ownUserId: string) {
    this.transport = transport;
    this.ownUserId = ownUserId;
    this.debug = process.env.BBBBOT_DEBUG_SUBSCRIPTIONS === 'true';
  }

  subscribePublic(
    onMessage: (message: ChatMessage) => void,
    onError?: (error: Error) => void
  ): void {
    // Store handlers for re-subscription
    this.publicHandler = onMessage;
    this.publicErrorHandler = onError ?? null;

    const startTime = new Date().toISOString();
    if (this.debug) {
      console.debug(`[ChatSubscription] Subscribing to public chat from ${startTime}`);
    }

    this.publicUnsubscribe = this.transport.subscribe<PublicStreamResponse>(
      {
        operationName: 'Patched_chatMessagesPublic',
        query: CHAT_MESSAGE_PUBLIC_STREAM,
        variables: { createdAt: startTime },
      },
      (data) => {
        if (this.debug) {
          console.debug(`[ChatSubscription] Public data received: ${data.chat_message_public_stream.length} messages`);
        }
        for (const msg of data.chat_message_public_stream) {
          // Filter out own messages
          if (msg.senderId !== this.ownUserId) {
            if (this.debug) {
              console.debug(`[ChatSubscription] Public message from ${msg.senderName}: ${msg.message.substring(0, 50)}`);
            }
            onMessage(msg);
          }
        }
      },
      (error) => {
        console.error(`[ChatSubscription] Public subscription error:`, error.message);
        onError?.(error);
      }
    );
  }

  subscribePrivate(
    onMessage: (message: ChatMessage) => void,
    onError?: (error: Error) => void
  ): void {
    // Store handlers for re-subscription
    this.privateHandler = onMessage;
    this.privateErrorHandler = onError ?? null;

    const startTime = new Date().toISOString();
    if (this.debug) {
      console.debug(`[ChatSubscription] Subscribing to private chat from ${startTime}`);
    }

    this.privateUnsubscribe = this.transport.subscribe<PrivateStreamResponse>(
      {
        operationName: 'Patched_chatMessagesPrivate',
        query: CHAT_MESSAGE_PRIVATE_STREAM,
        variables: { createdAt: startTime },
      },
      (data) => {
        if (this.debug) {
          console.debug(`[ChatSubscription] Private data received: ${data.chat_message_private_stream.length} messages`);
        }
        for (const msg of data.chat_message_private_stream) {
          // Filter out own messages
          if (msg.senderId !== this.ownUserId) {
            if (this.debug) {
              console.debug(`[ChatSubscription] Private message from ${msg.senderName}: ${msg.message.substring(0, 50)}`);
            }
            onMessage(msg);
          }
        }
      },
      (error) => {
        console.error(`[ChatSubscription] Private subscription error:`, error.message);
        onError?.(error);
      }
    );
  }

  resubscribe(): void {
    console.debug('[ChatSubscription] Re-subscribing after reconnection');

    // Re-subscribe to public chat if handler was set
    if (this.publicHandler) {
      this.subscribePublic(this.publicHandler, this.publicErrorHandler ?? undefined);
    }

    // Re-subscribe to private chat if handler was set
    if (this.privateHandler) {
      this.subscribePrivate(this.privateHandler, this.privateErrorHandler ?? undefined);
    }
  }

  unsubscribeAll(): void {
    this.publicUnsubscribe?.();
    this.privateUnsubscribe?.();
    this.publicUnsubscribe = null;
    this.privateUnsubscribe = null;
  }
}
