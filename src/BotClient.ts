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
 * Headless BigBlueButton client that joins a meeting and exchanges chat messages as a bot.
 *
 * @package   bbb-bot
 * @copyright 2026 onwards, Blindside Networks Inc
 * @license   https://www.gnu.org/licenses/lgpl-3.0.html GNU LGPL v3 or later
 * @author    Jesus Federico (jesus [at] blindsidenetworks [dt] com)
 */

import { EventEmitter } from 'events';
import { BBBApiClient } from './BBBApiClient.js';
import { GraphQLTransport } from './GraphQLTransport.js';
import { ChatSubscription } from './ChatSubscription.js';
import { ChatMutation } from './ChatMutation.js';
import { SessionManager } from './SessionManager.js';
import {
    BotConfig,
    ChatMessage,
    BotEventMap,
    USER_JOIN_MEETING,
    USER_SET_CONNECTION_ALIVE,
    USER_SET_PRESENTER,
    USERS_SUBSCRIPTION,
} from './types.js';

interface UserJoinMeetingResponse {
    userJoinMeeting: boolean;
}

export interface BotClient {
    on<K extends keyof BotEventMap>(event: K, listener: (...args: BotEventMap[K]) => void): this;
    emit<K extends keyof BotEventMap>(event: K, ...args: BotEventMap[K]): boolean;
}

export class BotClient extends EventEmitter {
    private readonly config: BotConfig;
    private readonly apiClient: BBBApiClient;
    private transport: GraphQLTransport | null = null;
    private sessionManager: SessionManager | null = null;
    private chatSubscription: ChatSubscription | null = null;
    private chatMutation: ChatMutation | null = null;
    private userId: string | null = null;
    private initialSetupComplete: boolean = false;
    private presenterAssigned = false;

    private isKeepaliveDebugEnabled(): boolean {
        return process.env.BBBBOT_DEBUG_KEEPALIVE === 'true';
    }

    private resolveKeepaliveIntervalMs(): number {
        const envValue = parseInt(process.env.BBBBOT_KEEPALIVE_INTERVAL_MS ?? '', 10);
        if (Number.isFinite(envValue) && envValue > 0) {
            return envValue;
        }
        return 30000;
    }

    constructor(config: BotConfig) {
        super();
        this.config = {
            sendRateLimitMs: 1000,
            role: 'viewer',
            ...config,
        };
        this.apiClient = new BBBApiClient(config.bbbApiUrl, config.bbbSecret);
    }

    async join(): Promise<void> {
        const sessionData = await this.apiClient.join(this.config, this.config.debug);
        this.userId = sessionData.visitorId;

        this.transport = new GraphQLTransport(sessionData, {
            onConnected: () => this.emit('connected'),
            onDisconnected: () => this.emit('disconnected'),
            onReconnected: () => this.handleReconnection(),
            onError: (error) => this.emit('error', error),
        });

        const connectedPromise = this.waitForConnected(10000);
        this.transport.connect();
        if (this.config.debug) console.log('[DEBUG] transport.connect() called, awaiting connected event...');
        await connectedPromise;
        if (this.config.debug) console.log('[DEBUG] Connected event received, proceeding to userJoinMeeting mutation');

        const authToken = sessionData.authToken;
        if (!authToken) {
            throw new Error('Missing auth token from BBB join response');
        }

        if (this.config.debug) console.log('[DEBUG] Calling userJoinMeeting mutation...');
        let joinResult: UserJoinMeetingResponse;
        try {
            joinResult = await this.transport.mutate<UserJoinMeetingResponse>(USER_JOIN_MEETING, {
                authToken,
                clientType: 'HTML5',
                clientIsMobile: false,
            });
        } catch (err) {
            if (this.config.debug) console.log('[DEBUG] userJoinMeeting mutation threw:', err);
            throw err;
        }
        if (this.config.debug) console.log('[DEBUG] userJoinMeeting result:', JSON.stringify(joinResult));

        if (!joinResult.userJoinMeeting) {
            throw new Error('BBB userJoinMeeting returned false');
        }

        // After userJoinMeeting, BBB's Akka-apps sends ForceUserGraphqlReconnectionSysMsg which
        // causes the middleware to refresh the Hasura session (to apply the bbb_client role).
        // Wait briefly for the server-side Hasura refresh cycle to complete before registering
        // subscriptions, so they are sent on a fully-authenticated Hasura connection.
        if (this.config.debug) console.log('[DEBUG] userJoinMeeting succeeded, waiting for Hasura session refresh...');
        await new Promise((resolve) => setTimeout(resolve, 2500));
        if (this.config.debug) console.log('[DEBUG] Registering subscriptions...');

        this.chatSubscription = new ChatSubscription(this.transport, this.userId || '');
        this.chatMutation = new ChatMutation(this.transport, this.config.sendRateLimitMs);

        // Start subscriptions
        this.chatSubscription.subscribePublic(
            (msg) => this.emit('publicMessage', msg),
            (error) => this.emit('error', error)
        );

        this.chatSubscription.subscribePrivate(
            (msg) => this.emit('privateMessage', msg),
            (error) => this.emit('error', error)
        );

        this.initialSetupComplete = true;
        if (this.config.debug) console.log('[DEBUG] Initial setup complete, subscriptions registered');

        if (this.config.role === 'moderator') {
            this.startPresenterAssignment();
        }

        const keepaliveIntervalMs = this.resolveKeepaliveIntervalMs();
        this.sessionManager = new SessionManager(
            sessionData,
            async () => {
                if (!this.transport) {
                    throw new Error('GraphQL transport not connected');
                }

                const clientSessionUUID = this.transport.getClientSessionUUID();
                const debugKeepalive = this.isKeepaliveDebugEnabled();

                if (debugKeepalive) {
                    console.debug(`[BotClient] Keepalive mutate start: clientSessionUUID=${clientSessionUUID}`);
                }

                await this.transport.mutate<{ userSetConnectionAlive: boolean }>(
                    USER_SET_CONNECTION_ALIVE,
                    {
                        serverRequestId: `${clientSessionUUID}-${Date.now()}`,
                        clientSessionUUID,
                        networkRttInMs: 5,
                        applicationRttInMs: 1,
                        traceLog: debugKeepalive ? `bbbbot|keepalive|${new Date().toISOString()}` : '',
                    }
                );

                if (debugKeepalive) {
                    console.debug(`[BotClient] Keepalive mutate success: clientSessionUUID=${clientSessionUUID}`);
                }
            },
            keepaliveIntervalMs
        );

        this.sessionManager.startKeepalive((error) => this.emit('error', error));
    }

