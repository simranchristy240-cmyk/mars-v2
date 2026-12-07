# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

MARS v2 is an anatomy learning platform (courses → topics → lessons with Vimeo video, text and questions; practice sets; timed test series; reports; gamification; tiered paid access). Product intent is in `requirements.txt` (a plain-text brief, not a Python file). `UI-UX-AUDIT.md` is a dated source audit; some findings have since been fixed, so verify against the code before acting on it.

npm workspaces monorepo on Node 20: `client` (React 18 + Vite + React Query), `server` (Express + Mongoose, CommonJS), `shared` (types and question/grading logic used by both).

## Commands

Run from the repo root.

```bash
npm install
npm run build --workspace=shared      # required before the server or tests can resolve @mars/shared
npm run dev --workspace=server        # API on :5053 (ts-node-dev, transpile-only)
npm run dev --workspace=client        # Vite on :5174, proxies /api to :5053
npm run seed                          # DESTRUCTIVE: wipes every collection in MONGODB_URI, then loads demo data
npm run type-check                    # shared, client, server
npm run build                         # shared → server → client
npm run test:assessments              # builds shared, then node --test tests/assessment.test.cjs
npm run test:doubts                   # node --test tests/doubts.test.cjs (no shared build needed)
```

Single test (build shared first if it changed):

```bash
node --test --test-name-pattern="deadline is capped" tests/assessment.test.cjs
```

Caveats:

- `npm run dev` at the root joins the two dev servers with `&`. On Windows that runs them one after the other, so the client never starts; use two terminals.
- `npm run lint` does not work: ESLint is not installed, there is no ESLint config, and the server has no `lint` script. `npm run type-check` is the only static check. The server dev script uses `--transpile-only`, so type errors do not show up while it runs.
- The server listens before MongoDB connects and retries the connection forever; a bad `MONGODB_URI` shows up as failing requests, not a startup crash. If port 5053 is busy it silently moves to the next port, which breaks the Vite proxy.

## Environment

The server loads `.env` from the repo root (and `server/.env`, which wins) via `server/src/config/env.ts`. Every server variable has a development fallback, so the app boots with only a local MongoDB. `.env.example` also lists the `VITE_*` client keys, but Vite has no `envDir` set and reads env files from `client/`, so those belong in `client/.env`; all of them have fallbacks too.

Without `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` the server runs in mock auth mode (see below). After seeding, the demo logins are `newstudent`, `student`, `paidstudent` and `admin`, all with password `mars123`; each represents a different state (no course chosen, free tier, paid and locked to a course, admin).

## Architecture

### Shared package resolves differently on each side

- The client aliases `@mars/shared` to `shared/src/index.ts` (Vite alias plus tsconfig `paths`), so shared edits apply immediately.
- The server and the tests import the compiled `shared/dist`. After changing `shared/src`, rebuild it or the server keeps running the old logic.

`shared/src/questions.ts` is the single source of truth for question behaviour: `isAnswerCorrect`, `correctAnswerIds`, `studentQuestion` (strips `isCorrect`, explanations and match answers before a question goes to a student), `questionValidationError` (publish gate) and `testDeadline`. Controllers and client pages both call these; do not reimplement grading or sanitising locally. Matching answers travel as `selectedOptions` tokens built by `matchToken(index, right)`.

### Auth and sessions

- The client stores a bearer token and a session id in `localStorage` (`mars_auth_token`, `mars_session_id`); `client/src/services/api.ts` attaches them as `Authorization` and `x-session-id`.
- `authenticate` middleware verifies the token through `verifyFirebaseToken`, loads the `User` by `firebaseUid`, and rejects with code `SESSION_TERMINATED` when the session id differs from `user.activeSessionId` (one active device per account). The client interceptor reacts to that code by logging out. `req.user` can be undefined after `authenticate` when the token is valid but no user exists yet, which is what `/auth/sync` relies on.
- Username/password login (`/auth/login`) does not issue a JWT. It returns `mock_<firebaseUid>`, which only verifies while Firebase Admin is uninitialised. With real Firebase credentials configured, password and demo logins stop working.
- Roles are `student` and `admin`, enforced by `requireRole` on the server and by `StudentRoute`/`AdminRoute` in `client/src/App.tsx`. Admins are redirected to `/admin` from every student page except `/lesson/:id`, which they use for previews.

### Content model

