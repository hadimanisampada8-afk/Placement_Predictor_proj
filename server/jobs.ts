import { companiesCareerPages, type CareerPage } from "../shared/companies-careers";
import type { JobOpportunity, WorkMode } from "../shared/jobs";

export type JobBoardSource = {
  company: string;
  provider: "greenhouse" | "lever";
  board: string;
  careersUrl: string;
  logoUrl?: string;
};

type FeedResult = {
  jobs: JobOpportunity[];
  configuredSources: number;
  sourceErrors: string[];
  fetchedAt: string;
  cached: boolean;
};

type FeedOptions = {
  refresh?: boolean;
  sources?: JobBoardSource[];
  fetchImpl?: FeedFetch;
};

type FeedFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

const defaultJobSources: JobBoardSource[] = [
  {
    company: "Cloudflare",
    provider: "greenhouse",
    board: "cloudflare",
    careersUrl: "https://www.cloudflare.com/careers/"
  },
  {
    company: "Reddit",
    provider: "greenhouse",
    board: "reddit",
    careersUrl: "https://redditinc.com/careers"
  }
];
const feedCacheTtlMs = 10 * 60 * 1000;
const feedCache = new Map<string, { result: FeedResult; expiresAt: number }>();

const skillTerms = [
  "TypeScript", "JavaScript", "Python", "Java", "C++", "C#", "C", "Go", "Ruby", "PHP", "Kotlin", "Swift",
  "SQL", "NoSQL", "MongoDB", "PostgreSQL", "MySQL", "HTML", "CSS", "React", "Angular", "Vue", "Node.js",
  "Express", "Next.js", "Spring Boot", "Django", "Flask", ".NET", "REST API", "GraphQL", "Git", "Docker",
  "Kubernetes", "AWS", "Azure", "GCP", "Linux", "Machine Learning", "Data Structures", "Algorithms",
  "TensorFlow", "PyTorch", "Power BI", "Tableau", "Figma", "Jenkins", "Redis", "Cypress", "Playwright"
];

export function getCareerPages(): CareerPage[] {
  const pages = [...companiesCareerPages];
  for (const source of readJobSources()) {
    if (!pages.some(page => page.company.toLowerCase() === source.company.toLowerCase())) {
      pages.push({ company: source.company, url: source.careersUrl });
    }
  }
  return pages;
}

export async function fetchJobFeed(options: FeedOptions = {}): Promise<FeedResult> {
  const sources = options.sources ?? readJobSources();
  const cacheKey = JSON.stringify(sources);
  const cachedFeed = feedCache.get(cacheKey);
  if (!options.refresh && cachedFeed && cachedFeed.expiresAt > Date.now()) {
    return { ...cachedFeed.result, cached: true };
  }

  const sourceErrors = new Set<string>();
  const results = await Promise.all(sources.map(async source => {
    try {
      return source.provider === "greenhouse"
        ? await fetchGreenhouse(source, options.fetchImpl ?? fetch)
        : await fetchLever(source, options.fetchImpl ?? fetch);
    } catch (error) {
      console.error(`Job feed request failed for ${source.company}:`, error instanceof Error ? error.name : "UnknownError");
      sourceErrors.add(source.company);
      return [];
    }
  }));
  const jobs = results.flat().sort((a, b) => dateValue(b.postedAt) - dateValue(a.postedAt));
  const result: FeedResult = {
    jobs,
    configuredSources: sources.length,
    sourceErrors: [...sourceErrors],
    fetchedAt: new Date().toISOString(),
    cached: false
  };
  if (sources.length > sourceErrors.size) {
    feedCache.set(cacheKey, {
      result: { ...result, sourceErrors: [] },
      expiresAt: Date.now() + feedCacheTtlMs
    });
    return result;
  }
  if (cachedFeed) {
    return {
      ...cachedFeed.result,
      configuredSources: sources.length,
      sourceErrors: [...sourceErrors],
      cached: true
    };
  }
  return result;
}

function readJobSources(): JobBoardSource[] {
  const raw = process.env.JOB_BOARD_SOURCES;
  if (!raw?.trim()) return defaultJobSources;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("JOB_BOARD_SOURCES must contain a valid JSON array.");
  }
  if (!Array.isArray(parsed)) throw new Error("JOB_BOARD_SOURCES must contain a JSON array.");
  if (parsed.length === 0) return defaultJobSources;
  return parsed.map((item, index) => {
    if (!isRecord(item) || typeof item.company !== "string" || !item.company.trim() ||
      (item.provider !== "greenhouse" && item.provider !== "lever") ||
      typeof item.board !== "string" || !/^[a-z0-9-]+$/i.test(item.board) ||
      typeof item.careersUrl !== "string" || !isHttpsUrl(item.careersUrl) ||
      (item.logoUrl !== undefined && (typeof item.logoUrl !== "string" || !isHttpsUrl(item.logoUrl)))) {
      throw new Error(`JOB_BOARD_SOURCES entry ${index + 1} has invalid company, provider, board, careersUrl, or logoUrl fields.`);
    }
    return {
      company: item.company.trim(),
      provider: item.provider,
      board: item.board,
      careersUrl: item.careersUrl,
      ...(typeof item.logoUrl === "string" ? { logoUrl: item.logoUrl } : {})
    };
  });
}

