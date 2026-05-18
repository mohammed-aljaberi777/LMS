# Online LMS

A full-stack Learning Management System built as a graduation project. Instructors create courses, upload materials, schedule live sessions, and assign work. Students enroll, submit assignments, and receive notifications. Admins manage users and categories.

## Tech stack

- **Backend:** Python 3.12 · FastAPI · MongoDB (Motor async driver) · JWT auth · bcrypt
- **Frontend:** React 18 · Vite · Material UI (MUI) · React Router · axios

## Features

- Authentication with JWT (register, login, become-instructor via access code)
- Role-based access control: Student, Instructor, Admin
- Course management with thumbnails, search, and admin-managed categories
- Enrollment system
- Course materials: upload PDF / Word / PowerPoint / Excel + add video links
- Assignments + submissions (with late detection)
- Live sessions (Zoom / Google Meet / Teams links — no built-in video)
- In-app notifications (auto-fan-out on new materials, assignments, lectures, announcements)
- Admin panel: user role management + category management
- Profile page with name + password change
- Light / Dark mode with localStorage persistence
- Responsive layout (mobile drawer)

## Prerequisites

Install these on your machine before starting:

| Tool | Version | Why |
|---|---|---|
| **Python 3.12** | via [Miniconda](https://docs.conda.io/en/latest/miniconda.html) | Backend runtime |
| **Node.js** | v18 or v20 LTS | Frontend dev server |
| **MongoDB Community Edition** | latest | Database |
| **MongoDB Compass** | latest | DB GUI (optional but recommended) |
| **Git** | latest | Version control |
| **VS Code** | latest | Editor |

Verify after installing:

```bash
python --version    # 3.12.x (after conda activate lms)
node --version      # v18+ or v20+
npm --version
mongosh --version   # or: sc query MongoDB (Windows)
git --version
```

## First-time setup

### 1. Clone the repository

```bash
git clone https://github.com/<your-username>/<repo-name>.git
cd "<repo-folder>"
```

### 2. Backend setup

```bash
# Create and activate a Python 3.12 environment
conda create -n lms python=3.12 -y
conda activate lms

# Install dependencies
cd backend
pip install -r requirements.txt

# Create your local environment file
copy .env.example .env       # Windows
# cp .env.example .env       # macOS / Linux

# Edit .env if you want to change JWT_SECRET or INSTRUCTOR_ACCESS_CODE.
```

Then make sure **MongoDB is running**. On Windows it usually runs as a service:

```bash
sc query MongoDB                   # check status
net start MongoDB                  # start it (as Administrator) if stopped
```

### 3. Seed the first admin user

The system never lets anyone register as admin. You must seed one:

```bash
# Still inside backend/ with conda env active
python -m scripts.seed_admin
```

Default admin credentials (change these for real use):

```
Email:    admin@lms.com
Password: ChangeMe123!
```

To use a different name/email/password:

```bash
set ADMIN_EMAIL=youremail@example.com
set ADMIN_NAME=Your Name
set ADMIN_PASSWORD=YourSecurePassword
python -m scripts.seed_admin
```

### 4. Frontend setup

In a **new terminal** (keep the backend one):

```bash
cd frontend

# Install dependencies (takes ~2 minutes the first time)
npm install

# Create your local environment file
copy .env.example .env       # Windows
# cp .env.example .env       # macOS / Linux
```

## Running the project (daily)

You need **two terminals** running side by side.

### Terminal 1 — Backend

```bash
conda activate lms
cd backend
uvicorn app.main:app --reload
```

Backend will run on **http://127.0.0.1:8000**. Auto-generated API docs at **http://127.0.0.1:8000/docs**.

### Terminal 2 — Frontend

```bash
cd frontend
npm run dev
```

Frontend will run on **http://localhost:5173**. Open it in your browser.

## Project structure

```
online lms/
├── backend/
│   ├── app/
│   │   ├── core/              # JWT, security helpers, dependencies
│   │   ├── models/            # Pydantic request/response schemas
│   │   ├── routers/           # FastAPI route handlers per feature
│   │   ├── services/          # Cross-router business logic (notifications)
│   │   ├── config.py          # Settings loaded from .env
│   │   ├── database.py        # MongoDB collection handles + indexes
│   │   └── main.py            # FastAPI app entry point
│   ├── scripts/
│   │   └── seed_admin.py      # One-off admin seeder
│   ├── uploads/               # PDF / images storage (gitignored)
│   ├── .env.example
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/               # axios wrappers, one file per resource
│   │   ├── auth/              # AuthContext (login/register/logout)
│   │   ├── components/        # Reusable UI: Layout, Sidebar, dialogs...
│   │   ├── config/            # Sidebar navigation items
│   │   ├── pages/             # One component per route
│   │   ├── theme/             # MUI theme + light/dark mode context
│   │   ├── App.jsx            # Routes
│   │   └── main.jsx           # Entry point
│   ├── .env.example
│   └── package.json
├── .gitignore
└── README.md
```

## Default test users

After running `seed_admin`, register additional users through the UI:

| Role | Email | Password | Notes |
|---|---|---|---|
| Admin | admin@lms.com | ChangeMe123! | seeded |
| Student | register via UI | your choice | default role |
| Instructor | register, then enter access code | your choice | code: `TEACH2026` |

The instructor access code is in `backend/.env` as `INSTRUCTOR_ACCESS_CODE`.

## API documentation

With the backend running, visit:

- **Swagger UI:** http://127.0.0.1:8000/docs
- **ReDoc:** http://127.0.0.1:8000/redoc

You can try every endpoint directly from the browser.

## Common issues

| Problem | Fix |
|---|---|
| `command not found: conda` | Restart terminal after Miniconda install; or open Anaconda Prompt |
| `ModuleNotFoundError: No module named 'app'` | Make sure you `cd backend` before `uvicorn app.main:app --reload` |
| Frontend can't reach backend | Check `frontend/.env` has `VITE_API_BASE_URL=http://127.0.0.1:8000` |
| MongoDB connection refused | `net start MongoDB` (as Administrator) on Windows |
| Login fails after `seed_admin` | Use the email you set (e.g. `admin@lms.com`, NOT `admin@lms.local` — `.local` is rejected by Pydantic) |

## License

Graduation project — for academic use.
