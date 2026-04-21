/**
 * Post Scheduler
 *
 * Stores scheduled posts in a local JSON file and runs a background
 * interval that checks for posts due to be published.
 */

import fs from "node:fs";
import path from "node:path";
import { linkedinRestRequest, getAccessToken, handleApiError } from "./linkedin-api.js";
import { LINKEDIN_REST_BASE, LINKEDIN_API_VERSION } from "../constants.js";
import axios from "axios";

// ─── Types ──────────────────────────────────────────────────

export interface ScheduledPost {
  [key: string]: unknown;     // Index signature for MCP SDK compatibility
  id: string;
  text: string;
  visibility: "PUBLIC" | "CONNECTIONS";
  author_urn: string;
  scheduled_time: number;     // Unix timestamp (ms)
  created_at: number;         // When the schedule was created
  status: "pending" | "published" | "failed";
  post_urn?: string;          // Set after successful publish
  error?: string;             // Set if publish failed
}

interface ScheduleStore {
  posts: ScheduledPost[];
}

// ─── File persistence ───────────────────────────────────────

const SCHEDULE_FILE = "linkedin_scheduled_posts.json";

function scheduleFilePath(): string {
  return path.resolve(
    process.env.LINKEDIN_TOKEN_PATH
      ? path.dirname(process.env.LINKEDIN_TOKEN_PATH)
      : ".",
    SCHEDULE_FILE
  );
}

function loadSchedule(): ScheduleStore {
  try {
    const raw = fs.readFileSync(scheduleFilePath(), "utf-8");
    return JSON.parse(raw) as ScheduleStore;
  } catch {
    return { posts: [] };
  }
}

function saveSchedule(store: ScheduleStore): void {
  fs.writeFileSync(scheduleFilePath(), JSON.stringify(store, null, 2), "utf-8");
}

// ─── Schedule management ────────────────────────────────────

export function addScheduledPost(post: { text: string; visibility: "PUBLIC" | "CONNECTIONS"; author_urn: string; scheduled_time: number }): ScheduledPost {
  const store = loadSchedule();
  const newPost: ScheduledPost = {
    text: post.text,
    visibility: post.visibility,
    author_urn: post.author_urn,
    scheduled_time: post.scheduled_time,
    id: `sched_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    created_at: Date.now(),
    status: "pending",
  };
  store.posts.push(newPost);
  saveSchedule(store);
  return newPost;
}

export function getScheduledPosts(status?: "pending" | "published" | "failed"): ScheduledPost[] {
  const store = loadSchedule();
  if (status) {
    return store.posts.filter((p) => p.status === status);
  }
  return store.posts;
}

export function cancelScheduledPost(id: string): ScheduledPost | null {
  const store = loadSchedule();
  const idx = store.posts.findIndex((p) => p.id === id && p.status === "pending");
  if (idx === -1) return null;
  const removed = store.posts.splice(idx, 1)[0];
  saveSchedule(store);
  return removed;
}

export function updateScheduledPost(
  id: string,
  updates: Partial<Pick<ScheduledPost, "text" | "visibility" | "scheduled_time">>
): ScheduledPost | null {
  const store = loadSchedule();
  const post = store.posts.find((p) => p.id === id && p.status === "pending");
  if (!post) return null;
  if (updates.text !== undefined) post.text = updates.text;
  if (updates.visibility !== undefined) post.visibility = updates.visibility;
  if (updates.scheduled_time !== undefined) post.scheduled_time = updates.scheduled_time;
  saveSchedule(store);
  return post;
}

// ─── Publish a single post ──────────────────────────────────

async function publishPost(post: ScheduledPost): Promise<{ success: boolean; post_urn?: string; error?: string }> {
  try {
    const accessToken = await getAccessToken();
    const postBody = {
      author: post.author_urn,
      commentary: post.text,
      visibility: post.visibility,
      distribution: {
        feedDistribution: "MAIN_FEED",
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    };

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

    const postUrn =
      response.headers["x-restli-id"] ??
      response.headers["x-linkedin-id"] ??
      "unknown";

    return { success: true, post_urn: postUrn };
  } catch (error) {
    return { success: false, error: handleApiError(error) };
  }
}

// ─── Background checker ─────────────────────────────────────

let intervalHandle: ReturnType<typeof setInterval> | null = null;

async function checkAndPublish(): Promise<void> {
  const store = loadSchedule();
  const now = Date.now();
  let changed = false;

  for (const post of store.posts) {
    if (post.status !== "pending") continue;
    if (post.scheduled_time > now) continue;

    // Time to publish!
    const result = await publishPost(post);
    if (result.success) {
      post.status = "published";
      post.post_urn = result.post_urn;
      console.error(`[Scheduler] Published post ${post.id} -> ${result.post_urn}`);
    } else {
      post.status = "failed";
      post.error = result.error;
      console.error(`[Scheduler] Failed to publish ${post.id}: ${result.error}`);
    }
    changed = true;
  }

  if (changed) {
    saveSchedule(store);
  }
}

export function startScheduler(intervalMs: number = 30_000): void {
  if (intervalHandle) return; // Already running
  console.error(`[Scheduler] Started — checking every ${intervalMs / 1000}s`);
  // Check immediately on start
  checkAndPublish().catch((err) => console.error("[Scheduler] Error:", err));
  // Then check periodically
  intervalHandle = setInterval(() => {
    checkAndPublish().catch((err) => console.error("[Scheduler] Error:", err));
  }, intervalMs);
}

export function stopScheduler(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
    console.error("[Scheduler] Stopped");
  }
}
