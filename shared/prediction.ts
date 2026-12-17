import type { PredictionInput, PredictionResult } from "./types";

const currentYear = new Date().getFullYear();

export function predictPlacement(input: PredictionInput): PredictionResult {
  const skills = input.skillsList.length;
  const graduationYearEligible =
    input.graduationYear >= currentYear && input.graduationYear <= currentYear + 6;
  const factors = [
    { label: "CGPA", score: input.cgpa * 10, weight: 20 },
    { label: "SSC marks", score: input.sscMarks, weight: 10 },
    { label: "HSC marks", score: input.hscMarks, weight: 10 },
    { label: "Internships", score: Math.min(input.internships / 2, 1) * 100, weight: 10 },
    { label: "Projects", score: Math.min(input.projects / 3, 1) * 100, weight: 10 },
    { label: "Certifications", score: Math.min(input.certifications / 3, 1) * 100, weight: 5 },
    { label: "Aptitude", score: input.aptitudeScore, weight: 15 },
    { label: "Soft skills", score: input.softSkillsScore, weight: 10 },
    { label: "Attendance", score: input.attendance, weight: 5 },
    { label: "Technical skills", score: Math.min(skills / 3, 1) * 100, weight: 5 }
  ];
  const score = Math.round(factors.reduce((total, factor) => total + factor.score * factor.weight / 100, 0));
  const checks = [
    { label: "Minimum CGPA", passed: input.cgpa >= 6, detail: `${input.cgpa.toFixed(2)} / 10 (example minimum: 6.00)` },
    { label: "Active backlogs", passed: input.backlogs === 0, detail: `${input.backlogs} active (example requirement: 0)` },
    { label: "Attendance", passed: input.attendance >= 75, detail: `${input.attendance}% (example minimum: 75%)` },
    { label: "Technical skills", passed: skills >= 3, detail: `${skills} listed (example recommendation: 3+)` },
    { label: "SSC marks", passed: input.sscMarks >= 50, detail: `${input.sscMarks}% (example minimum: 50%)` },
    { label: "HSC marks", passed: input.hscMarks >= 50, detail: `${input.hscMarks}% (example minimum: 50%)` },
    {
      label: "Graduation cohort",
      passed: graduationYearEligible,
      detail: `${input.graduationYear} (example window: ${currentYear}–${currentYear + 6})`
    }
  ];
  const suggestions: string[] = [];
  if (input.cgpa < 6) suggestions.push("Work toward a CGPA of at least 6.0; review core subjects with your faculty or study group.");
  if (input.backlogs > 0) suggestions.push("Prioritize clearing active backlogs before applying to roles with a no-backlog policy.");
  if (input.attendance < 75) suggestions.push("Build a consistent attendance routine and aim for at least 75%.");
  if (skills < 3) suggestions.push("Strengthen at least three job-relevant technical skills and demonstrate them in a project.");
  if (input.sscMarks < 50) suggestions.push("Review employer academic cutoffs for SSC marks and check whether your college offers alternate criteria.");
  if (input.hscMarks < 50) suggestions.push("Review employer academic cutoffs for HSC marks and check whether your college offers alternate criteria.");
  if (input.internships === 0) suggestions.push("Look for an internship, work placement or mentored industry project to build practical experience.");
  if (input.projects < 2) suggestions.push("Build and document a couple of focused projects that show your contribution and technical choices.");
  if (input.certifications === 0) suggestions.push("Consider a relevant course or certification, and prioritize demonstrable skills over certificate count.");
  if (input.aptitudeScore < 60) suggestions.push("Practice timed aptitude questions and review the reasoning behind missed answers.");
  if (input.softSkillsScore < 60) suggestions.push("Practice clear project explanations, teamwork examples and structured interview responses.");
  if (!graduationYearEligible) suggestions.push(`Check your placement cell's hiring window for the ${input.graduationYear} graduating class.`);
  if (!suggestions.length) suggestions.push("You meet these illustrative criteria. Tailor your resume and practice explaining your projects.");

  return {
    eligible: checks.every(check => check.passed),
    score,
    status: checks.every(check => check.passed) ? "Ready for employer screening" : "More preparation recommended",
    checks,
    factors,
    suggestions,
    modelName: "Transparent weighted baseline (not a trained ML model)"
  };
}
