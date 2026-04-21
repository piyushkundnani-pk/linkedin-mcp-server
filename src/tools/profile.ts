/**
 * LinkedIn Profile Tools
 *
 * - linkedin_get_profile: Fetch the authenticated user's profile
 * - linkedin_get_connections: Get connection/network stats
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { linkedinV2Request, handleApiError } from "../services/linkedin-api.js";
import { ResponseFormat } from "../types.js";
import type { LinkedInProfile, LinkedInMeResponse } from "../types.js";

export function registerProfileTools(server: McpServer): void {
  // ─── Get Profile ────────────────────────────────────────────

  server.registerTool(
    "linkedin_get_profile",
    {
      title: "Get LinkedIn Profile",
      description: `Fetch the authenticated user's LinkedIn profile information.

Returns the user's name, email, profile picture URL, and member URN.
The member URN (sub) is needed for creating posts and other operations.

This tool requires a valid LinkedIn access token (set up via \`npm run auth\`).

Returns:
  - sub: Member URN / person ID (e.g. "abc123XYZ")
  - name: Full display name
  - given_name: First name
  - family_name: Last name
  - email: Email address
  - picture: Profile picture URL (if available)`,
      inputSchema: {
        response_format: z
          .nativeEnum(ResponseFormat)
          .default(ResponseFormat.MARKDOWN)
          .describe("Output format: 'markdown' or 'json'"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ response_format }) => {
      try {
        // Use OpenID Connect userinfo endpoint for comprehensive profile data
        const profile = await linkedinV2Request<LinkedInProfile>("userinfo");

        const output = {
          member_urn: `urn:li:person:${profile.sub}`,
          sub: profile.sub,
          name: profile.name,
          given_name: profile.given_name,
          family_name: profile.family_name,
          email: profile.email,
          email_verified: profile.email_verified,
          picture: profile.picture ?? null,
        };

        let textContent: string;
        if (response_format === ResponseFormat.MARKDOWN) {
          const lines = [
            `# LinkedIn Profile`,
            "",
            `**Name:** ${profile.name}`,
            `**Email:** ${profile.email}${profile.email_verified ? " (verified)" : ""}`,
            `**Member URN:** urn:li:person:${profile.sub}`,
          ];
          if (profile.picture) {
            lines.push(`**Picture:** ${profile.picture}`);
          }
          textContent = lines.join("\n");
        } else {
          textContent = JSON.stringify(output, null, 2);
        }

        return {
          content: [{ type: "text" as const, text: textContent }],
          structuredContent: output,
        };
      } catch (error) {
        return {
          content: [{ type: "text" as const, text: handleApiError(error) }],
          isError: true,
        };
      }
    }
  );

  // ─── Get basic "me" info (v2/me endpoint) ───────────────────

  server.registerTool(
    "linkedin_get_member_id",
    {
      title: "Get LinkedIn Member ID",
      description: `Get the authenticated user's LinkedIn member ID.

This is a lightweight call that returns just the member ID, first name,
and last name. Use this when you only need the person URN for other API calls.

Returns:
  - id: LinkedIn member ID
  - firstName: Localized first name
  - lastName: Localized last name
  - member_urn: Full person URN (e.g. "urn:li:person:xxxxx")`,
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async () => {
      try {
        const me = await linkedinV2Request<LinkedInMeResponse>("me");

        const output = {
          id: me.id,
          firstName: me.localizedFirstName,
          lastName: me.localizedLastName,
          member_urn: `urn:li:person:${me.id}`,
        };

        return {
          content: [
            {
              type: "text" as const,
              text: `Member ID: ${me.id}\nName: ${me.localizedFirstName} ${me.localizedLastName}\nURN: urn:li:person:${me.id}`,
            },
          ],
          structuredContent: output,
        };
      } catch (error) {
        return {
          content: [{ type: "text" as const, text: handleApiError(error) }],
          isError: true,
        };
      }
    }
  );
}
