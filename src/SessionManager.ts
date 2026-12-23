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
 * Session manager: keeps the joined bot session alive (keepalive).
 *
 * @package   bbb-bot
 * @copyright 2026 onwards, Blindside Networks Inc
 * @license   https://www.gnu.org/licenses/lgpl-3.0.html GNU LGPL v3 or later
 * @author    Jesus Federico (jesus [at] blindsidenetworks [dt] com)
 */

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
