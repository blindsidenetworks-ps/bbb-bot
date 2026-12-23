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
 * GraphQL chat mutations (public and private messages) for the bot.
 *
 * @package   bbb-bot
 * @copyright 2026 onwards, Blindside Networks Inc
 * @license   https://www.gnu.org/licenses/lgpl-3.0.html GNU LGPL v3 or later
 * @author    Jesus Federico (jesus [at] blindsidenetworks [dt] com)
 */

import { GraphQLTransport } from './GraphQLTransport.js';
import {
  PUBLIC_CHAT_ID,
  CHAT_SEND_MESSAGE,
  CHAT_CREATE_WITH_USER,
} from './types.js';

interface ChatSendMessageResponse {
  chatSendMessage: boolean;
}

interface ChatCreateWithUserResponse {
  chatCreateWithUser: string;
}

export class ChatMutation {
  private readonly transport: GraphQLTransport;
  private readonly rateLimitMs: number;
  private lastSendTime: number = 0;
  private readonly privateChatIds: Map<string, string> = new Map();

  constructor(transport: GraphQLTransport, rateLimitMs: number = 1000) {
    this.transport = transport;
    this.rateLimitMs = rateLimitMs;
  }

  private async enforceRateLimit(): Promise<void> {
    const now = Date.now();
    const elapsed = now - this.lastSendTime;
    if (elapsed < this.rateLimitMs) {
      await new Promise((resolve) => setTimeout(resolve, this.rateLimitMs - elapsed));
    }
    this.lastSendTime = Date.now();
  }

  async sendPublicMessage(message: string): Promise<void> {
    await this.enforceRateLimit();

    await this.transport.mutate<ChatSendMessageResponse>(CHAT_SEND_MESSAGE, {
      chatId: PUBLIC_CHAT_ID,
      chatMessageInMarkdownFormat: message,
      replyToMessageId: null,
    });
  }

  async sendPrivateMessage(userId: string, message: string): Promise<void> {
    await this.enforceRateLimit();

    // Get or create private chat with user
    let chatId = this.privateChatIds.get(userId);
    if (!chatId) {
      chatId = await this.createPrivateChat(userId);
      this.privateChatIds.set(userId, chatId);
    }

    await this.transport.mutate<ChatSendMessageResponse>(CHAT_SEND_MESSAGE, {
      chatId,
      chatMessageInMarkdownFormat: message,
      replyToMessageId: null,
    });
  }

  async sendToChat(chatId: string, message: string): Promise<void> {
    await this.enforceRateLimit();

    await this.transport.mutate<ChatSendMessageResponse>(CHAT_SEND_MESSAGE, {
      chatId,
      chatMessageInMarkdownFormat: message,
      replyToMessageId: null,
    });
  }

  private async createPrivateChat(userId: string): Promise<string> {
    const result = await this.transport.mutate<ChatCreateWithUserResponse>(
      CHAT_CREATE_WITH_USER,
      { userId }
    );
    return result.chatCreateWithUser;
  }
}
