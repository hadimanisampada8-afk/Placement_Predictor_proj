import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import { assessmentQuestions } from "../shared/assessment";
import type { AssessmentQuestion, CompanyCriteria, DashboardData, PredictionInput, PredictionResult } from "../shared/types";

interface ResumeAnalysis {
  fileName: string;
  score: number;
  wordCount: number;
  findings: { label: string; passed: boolean }[];
  suggestions: string[];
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
    renderResumeAnalysis(analysis);
  } catch (error) {
    showError("resumeError", getErrorMessage(error, "We could not read this file. Try a text-based PDF or plain text document."));
  } finally {
    if (dropzoneButton) dropzoneButton.textContent = "Browse files";
  }
});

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
  predictionHistory = [];
  dashboardStatistics = { predictionCount: 0, averageScore: null, eligibleCount: 0 };
  getElement<HTMLElement>("appShell").classList.add("hidden");
  getElement<HTMLElement>("authScreen").classList.remove("hidden");
  getElement<HTMLFormElement>("authForm").reset();
  getElement<HTMLFormElement>("predictorForm").reset();
  getElement<HTMLElement>("storageNotice").classList.add("hidden");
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
      return content.items.map(item => "str" in item ? item.str : "").join(" ");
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
  return { fileName, score: findings.filter(finding => finding.passed).length * 10, wordCount, findings, suggestions };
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

