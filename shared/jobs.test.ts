import { describe, expect, test } from "bun:test";
import { extractResumeCandidate, matchResumeToJob, type JobOpportunity } from "./jobs";

describe("resume-based job matching", () => {
  test("extracts technical skills, education, cohort and certifications from resume text", () => {
    const candidate = extractResumeCandidate(`Alex Morgan | alex.morgan@example.com | (415) 555-0112
Education
B.Tech Computer Science, North University, 2027
Technical Skills: Java, React, SQL
Certifications
AWS Certified Cloud Practitioner`);

    expect(candidate.name).toBe("Alex Morgan");
    expect(candidate.skills).toContain("Java");
    expect(candidate.languages).toContain("Java");
    expect(candidate.graduationYear).toBe(2027);
    expect(candidate.education).toContain("B.Tech");
    expect(candidate.certifications).toContain("AWS Certified Cloud Practitioner");
  });

  test("calculates a skill and fresher-cohort match and returns missing skills", () => {
    const candidate = extractResumeCandidate("B.Tech, graduating in 2027. Java and React.");
    const job: JobOpportunity = {
      id: "greenhouse:example:1",
      company: "Example",
      title: "Graduate Software Developer",
      location: "Remote",
      workMode: "Remote",
      requiredSkills: ["Java", "React", "Python"],
      experience: "Entry level / fresher",
      fresherEligible: true,
      postedAt: null,
      deadline: null,
      url: "https://boards.greenhouse.io/example/jobs/1",
      source: "Greenhouse official company board",
      logoUrl: null
    };

    const result = matchResumeToJob(candidate, job);

    expect(result.score).toBe(73);
    expect(result.matchedSkills).toEqual(["Java", "React"]);
    expect(result.missingSkills).toEqual(["Python"]);
  });
});
