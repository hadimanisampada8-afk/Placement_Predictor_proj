import { describe, expect, test } from "bun:test";
import { fetchJobFeed } from "./jobs";

describe("live job feed", () => {
  test("uses verified defaults, caches feeds, and keeps cached listings during an outage", async () => {
    const previousSources = process.env.JOB_BOARD_SOURCES;
    process.env.JOB_BOARD_SOURCES = "[]";
    let requestCount = 0;
    const fetchImpl = async (input: string | URL): Promise<Response> => {
      requestCount += 1;
      const url = String(input);
      if (url.includes("/reddit/")) return new Response("Unavailable", { status: 503 });
      return new Response(JSON.stringify({
        jobs: [{
          id: 101,
          title: "Associate Software Engineer",
          location: { name: "Remote" },
          absolute_url: "https://boards.greenhouse.io/cloudflare/jobs/101",
          content: "Java and Python experience."
        }, {
          id: 102,
          title: "Events Manager, Developer Platform",
          location: { name: "Remote" },
          absolute_url: "https://boards.greenhouse.io/cloudflare/jobs/102",
          content: "Event management."
        }, {
          id: 103,
          title: "Head of Developer GTM",
          location: { name: "Remote" },
          absolute_url: "https://boards.greenhouse.io/cloudflare/jobs/103",
          content: "Go-to-market leadership."
        }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    };

    try {
      const first = await fetchJobFeed({ refresh: true, fetchImpl });
      expect(first.configuredSources).toBe(2);
      expect(first.jobs.map(job => job.company)).toEqual(["Cloudflare"]);
      expect(first.sourceErrors).toEqual(["Reddit"]);
      expect(first.cached).toBe(false);
      expect(requestCount).toBe(2);

      const cached = await fetchJobFeed({ fetchImpl });
      expect(cached.cached).toBe(true);
      expect(cached.jobs).toEqual(first.jobs);
      expect(cached.sourceErrors).toEqual([]);
      expect(requestCount).toBe(2);

      const stale = await fetchJobFeed({
        refresh: true,
        fetchImpl: async () => {
          requestCount += 1;
          return new Response("Unavailable", { status: 503 });
        }
      });
      expect(stale.cached).toBe(true);
      expect(stale.jobs).toEqual(first.jobs);
      expect(stale.sourceErrors).toEqual(["Cloudflare", "Reddit"]);
      expect(requestCount).toBe(4);
    } finally {
      if (previousSources === undefined) delete process.env.JOB_BOARD_SOURCES;
      else process.env.JOB_BOARD_SOURCES = previousSources;
    }
  });
});