async function fetchGreenhouse(source: JobBoardSource, fetchImpl: FeedFetch): Promise<JobOpportunity[]> {
  const response = await fetchImpl(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(source.board)}/jobs?content=true`, {
    signal: AbortSignal.timeout(10000),
    headers: { Accept: "application/json" }
  });
  if (!response.ok) throw new Error(`Greenhouse returned HTTP ${response.status}.`);
  const payload: unknown = await response.json();
  if (!isRecord(payload) || !Array.isArray(payload.jobs)) throw new Error("Greenhouse returned an invalid feed.");
  return payload.jobs.flatMap(item => {
    if (!isRecord(item) || typeof item.id !== "number" || typeof item.title !== "string" ||
      typeof item.absolute_url !== "string" || !isRecord(item.location) || typeof item.location.name !== "string") return [];
    const body = typeof item.content === "string" ? stripHtml(item.content) : "";
    const job = normalizeJob(source, String(item.id), item.title, item.location.name, item.absolute_url, body, {
      postedAt: null,
      modeHint: ""
    });
    return job ? [job] : [];
  });
}

async function fetchLever(source: JobBoardSource, fetchImpl: FeedFetch): Promise<JobOpportunity[]> {
  const response = await fetchImpl(`https://api.lever.co/v0/postings/${encodeURIComponent(source.board)}?mode=json`, {
    signal: AbortSignal.timeout(10000),
    headers: { Accept: "application/json" }
  });
  if (!response.ok) throw new Error(`Lever returned HTTP ${response.status}.`);
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) throw new Error("Lever returned an invalid feed.");
  return payload.flatMap(item => {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.text !== "string" ||
      typeof item.hostedUrl !== "string") return [];
    const categories = isRecord(item.categories) ? item.categories : {};
    const location = typeof categories.location === "string" ? categories.location : "Not specified";
    const body = typeof item.descriptionPlain === "string" ? item.descriptionPlain :
      typeof item.description === "string" ? stripHtml(item.description) : "";
    const job = normalizeJob(source, item.id, item.text, location, item.hostedUrl, body, {
      postedAt: typeof item.createdAt === "number" ? new Date(item.createdAt).toISOString() : null,
      modeHint: typeof item.workplaceType === "string" ? item.workplaceType : ""
    });
    return job ? [job] : [];
  });
}

function normalizeJob(
  source: JobBoardSource,
  id: string,
  title: string,
  location: string,
  applyUrl: string,
  description: string,
  metadata: { postedAt: string | null; modeHint: string }
): JobOpportunity | null {
  if (!isTargetRole(title)) return null;
  const safeApplyUrl = validateApplicationUrl(applyUrl, source.provider);
  const searchable = `${title} ${description}`;
  const experienceMatch = searchable.match(/\b(?:minimum|min\.?)\s*(\d+(?:\.\d+)?)\s*(?:\+)?\s*(?:years?|yrs?)\b/i) ??
    searchable.match(/\b(\d+(?:\.\d+)?)\s*(?:\+)?\s*(?:years?|yrs?)\s+(?:of\s+)?experience\b/i);
  const fresherEligible = /\b(fresher|fresh graduate|entry.level|new graduate|campus hire|graduate trainee|early career|0\s*[-–to]+\s*1\s*years?)\b/i.test(searchable)
    ? true
    : experienceMatch && Number(experienceMatch[1]) > 1 ? false : null;
  const deadlineMatch = searchable.match(/\b(?:apply|application)\s+(?:by|before|deadline[:\s]+)\s*(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b/i);
  return {
    id: `${source.provider}:${source.board}:${id}`,
    company: source.company,
    title: title.trim(),
    location: location.trim() || "Not specified",
    workMode: determineWorkMode(metadata.modeHint, `${location} ${description}`),
    requiredSkills: skillTerms.filter(skill => containsTerm(searchable, skill)),
    experience: experienceMatch ? `${experienceMatch[1]}+ years` : fresherEligible ? "Entry level / fresher" : "Not specified",
    fresherEligible,
    postedAt: safeIsoDate(metadata.postedAt),
    deadline: deadlineMatch ? parseDate(deadlineMatch[1]) : null,
    url: safeApplyUrl,
    source: source.provider === "greenhouse" ? "Greenhouse official company board" : "Lever official company board",
    logoUrl: source.logoUrl ?? null
  };
}

function isTargetRole(title: string): boolean {
  if (/\bdeveloper (?:experience|platform|relations|advocate|community|gtm)\b|\bhead of developer\b/i.test(title)) return false;
  return /\b(?:software|front.?end|back.?end|full.?stack|web)\s+(?:developer|engineer|programmer)\b|\b(?:java|python)\s+developer\b|\b(?:associate|graduate)\s+(?:(?:software|application)\s+)?(?:developer|engineer)\b|\bengineer trainee\b|\bapplications?\s+(?:developer|engineer|programmer)\b|\b(?:data|machine learning|devops|cloud|platform|qa|test|site reliability)\s+engineer\b|\btechnology analyst\b/i.test(title);
}

function determineWorkMode(hint: string, text: string): WorkMode {
  const value = `${hint} ${text}`.toLowerCase();
  if (/\bremote\b/.test(value)) return "Remote";
  if (/\bhybrid\b/.test(value)) return "Hybrid";
  if (/\bon.?site\b/.test(value)) return "On-site";
  return "Unspecified";
}

function validateApplicationUrl(value: string, provider: JobBoardSource["provider"]): string {
  const url = new URL(value);
  const allowedHosts = provider === "greenhouse"
    ? ["greenhouse.io"]
    : ["lever.co"];
  if (url.protocol !== "https:" || !allowedHosts.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
    throw new Error("The job feed included a non-official application URL.");
  }
  return url.toString();
}

function safeIsoDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function parseDate(value: string): string | null {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function dateValue(value: string | null): number {
  return value ? new Date(value).getTime() : 0;
}

function stripHtml(value: string): string {
  return value.replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/\s+/g, " ").trim();
}

function containsTerm(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9+#])${escaped}($|[^a-z0-9+#])`, "i").test(text);
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
