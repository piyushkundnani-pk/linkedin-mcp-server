/**
 * LinkedIn Auth Status Tools
 *
 * - linkedin_auth_status: Check current authentication status
 * - linkedin_auth_help:   Get instructions for setting up LinkedIn API access
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { loadTokens, isTokenExpired } from "../services/linkedin-api.js";

export function registerAuthTools(server: McpServer): void {
  // ─── Auth Status ────────────────────────────────────────────

  server.registerTool(
    "linkedin_auth_status",
    {
      title: "LinkedIn Auth Status",
      description: `Check the current LinkedIn authentication status.

Returns whether you're authenticated, when the token expires,
and what scopes are available. Use this to diagnose auth issues
before calling other LinkedIn tools.`,
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      // Check for direct token override
      if (process.env.LINKEDIN_ACCESS_TOKEN) {
        return {
          content: [
            {
              type: "text" as const,
              text: "Authenticated via LINKEDIN_ACCESS_TOKEN environment variable.\n" +
                "Note: Token expiry cannot be checked in this mode — if calls fail with 401, " +
                "the token may have expired.",
            },
          ],
          structuredContent: {
            authenticated: true,
            method: "environment_variable",
            token_expiry: "unknown",
          },
        };
      }

      const tokens = loadTokens();
      if (!tokens) {
        return {
          content: [
            {
              type: "text" as const,
              text: "Not authenticated.\n\n" +
                "To connect your LinkedIn account:\n" +
                "1. Set LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET env vars\n" +
                "2. Run: npm run auth\n" +
                "3. Follow the browser prompts\n\n" +
                "Or set LINKEDIN_ACCESS_TOKEN directly if you already have one.",
            },
          ],
          structuredContent: { authenticated: false },
        };
      }

      const expired = isTokenExpired(tokens);
      const expiresAt = new Date(
        tokens.saved_at + tokens.expires_in * 1000
      ).toISOString();

      const output = {
        authenticated: !expired,
        method: "oauth2_tokens",
        token_expires_at: expiresAt,
        token_expired: expired,
        scopes: tokens.scope,
        has_refresh_token: !!tokens.refresh_token,
      };

      const status = expired
        ? `Token EXPIRED (was valid until ${expiresAt}).\nRun \`npm run auth\` to re-authenticate.`
        : `Authenticated! Token valid until ${expiresAt}.\nScopes: ${tokens.scope}`;

      return {
        content: [{ type: "text" as const, text: status }],
        structuredContent: output,
      };
    }
  );

  // ─── Auth Help / Setup Guide ────────────────────────────────

  server.registerTool(
    "linkedin_auth_help",
    {
      title: "LinkedIn Setup Guide",
      description: `Get step-by-step instructions for setting up LinkedIn API access.

Returns a detailed guide covering:
1. Creating a LinkedIn Developer App
2. Requesting the right API products/scopes
3. Setting up OAuth2 authentication
4. Configuring environment variables
5. Running the auth flow`,
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const guide = `# LinkedIn MCP Server — Setup Guide

## Step 1: Create a LinkedIn Developer App

1. Go to https://developer.linkedin.com/
2. Click "Create App"
3. Fill in:
   - App name: "LinkedIn Bot" (or whatever you prefer)
   - LinkedIn Page: Link to your company page (create one if needed)
   - Privacy policy URL: Can use your website or a placeholder
   - App logo: Upload any square image
4. Click "Create App"

## Step 2: Configure App Products

In your app's settings, go to the "Products" tab and request:

- **Sign In with LinkedIn using OpenID Connect** — Gives you: openid, profile, email scopes
- **Share on LinkedIn** — Gives you: w_member_social scope (needed to create posts)

These are usually auto-approved within minutes.

## Step 3: Set Up OAuth Redirect

1. In your app settings, go to the "Auth" tab
2. Under "OAuth 2.0 settings", add this redirect URL:
   \`http://localhost:3456/callback\`
3. Note your **Client ID** and **Client Secret** from this page

## Step 4: Set Environment Variables

\`\`\`bash
export LINKEDIN_CLIENT_ID="your_client_id_here"
export LINKEDIN_CLIENT_SECRET="your_client_secret_here"
\`\`\`

Or create a \`.env\` file in the project root (never commit this!).

## Step 5: Run the Auth Flow

\`\`\`bash
cd linkedin-mcp-server
npm install
npm run auth
\`\`\`

This opens your browser to LinkedIn's consent page. After approving,
tokens are saved to \`linkedin_tokens.json\`.

## Step 6: Start the MCP Server

\`\`\`bash
npm run build
npm start
\`\`\`

Or for development with auto-reload:
\`\`\`bash
npm run dev
\`\`\`

## Step 7: Connect to Claude Desktop

Add this to your Claude Desktop config (\`claude_desktop_config.json\`):

\`\`\`json
{
  "mcpServers": {
    "linkedin": {
      "command": "node",
      "args": ["/path/to/linkedin-mcp-server/dist/index.js"],
      "env": {
        "LINKEDIN_CLIENT_ID": "your_client_id",
        "LINKEDIN_CLIENT_SECRET": "your_client_secret"
      }
    }
  }
}
\`\`\`

## Alternative: Direct Access Token

If you already have a LinkedIn access token (e.g. from the developer portal's
token generator), you can skip the OAuth flow:

\`\`\`json
{
  "mcpServers": {
    "linkedin": {
      "command": "node",
      "args": ["/path/to/linkedin-mcp-server/dist/index.js"],
      "env": {
        "LINKEDIN_ACCESS_TOKEN": "your_token_here"
      }
    }
  }
}
\`\`\`

Note: Tokens from the portal expire in 60 days and must be manually refreshed.

## Troubleshooting

- **401 Unauthorized**: Token expired. Run \`npm run auth\` again.
- **403 Forbidden**: Missing API product/scope. Check your app's Products tab.
- **429 Rate Limited**: LinkedIn allows ~100 calls/day per member. Wait and retry.
- **Job search returns empty**: Try different keywords or remove location filter.`;

      return {
        content: [{ type: "text" as const, text: guide }],
      };
    }
  );
}
