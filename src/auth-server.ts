#!/usr/bin/env node
/**
 * OAuth2 Authentication Helper
 *
 * Run this once to authenticate with LinkedIn:
 *   npm run auth
 *
 * It starts a tiny local web server, opens your browser to LinkedIn's
 * consent page, and captures the auth code to exchange for tokens.
 */

import express from "express";
import axios from "axios";
import {
  OAUTH_AUTHORIZE_URL,
  OAUTH_TOKEN_URL,
  OAUTH_SCOPES,
} from "./constants.js";
import { saveTokens } from "./services/linkedin-api.js";
import type { LinkedInTokens } from "./types.js";

const PORT = 3456;
const REDIRECT_URI = `http://localhost:${PORT}/callback`;

async function main(): Promise<void> {
  const clientId = process.env.LINKEDIN_CLIENT_ID;
  const clientSecret = process.env.LINKEDIN_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    console.error("╔══════════════════════════════════════════════════════════╗");
    console.error("║  Missing LINKEDIN_CLIENT_ID or LINKEDIN_CLIENT_SECRET   ║");
    console.error("╠══════════════════════════════════════════════════════════╣");
    console.error("║                                                          ║");
    console.error("║  1. Go to https://developer.linkedin.com/               ║");
    console.error("║  2. Create an App (or use existing)                      ║");
    console.error("║  3. Under 'Auth', copy Client ID & Client Secret         ║");
    console.error("║  4. Add redirect URI: http://localhost:3456/callback     ║");
    console.error("║  5. Under 'Products', request:                           ║");
    console.error("║     - Sign In with LinkedIn using OpenID Connect         ║");
    console.error("║     - Share on LinkedIn                                  ║");
    console.error("║  6. Set environment variables:                           ║");
    console.error("║     export LINKEDIN_CLIENT_ID=your_client_id             ║");
    console.error("║     export LINKEDIN_CLIENT_SECRET=your_client_secret     ║");
    console.error("║  7. Run `npm run auth` again                             ║");
    console.error("║                                                          ║");
    console.error("╚══════════════════════════════════════════════════════════╝");
    process.exit(1);
  }

  const app = express();
  const state = Math.random().toString(36).slice(2);

  // Build authorization URL
  const authUrl = new URL(OAUTH_AUTHORIZE_URL);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", REDIRECT_URI);
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("scope", OAUTH_SCOPES);

  // Handle the OAuth callback
  app.get("/callback", async (req, res) => {
    try {
      const code = req.query.code as string | undefined;
      const returnedState = req.query.state as string | undefined;
      const error = req.query.error as string | undefined;

      if (error) {
        res.status(400).send(`<h2>LinkedIn Auth Error</h2><p>${error}: ${req.query.error_description}</p>`);
        process.exit(1);
      }

      if (!code || returnedState !== state) {
        res.status(400).send("<h2>Invalid callback</h2><p>Missing code or state mismatch.</p>");
        process.exit(1);
      }

      // Exchange auth code for tokens
      const tokenResponse = await axios.post<LinkedInTokens>(
        OAUTH_TOKEN_URL,
        new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: REDIRECT_URI,
          client_id: clientId,
          client_secret: clientSecret,
        }).toString(),
        { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
      );

      const tokens: LinkedInTokens = {
        ...tokenResponse.data,
        saved_at: Date.now(),
      };
      saveTokens(tokens);

      res.send(
        `<html><body style="font-family:system-ui;text-align:center;padding:60px">
          <h1 style="color:#0a66c2">LinkedIn Connected!</h1>
          <p>Your tokens have been saved. You can close this window.</p>
          <p style="color:#666">Token expires in ${Math.round(tokens.expires_in / 86400)} days.</p>
        </body></html>`
      );

      console.log("\n✅ Authentication successful! Tokens saved.");
      console.log(`   Token expires in ${Math.round(tokens.expires_in / 86400)} days.`);
      console.log("   You can now start the MCP server with: npm start\n");

      // Give the browser a moment to render, then exit
      setTimeout(() => process.exit(0), 1500);
    } catch (err) {
      console.error("Token exchange failed:", err);
      res.status(500).send("<h2>Token exchange failed</h2><p>Check the console for details.</p>");
      process.exit(1);
    }
  });

  // Start the local callback server
  app.listen(PORT, () => {
    console.log("\n🔗 LinkedIn OAuth2 Authentication");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log(`\nOpen this URL in your browser to authorize:\n`);
    console.log(`  ${authUrl.toString()}\n`);
    console.log(`Waiting for callback on http://localhost:${PORT}/callback ...\n`);

    // Try to open browser automatically
    import("open")
      .then((openModule) => openModule.default(authUrl.toString()))
      .catch(() => {
        // If open fails (e.g. no GUI), user can copy/paste the URL
      });
  });
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
