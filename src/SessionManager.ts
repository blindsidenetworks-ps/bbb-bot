import { SessionData } from './types.js';

type KeepaliveSender = () => Promise<void>;

export class SessionManager {
  private readonly sessionData: SessionData;
  private readonly keepaliveSender: KeepaliveSender;
  private keepaliveInterval: ReturnType<typeof setInterval> | null = null;
  private readonly keepaliveIntervalMs: number;
  private readonly debugKeepalive: boolean;

  constructor(
    sessionData: SessionData,
    keepaliveSender: KeepaliveSender,
    keepaliveIntervalMs: number = 30000
  ) {
    this.sessionData = sessionData;
    this.keepaliveSender = keepaliveSender;
    this.keepaliveIntervalMs = keepaliveIntervalMs;
    this.debugKeepalive = process.env.BBBBOT_DEBUG_KEEPALIVE === 'true';
  }

  get session(): SessionData {
    return this.sessionData;
  }

  startKeepalive(onError?: (error: Error) => void): void {
    if (this.keepaliveInterval) {
      return;
    }

    const runTick = async () => {
      try {
        if (this.debugKeepalive) {
          console.debug(`[SessionManager] Sending keepalive (interval=${this.keepaliveIntervalMs}ms)`);
        }
        await this.sendKeepalive();
      } catch (error) {
        onError?.(error instanceof Error ? error : new Error(String(error)));
      }
    };

    this.keepaliveInterval = setInterval(async () => {
      await runTick();
    }, this.keepaliveIntervalMs);

    // Send one heartbeat immediately so BBB does not see a long initial idle gap.
    void runTick();
  }

  stopKeepalive(): void {
    if (this.keepaliveInterval) {
      clearInterval(this.keepaliveInterval);
      this.keepaliveInterval = null;
    }
  }

  private async sendKeepalive(): Promise<void> {
    await this.keepaliveSender();
  }

  async logout(): Promise<void> {
    this.stopKeepalive();

    if (this.sessionData.logoutUrl) {
      try {
        await fetch(this.sessionData.logoutUrl);
      } catch {
        // Ignore logout errors
      }
    }
  }
}
