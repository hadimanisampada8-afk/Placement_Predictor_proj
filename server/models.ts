import { model, Schema } from "mongoose";
import type { PredictionInput, PredictionResult } from "../shared/types";

const userSchema = new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  passwordSalt: { type: String, required: true },
  passwordHash: { type: String, required: true },
  sessionTokenHash: { type: String, default: undefined },
  sessionExpiresAt: { type: Date, default: undefined }
}, { timestamps: true });

const studentSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  studentId: { type: String, trim: true, maxlength: 32, default: "" },
  program: { type: String, required: true, trim: true, maxlength: 80 },
  graduationYear: { type: Number, required: true, min: 2020, max: 2100 },
  cgpa: { type: Number, required: true, min: 0, max: 10 },
  backlogs: { type: Number, required: true, min: 0, max: 50 },
  attendance: { type: Number, required: true, min: 0, max: 100 },
  skillsList: { type: [String], required: true, default: [] },
  sscMarks: { type: Number, required: true, min: 0, max: 100 },
  hscMarks: { type: Number, required: true, min: 0, max: 100 },
  internships: { type: Number, required: true, min: 0, max: 20 },
  projects: { type: Number, required: true, min: 0, max: 50 },
  certifications: { type: Number, required: true, min: 0, max: 50 },
  aptitudeScore: { type: Number, required: true, min: 0, max: 100 },
  softSkillsScore: { type: Number, required: true, min: 0, max: 100 }
}, { timestamps: true });

const predictionInputSchema = new Schema<PredictionInput>({
  name: { type: String, required: true },
  studentId: { type: String, required: true },
  program: { type: String, required: true },
  graduationYear: { type: Number, required: true },
  cgpa: { type: Number, required: true },
  backlogs: { type: Number, required: true },
  attendance: { type: Number, required: true },
  skillsList: { type: [String], required: true },
  sscMarks: { type: Number, required: true },
  hscMarks: { type: Number, required: true },
  internships: { type: Number, required: true },
  projects: { type: Number, required: true },
  certifications: { type: Number, required: true },
  aptitudeScore: { type: Number, required: true },
  softSkillsScore: { type: Number, required: true }
}, { _id: false });

const checkSchema = new Schema({
  label: { type: String, required: true },
  passed: { type: Boolean, required: true },
  detail: { type: String, required: true }
}, { _id: false });

const factorSchema = new Schema({
  label: { type: String, required: true },
  score: { type: Number, required: true },
  weight: { type: Number, required: true }
}, { _id: false });

const predictionResultSchema = new Schema<PredictionResult>({
  eligible: { type: Boolean, required: true },
  score: { type: Number, required: true, min: 0, max: 100 },
  status: { type: String, required: true },
  checks: { type: [checkSchema], required: true },
  factors: { type: [factorSchema], required: true },
  suggestions: { type: [String], required: true },
  modelName: { type: String, required: true }
}, { _id: false });

const predictionSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  studentId: { type: Schema.Types.ObjectId, ref: "Student", required: true },
  input: { type: predictionInputSchema, required: true },
  result: { type: predictionResultSchema, required: true }
}, { timestamps: true });

predictionSchema.index({ userId: 1, createdAt: -1 });

const jobBookmarkSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  jobId: { type: String, required: true, maxlength: 240 },
  company: { type: String, required: true, maxlength: 100 },
  title: { type: String, required: true, maxlength: 200 },
  location: { type: String, required: true, maxlength: 200 },
  url: { type: String, required: true, maxlength: 1000 },
  requiredSkills: { type: [String], default: [] },
  workMode: { type: String, required: true, maxlength: 40 },
  postedAt: { type: Date, default: null }
}, { timestamps: true });

jobBookmarkSchema.index({ userId: 1, jobId: 1 }, { unique: true });

const jobPreferenceSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
  company: { type: String, maxlength: 100, default: "" },
  role: { type: String, maxlength: 120, default: "" },
  location: { type: String, maxlength: 120, default: "" },
  workMode: { type: String, maxlength: 40, default: "" },
  experience: { type: String, maxlength: 40, default: "" },
  skills: { type: String, maxlength: 200, default: "" },
  minMatch: { type: Number, min: 0, max: 100, default: 0 },
  sort: { type: String, enum: ["match", "latest", "deadline"], default: "match" }
}, { timestamps: true });

const assessmentQuestionSchema = new Schema({
  id: { type: String, required: true },
  category: { type: String, required: true },
  difficulty: { type: String, enum: ["Easy", "Medium", "Hard"], required: true },
  prompt: { type: String, required: true },
  options: { type: [String], required: true, validate: (options: string[]) => options.length === 4 },
  correctOption: { type: Number, required: true, min: 0, max: 3 },
  explanation: { type: String, required: true },
  marks: { type: Number, required: true, min: 1 },
  skillTags: { type: [String], default: [] }
}, { _id: false });

const assessmentAttemptSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  round: { type: Number, required: true, enum: [1, 2, 3] },
  attemptNumber: { type: Number, required: true, min: 1 },
  questions: { type: [assessmentQuestionSchema], required: true },
  selectedAnswers: { type: [Schema.Types.Mixed], required: true, default: [] },
  durationSeconds: { type: Number, required: true },
  startedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  status: { type: String, enum: ["in_progress", "completed"], required: true, default: "in_progress" },
  result: { type: Schema.Types.Mixed, default: undefined }
}, { timestamps: true });

assessmentAttemptSchema.index({ userId: 1, round: 1, attemptNumber: 1 }, { unique: true });
assessmentAttemptSchema.index(
  { userId: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: "in_progress" } }
);

export const User = model("User", userSchema);
export const Student = model("Student", studentSchema);
export const Prediction = model("Prediction", predictionSchema);
export const JobBookmark = model("JobBookmark", jobBookmarkSchema);
export const JobPreference = model("JobPreference", jobPreferenceSchema);
export const AssessmentAttempt = model("AssessmentAttempt", assessmentAttemptSchema);
