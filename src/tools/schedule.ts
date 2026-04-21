/**
 * LinkedIn Scheduling Tools
 *
 * - linkedin_schedule_post:    Schedule a post for later
 * - linkedin_list_scheduled:   View all scheduled/published/failed posts
 * - linkedin_cancel_scheduled: Cancel a pending scheduled post
 * - linkedin_edit_scheduled:   Edit a pending scheduled post
 * - linkedin_draft_post:       Preview a post without publishing (for review)
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  addScheduledPost,
  getScheduledPosts,
  cancelScheduledPost,
  updateScheduledPost,
} from "../services/scheduler.js";
import { MAX_POST_LENGTH } from "../constants.js";
import { ResponseFormat } from "../types.js";
import type { ScheduledPost } from "../services/scheduler.js";

function formatPostForDisplay(post: ScheduledPost): string {
  const scheduledDate = new Date(post.scheduled_time).toLocaleString();
  const createdDate = new Date(post.created_at).toLocaleString();
  const preview = post.text.slice(0, 100) + (post.text.length > 100 ? "..." : "");
  const lines = [
    `**ID:** ${post.id}`,
    `**Status:** ${post.status}`,
    `**Scheduled for:** ${scheduledDate}`,
    `**Created:** ${createdDate}`,
    `**Visibility:** ${post.visibility}`,
    `**Preview:** ${preview}`,
  ];
  if (post.post_urn) lines.push(`**Post URN:** ${post.post_urn}`);
  if (post.error) lines.push(`**Error:** ${post.error}`);
  return lines.join("\n");
}

export function registerScheduleTools(server: McpServer): void {
  // ─── Draft / Preview Post ───────────────────────────────────

  server.registerTool(
    "linkedin_draft_post",
    {
      title: "Draft LinkedIn Post (Preview)",
      description: `Preview a LinkedIn post without publishing it.

Use this to review post content before publishing or scheduling.
Returns the formatted post for your approval. Nothing is posted to LinkedIn.

Args:
  - text (string): The post content to preview
  - visibility ("PUBLIC" | "CONNECTIONS"): Intended visibility

The user can then approve it for immediate posting or scheduling.`,
      inputSchema: {
        text: z
          .string()
          .min(1)
          .max(MAX_POST_LENGTH)
          .describe("The post content to preview"),
        visibility: z
          .enum(["PUBLIC", "CONNECTIONS"])
          .default("PUBLIC")
          .describe("Intended visibility"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ text, visibility }) => {
      const charCount = text.length;
      const lines = [
        `# LinkedIn Post Draft (Preview)`,
        "",
        `**Visibility:** ${visibility}`,
        `**Character count:** ${charCount} / ${MAX_POST_LENGTH}`,
        "",
        `---`,
        "",
        text,
        "",
        `---`,
        "",
        `This is a preview only — nothing has been posted.`,
        `Say "post it" to publish now, or "schedule it for [date/time]" to schedule.`,
      ];

      return {
        content: [{ type: "text" as const, text: lines.join("\n") }],
        structuredContent: {
          draft: true,
          text,
          visibility,
          char_count: charCount,
          max_chars: MAX_POST_LENGTH,
        },
      };
    }
  );

  // ─── Schedule Post ──────────────────────────────────────────

  server.registerTool(
    "linkedin_schedule_post",
    {
      title: "Schedule LinkedIn Post",
      description: `Schedule a post to be published at a future date and time.

The post is saved locally and a background process checks every 30 seconds
for posts that are due. When the scheduled time arrives, it auto-publishes.

Args:
  - text (string): The post content (max ${MAX_POST_LENGTH} chars)
  - visibility ("PUBLIC" | "CONNECTIONS"): Who can see the post
  - scheduled_time (string): When to publish — ISO 8601 format
    Examples: "2026-04-23T09:00:00", "2026-04-25T18:30:00"
  - author_urn (string): Person URN (e.g. "urn:li:person:xxxx")

Returns the scheduled post details with a unique ID for tracking.

Note: The MCP server must be running at the scheduled time for the
post to be published. If the server was offline when a post was due,
it will be published the next time the server starts.`,
      inputSchema: {
        text: z
          .string()
          .min(1)
          .max(MAX_POST_LENGTH)
          .describe("The post content"),
        visibility: z
          .enum(["PUBLIC", "CONNECTIONS"])
          .default("PUBLIC")
          .describe("Post visibility"),
        scheduled_time: z
          .string()
          .min(1)
          .describe("When to publish (ISO 8601 format, e.g. '2026-04-23T09:00:00')"),
        author_urn: z
          .string()
          .min(1)
          .describe("Person URN (e.g. 'urn:li:person:xxxx')"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ text, visibility, scheduled_time, author_urn }) => {
      const scheduledMs = new Date(scheduled_time).getTime();
      if (isNaN(scheduledMs)) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Error: Invalid date format "${scheduled_time}". Use ISO 8601 format like "2026-04-23T09:00:00"`,
            },
          ],
          isError: true,
        };
      }

      if (scheduledMs <= Date.now()) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Error: Scheduled time must be in the future. You provided: ${scheduled_time}`,
            },
          ],
          isError: true,
        };
      }

      const post = addScheduledPost({
        text,
        visibility,
        author_urn,
        scheduled_time: scheduledMs,
      });

      const scheduledDate = new Date(scheduledMs).toLocaleString();
      return {
        content: [
          {
            type: "text" as const,
            text: `Post scheduled successfully!\n\n**ID:** ${post.id}\n**Scheduled for:** ${scheduledDate}\n**Visibility:** ${visibility}\n**Preview:** ${text.slice(0, 100)}${text.length > 100 ? "..." : ""}\n\nThe post will be auto-published when the time comes (server must be running).`,
          },
        ],
        structuredContent: post,
      };
    }
  );

  // ─── List Scheduled Posts ───────────────────────────────────

  server.registerTool(
    "linkedin_list_scheduled",
    {
      title: "List Scheduled Posts",
      description: `View all scheduled LinkedIn posts and their status.

Args:
  - status ("pending" | "published" | "failed" | "all"): Filter by status
  - response_format ("markdown" | "json"): Output format

Returns a list of scheduled posts with their IDs, status, scheduled time, and preview.`,
      inputSchema: {
        status: z
          .enum(["pending", "published", "failed", "all"])
          .default("all")
          .describe("Filter by post status"),
        response_format: z
          .nativeEnum(ResponseFormat)
          .default(ResponseFormat.MARKDOWN)
          .describe("Output format"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ status, response_format }) => {
      const filterStatus = status === "all" ? undefined : status;
      const posts = getScheduledPosts(filterStatus);

      if (posts.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No ${status === "all" ? "" : status + " "}scheduled posts found.`,
            },
          ],
          structuredContent: { count: 0, posts: [] },
        };
      }

      let textContent: string;
      if (response_format === ResponseFormat.MARKDOWN) {
        const lines = [`# Scheduled Posts (${posts.length})`, ""];
        for (const post of posts) {
          lines.push(`### ${post.id}`);
          lines.push(formatPostForDisplay(post));
          lines.push("");
        }
        textContent = lines.join("\n");
      } else {
        textContent = JSON.stringify({ count: posts.length, posts }, null, 2);
      }

      return {
        content: [{ type: "text" as const, text: textContent }],
        structuredContent: { count: posts.length, posts },
      };
    }
  );

  // ─── Cancel Scheduled Post ──────────────────────────────────

  server.registerTool(
    "linkedin_cancel_scheduled",
    {
      title: "Cancel Scheduled Post",
      description: `Cancel a pending scheduled post before it's published.

Args:
  - id (string): The scheduled post ID (from linkedin_schedule_post or linkedin_list_scheduled)

Only pending posts can be cancelled. Already published or failed posts cannot be cancelled.`,
      inputSchema: {
        id: z.string().min(1).describe("The scheduled post ID to cancel"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      const removed = cancelScheduledPost(id);
      if (!removed) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Error: No pending scheduled post found with ID "${id}". It may have already been published or doesn't exist.`,
            },
          ],
          isError: true,
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: `Scheduled post cancelled.\n\n**ID:** ${removed.id}\n**Was scheduled for:** ${new Date(removed.scheduled_time).toLocaleString()}`,
          },
        ],
        structuredContent: { cancelled: true, post: removed },
      };
    }
  );

  // ─── Edit Scheduled Post ────────────────────────────────────

  server.registerTool(
    "linkedin_edit_scheduled",
    {
      title: "Edit Scheduled Post",
      description: `Edit a pending scheduled post — change text, visibility, or scheduled time.

Args:
  - id (string): The scheduled post ID
  - text (string, optional): New post content
  - visibility ("PUBLIC" | "CONNECTIONS", optional): New visibility
  - scheduled_time (string, optional): New publish time (ISO 8601)

Only pending posts can be edited.`,
      inputSchema: {
        id: z.string().min(1).describe("The scheduled post ID to edit"),
        text: z
          .string()
          .max(MAX_POST_LENGTH)
          .optional()
          .describe("New post content"),
        visibility: z
          .enum(["PUBLIC", "CONNECTIONS"])
          .optional()
          .describe("New visibility"),
        scheduled_time: z
          .string()
          .optional()
          .describe("New publish time (ISO 8601)"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id, text, visibility, scheduled_time }) => {
      const updates: Partial<{ text: string; visibility: "PUBLIC" | "CONNECTIONS"; scheduled_time: number }> = {};
      if (text !== undefined) updates.text = text;
      if (visibility !== undefined) updates.visibility = visibility;
      if (scheduled_time !== undefined) {
        const ms = new Date(scheduled_time).getTime();
        if (isNaN(ms)) {
          return {
            content: [{ type: "text" as const, text: `Error: Invalid date "${scheduled_time}"` }],
            isError: true,
          };
        }
        updates.scheduled_time = ms;
      }

      const updated = updateScheduledPost(id, updates);
      if (!updated) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Error: No pending scheduled post found with ID "${id}".`,
            },
          ],
          isError: true,
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: `Scheduled post updated.\n\n${formatPostForDisplay(updated)}`,
          },
        ],
        structuredContent: updated,
      };
    }
  );
}
