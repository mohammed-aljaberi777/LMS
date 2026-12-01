# Online LMS

A full-stack Learning Management System built as a graduation project.

Instructors run their courses end to end — materials, assignments, live sessions, quizzes, a discussion forum, **team projects** and a complete **academic gradebook** with publishing and locking. Students learn, collaborate, track their grades and plan what they need to pass. Admins manage users, the university grading scale and post-publication corrections.

> **Design principle:** every rule is enforced on the **server**. The UI only hides buttons — the API refuses anything a role is not allowed to do.

---

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Python 3.12 · FastAPI · Pydantic v2 · MongoDB (Motor async driver) · JWT · bcrypt |
| Frontend | React 19 · Vite · Material UI · React Router · axios · Recharts (charts) |
| Real-time | Lightweight polling (pauses in background tabs) — no WebSocket server needed |

---

## Features

### Core LMS
- JWT authentication · roles: **Student** (default), **Instructor** (access code or admin promotion), **Admin** (seeded only — never via registration)
- Users can't change their own role **or name** — only the admin can (prevents impersonation)
- Courses with thumbnails, search and admin-managed categories · enrollment
- Materials (PDF / Word / PowerPoint / Excel + video links) · assignments with late detection, grading, feedback and an optional "no resubmission" rule
- Live sessions (Zoom / Meet / Teams links) · in-app notifications with deep links
- **Practice quizzes** — timed, auto-graded on the server, answers never sent to the browser before submitting
- **Discussion forum** per course — threads, replies, accepted answers, pin / lock, live updates
- Light / dark mode · responsive layout

### Gradebook (academic grade management)
- **Flexible configuration per course** — the instructor defines the items (Midterm, Quiz 1, Project…), weights (must total **100%**) and max scores
- Item types: **manual** (paper exams), **linked assignments** (auto-filled, equal-weight or by-points), **linked project** (team points × peer-review share)
- **Spreadsheet-style entry** — keyboard navigation, `EX` = excused (weight redistributed), CSV template + import with preview, drafts never visible to students
- **Automatic final %** and letter grade from the university scale (managed by the admin)
- **Publish items** one by one (e.g. show the Midterm) and **Publish Final Grades** with a readiness checklist — results become official, visible and **locked**
- **Snapshot on publish** — later changes (re-graded assignments, a new scale) can't alter official results
- **Incomplete (I)** for students finishing later · **admin corrections** after publishing with a mandatory reason
- **Change history** — every change to a mark students can already see is recorded (old → new, who, why, when); drafts are not
- Student side: **My Grades**, **Grade Simulator**, **What do I need to pass?** (or to reach any letter)
- Instructor **analytics** — average, median, pass rate, grade distribution, per-item performance, **at-risk students**
- Grade notifications (item shown, final grades published, admin correction)

### Team projects
- Individual, pairs or groups (min–max size) with milestones (due date, points)
- Teams formed by **students (invite codes)**, by the **teacher**, or **randomly** (fair split) · lock teams
- **Topic race** — teacher lists topics with a capacity, picking opens at a set time with a live countdown synced to the server clock; first come, first served
- Teams may **propose their own idea** — the teacher approves or rejects with a comment; no submissions until a topic is approved
- Team submissions (up to 5 files, versions, late flag) · grading with feedback (also for missing work)
- **Rubrics** — criteria × levels, visible to students in advance; the total is computed on the server
- **Anonymous peer evaluation** — contribution / communication / reliability; suggested individual share; the teacher applies it with a reason
- **Linked to the gradebook** — project marks flow into the course grade automatically

### Concurrency & integrity (handled by MongoDB, not the UI)
| Situation | Protection |
|---|---|
| One student joins two teams | Unique index on `(project_id, student_id)` |
| Several students take the last seat in a team | Atomic `$inc` only if `member_count < max` |
| Several teams claim the same topic at the same moment | Atomic "take a spot only if `taken_count < capacity`" + "set topic only if the team has none" |
| Two teammates submit simultaneously | Unique index on `(project, team, milestone)` |
| Editing after final grades are published | Every write endpoint returns **409 Locked** |

---

## Prerequisites

