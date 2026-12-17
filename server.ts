import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import path from "path";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import mongoose from "mongoose";
import { companies } from "./shared/companies";
import { predictPlacement } from "./shared/prediction";
import type { DashboardData, PredictionInput } from "./shared/types";
import { Prediction, Student, User } from "./server/models";

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const currentYear = new Date().getFullYear();
const workerPath = path.join(import.meta.dir, "node_modules", "pdfjs-dist", "build", "pdf.worker.min.mjs");
const sessionCookie = "placement_session";
const sessionDurationMs = 7 * 24 * 60 * 60 * 1000;
const scryptAsync = promisify(scrypt);

app.use(express.json({ limit: "32kb" }));

app.get("/api/health", (_req, res) => {
  const readyState = mongoose.connection.readyState;
  const database = readyState === 1 ? "connected" : readyState === 2 ? "connecting" : "disconnected";
  res.json({
    status: "ok",
    database,
    databaseConfigured: Boolean(process.env.MONGODB_URI),
    message: database === "connected" ? "MongoDB is connected." : "Set MONGODB_URI and verify Atlas access to enable account and prediction storage."
  });
});

app.post("/api/auth/register", async (req, res) => {
  if (!databaseReady(res)) return;
  const body = asRecord(req.body);
  const name = readText(body?.name, 80);
  const email = readEmail(body?.email);
  const password = body?.password;
  if (!name || !email || typeof password !== "string" || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: "Enter a name, valid email address, and password between 8 and 128 characters." });
  }

  const passwordSalt = randomBytes(16).toString("hex");
  const passwordHash = await hashPassword(password, passwordSalt);
  const user = await User.create({ name, email, passwordSalt, passwordHash });
  await startSession(user, res);
  res.status(201).json({ user: publicUser(user) });
});

app.post("/api/auth/login", async (req, res) => {
  if (!databaseReady(res)) return;
  const body = asRecord(req.body);
  const email = readEmail(body?.email);
  const password = body?.password;
  if (!email || typeof password !== "string" || password.length > 128) {
    return res.status(400).json({ error: "Enter a valid email address and password." });
  }
  const user = await User.findOne({ email });
  if (!user || !await verifyPassword(password, user.passwordSalt, user.passwordHash)) {
    return res.status(401).json({ error: "Email or password is incorrect." });
  }
  await startSession(user, res);
  res.json({ user: publicUser(user) });
});

app.get("/api/auth/me", async (req, res) => {
  if (!databaseReady(res)) return;
  const user = await findSessionUser(req);
  if (!user) return res.json({ user: null, student: null });
  const student = await Student.findOne({ userId: user._id }).lean();
  res.json({ user: publicUser(user), student: student ? studentData(student) : null });
});

app.post("/api/auth/logout", async (req, res) => {
  const user = databaseReady(res) ? await findSessionUser(req) : null;
  if (!databaseReady(res)) return clearSession(res).status(503).json({ error: databaseErrorMessage });
  if (user) {
    user.sessionTokenHash = undefined as unknown as string;
    user.sessionExpiresAt = undefined as unknown as Date;
    await user.save();
  }
  clearSession(res).json({ ok: true });
});

app.get("/api/profile", async (req, res) => {
  if (!databaseReady(res)) return;
  const user = await authenticatedUser(req, res);
  if (!user) return;
  const student = await Student.findOne({ userId: user._id }).lean();
  res.json({ student: student ? studentData(student) : null });
});

app.put("/api/profile", async (req, res) => {
  if (!databaseReady(res)) return;
  const user = await authenticatedUser(req, res);
  if (!user) return;
  const input = readPredictionInput(req.body);
  if (!input) return res.status(400).json({ error: "Please enter valid values in all profile fields." });
  const student = await saveStudent(user, input);
  res.json({ student: studentData(student.toObject()) });
});

