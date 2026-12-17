import type { AssessmentQuestion } from "./types";

export const assessmentQuestions: AssessmentQuestion[] = [
  {
    id: "js-equality",
    category: "Technical",
    prompt: "Which JavaScript operator checks value and type equality?",
    options: ["==", "===", "=", "!="],
    answer: 1,
    explanation: "The strict equality operator (===) compares both value and type."
  },
  {
    id: "http-success",
    category: "Technical",
    prompt: "Which HTTP status code usually indicates a successful resource creation?",
    options: ["200", "201", "301", "404"],
    answer: 1,
    explanation: "HTTP 201 Created is commonly returned when a request creates a resource."
  },
  {
    id: "sql-rows",
    category: "Technical",
    prompt: "Which SQL clause filters rows before they are grouped?",
    options: ["HAVING", "ORDER BY", "WHERE", "LIMIT"],
    answer: 2,
    explanation: "WHERE filters source rows; HAVING filters grouped results."
  },
  {
    id: "series",
    category: "Aptitude",
    prompt: "What comes next in the sequence: 3, 6, 12, 24, ...?",
    options: ["30", "36", "48", "54"],
    answer: 2,
    explanation: "Each term doubles, so the next term is 48."
  },
  {
    id: "work-rate",
    category: "Aptitude",
    prompt: "If 5 people finish a task in 12 days, how many days would 10 people take at the same rate?",
    options: ["3", "6", "10", "24"],
    answer: 1,
    explanation: "The work is 5 × 12 = 60 person-days; 60 ÷ 10 = 6 days."
  },
  {
    id: "probability",
    category: "Aptitude",
    prompt: "A fair coin is tossed twice. What is the probability of getting two heads?",
    options: ["1/2", "1/3", "1/4", "3/4"],
    answer: 2,
    explanation: "The four equally likely outcomes are HH, HT, TH and TT; one is two heads."
  }
];