    private startPresenterAssignment(): void {
        if (!this.transport) return;

        console.log('[BotClient] Starting presenter assignment watch (botUserId=%s)', this.userId);

        interface UsersData {
            user: Array<{ userId: string; joined: boolean; role: string }>;
        }

        this.transport.subscribe<UsersData>(
            { query: USERS_SUBSCRIPTION, operationName: 'UsersSubscription' },
            (data) => {
                if (this.presenterAssigned || !data?.user) return;

                const joined = data.user.filter((u) => u.joined);
                console.log('[BotClient] UsersSubscription tick: joined=%d botUserId=%s', joined.length, this.userId);

                const firstRealUser = joined.find((u) => u.userId !== this.userId);

                if (firstRealUser) {
                    this.presenterAssigned = true;
                    console.log('[BotClient] Assigning presenter to first real user:', firstRealUser.userId);
                    void this.assignPresenterToUser(firstRealUser.userId);
                }
            },
            (error: Error) => {
                console.error('[BotClient] UsersSubscription error:', error.message);
            }
        );
    }

    private async assignPresenterToUser(userId: string): Promise<void> {
        if (!this.transport) return;

        try {
            await this.transport.mutate<{ userSetPresenter: boolean }>(USER_SET_PRESENTER, { userId });
            console.log('[BotClient] userSetPresenter succeeded for userId:', userId);
        } catch (error) {
            console.error('[BotClient] userSetPresenter failed for userId:', userId, error);
        }
    }

    private handleReconnection(): void {
        if (!this.initialSetupComplete) {
            // Ignore reconnections during initial setup (e.g., forced reconnect after userJoinMeeting)
            return;
        }

        console.debug('[BotClient] Reconnection detected, re-subscribing to chat');
        this.chatSubscription?.resubscribe();
    }

    private waitForConnected(timeoutMs: number): Promise<void> {
        return new Promise((resolve, reject) => {
            let settled = false;

            const onConnected = () => {
                if (settled) {
                    return;
                }
                settled = true;
                clearTimeout(timeout);
                this.off('error', onError);
                resolve();
            };

            const onError = (error: Error) => {
                if (settled) {
                    return;
                }
                settled = true;
                clearTimeout(timeout);
                this.off('connected', onConnected);
                reject(error);
            };

            const timeout = setTimeout(() => {
                if (settled) {
                    return;
                }
                settled = true;
                this.off('connected', onConnected);
                this.off('error', onError);
                reject(new Error('Timed out waiting for GraphQL connection'));
            }, timeoutMs);

            this.once('connected', onConnected);
            this.once('error', onError);
        });
    }

    onPublicMessage(handler: (msg: ChatMessage) => void): void {
        this.on('publicMessage', handler);
    }

    onPrivateMessage(handler: (msg: ChatMessage) => void): void {
        this.on('privateMessage', handler);
    }

    async sendPublicMessage(message: string): Promise<void> {
        if (!this.chatMutation) {
            throw new Error('Bot not connected');
        }
        await this.chatMutation.sendPublicMessage(message);
    }

    async sendPrivateMessage(userId: string, message: string): Promise<void> {
        if (!this.chatMutation) {
            throw new Error('Bot not connected');
        }
        await this.chatMutation.sendPrivateMessage(userId, message);
    }

    async sendToChat(chatId: string, message: string): Promise<void> {
        if (!this.chatMutation) {
            throw new Error('Bot not connected');
        }
        await this.chatMutation.sendToChat(chatId, message);
    }

    async leave(): Promise<void> {
        this.chatSubscription?.unsubscribeAll();
        this.transport?.dispose();
        await this.sessionManager?.logout();

        this.chatSubscription = null;
        this.chatMutation = null;
        this.transport = null;
        this.sessionManager = null;
        this.userId = null;
        this.presenterAssigned = false;
    }

    /**
     * Subscribe to a custom GraphQL subscription.
     * Returns an unsubscribe function.
     */
    subscribe<T>(
        query: string,
        variables: Record<string, unknown>,
        onData: (data: T) => void,
        onError?: (error: Error) => void,
    ): () => void {
        if (!this.transport) {
            throw new Error('Bot not connected');
        }
        return this.transport.subscribe<T>(
            { query, variables },
            onData,
            onError,
        );
    }
}
