import { describe, expect, test } from "bun:test";
import { createAssessmentReportPdf, makeQuestionSet, roundSettings, scoreAttempt } from "./assessment";
import { allAssessmentQuestions, roundOneQuestions, roundThreeQuestions, roundTwoQuestions } from "./assessment-bank";

describe("three-round assessment question bank", () => {
  test("contains the required unique question counts with valid four-option answers", () => {
    expect(roundOneQuestions).toHaveLength(20);
    expect(roundTwoQuestions.length).toBeGreaterThanOrEqual(25);
    expect(roundThreeQuestions).toHaveLength(20);
    expect(new Set(allAssessmentQuestions.map(question => question.id)).size).toBe(allAssessmentQuestions.length);
    for (const question of allAssessmentQuestions) {
      expect(question.options).toHaveLength(4);
      expect(new Set(question.options).size).toBe(4);
      expect(question.correctOption).toBeGreaterThanOrEqual(0);
      expect(question.correctOption).toBeLessThan(4);
      expect(question.marks).toBeGreaterThan(0);
      expect(question.explanation.length).toBeGreaterThan(20);
    }
  });

  test("selects the prescribed question count and preserves correct answers after shuffling", () => {
    for (const settings of roundSettings) {
      const bank = settings.round === 1 ? roundOneQuestions
        : settings.round === 2 ? roundTwoQuestions
          : roundThreeQuestions;
      const questions = makeQuestionSet(settings.round, ["Java"], "Java Developer");
      expect(questions).toHaveLength(settings.questionCount);
      for (const question of questions) {
        const source = bank.find(item => item.id === question.id);
        if (!source) throw new Error("Generated question is missing from its round bank.");
        expect(question.options[question.correctOption]).toBe(source.options[source.correctOption]);
      }
    }
  });

  test("prioritizes technical questions related to the candidate's declared role", () => {
    const questions = makeQuestionSet(2, [], "Java Developer");

    expect(questions.some(question => question.skillTags.includes("Java"))).toBe(true);
  });

  test("scores unanswered and incorrect answers on the server and applies the pass threshold", () => {
    const questions = makeQuestionSet(1, []);
    const startedAt = new Date("2026-12-24T05:00:00.000Z");
    const submittedAt = new Date(startedAt.getTime() + 10 * 60 * 1000);
    const answers = questions.map((question, index) => index < 12 ? question.correctOption : null);
    const result = scoreAttempt({
      round: 1,
      attemptNumber: 1,
      durationSeconds: 1800,
      startedAt,
      questions,
      selectedAnswers: answers
    }, submittedAt);

    expect(result.percentage).toBe(60);
    expect(result.passed).toBe(true);
    expect(result.correctAnswers).toBe(12);
    expect(result.wrongAnswers).toBe(0);
    expect(result.unanswered).toBe(8);
    expect(result.timeTakenSeconds).toBe(600);
    expect(result.categoryBreakdown.length).toBeGreaterThan(0);
    const pdf = createAssessmentReportPdf(result).toString("ascii");
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf.includes("60%")).toBe(true);
    expect(pdf.endsWith("%%EOF\n")).toBe(true);
  });
});
