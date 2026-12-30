export type PlacementRound = 1 | 2 | 3;
export type AssessmentStatus = "in_progress" | "completed";

export interface PlacementRoundInfo {
  round: PlacementRound;
  title: string;
  questionCount: number;
  durationSeconds: number;
  passingPercent: number;
  unlocked: boolean;
  bestPercentage: number | null;
  completedAttempts: number;
  activeAttemptId: string | null;
}

export interface AssessmentPublicQuestion {
  id: string;
  category: string;
  difficulty: "Easy" | "Medium" | "Hard";
  prompt: string;
  options: string[];
  marks: number;
  selectedIndex: number | null;
}

export interface AssessmentActiveAttempt {
  attemptId: string;
  round: PlacementRound;
  attemptNumber: number;
  startedAt: string;
  expiresAt: string;
  durationSeconds: number;
  questions: AssessmentPublicQuestion[];
}

export interface AssessmentCategoryResult {
  category: string;
  totalQuestions: number;
  correctAnswers: number;
  totalMarks: number;
  marksObtained: number;
  percentage: number;
}

export interface AssessmentReviewQuestion {
  id: string;
  category: string;
  difficulty: "Easy" | "Medium" | "Hard";
  prompt: string;
  options: string[];
  selectedIndex: number | null;
  correctIndex: number;
  correctAnswer: string;
  correct: boolean;
  explanation: string;
  marks: number;
}

export interface PlacementAssessmentResult {
  round: PlacementRound;
  attemptNumber: number;
  totalQuestions: number;
  questionsAttempted: number;
  correctAnswers: number;
  wrongAnswers: number;
  unanswered: number;
  totalMarks: number;
  marksObtained: number;
  percentage: number;
  passed: boolean;
  timeTakenSeconds: number;
  completedAt: string;
  categoryBreakdown: AssessmentCategoryResult[];
  review: AssessmentReviewQuestion[];
}

export interface AssessmentHistoryItem {
  id: string;
  round: PlacementRound;
  attemptNumber: number;
  status: AssessmentStatus;
  percentage: number | null;
  passed: boolean | null;
  correctAnswers: number | null;
  totalQuestions: number;
  timeTakenSeconds: number | null;
  startedAt: string;
  completedAt: string | null;
}

export interface PlacementAssessmentState {
  rounds: PlacementRoundInfo[];
  history: AssessmentHistoryItem[];
  activeAttempt: AssessmentActiveAttempt | null;
}