app.get("/api/dashboard", async (req, res) => {
  if (!databaseReady(res)) return;
  const user = await authenticatedUser(req, res);
  if (!user) return;
  const [student, history, aggregate] = await Promise.all([
    Student.findOne({ userId: user._id }).lean(),
    Prediction.find({ userId: user._id }).sort({ createdAt: -1 }).limit(10).lean(),
    Prediction.aggregate([
      { $match: { userId: user._id } },
      {
        $group: {
          _id: null,
          predictionCount: { $sum: 1 },
          averageScore: { $avg: "$result.score" },
          eligibleCount: { $sum: { $cond: ["$result.eligible", 1, 0] } }
        }
      }
    ])
  ]);
  const stats = aggregate[0];
  const predictionHistory = history as unknown as Array<{
    _id: { toString(): string };
    result: import("./shared/types").PredictionResult;
    createdAt: Date;
  }>;
  const dashboard: DashboardData = {
    student: student ? studentData(student) : null,
    latestPrediction: predictionHistory[0]?.result ?? null,
    history: predictionHistory.map(record => ({
      id: record._id.toString(),
      score: record.result.score,
      eligible: record.result.eligible,
      status: record.result.status,
      createdAt: record.createdAt.toISOString()
    })),
    statistics: {
      predictionCount: stats?.predictionCount ?? 0,
      averageScore: stats ? Math.round(stats.averageScore) : null,
      eligibleCount: stats?.eligibleCount ?? 0
    }
  };
  res.json(dashboard);
});

app.post("/api/predict", async (req, res) => {
  if (!databaseReady(res)) return;
  const user = await authenticatedUser(req, res);
  if (!user) return;
  const input = readPredictionInput(req.body);
  if (!input) return res.status(400).json({ error: "Please enter valid values in all profile fields." });

  const student = await saveStudent(user, input);
  const result = predictPlacement(input);
  const record = await Prediction.create({ userId: user._id, studentId: student._id, input, result });
  res.status(201).json({
    result,
    savedAt: record.createdAt.toISOString(),
    predictionId: record._id.toString()
  });
});

app.get("/api/companies", (_req, res) => {
  res.json(companies);
});

app.get("/assets/pdf.worker.min.mjs", (_req, res, next) => {
  res.type("application/javascript").sendFile(workerPath, error => {
    if (error) next(error);
  });
});

app.get("/js/:file.js", async (req, res) => {
  if (req.params.file !== "predictor") return res.sendStatus(404);
  const result = await Bun.build({
    entrypoints: [path.join(import.meta.dir, "client", "predictor.ts")],
    target: "browser"
  });
  const output = result.outputs[0];
  if (!result.success || !output) {
    console.error("Could not build the browser application:", result.logs);
    return res.status(500).json({ error: "The application could not be loaded. Check the server logs." });
  }
  res.type("application/javascript").send(await output.text());
});

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});
app.use(express.static(path.join(import.meta.dir, "public")));
app.use((error: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  const status = error.status ?? (error.message.includes("duplicate key") ? 409 : 500);
  if (status >= 500) console.error("Request failed:", error.name);
  const message = status === 413
    ? "Request is too large."
    : status === 409
      ? "An account with that email already exists."
      : status >= 500
        ? "The request could not be completed. Check the server logs and database status."
        : "Invalid request.";
  res.status(status).json({ error: message });
});

function databaseReady(res: Response): boolean {
  if (mongoose.connection.readyState === 1) return true;
  res.status(503).json({ error: databaseErrorMessage });
  return false;
}

const databaseErrorMessage = "Student data is temporarily unavailable. Configure MONGODB_URI and confirm the MongoDB Atlas network access settings.";

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function readText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length > 0 && text.length <= maxLength ? text : null;
}

function readEmail(value: unknown): string | null {
  const email = readText(value, 254)?.toLowerCase();
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function readNumber(value: unknown, minimum: number, maximum: number, integer = false): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) return null;
  return integer && !Number.isInteger(value) ? null : value;
}

