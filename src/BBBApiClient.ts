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
 * BigBlueButton API client: signs and performs the join request and primes the HTML5 session.
 *
 * @package   bbb-bot
 * @copyright 2026 onwards, Blindside Networks Inc
 * @license   https://www.gnu.org/licenses/lgpl-3.0.html GNU LGPL v3 or later
 * @author    Jesus Federico (jesus [at] blindsidenetworks [dt] com)
 */

import { createHash } from 'crypto';
import { BotConfig, SessionData } from './types.js';

export class BBBApiClient {
  private readonly apiUrl: string;
  private readonly secret: string;

  constructor(apiUrl: string, secret: string) {
    this.apiUrl = apiUrl.replace(/\/$/, '');
    this.secret = secret;
  }

  private computeChecksum(call: string, queryString: string): string {
    const data = call + queryString + this.secret;
    return createHash('sha256').update(data).digest('hex');
  }

  private buildUrl(call: string, params: Record<string, string>): string {
    const query = new URLSearchParams(params).toString();
    const checksum = this.computeChecksum(call, query);
    return `${this.apiUrl}/${call}?${query}&checksum=${checksum}`;
  }

  async join(config: BotConfig, debug = false): Promise<SessionData> {
    const params: Record<string, string> = {
      meetingID: config.meetingId,
      fullName: config.botName,
      role: config.role === 'moderator' ? 'MODERATOR' : 'VIEWER',
      redirect: 'false',
      presenterAsDefault: 'false',
    };

    const joinUrl = this.buildUrl('join', params);
    if (debug) console.log('[DEBUG] Join URL:', joinUrl);

    const response = await fetch(joinUrl);

    if (!response.ok) {
      throw new Error(`BBB API /join failed: ${response.status} ${response.statusText}`);
    }

    const text = await response.text();
    if (debug) console.log('[DEBUG] Join response:', text);

    const authToken = this.extractFromXml(text, 'auth_token');
    const sessionToken = this.extractFromXml(text, 'session_token');
    const visitorId = this.extractFromXml(text, 'user_id');
    const logoutUrl = this.extractFromXml(text, 'logoutURL') || '';
    const html5Url = this.extractFromXml(text, 'url');
    const joinCookieHeader = this.extractCookieHeader(response.headers);

    if (!sessionToken) {
      const returnCode = this.extractFromXml(text, 'returncode');
      const message = this.extractFromXml(text, 'message');
      throw new Error(`BBB API /join failed: ${returnCode} - ${message}`);
    }

    // Fetch the GraphQL WebSocket URL from bbb-web index
    const graphqlUrl = await this.fetchGraphqlUrl(sessionToken, debug);
    const cookieHeader = await this.fetchSessionCookieHeader(sessionToken, html5Url, joinCookieHeader, debug);

    if (debug) {
      console.log('[DEBUG] Auth token:', authToken);
      console.log('[DEBUG] Session token:', sessionToken);
      console.log('[DEBUG] GraphQL URL:', graphqlUrl);
      console.log('[DEBUG] Join cookie header present:', Boolean(joinCookieHeader));
      console.log('[DEBUG] Cookie header present:', Boolean(cookieHeader));
    }

    return {
      sessionToken,
      authToken,
      meetingId: config.meetingId,
      visitorId,
      graphqlUrl,
      logoutUrl,
      cookieHeader,
    };
  }

  private async fetchGraphqlUrl(sessionToken: string, debug = false): Promise<string> {
    // bbbApiUrl already points to /bigbluebutton/api.
    // Reusing it avoids accidental duplicated path segments.
    const indexUrl = this.apiUrl;
    if (debug) console.log('[DEBUG] Fetching GraphQL URL from:', indexUrl);

    const response = await fetch(indexUrl, {
      headers: {
        'x-session-token': sessionToken,
      },
    });

    if (!response.ok) {
      if (debug) console.log('[DEBUG] Index fetch failed, using fallback URL');
      const baseUrl = new URL(this.apiUrl);
      return `wss://${baseUrl.host}/graphql`;
    }

    const bodyText = await response.text();
    if (debug) console.log('[DEBUG] Index response body:', bodyText);

    try {
      const data = JSON.parse(bodyText) as {
        graphqlWebsocketUrl?: string;
        response?: { graphqlWebsocketUrl?: string };
      };
      const graphqlWebsocketUrl = data.graphqlWebsocketUrl ?? data.response?.graphqlWebsocketUrl;
      if (graphqlWebsocketUrl) {
        return graphqlWebsocketUrl;
      }
    } catch {
      // Not JSON; continue with XML extraction.
    }

    const graphqlWebsocketUrlFromXml = this.extractFromXml(bodyText, 'graphqlWebsocketUrl');
    if (graphqlWebsocketUrlFromXml) {
      return graphqlWebsocketUrlFromXml;
    }

    const baseUrl = new URL(this.apiUrl);
    return `wss://${baseUrl.host}/graphql`;
  }

  private extractFromXml(xml: string, tag: string): string | null {
    const regex = new RegExp(`<${tag}>([^<]*)</${tag}>`, 'i');
    const match = xml.match(regex);
    return match ? match[1] : null;
  }

  private async fetchSessionCookieHeader(
    sessionToken: string,
    html5UrlFromJoin: string | null,
    initialCookieHeader: string | null,
    debug = false
  ): Promise<string | null> {
    const baseUrl = new URL(this.apiUrl);
    const html5Url = html5UrlFromJoin || `${baseUrl.origin}/html5client/?sessionToken=${encodeURIComponent(sessionToken)}`;

    if (debug) console.log('[DEBUG] Priming HTML5 session from:', html5Url);

    try {
      const response = await fetch(html5Url, {
        redirect: 'follow',
        headers: initialCookieHeader ? { Cookie: initialCookieHeader } : undefined,
      });

      const html5CookieHeader = this.extractCookieHeader(response.headers);
      const merged = this.mergeCookieHeaders(initialCookieHeader, html5CookieHeader);

      if (!merged) {
        return initialCookieHeader;
      }

      return merged;
    } catch (error) {
      if (debug) {
        console.log('[DEBUG] Failed to prime HTML5 session cookies:', error);
      }
      return initialCookieHeader;
    }
  }

  private extractCookieHeader(headers: Headers): string | null {
    const setCookieFn = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
    const setCookies = typeof setCookieFn === 'function' ? setCookieFn.call(headers) : [];

    const fallbackSetCookie = headers.get('set-cookie');
    if (setCookies.length === 0 && fallbackSetCookie) {
      setCookies.push(fallbackSetCookie);
    }

    const cookiePairs = setCookies
      .map((cookie) => cookie.split(';')[0]?.trim())
      .filter((cookie): cookie is string => Boolean(cookie));

    if (cookiePairs.length === 0) {
      return null;
    }

    return cookiePairs.join('; ');
  }

  private mergeCookieHeaders(a: string | null, b: string | null): string | null {
    const merged = new Map<string, string>();

    for (const header of [a, b]) {
      if (!header) continue;
      const parts = header.split(';');
      for (const part of parts) {
        const pair = part.trim();
        if (!pair) continue;
        const eq = pair.indexOf('=');
        if (eq <= 0) continue;
        merged.set(pair.slice(0, eq), pair);
      }
    }

    if (merged.size === 0) {
      return null;
    }

    return Array.from(merged.values()).join('; ');
  }
}
