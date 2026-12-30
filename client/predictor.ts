import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import { assessmentQuestions } from "../shared/assessment";
import { extractResumeCandidate, matchResumeToJob, type JobOpportunity, type JobPreferences, type ResumeCandidate } from "../shared/jobs";
import type { CareerPage } from "../shared/companies-careers";
import type {
  AssessmentActiveAttempt,
  AssessmentHistoryItem,
  AssessmentPublicQuestion,
  PlacementAssessmentResult,
  PlacementAssessmentState
} from "../shared/placement-assessment";
import type { AssessmentQuestion, CompanyCriteria, DashboardData, PredictionInput, PredictionResult } from "../shared/types";

interface ResumeAnalysis {
  fileName: string;
  score: number;
  wordCount: number;
  findings: { label: string; passed: boolean }[];
  suggestions: string[];
  candidate: ResumeCandidate;
}

interface SavedJob {
  id: string;
  company: string;
  title: string;
  location: string;
  url: string;
  requiredSkills: string[];
  workMode: string;
  postedAt: string | null;
}

interface JobFeed {
  jobs: JobOpportunity[];
  configuredSources: number;
  sourceErrors: string[];
  fetchedAt: string;
  cached: boolean;
  careerPages: CareerPage[];
}

const form = getElement<HTMLFormElement>("predictorForm");
const resultPanel = getElement<HTMLElement>("eligibilityResult");
const submitButton = getElement<HTMLButtonElement>("submitButton");
const storageNotice = getElement<HTMLElement>("storageNotice");
const currentYear = new Date().getFullYear();
let profile: PredictionInput | null = null;
let prediction: PredictionResult | null = null;
let assessment: { technical: number; aptitude: number; overall: number } | null = null;
let resumeSummary: ResumeAnalysis | null = null;
let companyCriteria: CompanyCriteria[] = [];
let jobFeed: JobFeed | null = null;
let savedJobs: SavedJob[] = [];
let jobPreferences: JobPreferences = defaultJobPreferences();
let candidate: ResumeCandidate | null = null;
let jobsLoaded = false;
let showingSavedJobs = false;
let placementAssessmentState: PlacementAssessmentState | null = null;
let activePlacementAttempt: AssessmentActiveAttempt | null = null;
let assessmentCurrentIndex = 0;
let assessmentTimer: number | null = null;
let assessmentAnswerQueue: Promise<void> = Promise.resolve();
let assessmentProgressSaveFailed = false;
let assessmentSubmissionInProgress = false;
let assessmentResult: PlacementAssessmentResult | null = null;
let assessmentResultAttemptId: string | null = null;
let predictionHistory: DashboardData["history"] = [];
let dashboardStatistics: DashboardData["statistics"] = { predictionCount: 0, averageScore: null, eligibleCount: 0 };
let account: { name: string; email: string } | null = null;
let authMode: "login" | "register" = "login";

GlobalWorkerOptions.workerSrc = "/assets/pdf.worker.min.mjs";
populateGraduationYears();
renderSkillsAssessment();
renderPracticeResources();
renderDashboard();
void boot();

document.querySelectorAll<HTMLButtonElement>("[data-auth-mode]").forEach(button => {
  button.addEventListener("click", () => setAuthMode(button.dataset.authMode === "register" ? "register" : "login"));
});

