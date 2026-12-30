import type {
  AssessmentCategoryResult,
  PlacementAssessmentResult,
  PlacementRound
} from "../shared/placement-assessment";
import {
  roundOneQuestions,
  roundThreeQuestions,
  roundTwoQuestions,
  type AssessmentQuestionDefinition
} from "./assessment-bank";

export interface StoredAssessmentQuestion {
  id: string;
  category: string;
  difficulty: AssessmentQuestionDefinition["difficulty"];
  prompt: string;
  options: string[];
  correctOption: number;
  explanation: string;
  marks: number;
  skillTags: string[];
}

export interface ScoredAttempt {
  round: PlacementRound;
  attemptNumber: number;
  durationSeconds: number;
  startedAt: Date;
  questions: StoredAssessmentQuestion[];
  selectedAnswers: Array<number | null>;
}

export const roundSettings = [
  { round: 1 as const, title: "Aptitude & Basic Logical Assessment", questionCount: 20, durationSeconds: 30 * 60, passingPercent: 60 },
  { round: 2 as const, title: "Technical Assessment", questionCount: 25, durationSeconds: 40 * 60, passingPercent: 65 },
  { round: 3 as const, title: "Advanced Logical & Scenario-Based Assessment", questionCount: 20, durationSeconds: 35 * 60, passingPercent: 70 }
];

export function makeQuestionSet(round: PlacementRound, candidateSkills: string[], targetRole = ""): StoredAssessmentQuestion[] {
  const settings = roundSettings[round - 1];
  const bank = round === 1 ? roundOneQuestions : round === 2 ? roundTwoQuestions : roundThreeQuestions;
  if (bank.length < settings.questionCount) throw new Error(`Round ${round} question bank is incomplete.`);

  let selectionPool = bank;
  if (round === 2 && (candidateSkills.length || targetRole)) {
    const skills = candidateSkills.map(normalize);
    const profileText = `${candidateSkills.join(" ")} ${targetRole}`;
    const relatedTags = new Set<string>();
    for (const alias of skillAliases) {
      if (alias.pattern.test(profileText)) alias.tags.forEach(tag => relatedTags.add(normalize(tag)));
    }
    const personalized = bank.filter(question => question.skillTags.some(tag =>
      relatedTags.has(normalize(tag)) ||
      skills.some(skill => skill === normalize(tag) || skill.includes(normalize(tag)) || normalize(tag).includes(skill))
    ));
    const personalizedCount = Math.min(Math.ceil(settings.questionCount * 0.4), personalized.length);
    const suggestedDifficulty = candidateSkills.length >= 4 ? "Hard" : "Medium";
    const selected = [
      ...shuffle(personalized.filter(question => question.difficulty === suggestedDifficulty)),
      ...shuffle(personalized.filter(question => question.difficulty !== suggestedDifficulty))
    ].slice(0, personalizedCount);
    const selectedIds = new Set(selected.map(question => question.id));
    const remainder = shuffle(bank.filter(question => !selectedIds.has(question.id)))
      .slice(0, settings.questionCount - selected.length);
    selectionPool = [...selected, ...remainder];
  }

  return shuffle(selectionPool).slice(0, settings.questionCount).map(question => {
    const optionOrder = shuffle([0, 1, 2, 3]);
    return {
      id: question.id,
      category: question.category,
      difficulty: question.difficulty,
      prompt: question.prompt,
      options: optionOrder.map(index => question.options[index]),
      correctOption: optionOrder.indexOf(question.correctOption),
      explanation: question.explanation,
      marks: question.marks,
      skillTags: question.skillTags
    };
  });
}