function readPredictionInput(value: unknown): PredictionInput | null {
  const input = asRecord(value);
  if (!input) return null;
  const name = readText(input.name, 80);
  const studentId = input.studentId === "" ? "" : readText(input.studentId, 32);
  const program = readText(input.program, 80);
  const graduationYear = readNumber(input.graduationYear, 2020, 2100, true);
  const cgpa = readNumber(input.cgpa, 0, 10);
  const backlogs = readNumber(input.backlogs, 0, 50, true);
  const attendance = readNumber(input.attendance, 0, 100);
  const sscMarks = readNumber(input.sscMarks, 0, 100);
  const hscMarks = readNumber(input.hscMarks, 0, 100);
  const internships = readNumber(input.internships, 0, 20, true);
  const projects = readNumber(input.projects, 0, 50, true);
  const certifications = readNumber(input.certifications, 0, 50, true);
  const aptitudeScore = readNumber(input.aptitudeScore, 0, 100);
  const softSkillsScore = readNumber(input.softSkillsScore, 0, 100);
  if (
    !name || studentId === null || !program || graduationYear === null || cgpa === null ||
    backlogs === null || attendance === null || sscMarks === null || hscMarks === null ||
    internships === null || projects === null || certifications === null ||
    aptitudeScore === null || softSkillsScore === null || !Array.isArray(input.skillsList) ||
    input.skillsList.length > 30 || !input.skillsList.every(skill => typeof skill === "string" && skill.trim().length > 0 && skill.trim().length <= 40)
  ) return null;

  const skillsList = input.skillsList.map(skill => (skill as string).trim())
    .filter((skill, index, list) => list.findIndex(item => item.toLowerCase() === skill.toLowerCase()) === index);
  return {
    name, studentId, program, graduationYear, cgpa, backlogs, attendance, skillsList,
    sscMarks, hscMarks, internships, projects, certifications, aptitudeScore, softSkillsScore
  };
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const derivedKey = await scryptAsync(password, salt, 64) as Buffer;
  return derivedKey.toString("hex");
}

async function verifyPassword(password: string, salt: string, expectedHash: string): Promise<boolean> {
  const expected = Buffer.from(expectedHash, "hex");
  const actual = Buffer.from(await hashPassword(password, salt), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function startSession(user: InstanceType<typeof User>, res: Response): Promise<void> {
  const token = randomBytes(32).toString("hex");
  user.sessionTokenHash = tokenHash(token);
  user.sessionExpiresAt = new Date(Date.now() + sessionDurationMs);
  await user.save();
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${sessionCookie}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${sessionDurationMs / 1000}${secure}`);
}

function clearSession(res: Response): Response {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${sessionCookie}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);
  return res;
}

async function findSessionUser(req: Request): Promise<InstanceType<typeof User> | null> {
  const cookie = req.headers.cookie?.split(";").map(value => value.trim())
    .find(value => value.startsWith(`${sessionCookie}=`));
  const token = cookie?.slice(sessionCookie.length + 1);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return User.findOne({ sessionTokenHash: tokenHash(token), sessionExpiresAt: { $gt: new Date() } });
}

async function authenticatedUser(req: Request, res: Response): Promise<InstanceType<typeof User> | null> {
  const user = await findSessionUser(req);
  if (user) return user;
  res.status(401).json({ error: "Please sign in to continue." });
  return null;
}

function publicUser(user: InstanceType<typeof User>): { name: string; email: string } {
  return { name: user.name, email: user.email };
}

async function saveStudent(user: InstanceType<typeof User>, input: PredictionInput) {
  return Student.findOneAndUpdate(
    { userId: user._id },
    { $set: input, $setOnInsert: { userId: user._id } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );
}

function studentData(student: Record<string, unknown>): PredictionInput {
  return {
    name: student.name as string,
    studentId: student.studentId as string,
    program: student.program as string,
    graduationYear: student.graduationYear as number,
    cgpa: student.cgpa as number,
    backlogs: student.backlogs as number,
    attendance: student.attendance as number,
    skillsList: student.skillsList as string[],
    sscMarks: student.sscMarks as number,
    hscMarks: student.hscMarks as number,
    internships: student.internships as number,
    projects: student.projects as number,
    certifications: student.certifications as number,
    aptitudeScore: student.aptitudeScore as number,
    softSkillsScore: student.softSkillsScore as number
  };
}

async function startServer(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI is not set. The server will start, but account and student-data APIs will return 503.");
  } else {
    try {
      await mongoose.connect(uri);
      console.log("MongoDB Atlas connection established.");
    } catch (error) {
      console.error("MongoDB connection failed. Check MONGODB_URI, Atlas network access, and database credentials.", error instanceof Error ? error.name : "UnknownError");
    }
  }
  app.listen(PORT, () => {
    console.log(`Placement Eligibility Predictor 2.0 is running at http://localhost:${PORT}`);
  });
}

void startServer();