getElement<HTMLFormElement>("authForm").addEventListener("submit", async event => {
  event.preventDefault();
  hideError("authError");
  const submit = getElement<HTMLButtonElement>("authSubmit");
  submit.disabled = true;
  submit.textContent = authMode === "register" ? "Creating account…" : "Signing in…";
  const body: Record<string, string> = {
    email: getElement<HTMLInputElement>("authEmail").value.trim(),
    password: getElement<HTMLInputElement>("authPassword").value
  };
  if (authMode === "register") body.name = getElement<HTMLInputElement>("authName").value.trim();
  try {
    const response = await fetch(`/api/auth/${authMode === "register" ? "register" : "login"}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const payload: unknown = await response.json();
    if (!response.ok) throw new Error(readApiError(payload, "Account request failed."));
    if (!isAccountPayload(payload)) throw new Error("The account service returned an unexpected response.");
    account = payload.user;
    getElement<HTMLFormElement>("authForm").reset();
    showAuthenticatedApp();
    await loadDashboard();
    await loadCompanies();
    if (profile) fillProfileForm(profile);
    else getElement<HTMLInputElement>("name").value = account.name;
  } catch (error) {
    showError("authError", getErrorMessage(error, "Unable to connect. Check the server and database configuration."));
  } finally {
    submit.disabled = false;
    submit.innerHTML = authMode === "register" ? "Create account <span>→</span>" : "Sign in <span>→</span>";
  }
});

getElement<HTMLButtonElement>("logoutButton").addEventListener("click", async () => {
  try {
    const response = await fetch("/api/auth/logout", { method: "POST" });
    const payload: unknown = await response.json();
    if (!response.ok) throw new Error(readApiError(payload, "Sign out failed."));
    showLoggedOut();
  } catch (error) {
    showError("storageNotice", getErrorMessage(error, "Unable to sign out."));
    storageNotice.classList.add("notice-error");
    storageNotice.classList.remove("hidden");
  }
});

document.addEventListener("click", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const navTarget = target.closest<HTMLElement>("[data-nav]");
  if (navTarget) {
    event.preventDefault();
    navigateTo(navTarget.dataset.nav ?? "dashboard");
  }

  const answerButton = target.closest<HTMLButtonElement>("[data-practice-answer]");
  if (answerButton) {
    const answer = document.getElementById(answerButton.dataset.practiceAnswer ?? "");
    if (!answer) return;
    const expanded = answerButton.getAttribute("aria-expanded") === "true";
    answerButton.setAttribute("aria-expanded", String(!expanded));
    answerButton.textContent = expanded ? "Reveal answer" : "Hide answer";
    answer.classList.toggle("hidden", expanded);
  }
});

const menuToggle = getElement<HTMLButtonElement>("menuToggle");
menuToggle.addEventListener("click", () => {
  const sidebar = getElement<HTMLElement>("sidebar");
  const open = sidebar.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
});

getElement<HTMLButtonElement>("assessmentPrevious").addEventListener("click", () => {
  if (!activePlacementAttempt) return;
  assessmentCurrentIndex = Math.max(0, assessmentCurrentIndex - 1);
  renderAssessmentQuestion();
});
getElement<HTMLButtonElement>("assessmentNext").addEventListener("click", () => {
  if (!activePlacementAttempt) return;
  assessmentCurrentIndex = Math.min(activePlacementAttempt.questions.length - 1, assessmentCurrentIndex + 1);
  renderAssessmentQuestion();
});
getElement<HTMLButtonElement>("assessmentSubmit").addEventListener("click", () => void submitPlacementAssessment(false));
getElement<HTMLElement>("assessmentQuestionOptions").addEventListener("change", event => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || !activePlacementAttempt) return;
  const index = activePlacementAttempt.questions[assessmentCurrentIndex];
  if (!index) return;
  index.selectedIndex = Number(target.value);
  renderAssessmentQuestion();
  queueAssessmentAnswerSave();
});
document.addEventListener("click", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const start = target.closest<HTMLButtonElement>("[data-assessment-round]");
  if (start) {
    const round = Number(start.dataset.assessmentRound);
    if (round === 1 || round === 2 || round === 3) void startPlacementAssessment(round);
    return;
  }
  const questionButton = target.closest<HTMLButtonElement>("[data-assessment-question]");
  if (questionButton && activePlacementAttempt) {
    assessmentCurrentIndex = Number(questionButton.dataset.assessmentQuestion);
    renderAssessmentQuestion();
    return;
  }
  const historyButton = target.closest<HTMLButtonElement>("[data-assessment-review]");
  if (historyButton) {
    void reviewAssessmentAttempt(historyButton.dataset.assessmentReview ?? "");
    return;
  }
  if (target.closest("[data-assessment-home]")) {
    showAssessmentHome();
    return;
  }
  if (target.closest("[data-download-assessment-report]")) void downloadAssessmentReport();
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  hideError("eligibilityError");
  submitButton.disabled = true;
  submitButton.textContent = "Calculating…";
  const skillsList = getElement<HTMLInputElement>("skillsList").value
    .split(/[,;\n]/)
    .map(skill => skill.trim())
    .filter((skill, index, skills) => Boolean(skill) &&
      skills.findIndex(item => item.toLowerCase() === skill.toLowerCase()) === index);
  const input: PredictionInput = {
    name: getElement<HTMLInputElement>("name").value.trim(),
    studentId: getElement<HTMLInputElement>("studentId").value.trim(),
    program: getElement<HTMLInputElement>("program").value.trim(),
    graduationYear: Number(getElement<HTMLSelectElement>("graduationYear").value),
    cgpa: Number(getElement<HTMLInputElement>("cgpa").value),
    backlogs: Number(getElement<HTMLInputElement>("backlogs").value),
    attendance: Number(getElement<HTMLInputElement>("attendance").value),
    skillsList,
    sscMarks: Number(getElement<HTMLInputElement>("sscMarks").value),
    hscMarks: Number(getElement<HTMLInputElement>("hscMarks").value),
    internships: Number(getElement<HTMLInputElement>("internships").value),
    projects: Number(getElement<HTMLInputElement>("projects").value),
    certifications: Number(getElement<HTMLInputElement>("certifications").value),
    aptitudeScore: Number(getElement<HTMLInputElement>("aptitudeScore").value),
    softSkillsScore: Number(getElement<HTMLInputElement>("softSkillsScore").value)
  };

  try {
    const response = await fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input)
    });
    const payload: unknown = await response.json();
    if (!response.ok) throw new Error(readApiError(payload, "Prediction failed. Please review your details."));
    if (!isPredictionPayload(payload)) throw new Error("The prediction service returned an unexpected response.");
    profile = input;
    prediction = payload.result;
    renderPrediction(payload.result);
    await loadDashboard();
    renderCompanies();
    resultPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (error) {
    showError("eligibilityError", getErrorMessage(error, "Unable to calculate eligibility. Please try again."));
  } finally {
    submitButton.disabled = false;
    submitButton.innerHTML = "Predict placement readiness <span>→</span>";
  }
});

getElement<HTMLFormElement>("skillsForm").addEventListener("submit", event => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget as HTMLFormElement);
  const categoryScores = { Technical: { correct: 0, total: 0 }, Aptitude: { correct: 0, total: 0 } };
  const feedback = assessmentQuestions.map((question, index) => {
    const selected = Number(formData.get(question.id));
    const correct = selected === question.answer;
    const category = categoryScores[question.category];
    category.total += 1;
    if (correct) category.correct += 1;
    return { question, correct, selected };
  });
  const technical = Math.round(categoryScores.Technical.correct / categoryScores.Technical.total * 100);
  const aptitude = Math.round(categoryScores.Aptitude.correct / categoryScores.Aptitude.total * 100);
  assessment = { technical, aptitude, overall: Math.round(feedback.filter(item => item.correct).length / feedback.length * 100) };
  renderSkillsResult(feedback);
  renderDashboard();
});

getElement<HTMLInputElement>("resumeFile").addEventListener("change", async event => {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  hideError("resumeError");
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    showError("resumeError", "That file is over 5 MB. Choose a smaller resume and try again.");
    input.value = "";
    return;
  }
  getElement<HTMLElement>("resumeFileName").textContent = `Selected: ${file.name}`;
  getElement<HTMLElement>("resumeFileName").classList.remove("hidden");
  const dropzoneButton = document.querySelector<HTMLElement>(".upload-dropzone .button");
  if (dropzoneButton) dropzoneButton.textContent = "Analyzing…";

  try {
    const text = await readResumeText(file);
    const analysis = analyzeResume(file.name, text);
    resumeSummary = analysis;
    candidate = analysis.candidate;
    renderJobResumeDetails();
    renderJobs();
    renderResumeAnalysis(analysis);
  } catch (error) {
    showError("resumeError", getErrorMessage(error, "We could not read this file. Try a text-based PDF or plain text document."));
  } finally {
    if (dropzoneButton) dropzoneButton.textContent = "Browse files";
  }
});

getElement<HTMLInputElement>("jobResumeFile").addEventListener("change", async event => {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024 || (file.type && file.type !== "application/pdf") || !file.name.toLowerCase().endsWith(".pdf")) {
    showJobFeedNotice("Choose a PDF resume smaller than 5 MB. The document is processed in your browser and is not uploaded.");
    input.value = "";
    return;
  }
  showJobFeedNotice("Reading your resume locally…", false);
  try {
    const text = await readResumeText(file);
    candidate = extractResumeCandidate(text);
    resumeSummary = analyzeResume(file.name, text);
    renderJobResumeDetails();
    renderJobs();
    hideJobFeedNotice();
  } catch (error) {
    showJobFeedNotice(getErrorMessage(error, "Unable to read this PDF. Use a text-based PDF with selectable text."));
  } finally {
    input.value = "";
  }
});

getElement<HTMLButtonElement>("refreshJobs").addEventListener("click", () => void loadJobFeed(true));
getElement<HTMLButtonElement>("showSavedJobs").addEventListener("click", event => {
  showingSavedJobs = !showingSavedJobs;
  const button = event.currentTarget as HTMLButtonElement;
  button.setAttribute("aria-pressed", String(showingSavedJobs));
  renderJobs();
});
getElement<HTMLButtonElement>("saveJobPreferences").addEventListener("click", () => void saveJobFilters());
document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
  "#jobSearch, #jobCompany, #jobRole, #jobLocation, #jobWorkMode, #jobExperience, #jobSkills, #jobMinMatch, #jobSort"
).forEach(control => {
  control.addEventListener("input", renderJobs);
  control.addEventListener("change", renderJobs);
});
document.addEventListener("click", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const saveButton = target.closest<HTMLButtonElement>("[data-save-job]");
  if (saveButton) void toggleSavedJob(saveButton.dataset.saveJob ?? "");
});
document.addEventListener("error", event => {
  if (event.target instanceof HTMLImageElement && event.target.closest(".job-company-logo")) {
    event.target.hidden = true;
  }
}, true);

function getElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing required page element: ${id}`);
  return element as T;
}

function populateGraduationYears(): void {
  const select = getElement<HTMLSelectElement>("graduationYear");
  for (let year = currentYear - 1; year <= currentYear + 6; year += 1) {
    const option = document.createElement("option");
    option.value = String(year);
    option.textContent = String(year);
    select.append(option);
  }
}

async function boot(): Promise<void> {
  try {
    const healthResponse = await fetch("/api/health");
    const health: unknown = await healthResponse.json();
    if (healthResponse.ok && isHealthPayload(health)) setDatabaseStatus(health.database);
    const response = await fetch("/api/auth/me");
    const payload: unknown = await response.json();
    if (!response.ok) throw new Error(readApiError(payload, "Account service is unavailable."));
    if (!isSessionPayload(payload)) throw new Error("The account service returned an unexpected response.");
    if (!payload.user) {
      showLoggedOut();
      return;
    }
    account = payload.user;
    profile = payload.student;
    showAuthenticatedApp();
    await loadDashboard();
    await loadCompanies();
    if (profile) fillProfileForm(profile);
    else getElement<HTMLInputElement>("name").value = account.name;
  } catch (error) {
    showLoggedOut();
    showError("authError", getErrorMessage(error, "Unable to reach the application server."));
  }
}

function setAuthMode(mode: "login" | "register"): void {
  authMode = mode;
  getElement<HTMLElement>("authNameField").classList.toggle("hidden", mode !== "register");
  getElement<HTMLInputElement>("authName").required = mode === "register";
  getElement<HTMLInputElement>("authPassword").autocomplete = mode === "register" ? "new-password" : "current-password";
  getElement<HTMLElement>("authTitle").textContent = mode === "register" ? "Create your account" : "Welcome back";
  document.querySelectorAll<HTMLButtonElement>("[data-auth-mode]").forEach(button => {
    const active = button.dataset.authMode === mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  getElement<HTMLButtonElement>("authSubmit").innerHTML = mode === "register" ? "Create account <span>→</span>" : "Sign in <span>→</span>";
  hideError("authError");
}

function showAuthenticatedApp(): void {
  getElement<HTMLElement>("authScreen").classList.add("hidden");
  getElement<HTMLElement>("appShell").classList.remove("hidden");
  getElement<HTMLElement>("storageNotice").classList.add("hidden");
  hideJobFeedNotice();
  getElement<HTMLElement>("sidebarName").textContent = account?.name ?? "Student profile";
  getElement<HTMLElement>("sidebarProgram").textContent = account?.email ?? "Account";
  const initials = account?.name.trim().charAt(0).toUpperCase() || "S";
  getElement<HTMLElement>("sidebarAvatar").textContent = initials;
  getElement<HTMLElement>("topAvatar").textContent = initials;
}

function showLoggedOut(): void {
  account = null;
  profile = null;
  prediction = null;
  candidate = null;
  resumeSummary = null;
  savedJobs = [];
  jobFeed = null;
  jobsLoaded = false;
  showingSavedJobs = false;
  stopAssessmentTimer();
  activePlacementAttempt = null;
  placementAssessmentState = null;
  assessmentResult = null;
  assessmentResultAttemptId = null;
  jobPreferences = defaultJobPreferences();
  applyJobPreferences();
  predictionHistory = [];
  dashboardStatistics = { predictionCount: 0, averageScore: null, eligibleCount: 0 };
  getElement<HTMLElement>("appShell").classList.add("hidden");
  getElement<HTMLElement>("authScreen").classList.remove("hidden");
  getElement<HTMLFormElement>("authForm").reset();
  getElement<HTMLFormElement>("predictorForm").reset();
  getElement<HTMLElement>("storageNotice").classList.add("hidden");
  getElement<HTMLElement>("jobResumeDetails").classList.add("hidden");
  getElement<HTMLInputElement>("jobResumeFile").value = "";
  getElement<HTMLElement>("eligibilityResult").classList.add("hidden");
  setAuthMode("login");
}

function setDatabaseStatus(status: string): void {
  const label = getElement<HTMLElement>("databaseStatus");
  label.textContent = status === "connected" ? "DATABASE CONNECTED" : "DATABASE OFFLINE";
  label.classList.toggle("ready", status === "connected");
}

async function loadDashboard(): Promise<boolean> {
  try {
    const response = await fetch("/api/dashboard");
    const payload: unknown = await response.json();
    if (!response.ok) {
      if (response.status === 401) showLoggedOut();
      throw new Error(readApiError(payload, "Saved student data could not be loaded."));
    }
    if (!isDashboardData(payload)) throw new Error("The dashboard service returned invalid student data.");
    profile = payload.student;
    prediction = payload.latestPrediction;
    predictionHistory = payload.history;
    dashboardStatistics = payload.statistics;
    renderDashboard();
    renderHistory();
    renderCompanies();
    if (prediction) renderPrediction(prediction);
    return true;
  } catch (error) {
    storageNotice.textContent = getErrorMessage(error, "Saved student data could not be loaded.");
    storageNotice.classList.remove("hidden");
    return false;
  }
}

function fillProfileForm(student: PredictionInput): void {
  getElement<HTMLInputElement>("name").value = student.name;
  getElement<HTMLInputElement>("studentId").value = student.studentId;
  getElement<HTMLInputElement>("program").value = student.program;
  getElement<HTMLSelectElement>("graduationYear").value = String(student.graduationYear);
  getElement<HTMLInputElement>("cgpa").value = String(student.cgpa);
  getElement<HTMLInputElement>("backlogs").value = String(student.backlogs);
  getElement<HTMLInputElement>("attendance").value = String(student.attendance);
  getElement<HTMLInputElement>("skillsList").value = student.skillsList.join(", ");
  getElement<HTMLInputElement>("sscMarks").value = String(student.sscMarks);
  getElement<HTMLInputElement>("hscMarks").value = String(student.hscMarks);
  getElement<HTMLInputElement>("internships").value = String(student.internships);
  getElement<HTMLInputElement>("projects").value = String(student.projects);
  getElement<HTMLInputElement>("certifications").value = String(student.certifications);
  getElement<HTMLInputElement>("aptitudeScore").value = String(student.aptitudeScore);
  getElement<HTMLInputElement>("softSkillsScore").value = String(student.softSkillsScore);
}

function navigateTo(viewName: string): void {
  const view = document.getElementById(`view-${viewName}`);
  if (!view) return;
  document.querySelectorAll<HTMLElement>(".view").forEach(item => item.classList.remove("active"));
  view.classList.add("active");
  document.querySelectorAll<HTMLElement>(".nav-link").forEach(item => {
    item.classList.toggle("active", item.dataset.nav === viewName);
  });
  const title = document.querySelector<HTMLElement>(`[data-nav="${viewName}"].nav-link`);
  getElement<HTMLElement>("pageTitle").textContent = title?.textContent?.trim() ?? "Overview";
  getElement<HTMLElement>("sidebar").classList.remove("open");
  menuToggle.setAttribute("aria-expanded", "false");
  menuToggle.setAttribute("aria-label", "Open navigation");
  if (viewName === "companies") renderCompanies();
  if (viewName === "jobs" && !jobsLoaded) void loadJobFeed(false);
  if (viewName === "placement-assessment") void loadPlacementAssessment();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function loadCompanies(): Promise<void> {
  try {
    const response = await fetch("/api/companies");
    const payload: unknown = await response.json();
    if (!response.ok) throw new Error(readApiError(payload, "Company criteria could not be loaded."));
    if (!Array.isArray(payload) || !payload.every(isCompanyCriteria)) throw new Error("The company service returned invalid criteria.");
    companyCriteria = payload;
    renderCompanies();
    renderDashboard();
  } catch (error) {
    getElement<HTMLElement>("companyList").innerHTML =
      `<div class="panel company-empty">${escapeHtml(getErrorMessage(error, "Unable to load company criteria."))}</div>`;
  }
}

function renderDashboard(): void {
  const firstName = profile?.name.split(/\s+/)[0] ?? "";
  getElement<HTMLElement>("welcomeName").textContent = firstName ? `, ${firstName}` : "";
  getElement<HTMLElement>("sidebarName").textContent = profile?.name ?? account?.name ?? "Student profile";
  getElement<HTMLElement>("sidebarProgram").textContent = profile?.program || account?.email || "Not set up yet";
  const initials = (profile?.name ?? account?.name)?.trim().charAt(0).toUpperCase() || "S";
  getElement<HTMLElement>("sidebarAvatar").textContent = initials;
  getElement<HTMLElement>("topAvatar").textContent = initials;

  getElement<HTMLElement>("statScore").textContent = prediction ? String(prediction.score) : "—";
  getElement<HTMLElement>("statScoreBar").style.width = `${prediction?.score ?? 0}%`;
  getElement<HTMLElement>("statScoreCaption").textContent = prediction
    ? "Transparent baseline readiness score"
    : "Complete your profile to get started";
  getElement<HTMLElement>("statCompanies").textContent = profile ? String(eligibleCompanies().length) : "—";
  getElement<HTMLElement>("statCompanySuffix").textContent = `of ${companyCriteria.length || 6} companies`;
  getElement<HTMLElement>("statSkills").textContent = assessment ? String(assessment.overall) : "—";
  getElement<HTMLElement>("statSkillsCaption").textContent = assessment ? "Assessment complete — review your skill gaps" : "Try a quick technical & aptitude check";
  getElement<HTMLElement>("bannerTitle").innerHTML = prediction?.eligible
    ? "You're building strong<br />placement momentum."
    : "Your next opportunity<br />starts with preparation.";
  getElement<HTMLElement>("bannerText").textContent = prediction
    ? `Your baseline readiness estimate is ${prediction.score}%. Review the saved history and suggestions below.`
    : "Complete your student profile to get a transparent readiness estimate and company matches.";

  if (!profile) {
    getElement<HTMLElement>("readinessContent").className = "readiness-empty";
    getElement<HTMLElement>("readinessContent").innerHTML = '<div class="empty-icon">◉</div><strong>Your readiness snapshot is waiting</strong><p>Add your academic details to see a personalized breakdown here.</p><button class="button button-secondary" type="button" data-nav="eligibility">Complete profile <span>→</span></button>';
    getElement<HTMLElement>("profileStatus").textContent = "NOT STARTED";
    getElement<HTMLElement>("profileStatus").classList.remove("ready");
    getElement<HTMLElement>("profileSummary").classList.remove("hidden");
    getElement<HTMLElement>("profileDetails").classList.add("hidden");
    return;
  }

  getElement<HTMLElement>("profileStatus").textContent = "PROFILE READY";
  getElement<HTMLElement>("profileStatus").classList.add("ready");
  getElement<HTMLElement>("profileSummary").classList.add("hidden");
  getElement<HTMLElement>("profileDetails").classList.remove("hidden");
  getElement<HTMLElement>("profileMonogram").textContent = initials;
  getElement<HTMLElement>("profileDisplayName").textContent = profile.name;
  getElement<HTMLElement>("profileDisplayProgram").textContent = profile.program;
  getElement<HTMLElement>("profileDisplayId").textContent = profile.studentId || "Not provided";
  getElement<HTMLElement>("profileDisplayYear").textContent = String(profile.graduationYear);
  getElement<HTMLElement>("profileDisplayCgpa").textContent = `${profile.cgpa.toFixed(2)} / 10`;
  getElement<HTMLElement>("profileDisplayAttendance").textContent = `${profile.attendance}%`;
  getElement<HTMLElement>("profileDisplayBacklogs").textContent = String(profile.backlogs);
  getElement<HTMLElement>("profileDisplaySkills").textContent = String(profile.skillsList.length);
  getElement<HTMLElement>("profileDisplayInternships").textContent = String(profile.internships);
  getElement<HTMLElement>("profileDisplayProjects").textContent = String(profile.projects);
  getElement<HTMLElement>("profileDisplayCertifications").textContent = String(profile.certifications);

  if (!prediction) {
    getElement<HTMLElement>("readinessContent").className = "readiness-empty";
    getElement<HTMLElement>("readinessContent").innerHTML = '<div class="empty-icon">◉</div><strong>Profile saved</strong><p>Run a prediction to see your readiness breakdown and recommendations.</p><button class="button button-secondary" type="button" data-nav="eligibility">Predict readiness <span>→</span></button>';
    return;
  }
  const passed = prediction.checks.filter(check => check.passed).length;
  getElement<HTMLElement>("readinessContent").className = "";
  getElement<HTMLElement>("readinessContent").innerHTML = `
    <div class="readiness-overview"><div class="readiness-score"><strong>${prediction.score}%</strong><span>readiness</span></div><p><strong>${passed} of ${prediction.checks.length}</strong> core criteria met<br /><span>${escapeHtml(prediction.status)}</span></p></div>
    <div class="readiness-bars">${prediction.factors.slice(0, 6).map(factor => `
      <div class="readiness-row"><div><span>${escapeHtml(factor.label)}</span><strong>${Math.round(factor.score)}%</strong></div><div class="readiness-track"><span style="width:${factor.score}%;"></span></div></div>
    `).join("")}</div>`;
}

function renderHistory(): void {
  const chart = getElement<HTMLElement>("historyChart");
  const list = getElement<HTMLElement>("predictionHistory");
  getElement<HTMLElement>("predictionCount").textContent =
    `${dashboardStatistics.predictionCount} prediction${dashboardStatistics.predictionCount === 1 ? "" : "s"}`;
  getElement<HTMLElement>("historyAverage").textContent =
    `Average ${dashboardStatistics.averageScore === null ? "—" : `${dashboardStatistics.averageScore}%`}`;
  if (!predictionHistory.length) {
    chart.innerHTML = '<p class="history-empty">Run a prediction to start your history.</p>';
    list.innerHTML = '<p class="history-empty">Your saved predictions will appear here.</p>';
    return;
  }

  const chronological = [...predictionHistory].reverse();
  const points = chronological.map((record, index) => {
    const x = chronological.length === 1 ? 200 : 20 + index * 360 / (chronological.length - 1);
    const y = 124 - record.score * 0.9;
    return { x, y, record };
  });
  const polyline = points.map(point => `${point.x},${point.y}`).join(" ");
  chart.innerHTML = `<svg viewBox="0 0 400 150" role="img" aria-label="Placement readiness scores over your last ${points.length} predictions">
    <line x1="20" y1="34" x2="380" y2="34" class="chart-grid-line"></line>
    <line x1="20" y1="79" x2="380" y2="79" class="chart-grid-line"></line>
    <line x1="20" y1="124" x2="380" y2="124" class="chart-grid-line"></line>
    <text x="0" y="37" class="chart-axis-label">100</text><text x="5" y="82" class="chart-axis-label">50</text><text x="12" y="127" class="chart-axis-label">0</text>
    <polyline points="${polyline}" class="chart-line"></polyline>
    ${points.map(point => `<circle cx="${point.x}" cy="${point.y}" r="4" class="chart-dot"><title>${point.record.score}% on ${new Date(point.record.createdAt).toLocaleDateString()}</title></circle>`).join("")}
    <text x="20" y="145" class="chart-date-label">${new Date(chronological[0].createdAt).toLocaleDateString()}</text>
    <text x="380" y="145" text-anchor="end" class="chart-date-label">${new Date(chronological.at(-1)!.createdAt).toLocaleDateString()}</text>
  </svg>`;
  list.innerHTML = predictionHistory.slice(0, 5).map(record => `
    <article class="history-row">
      <span class="history-score">${record.score}%</span>
      <span class="history-status">${escapeHtml(record.status)}</span>
      <time datetime="${escapeHtml(record.createdAt)}">${new Date(record.createdAt).toLocaleDateString()}</time>
    </article>`).join("");
}

function renderPrediction(result: PredictionResult): void {
  resultPanel.innerHTML = `
    <div class="result-top ${result.eligible ? "success" : "warning"}">
      <div><p class="eyebrow">BASELINE PLACEMENT READINESS</p><h2>${escapeHtml(result.status)}</h2><p>Heuristic estimate, not a calibrated probability or hiring decision.</p></div>
      <div class="result-score">${result.score}<small> / 100</small></div>
    </div>
    <div class="result-columns">
      <div><h3>Eligibility breakdown</h3><ul class="check-list">${result.checks.map(check => `
        <li><span class="${check.passed ? "check-pass" : "check-fail"}">${check.passed ? "✓" : "○"} ${escapeHtml(check.label)}</span><small>${escapeHtml(check.detail)}</small></li>
      `).join("")}</ul></div>
      <div><h3>Your next best steps</h3><ul class="suggestion-list">${result.suggestions.map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul></div>
    </div>
    <div class="factor-grid"><h3>Score factors — ${escapeHtml(result.modelName)}</h3>${result.factors.map(factor => `
      <div class="factor-row"><span>${escapeHtml(factor.label)} <small>weight ${factor.weight}%</small></span><strong>${Math.round(factor.score)}%</strong><div class="readiness-track"><span style="width:${factor.score}%"></span></div></div>
    `).join("")}</div>`;
  resultPanel.classList.remove("hidden");
}

function eligibleCompanies(): CompanyCriteria[] {
  if (!profile) return [];
  return companyCriteria.filter(company =>
    profile!.cgpa >= company.minCgpa &&
    profile!.backlogs <= company.maxBacklogs &&
    profile!.attendance >= company.minAttendance &&
    profile!.skillsList.length >= company.minSkills &&
    company.graduationYears.includes(profile!.graduationYear)
  );
}

function renderCompanies(): void {
  const list = getElement<HTMLElement>("companyList");
  if (!companyCriteria.length) return;
  if (!profile) {
    getElement<HTMLElement>("companySummary").innerHTML = "Complete your <button class=\"stat-link\" type=\"button\" data-nav=\"eligibility\">student profile</button> to see personalized matches.";
  } else {
    const matches = eligibleCompanies().length;
    getElement<HTMLElement>("companySummary").innerHTML = `<strong>${matches} of ${companyCriteria.length} sample employers</strong> match your current profile. Update your details to refresh these results.`;
  }

  list.innerHTML = companyCriteria.map(company => {
    const checks = profile ? [
      { label: `CGPA ${company.minCgpa.toFixed(1)}+`, passed: profile.cgpa >= company.minCgpa },
      { label: `Backlogs ≤ ${company.maxBacklogs}`, passed: profile.backlogs <= company.maxBacklogs },
      { label: `Attendance ${company.minAttendance}%+`, passed: profile.attendance >= company.minAttendance },
      { label: `${company.minSkills}+ skills`, passed: profile.skillsList.length >= company.minSkills },
      { label: `${profile.graduationYear} cohort`, passed: company.graduationYears.includes(profile.graduationYear) }
    ] : [];
    const eligible = profile !== null && checks.every(check => check.passed);
    return `<article class="company-card">
      <div class="company-card-top"><div class="company-logo">${escapeHtml(company.initials)}</div><div class="company-title"><h2>${escapeHtml(company.name)}</h2><p>${escapeHtml(company.category)}</p></div>
      <span class="eligibility-pill ${profile ? eligible ? "eligible" : "not-eligible" : ""}">${profile ? eligible ? "ELIGIBLE" : "NOT YET" : "ADD PROFILE"}</span></div>
      <div class="company-criteria">${profile ? checks.map(check => `<div class="criteria-item"><span class="criteria-mark ${check.passed ? "" : "fail"}">${check.passed ? "✓" : "–"}</span>${escapeHtml(check.label)}</div>`).join("") : `<div class="criteria-item">CGPA ${company.minCgpa.toFixed(1)} or above</div><div class="criteria-item">Backlogs ≤ ${company.maxBacklogs}</div><div class="criteria-item">Attendance ${company.minAttendance}%+</div><div class="criteria-item">${company.minSkills}+ technical skills</div><div class="criteria-item">Graduation: ${company.graduationYears[0]}–${company.graduationYears.at(-1)}</div>`}</div>
      <p class="company-note">${escapeHtml(company.note)}</p>
    </article>`;
  }).join("");
}

async function loadJobFeed(refresh: boolean): Promise<void> {
  const refreshButton = getElement<HTMLButtonElement>("refreshJobs");
  if (!refresh && !jobsLoaded) {
    getElement<HTMLElement>("jobList").innerHTML = '<div class="panel loading-card">Checking configured company career feeds…</div>';
    await Promise.all([loadSavedJobs(), loadJobPreferences()]);
  }
  refreshButton.disabled = true;
  refreshButton.innerHTML = "<span>↻</span> Checking live feeds…";
  try {
    const response = await fetch(`/api/jobs${refresh ? "?refresh=true" : ""}`);
    const payload: unknown = await response.json();
    if (!response.ok) throw new Error(readApiError(payload, "Live job feeds could not be loaded."));
    if (!isJobFeed(payload)) throw new Error("The live job feed returned an unexpected response.");
    jobFeed = payload;
    jobsLoaded = true;
    renderCareerPageLinks();
    renderJobCompanyOptions();
    renderJobs();
    const messages: string[] = [];
    if (!payload.configuredSources) {
      messages.push("No live job API sources are configured. No job listings are shown. Configure official Greenhouse or Lever feeds in JOB_BOARD_SOURCES; use the official career links below in the meantime.");
    } else if (payload.sourceErrors.length) {
      messages.push(payload.cached
        ? `Could not refresh ${payload.sourceErrors.join(", ")}. Showing previously fetched listings where available.`
        : `Could not refresh ${payload.sourceErrors.join(", ")}. Listings from other configured sources are still available.`);
    }
    if (messages.length) showJobFeedNotice(messages.join(" "));
    else hideJobFeedNotice();
  } catch (error) {
    showJobFeedNotice(getErrorMessage(error, "Unable to retrieve job listings. Please try again."));
    if (!jobFeed) getElement<HTMLElement>("jobList").innerHTML =
      `<div class="panel job-empty"><strong>Could not load live job feeds</strong><p>${escapeHtml(getErrorMessage(error, "Check your connection, then refresh the listings."))}</p></div>`;
  } finally {
    refreshButton.disabled = false;
    refreshButton.innerHTML = "<span>↻</span> Refresh jobs";
  }
}

async function loadSavedJobs(): Promise<void> {
  try {
    const response = await fetch("/api/jobs/saved");
    const payload: unknown = await response.json();
    if (!response.ok) throw new Error(readApiError(payload, "Saved jobs could not be loaded."));
    if (!Array.isArray(payload) || !payload.every(isSavedJob)) throw new Error("The saved jobs service returned invalid data.");
    savedJobs = payload;
    updateSavedJobCount();
  } catch (error) {
    showStorageNotice(getErrorMessage(error, "Saved jobs could not be loaded."));
  }
}

async function loadJobPreferences(): Promise<void> {
  try {
    const response = await fetch("/api/job-preferences");
    const payload: unknown = await response.json();
    if (!response.ok) throw new Error(readApiError(payload, "Saved job filters could not be loaded."));
    if (!isRecord(payload) || !isJobPreferences(payload.preferences)) throw new Error("Saved job filters are invalid.");
    jobPreferences = payload.preferences;
    applyJobPreferences();
    renderJobs();
  } catch (error) {
    showStorageNotice(getErrorMessage(error, "Saved job filters could not be loaded."));
  }
}

function showStorageNotice(message: string): void {
  storageNotice.textContent = message;
  storageNotice.classList.add("notice-error");
  storageNotice.classList.remove("hidden");
}

function applyJobPreferences(): void {
  const companySelect = getElement<HTMLSelectElement>("jobCompany");
  if (jobPreferences.company && !Array.from(companySelect.options).some(option => option.value === jobPreferences.company)) {
    const option = document.createElement("option");
    option.value = jobPreferences.company;
    option.textContent = jobPreferences.company;
    companySelect.append(option);
  }
  companySelect.value = jobPreferences.company;
  getElement<HTMLInputElement>("jobRole").value = jobPreferences.role;
  getElement<HTMLInputElement>("jobLocation").value = jobPreferences.location;
  getElement<HTMLSelectElement>("jobWorkMode").value = jobPreferences.workMode;
  getElement<HTMLSelectElement>("jobExperience").value = jobPreferences.experience;
  getElement<HTMLInputElement>("jobSkills").value = jobPreferences.skills;
  getElement<HTMLSelectElement>("jobMinMatch").value = String(jobPreferences.minMatch);
  getElement<HTMLSelectElement>("jobSort").value = jobPreferences.sort;
}

function currentJobPreferences(): JobPreferences {
  return {
    company: getElement<HTMLSelectElement>("jobCompany").value.trim(),
    role: getElement<HTMLInputElement>("jobRole").value.trim(),
    location: getElement<HTMLInputElement>("jobLocation").value.trim(),
    workMode: getElement<HTMLSelectElement>("jobWorkMode").value,
    experience: getElement<HTMLSelectElement>("jobExperience").value,
    skills: getElement<HTMLInputElement>("jobSkills").value.trim(),
    minMatch: Number(getElement<HTMLSelectElement>("jobMinMatch").value),
    sort: getElement<HTMLSelectElement>("jobSort").value as JobPreferences["sort"]
  };
}

async function saveJobFilters(): Promise<void> {
  const preferences = currentJobPreferences();
  const button = getElement<HTMLButtonElement>("saveJobPreferences");
  button.disabled = true;
  try {
    const response = await fetch("/api/job-preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(preferences)
    });
    const payload: unknown = await response.json();
    if (!response.ok) throw new Error(readApiError(payload, "Job filters could not be saved."));
    if (!isRecord(payload) || !isJobPreferences(payload.preferences)) throw new Error("Saved job filters are invalid.");
    jobPreferences = payload.preferences;
    button.textContent = "Filters saved";
    window.setTimeout(() => { button.textContent = "Save filters"; }, 1600);
  } catch (error) {
    showJobFeedNotice(getErrorMessage(error, "Job filters could not be saved."));
  } finally {
    button.disabled = false;
  }
}

async function toggleSavedJob(jobId: string): Promise<void> {
  if (!jobId) return;
  const isSaved = savedJobs.some(job => job.id === jobId);
  try {
    if (isSaved) {
      const response = await fetch(`/api/jobs/saved/${encodeURIComponent(jobId)}`, { method: "DELETE" });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error(readApiError(payload, "The saved job could not be removed."));
      savedJobs = savedJobs.filter(job => job.id !== jobId);
    } else {
      const job = jobFeed?.jobs.find(item => item.id === jobId);
      if (!job) throw new Error("This opening is no longer in the live feed. Refresh the listings.");
      const response = await fetch("/api/jobs/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(job)
      });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error(readApiError(payload, "This job could not be saved."));
      savedJobs = [...savedJobs, {
        id: job.id,
        company: job.company,
        title: job.title,
        location: job.location,
        url: job.url,
        requiredSkills: job.requiredSkills,
        workMode: job.workMode,
        postedAt: job.postedAt
      }];
    }
    updateSavedJobCount();
    renderJobs();
  } catch (error) {
    showJobFeedNotice(getErrorMessage(error, "The saved job could not be updated."));
  }
}

function updateSavedJobCount(): void {
  getElement<HTMLElement>("savedJobCount").textContent = String(savedJobs.length);
}

function renderJobCompanyOptions(): void {
  const select = getElement<HTMLSelectElement>("jobCompany");
  const previous = select.value;
  const companies = [...new Set([
    ...(jobFeed?.careerPages.map(page => page.company) ?? []),
    ...(jobFeed?.jobs.map(job => job.company) ?? []),
    ...(jobPreferences.company ? [jobPreferences.company] : [])
  ])].sort((a, b) => a.localeCompare(b));
  select.innerHTML = `<option value="">All companies</option>${companies.map(company =>
    `<option value="${escapeHtml(company)}">${escapeHtml(company)}</option>`
  ).join("")}`;
  select.value = companies.includes(previous) ? previous : "";
}

function renderCareerPageLinks(): void {
  const links = jobFeed?.careerPages ?? [];
  getElement<HTMLElement>("careerPageLinks").innerHTML = links.map(page =>
    `<a href="${escapeHtml(page.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(page.company)} <span aria-hidden="true">↗</span></a>`
  ).join("");
}

function renderJobResumeDetails(): void {
  const details = getElement<HTMLElement>("jobResumeDetails");
  const status = getElement<HTMLElement>("jobResumeStatus");
  if (!candidate) {
    details.classList.add("hidden");
    status.textContent = "Upload a PDF resume for skill matching. Your file is analyzed locally and never leaves this browser.";
    return;
  }
  status.textContent = `Resume analyzed locally${candidate.name ? ` for ${candidate.name}` : ""}. Extracted skills are used to calculate each match.`;
  details.innerHTML = `
    <strong>${candidate.name ? escapeHtml(candidate.name) : "Candidate profile"}</strong>
    ${candidate.graduationYear ? `<span class="job-skill-chip neutral">Class of ${candidate.graduationYear}</span>` : ""}
    ${candidate.skills.slice(0, 12).map(skill => `<span class="job-skill-chip">${escapeHtml(skill)}</span>`).join("")}
    ${candidate.skills.length ? "" : '<p>No recognized technical skills found. Add a clear skills section or check the PDF has selectable text.</p>'}
    ${candidate.languages.length ? `<p>Programming languages detected: ${escapeHtml(candidate.languages.join(", "))}</p>` : ""}
    ${candidate.education ? `<p>Education detected: ${escapeHtml(candidate.education)}</p>` : ""}
    ${candidate.experience ? `<p>Experience detected: ${escapeHtml(candidate.experience)}</p>` : ""}
    ${candidate.certifications.length ? `<p>Certifications: ${escapeHtml(candidate.certifications.join(", "))}</p>` : ""}
  `;
  details.classList.remove("hidden");
}

function renderJobs(): void {
  const list = getElement<HTMLElement>("jobList");
  const title = getElement<HTMLElement>("jobResultsTitle");
  const resultCount = getElement<HTMLElement>("jobResultCount");
  const allJobs = (jobFeed?.jobs ?? []).map(job => ({ ...job }));
  const savedOnly = showingSavedJobs;
  const sourceJobs: JobOpportunity[] = savedOnly
    ? savedJobs.map(job => ({
      id: job.id,
      company: job.company,
      title: job.title,
      location: job.location,
      workMode: isWorkMode(job.workMode) ? job.workMode : "Unspecified",
      requiredSkills: job.requiredSkills,
      experience: "Not specified",
      fresherEligible: null,
      postedAt: job.postedAt,
      deadline: null,
      url: job.url,
      source: "Saved job",
      logoUrl: null
    }))
    : allJobs;
  const preferences = currentJobPreferences();
  const search = getElement<HTMLInputElement>("jobSearch").value.trim().toLowerCase();
  const filters = sourceJobs.map(job => ({ job, match: candidate ? matchResumeToJob(candidate, job) : null }))
    .filter(({ job, match }) => {
      const searchable = `${job.title} ${job.company} ${job.location} ${job.requiredSkills.join(" ")}`.toLowerCase();
      if (search && !searchable.includes(search)) return false;
      if (preferences.company && job.company !== preferences.company) return false;
      if (preferences.role && !job.title.toLowerCase().includes(preferences.role.toLowerCase())) return false;
      if (preferences.location && !job.location.toLowerCase().includes(preferences.location.toLowerCase())) return false;
      if (preferences.workMode && job.workMode !== preferences.workMode) return false;
      if (preferences.experience === "fresher" && job.fresherEligible !== true) return false;
      if (preferences.experience === "experienced" && job.fresherEligible !== false) return false;
      const requiredSkills = preferences.skills.split(/[,;]/).map(skill => skill.trim().toLowerCase()).filter(Boolean);
      if (requiredSkills.length && !requiredSkills.every(skill => job.requiredSkills.some(item => item.toLowerCase().includes(skill)))) return false;
      if (preferences.minMatch > 0 && !match) return false;
      if (match && match.score < preferences.minMatch) return false;
      return true;
    });
  if (preferences.sort === "latest") {
    filters.sort((a, b) => jobDateValue(b.job.postedAt) - jobDateValue(a.job.postedAt));
  } else if (preferences.sort === "deadline") {
    filters.sort((a, b) => (a.job.deadline ? jobDateValue(a.job.deadline) : Number.MAX_SAFE_INTEGER) -
      (b.job.deadline ? jobDateValue(b.job.deadline) : Number.MAX_SAFE_INTEGER));
  } else {
    filters.sort((a, b) => (b.match?.score ?? -1) - (a.match?.score ?? -1) ||
      jobDateValue(b.job.postedAt) - jobDateValue(a.job.postedAt));
  }
  title.textContent = savedOnly ? "Saved jobs" : candidate ? "Recommended for your resume" : "Verified openings";
  resultCount.textContent = `${filters.length} ${filters.length === 1 ? "opening" : "openings"}`;
  if (!filters.length) {
    const message = savedOnly
      ? "No saved jobs yet. Bookmark an opening to keep it here."
      : preferences.minMatch > 0 && !candidate
        ? "Upload a PDF resume to calculate a match score and apply the minimum score filter."
      : jobFeed?.jobs.length
        ? "No live openings match these filters. Adjust your search or clear some filters."
        : "No verified live openings are available from the configured feeds. No listings have been fabricated; browse an official company careers page below.";
    list.innerHTML = `<div class="panel job-empty"><strong>${savedOnly ? "Nothing saved yet" : "No matching live openings"}</strong><p>${message}</p></div>`;
  } else {
    list.innerHTML = filters.map(({ job, match }) => renderJobCard(job, match)).join("");
  }
  renderJobLearningSuggestions();
}

function renderJobCard(job: JobOpportunity, match: ReturnType<typeof matchResumeToJob> | null): string {
  const saved = savedJobs.some(item => item.id === job.id);
  const initials = job.company.split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join("").toUpperCase();
  const logo = job.logoUrl ? `<img src="${escapeHtml(job.logoUrl)}" alt="" loading="lazy" />` : "";
  const skillChips = job.requiredSkills.length
    ? job.requiredSkills.map(skill => {
      const isMatched = match?.matchedSkills.some(value => value.toLowerCase() === skill.toLowerCase());
      const isMissing = match?.missingSkills.some(value => value.toLowerCase() === skill.toLowerCase());
      return `<span class="job-skill-chip ${isMatched ? "" : isMissing ? "missing" : "neutral"}">${escapeHtml(skill)}</span>`;
    }).join("")
    : '<span class="job-skill-chip neutral">Skills not specified in source listing</span>';
  const posted = job.postedAt ? `Posted ${formatJobDate(job.postedAt)}` : "Posting date not provided";
  const deadline = job.deadline ? ` · Apply by ${formatJobDate(job.deadline)}` : "";
  const fresher = job.fresherEligible === true
    ? '<span class="job-eligibility">✓ Fresher eligible</span>'
    : job.fresherEligible === false ? "<span>Experienced role</span>" : "<span>Eligibility not specified</span>";
  return `<article class="job-card">
    <div class="job-card-header">
      <div class="job-company-logo">${escapeHtml(initials)}${logo}</div>
      <div class="job-title-wrap"><h3>${escapeHtml(job.title)}</h3><p>${escapeHtml(job.company)}</p></div>
      <span class="job-match ${match ? "" : "unscored"}">${match ? `${match.score}% match` : "Upload resume"}</span>
    </div>
    <div class="job-meta"><span>⌖ ${escapeHtml(job.location)}</span><span>${escapeHtml(job.workMode)}</span><span>${escapeHtml(job.experience)}</span>${fresher}</div>
    <p class="job-skills-label">${match ? "Matching and missing skills" : "Skills from the listing"}</p>
    <div class="job-skill-chips">${skillChips}</div>
    <div class="job-card-footer"><small>${escapeHtml(posted + deadline)}</small>
      <div class="job-card-actions"><button class="job-save-button ${saved ? "saved" : ""}" type="button" data-save-job="${escapeHtml(job.id)}" aria-label="${saved ? "Remove saved job" : "Save job"}" aria-pressed="${saved}">${saved ? "★" : "☆"}</button>
        <a class="button button-primary" href="${escapeHtml(job.url)}" target="_blank" rel="noopener noreferrer">Apply now ↗</a></div>
    </div>
    <p class="job-sources-note">${escapeHtml(job.source)}</p>
  </article>`;
}

function renderJobLearningSuggestions(): void {
  const panel = getElement<HTMLElement>("jobLearningSuggestions");
  if (!candidate || !jobFeed?.jobs.length) {
    panel.classList.add("hidden");
    return;
  }
  const counts = new Map<string, number>();
  for (const job of jobFeed.jobs) {
    for (const skill of matchResumeToJob(candidate, job).missingSkills) counts.set(skill, (counts.get(skill) ?? 0) + 1);
  }
  const recommended = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
  if (!recommended.length) {
    panel.innerHTML = "<h2>Your resume covers listed job skills</h2><p>No frequently requested missing skills were found in the current live postings.</p>";
  } else {
    panel.innerHTML = `<h2>Skills to consider learning</h2><p>These skills are missing from your resume and appear in the most current verified listings.</p><div class="job-skill-chips">${recommended.map(([skill, count]) =>
      `<span class="job-skill-chip missing">${escapeHtml(skill)} · ${count} ${count === 1 ? "role" : "roles"}</span>`
    ).join("")}</div>`;
  }
  panel.classList.remove("hidden");
}

async function loadPlacementAssessment(): Promise<void> {
  getElement<HTMLElement>("assessmentRoundCards").innerHTML = '<div class="panel loading-card">Loading your assessment progress…</div>';
  try {
    const state = await requestPlacementAssessmentState();
    placementAssessmentState = state;
    renderPlacementAssessmentDashboard();
    if (state.activeAttempt) {
      activePlacementAttempt = state.activeAttempt;
      assessmentCurrentIndex = 0;
      showAssessmentRunner();
    } else {
      activePlacementAttempt = null;
      showAssessmentHome();
    }
    hidePlacementAssessmentNotice();
  } catch (error) {
    showPlacementAssessmentNotice(getErrorMessage(error, "Assessment progress could not be loaded."));
    getElement<HTMLElement>("assessmentRoundCards").innerHTML =
      `<div class="panel job-empty"><strong>Assessment unavailable</strong><p>${escapeHtml(getErrorMessage(error, "Try again when the server is available."))}</p></div>`;
  }
}

async function requestPlacementAssessmentState(): Promise<PlacementAssessmentState> {
  const response = await fetch("/api/placement-assessment");
  const payload: unknown = await response.json();
  if (!response.ok) throw new Error(readApiError(payload, "Assessment progress could not be loaded."));
  if (!isPlacementAssessmentState(payload)) throw new Error("The assessment service returned invalid progress data.");
  return payload;
}

async function refreshPlacementAssessmentState(): Promise<void> {
  placementAssessmentState = await requestPlacementAssessmentState();
  renderPlacementAssessmentDashboard();
}

function renderPlacementAssessmentDashboard(): void {
  const rounds = placementAssessmentState?.rounds ?? [];
  getElement<HTMLElement>("assessmentRoundCards").innerHTML = rounds.map(round => {
    const passed = round.bestPercentage !== null && round.bestPercentage >= round.passingPercent;
    const active = round.activeAttemptId !== null;
    const status = active ? "IN PROGRESS" : passed ? "PASSED" : round.unlocked ? "READY" : "LOCKED";
    const statusClass = active ? "in-progress" : passed ? "passed" : round.unlocked ? "ready" : "locked";
    const label = active ? "Resume round" : round.completedAttempts ? "Retake round" : "Start round";
    const minutes = Math.round(round.durationSeconds / 60);
    return `<article class="assessment-round-card ${round.unlocked ? "unlocked" : "locked"}">
      <div class="assessment-round-card-top"><span class="assessment-round-number">0${round.round}</span><span class="assessment-round-status ${statusClass}">${status}</span></div>
      <h3>${escapeHtml(round.title)}</h3>
      <div class="assessment-round-facts"><span>${round.questionCount} questions</span><span>${minutes} minutes</span><span>${round.passingPercent}% to pass</span></div>
      <div class="assessment-round-progress"><span style="width:${passed ? 100 : round.bestPercentage ?? 0}%"></span></div>
      <p class="assessment-round-score">${round.bestPercentage === null ? "No completed attempt yet" : `Best score ${round.bestPercentage}%`} · ${round.completedAttempts} completed</p>
      ${!round.unlocked ? `<p class="assessment-round-lock">Pass Round ${round.round - 1} to unlock this assessment.</p>` : ""}
      <button class="button ${round.unlocked ? "button-primary" : "button-secondary"}" type="button" data-assessment-round="${round.round}" ${round.unlocked ? "" : "disabled"}>${label} <span>→</span></button>
    </article>`;
  }).join("") || '<div class="panel job-empty"><strong>Assessment rounds are not available</strong></div>';
  renderAssessmentHistory();
}

function renderAssessmentHistory(): void {
  const list = getElement<HTMLElement>("assessmentHistoryList");
  const history = placementAssessmentState?.history ?? [];
  if (!history.length) {
    list.innerHTML = '<p class="history-empty">Completed rounds will appear here.</p>';
    return;
  }
  list.innerHTML = history.map(attempt => {
    const status = attempt.status === "in_progress" ? "In progress" : attempt.passed ? "Passed" : "Not passed";
    const score = attempt.percentage === null ? "—" : `${attempt.percentage}%`;
    const date = new Date(attempt.completedAt ?? attempt.startedAt).toLocaleString();
    return `<article class="assessment-history-row">
      <div><strong>Round ${attempt.round} · Attempt ${attempt.attemptNumber}</strong><span>${escapeHtml(status)} · ${attempt.correctAnswers ?? 0}/${attempt.totalQuestions} correct · ${escapeHtml(date)}</span></div>
      <strong class="assessment-history-score">${score}</strong>
      ${attempt.status === "in_progress"
        ? `<button class="button button-secondary" type="button" data-assessment-round="${attempt.round}">Resume</button>`
        : `<button class="button button-secondary" type="button" data-assessment-review="${escapeHtml(attempt.id)}">Review</button>`}
    </article>`;
  }).join("");
}

async function startPlacementAssessment(round: 1 | 2 | 3): Promise<void> {
  if (activePlacementAttempt) {
    if (activePlacementAttempt.round === round) {
      showAssessmentRunner();
      return;
    }
    showPlacementAssessmentNotice("Resume or submit your active round before starting another.");
    return;
  }
  try {
    const response = await fetch(`/api/placement-assessment/rounds/${round}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        skills: candidate?.skills.length ? candidate.skills : profile?.skillsList ?? [],
        targetRole: getElement<HTMLSelectElement>("assessmentTargetRole").value
      })
    });
    const payload: unknown = await response.json();
    if (!response.ok) throw new Error(readApiError(payload, "This round could not be started."));
    if (!isAssessmentActiveAttempt(payload)) throw new Error("The assessment service returned an invalid question set.");
    activePlacementAttempt = payload;
    assessmentCurrentIndex = 0;
    assessmentAnswerQueue = Promise.resolve();
    assessmentProgressSaveFailed = false;
    showAssessmentRunner();
    hidePlacementAssessmentNotice();
    await refreshPlacementAssessmentState();
    showAssessmentRunner();
  } catch (error) {
    showPlacementAssessmentNotice(getErrorMessage(error, "This assessment round could not be started."));
  }
}

function showAssessmentRunner(): void {
  if (!activePlacementAttempt) return;
  assessmentResult = null;
  getElement<HTMLElement>("placementAssessmentHome").classList.add("hidden");
  getElement<HTMLElement>("assessmentRunner").classList.remove("hidden");
  getElement<HTMLElement>("assessmentResultPanel").classList.add("hidden");
  getElement<HTMLElement>("assessmentHistoryList").closest<HTMLElement>(".assessment-history-panel")?.classList.add("hidden");
  renderAssessmentQuestion();
  startAssessmentTimer();
}

function renderAssessmentQuestion(): void {
  if (!activePlacementAttempt) return;
  const attempt = activePlacementAttempt;
  const index = assessmentCurrentIndex;
  const question = attempt.questions[index];
  if (!question) return;
  getElement<HTMLElement>("assessmentRoundLabel").textContent = `ROUND ${attempt.round} · ATTEMPT ${attempt.attemptNumber}`;
  getElement<HTMLElement>("assessmentRunTitle").textContent = roundTitle(attempt.round);
  getElement<HTMLElement>("assessmentRunProgress").textContent = `Question ${index + 1} of ${attempt.questions.length}`;
  getElement<HTMLElement>("assessmentQuestionCategory").textContent = question.category;
  getElement<HTMLElement>("assessmentQuestionDifficulty").textContent = question.difficulty;
  getElement<HTMLElement>("assessmentQuestionMarks").textContent = `${question.marks} mark`;
  getElement<HTMLElement>("assessmentQuestionPrompt").textContent = question.prompt;
  getElement<HTMLElement>("assessmentQuestionOptions").innerHTML = question.options.map((option, optionIndex) => `
    <label class="assessment-option ${question.selectedIndex === optionIndex ? "selected" : ""}">
      <input type="radio" name="assessmentAnswer" value="${optionIndex}" ${question.selectedIndex === optionIndex ? "checked" : ""} />
      <span class="assessment-option-letter">${String.fromCharCode(65 + optionIndex)}</span><span>${escapeHtml(option)}</span>
    </label>`).join("");
  const answered = attempt.questions.filter(item => item.selectedIndex !== null).length;
  getElement<HTMLElement>("assessmentAnsweredCount").textContent = `${answered}/${attempt.questions.length} answered`;
  getElement<HTMLElement>("assessmentProgressBar").style.width = `${(index + 1) / attempt.questions.length * 100}%`;
  getElement<HTMLElement>("assessmentQuestionNav").innerHTML = attempt.questions.map((item, itemIndex) =>
    `<button class="assessment-question-number ${item.selectedIndex !== null ? "answered" : ""} ${itemIndex === index ? "current" : ""}" type="button" data-assessment-question="${itemIndex}" aria-label="Question ${itemIndex + 1}${item.selectedIndex !== null ? ", answered" : ", unanswered"}" aria-current="${itemIndex === index ? "step" : "false"}">${itemIndex + 1}</button>`
  ).join("");
  getElement<HTMLButtonElement>("assessmentPrevious").disabled = index === 0;
  getElement<HTMLButtonElement>("assessmentNext").classList.toggle("hidden", index === attempt.questions.length - 1);
  getElement<HTMLButtonElement>("assessmentSubmit").classList.toggle("hidden", index !== attempt.questions.length - 1);
  getElement<HTMLElement>("assessmentHistoryList").closest<HTMLElement>(".assessment-history-panel")?.classList.add("hidden");
}

function startAssessmentTimer(): void {
  stopAssessmentTimer();
  updateAssessmentTimer();
  assessmentTimer = window.setInterval(updateAssessmentTimer, 1000);
}

function updateAssessmentTimer(): void {
  if (!activePlacementAttempt) return;
  const secondsLeft = Math.max(0, Math.ceil((new Date(activePlacementAttempt.expiresAt).getTime() - Date.now()) / 1000));
  const minutes = Math.floor(secondsLeft / 60).toString().padStart(2, "0");
  const seconds = (secondsLeft % 60).toString().padStart(2, "0");
  getElement<HTMLElement>("assessmentTimer").textContent = `${minutes}:${seconds}`;
  getElement<HTMLElement>("assessmentTimer").classList.toggle("expired", secondsLeft <= 60);
  if (secondsLeft === 0) void submitPlacementAssessment(true);
}

function stopAssessmentTimer(): void {
  if (assessmentTimer !== null) window.clearInterval(assessmentTimer);
  assessmentTimer = null;
}

function queueAssessmentAnswerSave(): void {
  if (!activePlacementAttempt) return;
  const attemptId = activePlacementAttempt.attemptId;
  const answers = activePlacementAttempt.questions.map(question => ({
    questionId: question.id,
    selectedIndex: question.selectedIndex
  }));
  assessmentAnswerQueue = assessmentAnswerQueue.then(async () => {
    await sendAssessmentAnswers(attemptId, answers);
    assessmentProgressSaveFailed = false;
  }).catch(error => {
    assessmentProgressSaveFailed = true;
    showPlacementAssessmentNotice(getErrorMessage(error, "Your answer could not be saved. Check your connection."));
  });
}

async function sendAssessmentAnswers(
  attemptId: string,
  answers: Array<{ questionId: string; selectedIndex: number | null }>
): Promise<void> {
  const response = await fetch(`/api/placement-assessment/attempts/${encodeURIComponent(attemptId)}/answers`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ answers })
  });
  const payload: unknown = await response.json();
  if (!response.ok) throw new Error(readApiError(payload, "Your answers could not be saved."));
}

async function submitPlacementAssessment(automatic: boolean): Promise<void> {
  if (!activePlacementAttempt || assessmentSubmissionInProgress) return;
  if (!automatic && !window.confirm("Submit this round now? You can review your answers after submitting.")) return;
  assessmentSubmissionInProgress = true;
  const attemptId = activePlacementAttempt.attemptId;
  const submitButton = getElement<HTMLButtonElement>("assessmentSubmit");
  submitButton.disabled = true;
  stopAssessmentTimer();
  if (automatic) showPlacementAssessmentNotice("Time is up. Submitting your saved answers…", false);
  try {
    await assessmentAnswerQueue;
    if (!automatic && assessmentProgressSaveFailed) {
      throw new Error("The latest answer could not be saved. Please try submitting again after reconnecting.");
    }
    const response = await fetch(`/api/placement-assessment/attempts/${encodeURIComponent(attemptId)}/submit`, { method: "POST" });
    const payload: unknown = await response.json();
    if (!response.ok) throw new Error(readApiError(payload, "The assessment could not be submitted."));
    if (!isRecord(payload) || !isPlacementAssessmentResult(payload.result)) throw new Error("The assessment result is invalid.");
    assessmentResult = payload.result;
    assessmentResultAttemptId = attemptId;
    activePlacementAttempt = null;
    showAssessmentResult(payload.result, attemptId);
    try {
      await refreshPlacementAssessmentState();
      hidePlacementAssessmentNotice();
    } catch (error) {
      showPlacementAssessmentNotice(`Your result was saved, but assessment history could not be refreshed: ${getErrorMessage(error, "Try reopening this page.")}`);
    }
  } catch (error) {
    showPlacementAssessmentNotice(getErrorMessage(error, "Submission failed. Your saved answers are still available."));
    if (activePlacementAttempt && Date.now() < new Date(activePlacementAttempt.expiresAt).getTime()) startAssessmentTimer();
  } finally {
    assessmentSubmissionInProgress = false;
    submitButton.disabled = false;
  }
}

async function reviewAssessmentAttempt(attemptId: string): Promise<void> {
  try {
    const response = await fetch(`/api/placement-assessment/attempts/${encodeURIComponent(attemptId)}`);
    const payload: unknown = await response.json();
    if (!response.ok) throw new Error(readApiError(payload, "This result could not be loaded."));
    if (!isRecord(payload) || !isPlacementAssessmentResult(payload.result)) throw new Error("This saved result is invalid.");
    assessmentResult = payload.result;
    assessmentResultAttemptId = attemptId;
    showAssessmentResult(payload.result, attemptId);
    hidePlacementAssessmentNotice();
  } catch (error) {
    showPlacementAssessmentNotice(getErrorMessage(error, "This result could not be loaded."));
  }
}

function showAssessmentResult(result: PlacementAssessmentResult, attemptId: string | null = assessmentResultAttemptId): void {
  assessmentResult = result;
  assessmentResultAttemptId = attemptId;
  activePlacementAttempt = null;
  stopAssessmentTimer();
  getElement<HTMLElement>("placementAssessmentHome").classList.add("hidden");
  getElement<HTMLElement>("assessmentRunner").classList.add("hidden");
  getElement<HTMLElement>("assessmentResultPanel").classList.remove("hidden");
  getElement<HTMLElement>("assessmentHistoryList").closest<HTMLElement>(".assessment-history-panel")?.classList.remove("hidden");
  const weakCategories = result.categoryBreakdown.filter(category => category.percentage < 60);
  const improvement = weakCategories.length
    ? `Focus your next practice session on ${weakCategories.map(category => category.category).join(", ")}.`
    : result.passed
      ? "Strong result. Keep practicing across categories to maintain your momentum."
      : "Review the explanations below and retake this round when you feel ready.";
  getElement<HTMLElement>("assessmentResultPanel").innerHTML = `
    <div class="assessment-result-banner ${result.passed ? "passed" : "failed"}">
      <div><p class="eyebrow">${result.passed ? "ROUND PASSED" : "KEEP BUILDING"}</p><h2>${result.passed ? "Well done — you passed." : "Not passed this time. You can retake it."}</h2><p>Round ${result.round} · Attempt ${result.attemptNumber} · ${Math.floor(result.timeTakenSeconds / 60)}m ${result.timeTakenSeconds % 60}s</p></div>
      <div class="assessment-result-score"><strong>${result.percentage}%</strong><span>${result.marksObtained} / ${result.totalMarks} marks</span></div>
    </div>
    <div class="assessment-result-stats">
      <article><span>Total questions</span><strong>${result.totalQuestions}</strong></article>
      <article><span>Correct</span><strong class="score-positive">${result.correctAnswers}</strong></article>
      <article><span>Wrong</span><strong class="score-negative">${result.wrongAnswers}</strong></article>
      <article><span>Unanswered</span><strong>${result.unanswered}</strong></article>
    </div>
    <section class="assessment-category-panel"><h3>Category performance</h3>${result.categoryBreakdown.map(category => `
      <div class="assessment-category-row"><div><span>${escapeHtml(category.category)}</span><strong>${category.correctAnswers}/${category.totalQuestions} · ${category.percentage}%</strong></div><div class="assessment-category-track"><span style="width:${category.percentage}%"></span></div></div>`).join("")}</section>
    <div class="assessment-improvement"><strong>Next step</strong><p>${escapeHtml(improvement)}</p></div>
    <details class="assessment-answer-review"><summary>Review answers and explanations (${result.review.length})</summary><div class="assessment-review-list">${result.review.map((question, index) => `
      <article class="assessment-review-item ${question.correct ? "correct" : "incorrect"}">
        <p class="eyebrow">QUESTION ${index + 1} · ${escapeHtml(question.category)} · ${escapeHtml(question.difficulty)}</p>
        <h4>${escapeHtml(question.prompt)}</h4>
        <p>Your answer: <strong>${question.selectedIndex === null ? "Not answered" : escapeHtml(question.options[question.selectedIndex])}</strong></p>
        <p>Correct answer: <strong>${escapeHtml(question.correctAnswer)}</strong> · ${question.marks} mark</p>
        <p class="assessment-explanation">${escapeHtml(question.explanation)}</p>
      </article>`).join("")}</div></details>
    <div class="assessment-result-actions"><button type="button" class="button button-secondary" data-assessment-home>Back to rounds</button><button type="button" class="button button-primary" data-download-assessment-report>Download PDF report</button></div>`;
}

function showAssessmentHome(): void {
  if (activePlacementAttempt) stopAssessmentTimer();
  getElement<HTMLElement>("placementAssessmentHome").classList.remove("hidden");
  getElement<HTMLElement>("assessmentRunner").classList.add("hidden");
  getElement<HTMLElement>("assessmentResultPanel").classList.add("hidden");
  getElement<HTMLElement>("assessmentHistoryList").closest<HTMLElement>(".assessment-history-panel")?.classList.remove("hidden");
  renderPlacementAssessmentDashboard();
}

async function downloadAssessmentReport(): Promise<void> {
  if (!assessmentResult || !assessmentResultAttemptId) return;
  try {
    const response = await fetch(`/api/placement-assessment/attempts/${encodeURIComponent(assessmentResultAttemptId)}/report.pdf`);
    if (!response.ok) {
      const payload: unknown = await response.json();
      throw new Error(readApiError(payload, "The PDF report could not be downloaded."));
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = `placement-round-${assessmentResult.round}-attempt-${assessmentResult.attemptNumber}.pdf`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (error) {
    showPlacementAssessmentNotice(getErrorMessage(error, "The PDF report could not be downloaded."));
  }
}

function roundTitle(round: 1 | 2 | 3): string {
  return round === 1 ? "Aptitude & Basic Logical Assessment"
    : round === 2 ? "Technical Assessment"
      : "Advanced Logical & Scenario-Based Assessment";
}

function showPlacementAssessmentNotice(message: string, isError = true): void {
  const notice = getElement<HTMLElement>("placementAssessmentNotice");
  notice.textContent = message;
  notice.classList.toggle("notice-error", isError);
  notice.classList.remove("hidden");
}

function hidePlacementAssessmentNotice(): void {
  getElement<HTMLElement>("placementAssessmentNotice").classList.add("hidden");
}

function showJobFeedNotice(message: string, isError = true): void {
  const notice = getElement<HTMLElement>("jobFeedNotice");
  notice.textContent = message;
  notice.classList.toggle("notice-error", isError);
  notice.classList.remove("hidden");
}

function hideJobFeedNotice(): void {
  getElement<HTMLElement>("jobFeedNotice").classList.add("hidden");
}

function formatJobDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "date unavailable" : date.toLocaleDateString();
}

function jobDateValue(value: string | null): number {
  return value ? new Date(value).getTime() : 0;
}

function isWorkMode(value: string): value is JobOpportunity["workMode"] {
  return value === "Remote" || value === "Hybrid" || value === "On-site" || value === "Unspecified";
}

function defaultJobPreferences(): JobPreferences {
  return { company: "", role: "", location: "", workMode: "", experience: "", skills: "", minMatch: 0, sort: "match" };
}

function renderSkillsAssessment(): void {
  getElement<HTMLElement>("skillsForm").innerHTML = assessmentQuestions.map((question, questionIndex) => `
    <article class="question-card">
      <div class="question-meta"><span class="topic-pill ${question.category === "Technical" ? "blue-pill" : "orange-pill"}">${question.category.toUpperCase()}</span><span class="question-number">QUESTION ${String(questionIndex + 1).padStart(2, "0")}</span></div>
      <h3>${escapeHtml(question.prompt)}</h3>
      <div class="option-list">${question.options.map((option, optionIndex) => `
        <label class="option-label"><input type="radio" name="${question.id}" value="${optionIndex}" ${optionIndex === 0 ? "required" : ""} /><span>${escapeHtml(option)}</span></label>
      `).join("")}</div>
    </article>`).join("");
}

function renderSkillsResult(feedback: { question: AssessmentQuestion; correct: boolean; selected: number }[] | null): void {
  const panel = getElement<HTMLElement>("skillsResult");
  if (!assessment) return;
  const technicalFeedback = assessment.technical < 70
    ? "Revisit programming fundamentals, data structures and web/API basics."
    : "Keep applying technical fundamentals in small projects and code reviews.";
  const aptitudeFeedback = assessment.aptitude < 70
    ? "Practice timed number series, ratios and logical reasoning a few times each week."
    : "Build speed with short timed aptitude sets and review any missed steps.";
  panel.innerHTML = `
    <div class="skill-result-top"><div><p class="eyebrow">ASSESSMENT COMPLETE</p><h2>${assessment.overall >= 70 ? "Strong start — keep it up." : "A useful baseline to build on."}</h2><p>Available for this visit; your academic profile and predictions are saved to your account.</p></div><div class="skill-score">${assessment.overall}<small> / 100</small></div></div>
    <div class="score-bars"><div><div class="score-bar-label"><span>Technical</span><strong>${assessment.technical}%</strong></div><div class="score-bar-track"><span style="width:${assessment.technical}%"></span></div></div><div><div class="score-bar-label"><span>Aptitude</span><strong>${assessment.aptitude}%</strong></div><div class="score-bar-track"><span style="width:${assessment.aptitude}%"></span></div></div></div>
    <div class="result-columns"><div><h3>Recommended focus</h3><ul class="suggestion-list"><li>${escapeHtml(technicalFeedback)}</li><li>${escapeHtml(aptitudeFeedback)}</li></ul></div>
    <div><h3>Answer review</h3><ul class="suggestion-list">${feedback
      ? feedback.map(item => `<li>${item.correct ? "Correct" : "Review"}: ${escapeHtml(item.question.explanation)}</li>`).join("")
      : "<li>Retake the assessment to see explanations for each answer.</li>"}</ul></div></div>`;
  panel.classList.remove("hidden");
}

async function readResumeText(file: File): Promise<string> {
  const extension = file.name.toLowerCase().split(".").pop();
  if (extension === "txt" || extension === "md") {
    const text = await file.text();
    if (!text.trim()) throw new Error("The selected file is empty. Choose a resume with readable text.");
    return text;
  }
  if (extension !== "pdf" || (file.type && file.type !== "application/pdf")) {
    throw new Error("Unsupported file type. Upload a PDF, .txt or .md resume.");
  }

  const document = await getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    if (document.numPages > 15) throw new Error("This PDF has more than 15 pages. Upload a shorter resume for review.");
    const pages = await Promise.all(Array.from({ length: document.numPages }, async (_item, index) => {
      const page = await document.getPage(index + 1);
      const content = await page.getTextContent();
      return content.items.map(item => "str" in item ? `${item.str}${item.hasEOL ? "\n" : " "}` : "").join("");
    }));
    const text = pages.join("\n").trim();
    if (!text) throw new Error("No selectable text was found. Scanned/image-only PDFs are not supported yet; try a text-based PDF or TXT file.");
    return text;
  } finally {
    await document.destroy();
  }
}

function analyzeResume(fileName: string, text: string): ResumeAnalysis {
  const normalized = text.replace(/\s+/g, " ").trim();
  const lower = normalized.toLowerCase();
  const wordCount = normalized ? normalized.split(/\s+/).length : 0;
  const email = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(normalized);
  const phone = /(?:\+?\d[\d\s().-]{7,}\d)/.test(normalized);
  const hasContact = email && phone;
  const hasEducation = /\b(education|academic background|qualifications?)\b/i.test(lower);
  const hasSkills = /\b(skills|technologies|technical stack|tools)\b/i.test(lower);
  const hasProjects = /\b(projects?|selected work|portfolio)\b/i.test(lower);
  const hasExperience = /\b(experience|internship|employment|work history)\b/i.test(lower);
  const hasLinks = /\b(linkedin|github|portfolio)\b/i.test(lower) || /https?:\/\/|www\./i.test(normalized);
  const hasMetrics = /\b\d+(?:\.\d+)?\s?(?:%|percent|users|projects|hours|x)\b/i.test(lower);
  const bulletCount = (text.match(/^\s*[•*\-–]\s+/gm) ?? []).length;
  const hasBullets = bulletCount >= 3;
  const hasActionVerbs = /\b(built|developed|designed|implemented|created|improved|led|delivered|automated|analyzed)\b/i.test(lower);
  const goodLength = wordCount >= 180 && wordCount <= 850;
  const findings = [
    { label: "Contact email and phone", passed: hasContact },
    { label: "Education section", passed: hasEducation },
    { label: "Technical skills", passed: hasSkills },
    { label: "Projects or portfolio", passed: hasProjects },
    { label: "Experience or internship", passed: hasExperience },
    { label: "Professional links", passed: hasLinks },
    { label: "Three or more bullet points", passed: hasBullets },
    { label: "Measurable outcomes", passed: hasMetrics },
    { label: "Strong action verbs", passed: hasActionVerbs },
    { label: "Concise length (180–850 words)", passed: goodLength }
  ];
  const suggestions: string[] = [];
  if (!email || !phone) suggestions.push("Add a professional email address and a clear phone number in the header.");
  if (!hasEducation) suggestions.push("Add an Education section with your degree, institution and expected graduation year.");
  if (!hasSkills) suggestions.push("Include a focused Technical Skills section with tools you can confidently discuss.");
  if (!hasProjects) suggestions.push("Showcase 2–3 relevant projects, your contribution and the technologies used.");
  if (!hasExperience) suggestions.push("Add internships, volunteering or leadership experience where relevant.");
  if (!hasLinks) suggestions.push("Add a professional LinkedIn, GitHub or portfolio link if available.");
  if (!hasBullets) suggestions.push("Use concise bullet points so recruiters can scan your contributions quickly.");
  if (!hasMetrics) suggestions.push("Quantify an outcome where possible (for example, time saved, users reached or performance improved).");
  if (!hasActionVerbs) suggestions.push("Start bullets with specific action verbs such as built, designed, analyzed or improved.");
  if (!goodLength) suggestions.push(`Your resume has about ${wordCount} words. Aim for 180–850 concise, role-relevant words.`);
  if (!suggestions.length) suggestions.push("Great structure. Tailor keywords and project highlights to each role before applying.");
  return {
    fileName,
    score: findings.filter(finding => finding.passed).length * 10,
    wordCount,
    findings,
    suggestions,
    candidate: extractResumeCandidate(text)
  };
}

function renderResumeAnalysis(result: ResumeAnalysis): void {
  const panel = getElement<HTMLElement>("resumeResult");
  const degree = result.score * 3.6;
  panel.innerHTML = `
    <div class="resume-score-card"><div class="resume-score-ring" style="--score-degree:${degree}deg"><strong>${result.score}</strong></div><p>Resume readiness</p></div>
    <div class="resume-results-copy"><p class="eyebrow">TEXT REVIEW · ${escapeHtml(result.fileName)}</p><h2>${result.score >= 70 ? "A strong foundation" : "A few easy wins to work on"}</h2><p>${result.wordCount} words reviewed. Use these checks as guidance, then proofread your final document.</p>
      <div class="resume-findings">${result.findings.map(finding => `<div class="resume-finding ${finding.passed ? "" : "missing"}"><span>${finding.passed ? "✓" : "○"}</span>${escapeHtml(finding.label)}</div>`).join("")}</div>
      <ul class="resume-suggestions">${result.suggestions.map(suggestion => `<li>${escapeHtml(suggestion)}</li>`).join("")}</ul>
    </div>`;
  panel.classList.remove("hidden");
}

function renderPracticeResources(): void {
  const aptitude = assessmentQuestions.filter(question => question.category === "Aptitude").slice(0, 3);
  const technical = assessmentQuestions.filter(question => question.category === "Technical").slice(0, 3);
  renderPracticeList("aptitudePractice", aptitude, "orange-pill");
  renderPracticeList("technicalPractice", technical, "blue-pill");
}

function renderPracticeList(targetId: string, questions: AssessmentQuestion[], _pillClass: string): void {
  getElement<HTMLElement>(targetId).innerHTML = questions.map((question, index) => `
    <article class="practice-card"><h3>${escapeHtml(question.prompt)}</h3>
      <button type="button" data-practice-answer="answer-${question.id}" aria-expanded="false">Reveal answer</button>
      <div class="practice-answer hidden" id="answer-${question.id}"><strong>Answer: ${escapeHtml(question.options[question.answer])}.</strong> ${escapeHtml(question.explanation)}</div>
    </article>`).join("");
}

function showError(id: string, message: string): void {
  const error = getElement<HTMLElement>(id);
  error.textContent = message;
  error.classList.remove("hidden");
}

function hideError(id: string): void {
  getElement<HTMLElement>(id).classList.add("hidden");
}

function readApiError(payload: unknown, fallback: string): string {
  if (typeof payload === "object" && payload !== null && "error" in payload && typeof payload.error === "string") {
    return payload.error;
  }
  return fallback;
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]!);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAccount(value: unknown): value is { name: string; email: string } {
  return isRecord(value) && typeof value.name === "string" && typeof value.email === "string";
}

function isAccountPayload(value: unknown): value is { user: { name: string; email: string } } {
  return isRecord(value) && isAccount(value.user);
}

function isSessionPayload(value: unknown): value is { user: { name: string; email: string } | null; student: PredictionInput | null } {
  return isRecord(value) && (value.user === null || isAccount(value.user)) &&
    (value.student === null || isStudentProfile(value.student));
}

function isHealthPayload(value: unknown): value is { database: string } {
  return isRecord(value) && typeof value.database === "string";
}

function isStudentProfile(value: unknown): value is PredictionInput {
  if (!isRecord(value)) return false;
  return typeof value.name === "string" && typeof value.studentId === "string" &&
    typeof value.program === "string" && typeof value.graduationYear === "number" &&
    typeof value.cgpa === "number" && typeof value.backlogs === "number" &&
    typeof value.attendance === "number" && Array.isArray(value.skillsList) &&
    value.skillsList.every(skill => typeof skill === "string") &&
    typeof value.sscMarks === "number" && typeof value.hscMarks === "number" &&
    typeof value.internships === "number" && typeof value.projects === "number" &&
    typeof value.certifications === "number" && typeof value.aptitudeScore === "number" &&
    typeof value.softSkillsScore === "number";
}

function isPredictionPayload(value: unknown): value is { result: PredictionResult } {
  return isRecord(value) && isPredictionResult(value.result);
}

function isDashboardData(value: unknown): value is DashboardData {
  if (!isRecord(value) || !(value.student === null || isStudentProfile(value.student)) ||
    !(value.latestPrediction === null || isPredictionResult(value.latestPrediction)) ||
    !Array.isArray(value.history) || !isRecord(value.statistics)) return false;
  return value.history.every(record => isRecord(record) && typeof record.id === "string" &&
    typeof record.score === "number" && typeof record.eligible === "boolean" &&
    typeof record.status === "string" && typeof record.createdAt === "string") &&
    typeof value.statistics.predictionCount === "number" &&
    (value.statistics.averageScore === null || typeof value.statistics.averageScore === "number") &&
    typeof value.statistics.eligibleCount === "number";
}

function isPredictionResult(value: unknown): value is PredictionResult {
  if (!isRecord(value)) return false;
  const result = value;
  return typeof result.eligible === "boolean" &&
    typeof result.score === "number" && result.score >= 0 && result.score <= 100 &&
    typeof result.status === "string" && Array.isArray(result.checks) &&
    result.checks.every(check => isRecord(check) && typeof check.label === "string" &&
      typeof check.passed === "boolean" && typeof check.detail === "string") &&
    Array.isArray(result.factors) && result.factors.every(factor => isRecord(factor) &&
      typeof factor.label === "string" && typeof factor.score === "number" && typeof factor.weight === "number") &&
    Array.isArray(result.suggestions) && result.suggestions.every(item => typeof item === "string") &&
    typeof result.modelName === "string";
}

function isCompanyCriteria(value: unknown): value is CompanyCriteria {
  if (typeof value !== "object" || value === null) return false;
  const company = value as Record<string, unknown>;
  return typeof company.id === "string" && typeof company.name === "string" &&
    typeof company.initials === "string" && typeof company.category === "string" &&
    typeof company.minCgpa === "number" && typeof company.maxBacklogs === "number" &&
    typeof company.minAttendance === "number" && typeof company.minSkills === "number" &&
    Array.isArray(company.graduationYears) && company.graduationYears.every(year => typeof year === "number") &&
    typeof company.note === "string";
}

function isJobOpportunity(value: unknown): value is JobOpportunity {
  if (!isRecord(value)) return false;
  return typeof value.id === "string" && typeof value.company === "string" &&
    typeof value.title === "string" && typeof value.location === "string" &&
    typeof value.workMode === "string" && isWorkMode(value.workMode) && Array.isArray(value.requiredSkills) &&
    value.requiredSkills.every(skill => typeof skill === "string") &&
    typeof value.experience === "string" &&
    (value.fresherEligible === null || typeof value.fresherEligible === "boolean") &&
    (value.postedAt === null || typeof value.postedAt === "string") &&
    (value.deadline === null || typeof value.deadline === "string") &&
    typeof value.url === "string" && value.url.startsWith("https://") &&
    typeof value.source === "string" && (value.logoUrl === null || typeof value.logoUrl === "string");
}

function isJobFeed(value: unknown): value is JobFeed {
  return isRecord(value) && Array.isArray(value.jobs) && value.jobs.every(isJobOpportunity) &&
    typeof value.configuredSources === "number" &&
    Array.isArray(value.sourceErrors) && value.sourceErrors.every(company => typeof company === "string") &&
    typeof value.fetchedAt === "string" && typeof value.cached === "boolean" && Array.isArray(value.careerPages) &&
    value.careerPages.every(page => isRecord(page) && typeof page.company === "string" &&
      typeof page.url === "string" && page.url.startsWith("https://"));
}

function isSavedJob(value: unknown): value is SavedJob {
  return isRecord(value) && typeof value.id === "string" && typeof value.company === "string" &&
    typeof value.title === "string" && typeof value.location === "string" &&
    typeof value.url === "string" && value.url.startsWith("https://") &&
    Array.isArray(value.requiredSkills) && value.requiredSkills.every(skill => typeof skill === "string") &&
    typeof value.workMode === "string" && (value.postedAt === null || typeof value.postedAt === "string");
}

function isJobPreferences(value: unknown): value is JobPreferences {
  return isRecord(value) && typeof value.company === "string" &&
    typeof value.role === "string" && typeof value.location === "string" &&
    typeof value.workMode === "string" && typeof value.experience === "string" &&
    typeof value.skills === "string" && typeof value.minMatch === "number" &&
    value.minMatch >= 0 && value.minMatch <= 100 &&
    (value.sort === "match" || value.sort === "latest" || value.sort === "deadline");
}

function isAssessmentPublicQuestion(value: unknown): value is AssessmentPublicQuestion {
  return isRecord(value) && typeof value.id === "string" &&
    typeof value.category === "string" &&
    (value.difficulty === "Easy" || value.difficulty === "Medium" || value.difficulty === "Hard") &&
    typeof value.prompt === "string" && Array.isArray(value.options) &&
    value.options.length === 4 && value.options.every(option => typeof option === "string") &&
    typeof value.marks === "number" &&
    (value.selectedIndex === null || (typeof value.selectedIndex === "number" &&
      Number.isInteger(value.selectedIndex) && value.selectedIndex >= 0 && value.selectedIndex < 4)) &&
    !("correctOption" in value) && !("correctAnswer" in value) && !("explanation" in value);
}

function isAssessmentActiveAttempt(value: unknown): value is AssessmentActiveAttempt {
  return isRecord(value) && typeof value.attemptId === "string" &&
    (value.round === 1 || value.round === 2 || value.round === 3) &&
    typeof value.attemptNumber === "number" && typeof value.startedAt === "string" &&
    typeof value.expiresAt === "string" && typeof value.durationSeconds === "number" &&
    Array.isArray(value.questions) && value.questions.length > 0 &&
    value.questions.every(isAssessmentPublicQuestion);
}

function isAssessmentHistoryItem(value: unknown): value is AssessmentHistoryItem {
  return isRecord(value) && typeof value.id === "string" &&
    (value.round === 1 || value.round === 2 || value.round === 3) &&
    typeof value.attemptNumber === "number" &&
    (value.status === "in_progress" || value.status === "completed") &&
    (value.percentage === null || typeof value.percentage === "number") &&
    (value.passed === null || typeof value.passed === "boolean") &&
    (value.correctAnswers === null || typeof value.correctAnswers === "number") &&
    typeof value.totalQuestions === "number" &&
    (value.timeTakenSeconds === null || typeof value.timeTakenSeconds === "number") &&
    typeof value.startedAt === "string" &&
    (value.completedAt === null || typeof value.completedAt === "string");
}

function isPlacementAssessmentState(value: unknown): value is PlacementAssessmentState {
  if (!isRecord(value) || !Array.isArray(value.rounds) || value.rounds.length !== 3 ||
    !Array.isArray(value.history) || !value.history.every(isAssessmentHistoryItem) ||
    !(value.activeAttempt === null || isAssessmentActiveAttempt(value.activeAttempt))) return false;
  return value.rounds.every(round => isRecord(round) &&
    (round.round === 1 || round.round === 2 || round.round === 3) &&
    typeof round.title === "string" && typeof round.questionCount === "number" &&
    typeof round.durationSeconds === "number" && typeof round.passingPercent === "number" &&
    typeof round.unlocked === "boolean" &&
    (round.bestPercentage === null || typeof round.bestPercentage === "number") &&
    typeof round.completedAttempts === "number" &&
    (round.activeAttemptId === null || typeof round.activeAttemptId === "string"));
}

function isPlacementAssessmentResult(value: unknown): value is PlacementAssessmentResult {
  if (!isRecord(value) || (value.round !== 1 && value.round !== 2 && value.round !== 3) ||
    typeof value.attemptNumber !== "number" || typeof value.totalQuestions !== "number" ||
    typeof value.questionsAttempted !== "number" || typeof value.correctAnswers !== "number" ||
    typeof value.wrongAnswers !== "number" || typeof value.unanswered !== "number" ||
    typeof value.totalMarks !== "number" || typeof value.marksObtained !== "number" ||
    typeof value.percentage !== "number" || typeof value.passed !== "boolean" ||
    typeof value.timeTakenSeconds !== "number" || typeof value.completedAt !== "string" ||
    !Array.isArray(value.categoryBreakdown) || !Array.isArray(value.review)) return false;
  const validCategory = (category: unknown): boolean => isRecord(category) &&
    typeof category.category === "string" && typeof category.totalQuestions === "number" &&
    typeof category.correctAnswers === "number" && typeof category.totalMarks === "number" &&
    typeof category.marksObtained === "number" && typeof category.percentage === "number";
  const validReview = (question: unknown): boolean => isRecord(question) &&
    typeof question.id === "string" && typeof question.category === "string" &&
    (question.difficulty === "Easy" || question.difficulty === "Medium" || question.difficulty === "Hard") &&
    typeof question.prompt === "string" && Array.isArray(question.options) &&
    question.options.length === 4 && question.options.every(option => typeof option === "string") &&
    (question.selectedIndex === null || (typeof question.selectedIndex === "number" &&
      Number.isInteger(question.selectedIndex) && question.selectedIndex >= 0 && question.selectedIndex < 4)) &&
    typeof question.correctIndex === "number" && question.correctIndex >= 0 && question.correctIndex < 4 &&
    typeof question.correctAnswer === "string" && typeof question.correct === "boolean" &&
    typeof question.explanation === "string" && typeof question.marks === "number";
  return value.categoryBreakdown.every(validCategory) && value.review.every(validReview);
}

