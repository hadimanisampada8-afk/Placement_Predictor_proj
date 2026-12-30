# Placement Eligibility Predictor

A full-stack student placement-readiness dashboard using Bun, TypeScript, Express and MongoDB Atlas. It includes account registration/sign-in, saved academic profiles, transparent baseline predictions, prediction history and statistics, company criteria, a skills quiz, browser-only resume review and interview practice.

## Requirements

- Bun 1.4 or newer
- MongoDB Atlas cluster and database user
- A current browser

## Configure MongoDB

1. In MongoDB Atlas, create a database user and allow your development IP address under **Network Access**.
2. Copy `.env.example` to `.env`.
3. Replace the `MONGODB_URI` placeholders with the Atlas connection string. URL-encode special characters in the database password.
4. Keep `.env` private; it is ignored by `.gitignore`. Never commit the Atlas URI or database credentials.

The app includes verified public Greenhouse feeds for Cloudflare (`cloudflare`) and Reddit (`reddit`) by default. Their [official Cloudflare careers page](https://www.cloudflare.com/careers/) and [official Reddit careers page](https://redditinc.com/careers) link to these boards, and the server queries only currently published postings from those public feeds. Other companies' official career pages remain available below; many of the requested employers use other recruiting systems, so the app does not guess Greenhouse/Lever board identifiers for them.

`JOB_BOARD_SOURCES` is optional and can override the defaults with a JSON array of official public Greenhouse or Lever job-board identifiers. Only configure board tokens and career-page URLs that you have verified belong to the employer. An unset, blank, or empty array uses the verified defaults. For example:

```dotenv
JOB_BOARD_SOURCES=[{"company":"Example employer","provider":"greenhouse","board":"verified-board-token","careersUrl":"https://careers.example.org/","logoUrl":"https://careers.example.org/logo.svg"}]
```

For a Lever board, set `"provider":"lever"` and use its public Lever site identifier in `"board"`. The optional `logoUrl` should point to an employer-approved image hosted over HTTPS. These APIs do not require a key. Feed responses are cached in memory for 10 minutes; the Job Opportunities **Refresh jobs** button bypasses the cache. If every configured source temporarily fails, previously fetched listings are retained and marked as cached in the API response. Postings are displayed only when returned by a configured public feed; the app does not claim that a career-page link itself represents a current opening or that a job is guaranteed to remain open.

The server starts without a configured URI so its health endpoint remains available, but account and data APIs return HTTP 503 until MongoDB connects. Check `GET /api/health` for the database state. A successful database connection is required to register or save predictions.

## Run in VS Code (PowerShell)

Open the existing `placement-eligibility-predictor` folder in VS Code, then run:

```powershell
bun install
Copy-Item .env.example .env
# Edit .env and set MONGODB_URI before continuing.
bun run dev
```

Open [http://localhost:3000](http://localhost:3000). For a production-style start, use `bun run start`. To use another port:

```powershell
$env:PORT = "3001"
bun run start
```

The app also supports:

```powershell
bun run typecheck
bun run test
```

## Features

- Student account registration and sign-in using an HttpOnly, SameSite session cookie; passwords are salted and hashed with scrypt.
- MongoDB collections for users, student profiles and prediction history.
- Academic profile inputs: CGPA, SSC/HSC marks, internships, projects, certifications, aptitude, soft skills, backlogs, attendance, technical skills and graduation year.
- Prediction results saved with the student profile; the dashboard retrieves recent history, readiness charts and aggregate statistics.
- Existing company criteria, skills quiz, local resume text review and interview-practice pages.
- Job Opportunities page with live, configured Greenhouse/Lever feeds, original apply URLs, local PDF skill extraction and matching, active-feed filters/sorting, and MongoDB-backed bookmarks and filter preferences.
- Placement Assessment with randomized 20/25/20-question rounds, server-side scoring and timer enforcement, pass-gated progression, answer review, persistent attempt history and downloadable PDF reports. The existing short Skill assessment remains available separately.
- Responsive layout for desktop and mobile.

## Prediction approach and limitations

No trained model or labeled placement outcomes dataset is included. Predictions therefore use a deterministic, weighted baseline—not machine learning and not a calibrated probability. Its factor weights are CGPA 20%, SSC 10%, HSC 10%, internships 10%, projects 10%, certifications 5%, aptitude 15%, soft skills 10%, attendance 5% and technical skills 5%. Count-based factors are capped at a small illustrative target (2 internships, 3 projects/certifications, 3 technical skills).

The displayed 0–100 value is a **readiness estimate**, not a statistical chance of placement. Illustrative eligibility checks use a minimum CGPA of 6, zero active backlogs, attendance of 75%, three technical skills, SSC/HSC marks of 50% and an eligible graduation year. Employer and college criteria vary; verify actual requirements with the placement cell and recruiter. Do not use this baseline for high-stakes decisions.

The built-in company eligibility list is illustrative. Resume files (including Job Opportunities matching and optional technical-question personalization) are analyzed locally in the browser and are not uploaded or saved. The original short skills quiz and resume-review results are visit-only; student profiles, placement predictions, job bookmarks/preferences and three-round assessment attempts/results are saved in MongoDB. Placement assessment answers are scored by the server; correct answers and explanations are returned only after an attempt is submitted. The countdown is checked against server timestamps. Job matches are transparent skill overlap estimates, not hiring decisions. Configured feeds are restricted to software/developer and related engineering role titles; public feeds may not provide work mode, closing date, or explicit eligibility, and those fields are marked unspecified when the source does not publish them.

### Placement assessment rounds

| Round | Questions | Time limit | Pass mark |
| --- | ---: | ---: | ---: |
| Aptitude & Basic Logical Assessment | 20 | 30 minutes | 60% |
| Technical Assessment | 25 | 40 minutes | 65% |
| Advanced Logical & Scenario-Based Assessment | 20 | 35 minutes | 70% |

Candidates must pass a round to unlock the next. Failed rounds can be retaken; every attempt is retained in history. Questions and answer choices are randomized per attempt. Round 2 can prioritize topics using locally extracted resume skills and the selected target role; when several technical skills are detected, matching hard questions are prioritized, otherwise matching medium questions are preferred. This is a lightweight heuristic, not a measure of actual proficiency. An account and a connected MongoDB database are required to start or resume an assessment.

## API

- `GET /api/health` — application and MongoDB connection status.
- `POST /api/auth/register` — create an account and sign in.
- `POST /api/auth/login` — sign in.
- `POST /api/auth/logout` — invalidate the current session.
- `GET /api/auth/me` — current account and saved student profile.
- `GET /api/profile`, `PUT /api/profile` — retrieve or save the academic profile.
- `GET /api/dashboard` — profile, latest result, recent history and summary statistics.
- `POST /api/predict` — validate details, calculate a baseline result, save the profile and prediction, and return the result.
- `GET /api/companies` — example company criteria.
- `GET /api/jobs` — current postings from configured public Greenhouse/Lever boards and official career-page links; responses are cached for 10 minutes.
- `GET /api/jobs?refresh=true` — bypass the job-feed cache and fetch configured sources again.
- `GET /api/jobs/saved`, `POST /api/jobs/saved`, `DELETE /api/jobs/saved/:jobId` — signed-in candidate job bookmarks.
- `GET /api/job-preferences`, `PUT /api/job-preferences` — signed-in candidate job filters and sort preference.
- `GET /api/placement-assessment` — round unlock state, active attempt (without answer keys), and recent attempt history.
- `POST /api/placement-assessment/rounds/:round/start` — start an unlocked round, or return a conflict if another attempt is active.
- `PUT /api/placement-assessment/attempts/:attemptId/answers` — validate and save the candidate's selections.
- `POST /api/placement-assessment/attempts/:attemptId/submit` — score using server-held answers and persist the result.
- `GET /api/placement-assessment/attempts/:attemptId` — resume an active attempt or review a submitted result belonging to the signed-in candidate.
- `GET /api/placement-assessment/attempts/:attemptId/report.pdf` — download the submitted result summary as a PDF.

All student-specific endpoints require a signed-in session. API validation errors use JSON responses with an `error` field. Database-dependent endpoints return HTTP 503 while MongoDB is not connected.

## Project structure

```text
client/predictor.ts          Browser interactions and dashboard rendering
public/index.html            Dashboard and account pages
public/style.css             Responsive interface
server.ts                    Express APIs, sessions and app server
server/models.ts             Mongoose user, student, prediction, jobs and assessment models
server/assessment-bank.ts    Server-only multiple-choice question bank and answer keys
server/assessment.ts         Question randomization, round settings and authoritative scoring
server/assessment.test.ts    Question-bank, randomization and scoring tests
shared/assessment.ts         Practice and assessment questions
shared/placement-assessment.ts Safe assessment response and result types
shared/companies.ts          Illustrative company criteria
shared/companies-careers.ts  Official employer career-page links
shared/jobs.ts               Resume extraction types and job-match calculation
server/jobs.ts               Verified defaults and public Greenhouse/Lever integrations
shared/prediction.ts         Transparent baseline scoring
shared/prediction.test.ts    Baseline behavior tests
shared/types.ts              Shared API types
```
