/**
 * LinkedIn Job Tools
 *
 * - linkedin_search_jobs:     Search for jobs on LinkedIn
 * - linkedin_get_job_details: Get details for a specific job listing
 *
 * Note: These use LinkedIn's public/guest job search pages since the
 * official Job Posting API requires a Talent Solutions partnership.
 * Results are parsed from the public job listings.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import axios from "axios";
import { LINKEDIN_JOBS_GUEST_BASE, DEFAULT_PAGE_SIZE } from "../constants.js";
import { ResponseFormat } from "../types.js";
import { handleApiError } from "../services/linkedin-api.js";

// ─── HTML parsing helpers (lightweight, no cheerio needed) ───

function extractText(html: string, startTag: string, endTag: string): string {
  const startIdx = html.indexOf(startTag);
  if (startIdx === -1) return "";
  const contentStart = startIdx + startTag.length;
  const endIdx = html.indexOf(endTag, contentStart);
  if (endIdx === -1) return "";
  return html
    .slice(contentStart, endIdx)
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function extractAllBetween(html: string, startTag: string, endTag: string): string[] {
  const results: string[] = [];
  let cursor = 0;
  while (true) {
    const startIdx = html.indexOf(startTag, cursor);
    if (startIdx === -1) break;
    const contentStart = startIdx + startTag.length;
    const endIdx = html.indexOf(endTag, contentStart);
    if (endIdx === -1) break;
    results.push(html.slice(contentStart, endIdx));
    cursor = endIdx + endTag.length;
  }
  return results;
}

interface ParsedJob {
  title: string;
  company: string;
  location: string;
  link: string;
  datePosted: string;
  jobId: string;
}

function parseJobListings(html: string): ParsedJob[] {
  const jobs: ParsedJob[] = [];

  // LinkedIn job cards are in <li> elements within the jobs list
  const cardBlocks = extractAllBetween(
    html,
    '<div class="base-card',
    "</li>"
  );

  for (const block of cardBlocks) {
    // Extract job link and ID
    const linkMatch = block.match(
      /href="(https:\/\/www\.linkedin\.com\/jobs\/view\/[^"?]*)/
    );
    const link = linkMatch?.[1] ?? "";
    const jobIdMatch = link.match(/\/jobs\/view\/[^/]*?-(\d+)/);
    const jobId = jobIdMatch?.[1] ?? "";

    // Title
    const title = extractText(
      block,
      'class="base-search-card__title">',
      "</h3>"
    ) || extractText(block, 'class="base-search-card__title">', "</a>");

    // Company
    const company = extractText(
      block,
      'class="base-search-card__subtitle">',
      "</h4>"
    ) || extractText(block, 'class="hidden-nested-link">', "</a>");

    // Location
    const location = extractText(
      block,
      'class="job-search-card__location">',
      "</span>"
    );

    // Date posted
    const datePosted = extractText(
      block,
      'class="job-search-card__listdate"',
      "</time>"
    ).replace(/^[^>]*>/, ""); // Remove any remaining attribute text

    if (title || company) {
      jobs.push({ title, company, location, link, datePosted, jobId });
    }
  }

  return jobs;
}

// ─── Tool Registration ──────────────────────────────────────

export function registerJobTools(server: McpServer): void {
  // ─── Search Jobs ──────────────────────────────────────────

  server.registerTool(
    "linkedin_search_jobs",
    {
      title: "Search LinkedIn Jobs",
      description: `Search for job listings on LinkedIn by keywords, location, and filters.

This uses LinkedIn's public job search (no API key required), so it works
without LinkedIn Developer App approval.

Args:
  - keywords (string): Job search keywords (e.g. "software engineer", "data scientist")
  - location (string, optional): Location filter (e.g. "San Francisco", "Remote", "India")
  - date_posted ("past24hours" | "pastWeek" | "pastMonth"): Recency filter
  - start (number): Pagination offset (default: 0, increments of 25)
  - response_format ("markdown" | "json"): Output format

Returns a list of job listings with title, company, location, link, and date posted.

Examples:
  - { keywords: "React developer", location: "Remote" }
  - { keywords: "product manager", location: "New York", date_posted: "pastWeek" }`,
      inputSchema: {
        keywords: z
          .string()
          .min(1, "Keywords are required")
          .max(200)
          .describe("Job search keywords"),
        location: z
          .string()
          .max(100)
          .optional()
          .describe("Location filter (city, state, or 'Remote')"),
        date_posted: z
          .enum(["past24hours", "pastWeek", "pastMonth"])
          .optional()
          .describe("Filter by when the job was posted"),
        start: z
          .number()
          .int()
          .min(0)
          .default(0)
          .describe("Pagination offset (increments of 25)"),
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
    async ({ keywords, location, date_posted, start, response_format }) => {
      try {
        // Build the guest API URL
        const params: Record<string, string | number> = {
          keywords,
          start,
        };
        if (location) params.location = location;
        if (date_posted) {
          // LinkedIn uses f_TPR param: r86400 (24h), r604800 (week), r2592000 (month)
          const tprMap: Record<string, string> = {
            past24hours: "r86400",
            pastWeek: "r604800",
            pastMonth: "r2592000",
          };
          params.f_TPR = tprMap[date_posted] ?? "";
        }

        const response = await axios.get(
          `${LINKEDIN_JOBS_GUEST_BASE}/seeMoreJobPostings/search`,
          {
            params,
            timeout: 30_000,
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
                "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
              Accept: "text/html",
            },
          }
        );

        const html = response.data as string;
        const jobs = parseJobListings(html);

        const output = {
          query: { keywords, location, date_posted },
          count: jobs.length,
          start,
          jobs: jobs.map((j) => ({
            ...j,
            apply_url: j.link
              ? `${j.link}?trk=public_jobs_apply`
              : null,
          })),
          has_more: jobs.length >= 25,
          next_start: jobs.length >= 25 ? start + 25 : null,
        };

        let textContent: string;
        if (response_format === ResponseFormat.MARKDOWN) {
          if (jobs.length === 0) {
            textContent = `No jobs found for "${keywords}"${location ? ` in ${location}` : ""}. Try broader keywords or a different location.`;
          } else {
            const lines = [
              `# LinkedIn Jobs: "${keywords}"${location ? ` in ${location}` : ""}`,
              "",
              `Found ${jobs.length} listings (page starting at ${start}):`,
              "",
            ];
            for (let i = 0; i < jobs.length; i++) {
              const j = jobs[i];
              lines.push(`### ${i + 1}. ${j.title}`);
              lines.push(`- **Company:** ${j.company}`);
              lines.push(`- **Location:** ${j.location}`);
              if (j.datePosted) lines.push(`- **Posted:** ${j.datePosted}`);
              if (j.link) lines.push(`- **Link:** ${j.link}`);
              lines.push("");
            }
            if (output.has_more) {
              lines.push(
                `_More results available. Use start=${output.next_start} for next page._`
              );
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

  // ─── Get Job Details ──────────────────────────────────────

  server.registerTool(
    "linkedin_get_job_details",
    {
      title: "Get LinkedIn Job Details",
      description: `Get detailed information about a specific LinkedIn job listing.

Fetches the full job description, requirements, company info, and apply link
for a given job ID.

Args:
  - job_id (string): The LinkedIn job ID (numeric, e.g. "3812345678")
    This is returned in the jobId field from linkedin_search_jobs.
  - response_format ("markdown" | "json"): Output format

Returns:
  - title: Job title
  - company: Company name
  - location: Job location
  - description: Full job description text
  - criteria: Job criteria (seniority, employment type, etc.)
  - apply_url: Direct link to apply`,
      inputSchema: {
        job_id: z
          .string()
          .min(1, "Job ID is required")
          .describe("LinkedIn job ID (numeric)"),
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
    async ({ job_id, response_format }) => {
      try {
        const response = await axios.get(
          `${LINKEDIN_JOBS_GUEST_BASE}/jobPosting/${job_id}`,
          {
            timeout: 30_000,
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
                "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
              Accept: "text/html",
            },
          }
        );

        const html = response.data as string;

        // Parse job details from the HTML
        const title =
          extractText(html, 'class="top-card-layout__title">', "</h1>") ||
          extractText(html, 'class="topcard__title">', "</h1>");

        const company =
          extractText(
            html,
            'class="topcard__org-name-link',
            "</a>"
          ).replace(/^[^>]*>/, "") ||
          extractText(html, 'class="top-card-layout__company-name">', "</a>") ||
          extractText(html, 'class="topcard__flavor--black-link">', "</a>");

        const location =
          extractText(
            html,
            'class="topcard__flavor--bullet">',
            "</span>"
          ) ||
          extractText(
            html,
            'class="top-card-layout__bullet">',
            "</span>"
          );

        // Full description
        const descriptionBlock =
          extractText(
            html,
            'class="description__text',
            '<footer'
          ) ||
          extractText(
            html,
            'class="show-more-less-html__markup',
            "</div>"
          );
        const description = descriptionBlock
          .replace(/<br\s*\/?>/gi, "\n")
          .replace(/<li>/gi, "\n- ")
          .replace(/<[^>]*>/g, "")
          .replace(/\n{3,}/g, "\n\n")
          .trim();

        // Criteria (seniority, employment type, etc.)
        const criteriaBlocks = extractAllBetween(
          html,
          'class="description__job-criteria-text',
          "</span>"
        );
        const criteriaLabels = extractAllBetween(
          html,
          'class="description__job-criteria-subheader">',
          "</h3>"
        );
        const criteria: Record<string, string> = {};
        for (let i = 0; i < criteriaLabels.length; i++) {
          const label = criteriaLabels[i]
            .replace(/<[^>]*>/g, "")
            .trim();
          const value = (criteriaBlocks[i] ?? "")
            .replace(/^[^>]*>/, "")
            .replace(/<[^>]*>/g, "")
            .trim();
          if (label && value) criteria[label] = value;
        }

        const applyUrl = `https://www.linkedin.com/jobs/view/${job_id}/?trk=public_jobs_apply`;

        const output = {
          job_id,
          title,
          company,
          location,
          description: description.slice(0, 5000), // Cap at 5000 chars
          criteria,
          apply_url: applyUrl,
          linkedin_url: `https://www.linkedin.com/jobs/view/${job_id}/`,
        };

        let textContent: string;
        if (response_format === ResponseFormat.MARKDOWN) {
          const lines = [
            `# ${title || "Job Details"}`,
            "",
            `**Company:** ${company}`,
            `**Location:** ${location}`,
          ];
          if (Object.keys(criteria).length > 0) {
            for (const [k, v] of Object.entries(criteria)) {
              lines.push(`**${k}:** ${v}`);
            }
          }
          lines.push("");
          lines.push("## Description");
          lines.push("");
          lines.push(description.slice(0, 3000) || "(No description available)");
          lines.push("");
          lines.push(`**Apply:** ${applyUrl}`);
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
}
