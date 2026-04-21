/**
 * LinkedIn API Client
 *
 * Handles authenticated requests to LinkedIn's REST API,
 * token management (load/save/refresh), and the OAuth2 flow.
 */

import axios, { AxiosError } from "axios";
import fs from "node:fs";
import path from "node:path";
import {
  LINKEDIN_API_BASE,
  LINKEDIN_REST_BASE,
  LINKEDIN_API_VERSION,
  OAUTH_TOKEN_URL,
  TOKEN_FILE,
} from "../constants.js";
import type { LinkedInTokens } from "../types.js";

// ─── Token persistence ──────────────────────────────────────

function tokenFilePath(): string {
  // Store tokens next to wherever the server is run from
  return path.resolve(process.env.LINKEDIN_TOKEN_PATH ?? TOKEN_FILE);
}

export function loadTokens(): LinkedInTokens | null {
  try {
    const raw = fs.readFileSync(tokenFilePath(), "utf-8");
    return JSON.parse(raw) as LinkedInTokens;
  } catch {
    return null;
  }
}

export function saveTokens(tokens: LinkedInTokens): void {
  fs.writeFileSync(tokenFilePath(), JSON.stringify(tokens, null, 2), "utf-8");
}

export function isTokenExpired(tokens: LinkedInTokens): boolean {
  const expiresAt = tokens.saved_at + tokens.expires_in * 1000;
  // Consider expired 5 min before actual expiry
  return Date.now() > expiresAt - 5 * 60 * 1000;
}

// ─── Token refresh ──────────────────────────────────────────

export async function refreshAccessToken(tokens: LinkedInTokens): Promise<LinkedInTokens> {
  if (!tokens.refresh_token) {
    throw new Error(
      "No refresh token available. Please re-authenticate by running: npm run auth"
    );
  }

  const clientId = process.env.LINKEDIN_CLIENT_ID;
  const clientSecret = process.env.LINKEDIN_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error(
      "LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET environment variables are required."
    );
  }

  const response = await axios.post<LinkedInTokens>(
    OAUTH_TOKEN_URL,
    new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
      client_secret: clientSecret,
    }).toString(),
    { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
  );

  const newTokens: LinkedInTokens = {
    ...response.data,
    saved_at: Date.now(),
  };
  saveTokens(newTokens);
  return newTokens;
}

// ─── Get a valid access token (auto-refresh if needed) ──────

export async function getAccessToken(): Promise<string> {
  // Allow direct token override for simple setups
  if (process.env.LINKEDIN_ACCESS_TOKEN) {
    return process.env.LINKEDIN_ACCESS_TOKEN;
  }

  let tokens = loadTokens();
  if (!tokens) {
    throw new Error(
      "Not authenticated. Run `npm run auth` first to link your LinkedIn account, " +
      "or set LINKEDIN_ACCESS_TOKEN environment variable."
    );
  }

  if (isTokenExpired(tokens)) {
    tokens = await refreshAccessToken(tokens);
  }

  return tokens.access_token;
}

// ─── Core API request helpers ───────────────────────────────

/**
 * Make a request to LinkedIn's versioned REST API (/rest/...).
 * Automatically adds auth header and LinkedIn-Version.
 */
export async function linkedinRestRequest<T>(
  endpoint: string,
  method: "GET" | "POST" | "DELETE" = "GET",
  data?: unknown,
  params?: Record<string, string | number | boolean>
): Promise<T> {
  const accessToken = await getAccessToken();

  const response = await axios<T>({
    method,
    url: `${LINKEDIN_REST_BASE}/${endpoint}`,
    data,
    params,
    timeout: 30_000,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "LinkedIn-Version": LINKEDIN_API_VERSION,
      "X-Restli-Protocol-Version": "2.0.0",
    },
  });
  return response.data;
}

/**
 * Make a request to LinkedIn's v2 API (/v2/...).
 */
export async function linkedinV2Request<T>(
  endpoint: string,
  method: "GET" | "POST" | "DELETE" = "GET",
  data?: unknown,
  params?: Record<string, string | number | boolean>
): Promise<T> {
  const accessToken = await getAccessToken();

  const response = await axios<T>({
    method,
    url: `${LINKEDIN_API_BASE}/v2/${endpoint}`,
    data,
    params,
    timeout: 30_000,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "X-Restli-Protocol-Version": "2.0.0",
    },
  });
  return response.data;
}

/**
 * Unauthenticated request to LinkedIn's public/guest endpoints (e.g. job search).
 */
export async function linkedinGuestRequest<T>(
  url: string,
  params?: Record<string, string | number>
): Promise<T> {
  const response = await axios<T>({
    method: "GET",
    url,
    params,
    timeout: 30_000,
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
        "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9",
    },
  });
  return response.data;
}

// ─── Error formatting ───────────────────────────────────────

export function handleApiError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const axiosErr = error as AxiosError<{ message?: string; serviceErrorCode?: number }>;
    if (axiosErr.response) {
      const status = axiosErr.response.status;
      const body = axiosErr.response.data;
      const msg = body?.message ?? "";

      switch (status) {
        case 401:
          return (
            "Error: Authentication failed. Your LinkedIn token may have expired.\n" +
            "Run `npm run auth` to re-authenticate, or check your LINKEDIN_ACCESS_TOKEN."
          );
        case 403:
          return (
            `Error: Permission denied (403). ${msg}\n` +
            "Make sure your LinkedIn App has the required scopes/products enabled."
          );
        case 404:
          return `Error: Resource not found (404). ${msg}`;
        case 422:
          return `Error: Validation failed (422). ${msg}`;
        case 429:
          return (
            "Error: Rate limit exceeded (429). LinkedIn allows ~100 API calls/day per member.\n" +
            "Please wait before making more requests."
          );
        default:
          return `Error: LinkedIn API returned ${status}. ${msg}`;
      }
    } else if (axiosErr.code === "ECONNABORTED") {
      return "Error: Request timed out. Please try again.";
    } else if (axiosErr.code === "ENOTFOUND") {
      return "Error: Could not reach LinkedIn API. Check your internet connection.";
    }
  }

  return `Error: ${error instanceof Error ? error.message : String(error)}`;
}