| Tool | Version | Why |
|---|---|---|
| Python 3.12 | via [Miniconda](https://docs.conda.io/en/latest/miniconda.html) | Backend runtime |
| Node.js | v18 / v20 LTS | Frontend dev server |
| MongoDB Community Edition | latest | Database |
| MongoDB Compass | latest | Database GUI (optional) |
| Git | latest | Version control |

---

## First-time setup

### 1. Clone

```bash
git clone https://github.com/mohammed-aljaberi777/LMS.git
cd LMS
```

### 2. Backend

```bash
conda create -n lms python=3.12 -y
conda activate lms
cd backend
pip install -r requirements.txt
copy .env.example .env        # Windows   (cp on macOS / Linux)
```

Make sure MongoDB is running (Windows service):

```bash
sc query MongoDB        # status
net start MongoDB       # start (as Administrator)
```

### 3. Seed the admin (admins can never register)

```bash
python -m scripts.seed_admin
```

Default credentials (change for real use): `admin@lms.com` / `ChangeMe123!`

### 4. Frontend

```bash
cd frontend
npm install             # installs everything, including recharts
copy .env.example .env
```

---

## Running (two terminals)

```bash
# Terminal 1 — backend  → http://127.0.0.1:8000   (API docs: /docs)
conda activate lms
cd backend
uvicorn app.main:app --reload

# Terminal 2 — frontend → http://localhost:5173
cd frontend
npm run dev
```

> After pulling new code, **restart the backend** (Ctrl + C, then run it again) — on Windows the auto-reload sometimes misses new files.

---

## Test accounts

| Role | How |
|---|---|
| Admin | `admin@lms.com` / `ChangeMe123!` (seeded) |
| Student | Register in the UI (default role) |
| Instructor | Register, then enter the access code `TEACH2026` (from `backend/.env`) — or the admin promotes you |

---

## Demo scenarios

**Gradebook** — Instructor → *Grades* → a course → *Configuration* (template "Midterm + Final", weights = 100%) → *Grade Entry* (type marks, `EX` for excused, eye icon to show an item) → *Analytics* → *Review & Publish*. Student → *Grades* → see shared marks, *Grade Simulator*, *What do I need?*. Admin → *Grade Corrections*.

**Projects** — Instructor → course page → *New project* (group 3–4, topic race opening in 2 minutes, own ideas allowed) → *Topics* (add topics). Two students in different teams wait for the countdown and click *Claim* on the same topic — only one wins. Then *Submissions* → grade with the rubric → *Peer review* → apply a share → the gradebook item "Linked project" updates.

---

## Project structure

```
backend/app/
├── core/             JWT, password hashing, role dependencies
├── models/           Pydantic schemas (grading.py, project.py, quiz.py, forum.py, …)
├── routers/          One file per feature (gradebooks.py, projects.py, quizzes.py, forum.py, …)
├── services/         Shared logic: grading.py (all grade maths), audit.py, notifications.py
├── database.py       Collections + indexes (unique indexes protect integrity)
└── main.py           App entry point
frontend/src/
├── api/              axios wrappers per resource (gradebooks.js, projects.js, …)
├── components/
│   ├── grades/       Gradebook tabs, simulator, analytics, change history
│   └── projects/     Teams, topics, submissions, rubric, peer review
├── hooks/            usePolling (live updates)
├── pages/            One component per route
└── App.jsx           Routes
```

---

## API documentation

Swagger UI: http://127.0.0.1:8000/docs · ReDoc: http://127.0.0.1:8000/redoc

---

## Common issues

| Problem | Fix |
|---|---|
| A new page shows **"Not Found"** | The backend is running old code — restart it |
| `Failed to resolve import "recharts"` | `cd frontend` then `npm install` |
| `ModuleNotFoundError: No module named 'app'` | Run `uvicorn` from inside `backend/` |
| Frontend can't reach backend | `frontend/.env` → `VITE_API_BASE_URL=http://127.0.0.1:8000` |
| MongoDB connection refused | `net start MongoDB` (Administrator) |
| Admin login fails | Use `admin@lms.com` (not `.local` — rejected by email validation) |

---

## Roadmap (planned)

- Announcements by email · registration restricted to the university domain with email verification
- Course join requests approved by the instructor
- Academic terms, credit hours, semester / cumulative GPA (4.0 scale) and an academic progress page
- Project presentation slot booking, team-health dashboard, deadline reminders, project showcase

---

## License

Graduation project — for academic use.
