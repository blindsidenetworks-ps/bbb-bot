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
