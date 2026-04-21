#!/usr/bin/env node
/**
 * LinkedIn MCP Server (linkedin-mcp-server)
 *
 * An MCP server that connects Claude to LinkedIn, enabling:
 *  - Creating and managing posts
 *  - Searching and browsing jobs
 *  - Viewing profile information
 *  - Checking authentication status
 *
 * Usage:
 *   npm start           — Run via stdio (for Claude Desktop / MCP clients)
 *   npm run auth        — Authenticate with LinkedIn (one-time setup)
 *   npm run dev         — Development mode with auto-reload
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

// Tool registrations
import { registerProfileTools } from "./tools/profile.js";
import { registerPostTools } from "./tools/posts.js";
import { registerJobTools } from "./tools/jobs.js";
import { registerAuthTools } from "./tools/auth-tools.js";
import { registerScheduleTools } from "./tools/schedule.js";

// Background scheduler
import { startScheduler } from "./services/scheduler.js";

// ─── Create Server ──────────────────────────────────────────

const server = new McpServer({
  name: "linkedin-mcp-server",
  version: "1.0.0",
});

// ─── Register All Tools ─────────────────────────────────────

registerAuthTools(server);     // linkedin_auth_status, linkedin_auth_help
registerProfileTools(server);  // linkedin_get_profile, linkedin_get_member_id
registerPostTools(server);     // linkedin_create_post, linkedin_delete_post, linkedin_get_posts
registerJobTools(server);      // linkedin_search_jobs, linkedin_get_job_details
registerScheduleTools(server); // linkedin_draft_post, linkedin_schedule_post, linkedin_list_scheduled, etc.

// ─── Start Server (stdio transport for local MCP clients) ───

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Log to stderr (stdout is reserved for MCP protocol)
  // Start the background scheduler (checks every 30s for due posts)
  startScheduler(30_000);

  console.error("LinkedIn MCP Server running via stdio");
  console.error("Tools: auth, profile, posts, jobs, scheduling");
  console.error("Scheduler: running (checks every 30s)");
}

main().catch((error) => {
  console.error("Fatal error starting LinkedIn MCP Server:", error);
  process.exit(1);
});
