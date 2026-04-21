// LinkedIn API base URLs
export const LINKEDIN_API_BASE = "https://api.linkedin.com";
export const LINKEDIN_REST_BASE = "https://api.linkedin.com/rest";
export const LINKEDIN_OAUTH_BASE = "https://www.linkedin.com/oauth/v2";
export const LINKEDIN_JOBS_GUEST_BASE = "https://www.linkedin.com/jobs-guest/jobs/api";

// OAuth2 endpoints
export const OAUTH_AUTHORIZE_URL = `${LINKEDIN_OAUTH_BASE}/authorization`;
export const OAUTH_TOKEN_URL = `${LINKEDIN_OAUTH_BASE}/accessToken`;

// API versioning — LinkedIn requires YYYYMM format
export const LINKEDIN_API_VERSION = "202604";

// Scopes needed for each feature
export const OAUTH_SCOPES = [
  "openid",
  "profile",
  "email",
  "w_member_social",  // Post on behalf of user
].join(" ");

// Rate limits & constraints
export const CHARACTER_LIMIT = 25000;
export const MAX_POST_LENGTH = 3000;  // LinkedIn post text limit
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

// Token file location (stored alongside the server)
export const TOKEN_FILE = "linkedin_tokens.json";
