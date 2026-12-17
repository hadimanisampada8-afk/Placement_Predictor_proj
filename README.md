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
- Responsive layout for desktop and mobile.

## Prediction approach and limitations

No trained model or labeled placement outcomes dataset is included. Predictions therefore use a deterministic, weighted baseline—not machine learning and not a calibrated probability. Its factor weights are CGPA 20%, SSC 10%, HSC 10%, internships 10%, projects 10%, certifications 5%, aptitude 15%, soft skills 10%, attendance 5% and technical skills 5%. Count-based factors are capped at a small illustrative target (2 internships, 3 projects/certifications, 3 technical skills).

The displayed 0–100 value is a **readiness estimate**, not a statistical chance of placement. Illustrative eligibility checks use a minimum CGPA of 6, zero active backlogs, attendance of 75%, three technical skills, SSC/HSC marks of 50% and an eligible graduation year. Employer and college criteria vary; verify actual requirements with the placement cell and recruiter. Do not use this baseline for high-stakes decisions.

The built-in company list is illustrative. Resume files are analyzed locally in the browser and are not uploaded or saved. Assessment and resume-review results are visit-only; student profiles and placement predictions are saved in MongoDB.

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

All student-specific endpoints require a signed-in session. API validation errors use JSON responses with an `error` field. Database-dependent endpoints return HTTP 503 while MongoDB is not connected.

## Project structure

```text
client/predictor.ts          Browser interactions and dashboard rendering
public/index.html            Dashboard and account pages
public/style.css             Responsive interface
server.ts                    Express APIs, sessions and app server
server/models.ts             Mongoose user, student and prediction models
shared/assessment.ts         Practice and assessment questions
shared/companies.ts          Illustrative company criteria
shared/prediction.ts         Transparent baseline scoring
shared/prediction.test.ts    Baseline behavior tests
shared/types.ts              Shared API types
```
