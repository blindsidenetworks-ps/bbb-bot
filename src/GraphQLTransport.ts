import { createClient, Client, SubscribePayload } from 'graphql-ws';
import WebSocket from 'ws';
import { SessionData } from './types.js';
import { randomUUID } from 'crypto';

function formatError(error: unknown): string {
    if (error instanceof Error) {
        return error.message;
    }
    if (error && typeof error === 'object') {
        // Handle CloseEvent-like objects
        const e = error as Record<string, unknown>;
        if ('code' in e || 'reason' in e) {
            return `WebSocket closed: code=${e.code}, reason=${e.reason || 'none'}`;
        }
        if ('message' in e) {
            return String(e.message);
        }
        // Try to get all properties including non-enumerable
        const props = Object.getOwnPropertyNames(e);
        if (props.length > 0) {
            const obj: Record<string, unknown> = {};
            for (const p of props) {
                obj[p] = e[p];
            }
            return JSON.stringify(obj);
        }
    }
    return String(error);
}

export interface GraphQLTransportEvents {
    onConnected?: () => void;
    onDisconnected?: () => void;
    onReconnected?: () => void;
    onError?: (error: Error) => void;
}

export class GraphQLTransport {
    private client: Client | null = null;
    private readonly sessionData: SessionData;
    private readonly events: GraphQLTransportEvents;
    private readonly clientSessionUUID: string;
    private readonly retryAttempts: number;
    private connectionCount: number = 0;

    constructor(sessionData: SessionData, events: GraphQLTransportEvents = {}) {
        this.sessionData = sessionData;
        this.events = events;
        this.clientSessionUUID = randomUUID();
        const configuredRetryAttempts = parseInt(process.env.BBBBOT_WS_RETRY_ATTEMPTS ?? '', 10);
        this.retryAttempts = Number.isFinite(configuredRetryAttempts) && configuredRetryAttempts >= 0
            ? configuredRetryAttempts
            : Number.MAX_SAFE_INTEGER;
    }

    connect(): void {
        const cookieHeader = this.sessionData.cookieHeader;
        let webSocketImpl: typeof WebSocket;

        if (cookieHeader) {
            const cookie: string = cookieHeader;
            webSocketImpl = class BBBBotWebSocketWithCookie extends WebSocket {
                constructor(address: any, protocols?: any) {
                    super(address, protocols, {
                        headers: {
                            Cookie: cookie,
                        },
                    });
                }
            };
        } else {
            webSocketImpl = WebSocket;
        }

        this.client = createClient({
            url: this.sessionData.graphqlUrl,
            webSocketImpl,
            lazy: false,
            keepAlive: 10000, // Send ping every 10 seconds to keep connection alive
            connectionParams: {
                headers: {
                    'X-Session-Token': this.sessionData.sessionToken,
                    'X-ClientSessionUUID': this.clientSessionUUID,
                    'X-ClientType': 'HTML5',
                    'X-ClientIsMobile': 'false',
                },
            },
            retryAttempts: this.retryAttempts,
            shouldRetry: (errOrCloseEvent) => {
                // graphql-ws 44xx codes are permanent protocol-level rejections from the server
                // (e.g. 4400 Bad Request, 4401 Unauthorized, 4403 Forbidden) — these mean the
                // session token is invalid or expired and retrying will never succeed.
                // Code 1000 (normal closure) must still retry: BBB forces a reconnect after
                // the userJoinMeeting mutation to refresh the Hasura session.
                if (errOrCloseEvent && typeof errOrCloseEvent === 'object' && 'code' in errOrCloseEvent) {
                    const code = (errOrCloseEvent as { code: number }).code;
                    if (code >= 4400 && code <= 4499) {
                        console.warn(`[GraphQLTransport] Permanent server rejection (code ${code}), not retrying`);
                        return false;
                    }
                }
                return true;
            },
            retryWait: async (retries) => {
                // Fast retry: 100ms, 200ms, 500ms, then 1s
                const delays = [100, 200, 500, 1000];
                const delay = delays[Math.min(retries, delays.length - 1)];
                await new Promise((resolve) => setTimeout(resolve, delay));
            },
            on: {
                connecting: () => {
                    console.debug('[GraphQLTransport] Connecting...');
                },
                opened: () => {
                    console.debug('[GraphQLTransport] WebSocket opened');
                },
                connected: () => {
                    this.connectionCount++;
                    console.debug(`[GraphQLTransport] Connected to GraphQL server (connection #${this.connectionCount})`);
                    this.events.onConnected?.();
                    if (this.connectionCount > 1) {
                        this.events.onReconnected?.();
                    }
                },
                ping: (received) => {
                    // console.debug(`[GraphQLTransport] Ping ${received ? 'received' : 'sent'}`);
                },
                pong: (received) => {
                    // console.debug(`[GraphQLTransport] Pong ${received ? 'received' : 'sent'}`);
                },
                closed: (event) => {
                    console.warn(`[GraphQLTransport] Connection closed: code=${(event as any)?.code}, reason=${(event as any)?.reason || 'none'}`);
                    if (event && typeof event === 'object') {
                        const e = event as Record<string, unknown>;
                        if (e.code && e.code !== 1000) {
                            this.events.onDisconnected?.();
                            this.events.onError?.(new Error(`WebSocket closed: code=${e.code}, reason=${e.reason || 'none'}`));
                        }
                    }
                },
                error: (error) => {
                    console.error('[GraphQLTransport] Error:', formatError(error));
                    this.events.onError?.(new Error(formatError(error)));
                },
            },
        });
    }

    subscribe<T>(
        payload: SubscribePayload,
        onData: (data: T) => void,
        onError?: (error: Error) => void
    ): () => void {
        if (!this.client) {
            throw new Error('GraphQL client not connected');
        }

        const operationName = payload.operationName || 'unknown';
        console.debug(`[GraphQLTransport] Setting up subscription: ${operationName}`);

        return this.client.subscribe<T>({ ...payload, query: payload.query.trim() }, {
            next: (result) => {
                if (result.data) {
                    onData(result.data);
                }
                if (result.errors) {
                    console.error(`[GraphQLTransport] Subscription ${operationName} errors:`, result.errors);
                    onError?.(new Error(result.errors.map((e) => e.message).join(', ')));
                }
            },
            error: (error) => {
                console.error(`[GraphQLTransport] Subscription ${operationName} error:`, formatError(error));
                onError?.(new Error(formatError(error)));
            },
            complete: () => {
                console.debug(`[GraphQLTransport] Subscription ${operationName} completed`);
            },
        });
    }

    async mutate<T>(query: string, variables: Record<string, unknown>): Promise<T> {
        if (!this.client) {
            throw new Error('GraphQL client not connected');
        }

        return new Promise((resolve, reject) => {
            let settled = false;
            this.client!.subscribe<T>(
                { query: query.trim(), variables },
                {
                    next: (data) => {
                        if (settled) {
                            return;
                        }
                        if (data.data) {
                            settled = true;
                            resolve(data.data);
                            return;
                        }
                        if (data.errors) {
                            settled = true;
                            reject(new Error(data.errors.map((e) => e.message).join(', ')));
                        }
                    },
                    error: (error) => {
                        if (settled) {
                            return;
                        }
                        settled = true;
                        reject(error instanceof Error ? error : new Error(formatError(error)));
                    },
                    complete: () => {
                        if (!settled) {
                            settled = true;
                            reject(new Error('No data returned from mutation'));
                        }
                    },
                }
            );
        });
    }

    dispose(): void {
        this.client?.dispose();
        this.client = null;
    }

    getClientSessionUUID(): string {
        return this.clientSessionUUID;
    }
}