`Section` is the universal content unit: a video, text block or question, with `parentType` of `lesson`, `practice` or `test`. Lessons hold ordered section ids; topics hold lessons plus `practiceSets` (subdocuments with their own tier and question ids; `practiceQuestions` is the legacy single bank); tests hold named groups of question section ids.

Route files map to `/api/<name>` in `server/src/app.ts`, with one exception worth knowing: topic, lesson, section and notes-PDF endpoints all live under `/api/lessons` (`/api/lessons/topics`, `/api/lessons/lessons/:id`, `/api/lessons/sections`).

Responses use the `{ success, data?, error?, message? }` envelope (`ApiResponse` in shared). Controllers catch their own errors and return this shape rather than calling `next(err)`.

### Access tiers

Tiers are ordered `free < basic < plus < premium` and can be set on lessons, sections, practice sets and tests. `server/src/utils/tierAccess.ts` derives a student's tier for a course from their `Enrollment` and compares ranks; gating is enforced in the controllers. A paid enrollment also locks the student's `selectedCourseId` (`isCourseLocked`, computed in `auth.controller.ts`). Payments go through Razorpay (`payment.controller.ts`, `client/src/services/razorpay.ts`), with prices in paisa.

### Test attempts

`test.controller.ts` stores `deadlineAt` when an attempt starts (duration capped by the test's end time) and reuses it on resume; expired attempts are finalised server-side, late saves are rejected, and submission is idempotent using a version check so completion XP is awarded once. On the client, `services/answerQueue.ts` keeps unsaved answers queued through failed requests.

`tests/assessment.test.cjs` covers this without a database: it transpiles `test.controller.ts` on the fly and runs it with a stub `require` that returns fake models keyed by the last path segment of each import. New imports in that controller need a matching entry in the fixture's `mockRequire`, or they resolve to an empty object. The same file also checks client source for the shared answer UI.

### Student doubts (Ask a doubt)

A `Doubt` is a private thread between one student and the teachers, attached to a video or text section (not question sections). Everything is under `/api/doubts` (`doubt.controller.ts`).

- Status runs `ai` → `awaiting-teacher` → `answered`. While `ai`, each student message gets a reply from Claude (`services/aiTutor.service.ts`, model from `AI_TUTOR_MODEL`, default `claude-haiku-5-5`). After the student escalates, the AI never replies again in that thread; a student follow-up on an `answered` thread reopens it.
- Voice notes are stored in `server/uploads/voice` and transcribed by OpenAI (`services/transcription.service.ts`). A voice note with no transcript and no typed text escalates the thread, because the AI has nothing to read.
- Without `ANTHROPIC_API_KEY` the tutor returns a canned reply; without `OPENAI_API_KEY` transcription returns null. Both services return failures rather than throwing, and the student's message is always saved before the AI is called.
- Admins only ever see escalated threads, in one shared inbox (`/admin/questions`). There is no per-course teacher assignment.
- `utils/lessonAccess.ts` repeats the tier and publish rules of `getLesson` for a single section; keep the two in step.
- Messages are rendered as plain text on the client. Do not render AI or student text as HTML: there is no sanitiser.
- `tests/doubts.test.cjs` uses the same stub-`require` approach as the assessment tests, but throws on any import it has no stub for.

### Client

- Server state goes through React Query and the axios instance in `services/api.ts`; auth and theme are React contexts.
- Styling is plain CSS with custom properties, no CSS framework. Five themes in `client/src/styles/themes/` are selected by `data-theme` on `<html>` and must match the `AppTheme` union in shared. Shared primitives are in `components/ui/index.tsx` and `styles/ui.css`. The design brief is mobile-first, calm and minimal, built around brand colour `#090941`.
- `useContentProtection` blocks copy, context menu and devtools shortcuts on learning content by design; it is a product requirement, not a bug.
- The app is a PWA (`vite-plugin-pwa`, auto-update), so a stale service worker can serve old assets when checking a production build.

### Deployment

Vercel builds only `shared` and `client` (root `vercel.json`) as a static SPA; the API is hosted separately and reached through `VITE_API_BASE_URL`, with allowed origins in `CLIENT_ORIGIN`. Alternatively, with `NODE_ENV=production` the Express server serves `client/dist` itself when it exists. Lesson notes PDFs are written to local disk at `server/uploads/notes` (gitignored), so they do not survive on hosts with ephemeral filesystems.
