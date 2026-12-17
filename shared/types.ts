export interface PredictionInput {
  name: string;
  studentId: string;
  program: string;
  graduationYear: number;
  cgpa: number;
  backlogs: number;
  attendance: number;
  skillsList: string[];
  sscMarks: number;
  hscMarks: number;
  internships: number;
  projects: number;
  certifications: number;
  aptitudeScore: number;
  softSkillsScore: number;
}

export interface PredictionCheck {
  label: string;
  passed: boolean;
  detail: string;
}

export interface PredictionFactor {
  label: string;
  score: number;
  weight: number;
}

export interface PredictionResult {
  eligible: boolean;
  score: number;
  status: string;
  checks: PredictionCheck[];
  factors: PredictionFactor[];
  suggestions: string[];
  modelName: string;
}

export interface PredictionRecord {
  id: string;
  score: number;
  eligible: boolean;
  status: string;
  createdAt: string;
}

export interface DashboardData {
  student: PredictionInput | null;
  latestPrediction: PredictionResult | null;
  history: PredictionRecord[];
  statistics: {
    predictionCount: number;
    averageScore: number | null;
    eligibleCount: number;
  };
}

export interface CompanyCriteria {
  id: string;
  name: string;
  initials: string;
  category: string;
  minCgpa: number;
  maxBacklogs: number;
  minAttendance: number;
  minSkills: number;
  graduationYears: number[];
  note: string;
}

export interface AssessmentQuestion {
  id: string;
  category: "Technical" | "Aptitude";
  prompt: string;
  options: string[];
  answer: number;
  explanation: string;
}