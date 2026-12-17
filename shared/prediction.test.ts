import { describe, expect, test } from "bun:test";
import { predictPlacement } from "./prediction";
import type { PredictionInput } from "./types";

const strongProfile: PredictionInput = {
  name: "Alex Student",
  studentId: "STU-1",
  program: "B.Tech Computer Science",
  graduationYear: new Date().getFullYear(),
  cgpa: 9,
  backlogs: 0,
  attendance: 90,
  skillsList: ["TypeScript", "SQL", "React"],
  sscMarks: 90,
  hscMarks: 88,
  internships: 2,
  projects: 3,
  certifications: 3,
  aptitudeScore: 90,
  softSkillsScore: 90
};

describe("predictPlacement", () => {
  test("returns a maximum baseline score and all passed checks for a strong profile", () => {
    const result = predictPlacement(strongProfile);
    expect(result.score).toBe(93);
    expect(result.eligible).toBe(true);
    expect(result.checks.every(check => check.passed)).toBe(true);
    expect(result.modelName).toContain("not a trained ML model");
  });

  test("keeps a high readiness score separate from hard eligibility checks", () => {
    const result = predictPlacement({ ...strongProfile, backlogs: 1 });
    expect(result.score).toBe(93);
    expect(result.eligible).toBe(false);
    expect(result.checks.find(check => check.label === "Active backlogs")?.passed).toBe(false);
    expect(result.suggestions.some(item => item.includes("clearing active backlogs"))).toBe(true);
  });

  test("weights factor scores and caps count-based features", () => {
    const result = predictPlacement({
      ...strongProfile,
      internships: 20,
      projects: 50,
      certifications: 50,
      skillsList: ["A", "B", "C", "D"]
    });
    expect(result.factors.reduce((weight, factor) => weight + factor.weight, 0)).toBe(100);
    expect(result.factors.find(factor => factor.label === "Internships")?.score).toBe(100);
    expect(result.score).toBe(93);
  });
});