export function scoreAttempt(attempt: ScoredAttempt, submittedAt: Date): PlacementAssessmentResult {
  const settings = roundSettings[attempt.round - 1];
  const categoryMap = new Map<string, AssessmentCategoryResult>();
  const review = attempt.questions.map((question, index) => {
    const selectedIndex = attempt.selectedAnswers[index] ?? null;
    const correct = selectedIndex !== null && selectedIndex === question.correctOption;
    const category = categoryMap.get(question.category) ?? {
      category: question.category,
      totalQuestions: 0,
      correctAnswers: 0,
      totalMarks: 0,
      marksObtained: 0,
      percentage: 0
    };
    category.totalQuestions += 1;
    category.totalMarks += question.marks;
    if (correct) {
      category.correctAnswers += 1;
      category.marksObtained += question.marks;
    }
    categoryMap.set(question.category, category);
    return {
      id: question.id,
      category: question.category,
      difficulty: question.difficulty,
      prompt: question.prompt,
      options: question.options,
      selectedIndex,
      correctIndex: question.correctOption,
      correctAnswer: question.options[question.correctOption],
      correct,
      explanation: question.explanation,
      marks: question.marks
    };
  });
  const categoryBreakdown = [...categoryMap.values()];
  for (const category of categoryBreakdown) {
    category.percentage = category.totalMarks ? Math.round(category.marksObtained / category.totalMarks * 100) : 0;
  }
  const correctAnswers = review.filter(question => question.correct).length;
  const questionsAttempted = attempt.selectedAnswers.filter(answer => answer !== null).length;
  const marksObtained = review.reduce((sum, question) => sum + (question.correct ? question.marks : 0), 0);
  const totalMarks = review.reduce((sum, question) => sum + question.marks, 0);
  const percentage = totalMarks ? Math.round(marksObtained / totalMarks * 100) : 0;
  const timeTakenSeconds = Math.max(0, Math.min(
    settings.durationSeconds,
    Math.floor((submittedAt.getTime() - attempt.startedAt.getTime()) / 1000)
  ));

  return {
    round: attempt.round,
    attemptNumber: attempt.attemptNumber,
    totalQuestions: attempt.questions.length,
    questionsAttempted,
    correctAnswers,
    wrongAnswers: questionsAttempted - correctAnswers,
    unanswered: attempt.questions.length - questionsAttempted,
    totalMarks,
    marksObtained,
    percentage,
    passed: percentage >= settings.passingPercent,
    timeTakenSeconds,
    completedAt: submittedAt.toISOString(),
    categoryBreakdown,
    review
  };
}

export function createAssessmentReportPdf(result: PlacementAssessmentResult): Buffer {
  const lines = [
    "Placement Assessment Result",
    `Round ${result.round} - Attempt ${result.attemptNumber}`,
    `${result.passed ? "PASS" : "NOT PASSED"} - ${result.percentage}%`,
    `Questions: ${result.totalQuestions}; answered: ${result.questionsAttempted}; correct: ${result.correctAnswers}`,
    `Wrong: ${result.wrongAnswers}; unanswered: ${result.unanswered}`,
    `Marks: ${result.marksObtained} / ${result.totalMarks}`,
    `Time taken: ${Math.floor(result.timeTakenSeconds / 60)}m ${result.timeTakenSeconds % 60}s`,
    `Completed: ${new Date(result.completedAt).toLocaleString("en-US")}`,
    "",
    "Category performance:",
    ...result.categoryBreakdown.map(category =>
      `${category.category}: ${category.correctAnswers}/${category.totalQuestions} correct (${category.percentage}%)`
    )
  ];
  const content = lines.map((line, index) =>
    `BT /F1 ${index === 0 ? 16 : 10} Tf 50 ${760 - index * 23} Td (${escapePdfText(line)}) Tj ET`
  ).join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
  ];
  let document = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(document.length);
    document += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = document.length;
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  document += offsets.slice(1).map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  document += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(document, "ascii");
}

function escapePdfText(value: string): string {
  return value.normalize("NFKD").replace(/[^\x20-\x7E]/g, "?").replace(/[\\()]/g, char => `\\${char}`);
}

const skillAliases: Array<{ pattern: RegExp; tags: string[] }> = [
  { pattern: /\bjava\b/i, tags: ["Java"] },
  { pattern: /\bpython\b/i, tags: ["Python"] },
  { pattern: /(?:^|[^a-z])c(?:\+\+|#)(?:$|[^a-z])|\bc programming\b|\bc language\b/i, tags: ["C"] },
  { pattern: /\b(javascript|typescript|react|vue|angular|frontend|front end|web developer)\b/i, tags: ["JavaScript", "HTML", "CSS", "Frontend"] },
  { pattern: /\b(node|express|backend|back end)\b/i, tags: ["JavaScript", "Full Stack", "Backend", "REST API"] },
  { pattern: /\b(mysql|postgres|sql|database)\b/i, tags: ["SQL", "DBMS", "Full Stack"] },
  { pattern: /\b(full.?stack|software engineer)\b/i, tags: ["Full Stack", "JavaScript", "HTML", "CSS", "Backend", "REST API", "Algorithms"] },
  { pattern: /\b(data structures?|algorithms?)\b/i, tags: ["Data Structures", "Algorithms"] }
];

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function shuffle<T>(values: T[]): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}
