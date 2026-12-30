export type WorkMode = "Remote" | "Hybrid" | "On-site" | "Unspecified";

export interface ResumeCandidate {
  name: string | null;
  skills: string[];
  languages: string[];
  education: string | null;
  graduationYear: number | null;
  experience: string | null;
  certifications: string[];
}

export interface JobOpportunity {
  id: string;
  company: string;
  title: string;
  location: string;
  workMode: WorkMode;
  requiredSkills: string[];
  experience: string;
  fresherEligible: boolean | null;
  postedAt: string | null;
  deadline: string | null;
  url: string;
  source: string;
  logoUrl: string | null;
}

export interface JobPreferences {
  company: string;
  role: string;
  location: string;
  workMode: string;
  experience: string;
  skills: string;
  minMatch: number;
  sort: "match" | "latest" | "deadline";
}

const skillVocabulary = [
  "TypeScript", "JavaScript", "Python", "Java", "C++", "C#", "C", "Go", "Ruby", "PHP", "Kotlin", "Swift",
  "SQL", "NoSQL", "MongoDB", "PostgreSQL", "MySQL", "HTML", "CSS", "React", "Angular", "Vue", "Node.js",
  "Express", "Next.js", "Spring Boot", "Django", "Flask", ".NET", "REST API", "GraphQL", "Git", "Docker",
  "Kubernetes", "AWS", "Azure", "GCP", "Linux", "Machine Learning", "Data Structures", "Algorithms",
  "TensorFlow", "PyTorch", "Power BI", "Tableau", "Figma", "Jenkins", "Redis", "Cypress", "Playwright"
];

const programmingLanguages = new Set([
  "TypeScript", "JavaScript", "Python", "Java", "C++", "C#", "C", "Go", "Ruby", "PHP", "Kotlin", "Swift"
]);

export function extractResumeCandidate(text: string): ResumeCandidate {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const normalized = text.replace(/\s+/g, " ");
  const lower = normalized.toLowerCase();
  const name = lines.slice(0, 3).map(line =>
    line.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, " ")
      .replace(/https?:\/\/\S+|www\.\S+/gi, " ")
      .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, " ")
      .split(/[|•·,;]/)[0].trim()
  ).find(line =>
    line.length >= 3 && line.length <= 60 &&
    !/resume|curriculum vitae|education|experience|skills/i.test(line) &&
    /^[a-z][a-z .'-]+$/i.test(line)
  ) ?? null;
  const skills = skillVocabulary.filter(skill => containsTerm(lower, skill)).sort((a, b) => a.localeCompare(b));
  const educationLine = lines.find(line => line.length > 12 &&
    /\b(b\.?tech|b\.?e\.?|bachelor|master|m\.?tech|mca|bca|degree|university|college|education)\b/i.test(line));
  const graduationYear = normalized.match(/\b(?:20\d{2})\b/g)?.map(Number)
    .find(year => year >= new Date().getFullYear() - 8 && year <= new Date().getFullYear() + 8) ?? null;
  const experienceMatch = normalized.match(/\b(\d+(?:\.\d+)?)\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:professional\s+)?experience\b/i);
  const certifications = lines.filter(line =>
    /\b(certified|certification|certificate|AWS Certified|Google Cloud|Microsoft Certified|Oracle Certified)\b/i.test(line)
  ).slice(0, 8);

  return {
    name,
    skills,
    languages: skills.filter(skill => programmingLanguages.has(skill)),
    education: educationLine ?? null,
    graduationYear,
    experience: experienceMatch ? `${experienceMatch[1]} years` : null,
    certifications
  };
}

export function matchResumeToJob(candidate: ResumeCandidate, job: JobOpportunity): {
  score: number;
  matchedSkills: string[];
  missingSkills: string[];
} {
  const candidateSkills = new Set(candidate.skills.map(normalizeSkill));
  const requiredSkills = job.requiredSkills.filter(skill => skill.trim().length > 0);
  const matchedSkills = requiredSkills.filter(skill => candidateSkills.has(normalizeSkill(skill)));
  const missingSkills = requiredSkills.filter(skill => !candidateSkills.has(normalizeSkill(skill)));
  const skillScore = requiredSkills.length ? matchedSkills.length / requiredSkills.length : 0;
  const hasCohortRequirement = /\b(?:202[0-9]|fresh(?:er|graduate)|graduate|campus)\b/i.test(`${job.title} ${job.experience}`);
  const cohortFit = hasCohortRequirement && candidate.graduationYear
    ? candidate.graduationYear >= new Date().getFullYear() ? 1 : 0
    : null;
  const score = Math.round((cohortFit === null ? skillScore : skillScore * 0.8 + cohortFit * 0.2) * 100);
  return { score, matchedSkills, missingSkills };
}

export function normalizeSkill(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9+#.]/g, "");
}

function containsTerm(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9+#])${escaped.toLowerCase()}($|[^a-z0-9+#])`, "i").test(text);
}
