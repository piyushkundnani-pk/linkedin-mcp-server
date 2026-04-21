// ─── OAuth Tokens ────────────────────────────────────────────
export interface LinkedInTokens {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  scope: string;
  token_type: string;
  // Timestamp when we saved it, so we can check expiry
  saved_at: number;
}

// ─── Profile ─────────────────────────────────────────────────
export interface LinkedInProfile {
  sub: string;            // Member URN (person ID)
  name: string;
  given_name: string;
  family_name: string;
  email: string;
  email_verified: boolean;
  picture?: string;
  locale?: { country: string; language: string };
}

export interface LinkedInMeResponse {
  id: string;
  localizedFirstName: string;
  localizedLastName: string;
  profilePicture?: {
    displayImage: string;
  };
}

// ─── Posts ────────────────────────────────────────────────────
export interface LinkedInPostRequest {
  author: string;             // e.g. "urn:li:person:xxxxx"
  commentary: string;
  visibility: "PUBLIC" | "CONNECTIONS" | "LOGGED_IN";
  distribution: {
    feedDistribution: "MAIN_FEED" | "NONE";
    targetEntities?: Array<unknown>;
    thirdPartyDistributionChannels?: Array<unknown>;
  };
  lifecycleState: "PUBLISHED" | "DRAFT";
  isReshareDisabledByAuthor: boolean;
}

export interface LinkedInPost {
  id: string;
  author: string;
  commentary?: string;
  visibility: string;
  lifecycleState: string;
  created: { time: number };
  lastModified: { time: number };
}

// ─── Jobs (Guest/Unofficial) ─────────────────────────────────
export interface LinkedInJobListing {
  title: string;
  company: string;
  location: string;
  link: string;
  datePosted?: string;
  description?: string;
  jobId?: string;
}

// ─── Response Helpers ────────────────────────────────────────
export enum ResponseFormat {
  MARKDOWN = "markdown",
  JSON = "json",
}
