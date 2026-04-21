/**
 * LinkedIn Post Tools
 *
 * - linkedin_create_post:  Create a new text post on LinkedIn
 * - linkedin_delete_post:  Delete an existing post
 * - linkedin_get_posts:    Get recent posts by the authenticated user
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  linkedinRestRequest,
  linkedinV2Request,
  handleApiError,
} from "../services/linkedin-api.js";
import { MAX_POST_LENGTH } from "../constants.js";
import { ResponseFormat } from "../types.js";
import type { LinkedInMeResponse } from "../types.js";

export function registerPostTools(server: McpServer): void {
  // ─── Create Post ────────────────────────────────────────────

  server.registerTool(
    "linkedin_create_post",
    {
      title: "Create LinkedIn Post",
      description: `Create a new text post on the authenticated user's LinkedIn feed.

Posts appear on your LinkedIn profile and in your connections' feeds.
Maximum text length is ${MAX_POST_LENGTH} characters.

Args:
  - text (string, required): The post content/commentary (max ${MAX_POST_LENGTH} chars)
  - visibility ("PUBLIC" | "CONNECTIONS"): Who can see the post (default: PUBLIC)
  - author_urn (string, optional): Person URN. If omitted, auto-detected via /v2/me.

Returns:
  - post_id: The ID/URN of the created post
  - status: "published"

Examples:
  - Simple text post: { text: "Excited to share my new project!" }
  - Connections-only: { text: "Team update...", visibility: "CONNECTIONS" }`,
      inputSchema: {
        text: z
          .string()
          .min(1, "Post text cannot be empty")
          .max(MAX_POST_LENGTH, `Post text cannot exceed ${MAX_POST_LENGTH} characters`)
          .describe("The content of the LinkedIn post"),
        visibility: z
          .enum(["PUBLIC", "CONNECTIONS"])
          .default("PUBLIC")
          .describe("Who can see this post: PUBLIC or CONNECTIONS only"),
        author_urn: z
          .string()
          .optional()
          .describe(
            "Person URN (e.g. 'urn:li:person:xxxx'). If omitted, auto-detected."
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ text, visibility, author_urn }) => {
      try {
        // Auto-detect author URN if not provided
        let authorUrn = author_urn;
        if (!authorUrn) {
          const me = await linkedinV2Request<LinkedInMeResponse>("me");
          authorUrn = `urn:li:person:${me.id}`;
        }

        const postBody = {
          author: authorUrn,
          commentary: text,
          visibility: visibility === "CONNECTIONS" ? "CONNECTIONS" : "PUBLIC",
          distribution: {
            feedDistribution: "MAIN_FEED",
            targetEntities: [],
            thirdPartyDistributionChannels: [],
          },
          lifecycleState: "PUBLISHED",
          isReshareDisabledByAuthor: false,
        };

        // The Posts API returns 201 with the post URN in the x-restli-id header
        // We use axios directly here to capture headers
        const { getAccessToken } = await import("../services/linkedin-api.js");
        const { default: axios } = await import("axios");
        const { LINKEDIN_REST_BASE, LINKEDIN_API_VERSION } = await import(
          "../constants.js"
        );

        const accessToken = await getAccessToken();
        const response = await axios.post(
          `${LINKEDIN_REST_BASE}/posts`,
          postBody,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
              "LinkedIn-Version": LINKEDIN_API_VERSION,
              "X-Restli-Protocol-Version": "2.0.0",
            },
            validateStatus: (s: number) => s >= 200 && s < 300,
          }
        );

        const postId =
          response.headers["x-restli-id"] ??
          response.headers["x-linkedin-id"] ??
          "unknown";

        const output = {
          post_id: postId,
          author: authorUrn,
          status: "published",
          visibility,
          text_preview: text.slice(0, 100) + (text.length > 100 ? "..." : ""),
        };

        return {
          content: [
            {
              type: "text" as const,
              text: `Post published successfully!\n\nPost ID: ${postId}\nVisibility: ${visibility}\nPreview: ${output.text_preview}`,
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

  // ─── Delete Post ────────────────────────────────────────────

  server.registerTool(
    "linkedin_delete_post",
    {
      title: "Delete LinkedIn Post",
      description: `Delete a post from the authenticated user's LinkedIn feed.

Args:
  - post_urn (string): The full post URN (e.g. "urn:li:share:123456" or
    the ID returned from linkedin_create_post)

Returns confirmation of deletion.

Note: You can only delete your own posts.`,
      inputSchema: {
        post_urn: z
          .string()
          .min(1, "Post URN is required")
          .describe("The URN or ID of the post to delete"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ post_urn }) => {
      try {
        // URL-encode the URN for the REST endpoint
        const encodedUrn = encodeURIComponent(post_urn);
        await linkedinRestRequest(`posts/${encodedUrn}`, "DELETE");

        return {
          content: [
            {
              type: "text" as const,
              text: `Post deleted successfully.\nDeleted: ${post_urn}`,
            },
          ],
          structuredContent: { deleted: true, post_urn },
        };
      } catch (error) {
        return {
          content: [{ type: "text" as const, text: handleApiError(error) }],
          isError: true,
        };
      }
    }
  );

  // ─── Get Recent Posts ───────────────────────────────────────

  server.registerTool(
    "linkedin_get_posts",
    {
      title: "Get My LinkedIn Posts",
      description: `Retrieve recent posts made by the authenticated user.

Args:
  - count (number): Number of posts to retrieve (default: 10, max: 50)
  - author_urn (string, optional): Person URN. If omitted, auto-detected.
  - response_format ("markdown" | "json"): Output format (default: markdown)

Returns a list of posts with their IDs, text, visibility, and timestamps.`,
      inputSchema: {
        count: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(10)
          .describe("Number of posts to retrieve"),
        author_urn: z
          .string()
          .optional()
          .describe("Person URN. If omitted, auto-detected."),
        response_format: z
          .nativeEnum(ResponseFormat)
          .default(ResponseFormat.MARKDOWN)
          .describe("Output format"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ count, author_urn, response_format }) => {
      try {
        let authorUrn = author_urn;
        if (!authorUrn) {
          const me = await linkedinV2Request<LinkedInMeResponse>("me");
          authorUrn = `urn:li:person:${me.id}`;
        }

        const encodedUrn = encodeURIComponent(authorUrn);
        const data = await linkedinRestRequest<{
          elements: Array<{
            id: string;
            commentary?: string;
            visibility: string;
            lifecycleState: string;
            created?: { time: number };
            lastModified?: { time: number };
          }>;
          paging?: { total: number };
        }>(`posts?author=${encodedUrn}&q=author&count=${count}`);

        const posts = data.elements ?? [];

        const output = {
          total: data.paging?.total ?? posts.length,
          count: posts.length,
          posts: posts.map((p) => ({
            id: p.id,
            text: p.commentary ?? "(no text)",
            visibility: p.visibility,
            state: p.lifecycleState,
            created: p.created?.time
              ? new Date(p.created.time).toISOString()
              : null,
          })),
        };

        let textContent: string;
        if (response_format === ResponseFormat.MARKDOWN) {
          if (posts.length === 0) {
            textContent = "No posts found for this user.";
          } else {
            const lines = [
              `# Your Recent LinkedIn Posts (${posts.length})`,
              "",
            ];
            for (const post of output.posts) {
              const preview =
                (post.text ?? "").slice(0, 120) +
                ((post.text ?? "").length > 120 ? "..." : "");
              lines.push(`## ${post.id}`);
              lines.push(`- **Text:** ${preview}`);
              lines.push(`- **Visibility:** ${post.visibility}`);
              if (post.created) lines.push(`- **Created:** ${post.created}`);
              lines.push("");
            }
            textContent = lines.join("\n");
          }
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
}
