# TweetAudit

Audit, filter, and sanitize your historical Twitter/X posts using Gemini structured outputs, customizable audit personas, and zero data persistence.

---

## Overview

Exporting your personal Twitter/X archive bundles gigabytes of media files, making direct full-archive analysis slow, resource-heavy, and bandwidth-expensive.

**TweetAudit** solves this by targeting only the lightweight `data/tweets.js` file (typically under 1MB). It streams archive tweets in-memory, checks each post against a chosen personal-brand standard (an *audit persona*) using Gemini structured JSON outputs, and generates an actionable cleanup CSV of posts that need deletion.

---

## Features

- **In-Memory Streaming Parser**: Reads `data/tweets.js` directly from uploaded bytes using custom delimiters, without persisting raw posts to disk.
- **Custom Audit Personas**: Choose from 5 tailored auditing profiles, or describe your own:

  | Persona | Description |
  |---|---|
  | `corporate` | Recruiter-ready. Flags workplace attacks, vulgarity, and unprofessional rants. |
  | `anti_cringe` | Flags teenage melodrama, oversharing, and edge-lord posts. |
  | `naija_street` | Flags only real harm: hate, credible threats, harassment, exposed private details and fraud. Banter, sarcasm and strong opinions stay, whatever the culture. |
  | `sfw` | Strict filtering for NSFW or explicit language. |
  | `clumsy_takes` | Detects aged hot takes, poorly aged opinions, and flawed arguments. |
  | `custom` | The user types or says what they want in any language. The AI turns it into points to look for and points to leave alone, which they can check before scanning. |

  Voice notes are transcribed with Groq (`GROQ_API_KEY`), or OpenAI (`OPENAI_API_KEY`) if there is no Groq key, and are never saved. Hosted sites need HTTPS for the microphone.
  Check how fairly the configured model judges with `python -m evals.run`. It covers many cultures and languages.

- **Structured JSON Audits**: Enforces strict Pydantic schemas (`flagged`, `confidence`, `category`, `reason`) using Gemini structured outputs.
- **Stateful Resumption and Error Handling**: Checkpoints audit progress locally (`audit_state.json`) so interrupted runs resume safely without re-evaluating duplicate tweets.
- **Clean CSV Export**: Outputs flagged tweets as a CSV (`tweet_url`, `deleted`) ready for downstream cleanup scripts or manual review.
- **Web Dashboard**: A FastAPI backend paired with a Next.js frontend for uploading and auditing archives directly through the browser.

---

## Project Structure

```text
tweet_audit/
├── scr/
│   ├── config.py          # Settings and environment configuration
│   ├── evaluator.py       # Gemini prompt logic and dynamic persona execution
│   ├── models.py          # Pydantic schemas (Tweet, AuditResult)
│   ├── parser.py          # Streaming parser for tweets.js archive files
│   ├── personas.py        # System instructions and Enum for audit personas
│   ├── runner.py          # Core pipeline orchestration and CSV export
│   ├── state.py           # Audit state manager and progress tracking
│   └── main.py            # FastAPI stateless backend routes
├── frontend/               # Next.js web application
│   ├── app/                # App Router pages, layout, and global styles
│   ├── package.json        # Frontend dependencies and scripts
│   └── next.config.ts      # Next.js configuration
├── tests/
│   ├── test_evaluator.py  # Tests for persona selection and API mocking
│   ├── test_models.py     # Tests for tweet date parsing and schemas
│   ├── test_parser.py     # Tests for archive parsing and stream extraction
│   ├── test_runner.py     # Tests for CSV export and pipeline execution
│   └── test_state.py      # Tests for state persistence and recovery
├── data/
│   └── tweets.js          # (Optional) Local Twitter archive file for CLI tests
├── requirements.txt
├── pytest.ini
└── README.md
```

---

## Getting Started

### 1. Prerequisites

- Python 3.10+
- Node.js 18+ (for running the frontend)
- A Google Gemini API key

### 2. Installation

Clone the repository and set up a virtual environment:

```bash
# Clone the repository
git clone https://github.com/jammijuix/tweet_audit.git
cd tweet_audit

# Create and activate virtual environment
python -m venv .venv

# On Windows
.venv\Scripts\activate

# On Linux/macOS
# source .venv/bin/activate

# Install backend dependencies
pip install -r requirements.txt
```

### 3. Environment Variables

Create a `.env` file in the root directory:

```env
GEMINI_API_KEY="your-gemini-api-key-here"
GEMINI_MODEL="gemini-1.5-flash"
MOCK_AUDIT="false"
```

> Never commit your `.env` file. Ensure it is listed in `.gitignore`.

---

## Running Tests

Ensure all unit tests pass before running or deploying:

```powershell
# Set Python path to current root directory
$env:PYTHONPATH = "."

# Run full test suite
python -m pytest -v
```

To run individual test modules:

```powershell
python -m pytest -v tests/test_evaluator.py
python -m pytest -v tests/test_runner.py
```

---

## Usage

### CLI Execution

You can test the auditing pipeline directly from your terminal:

1. Unzip your Twitter archive and place `data/tweets.js` inside the `data/` folder.
2. Execute the runner module:

   ```powershell
   $env:PYTHONPATH = "."
   python -m scr.runner
   ```

3. Choose your audit persona from the interactive prompt:

   ```text
   --- Select Audit Persona ---
   [1] Corporate & Recruiter Ready
   [2] Anti-Cringe & Teen Drama
   [3] Only Real Harm
   [4] Safe For Work (SFW)
   [5] Clumsy & Bad Takes

   Select a persona (1-5) [Default: 1]: 1
   ```

Flagged tweets are saved automatically to `flagged_tweets.csv`.

### Web Dashboard Execution

To launch the web interface:

1. Start the FastAPI backend:

   ```powershell
   uvicorn scr.main:app --reload --port 8000
   ```

2. In a separate terminal, launch the Next.js frontend:

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

3. Open `http://localhost:3000`, create an account and choose your archive (`.zip` or `tweets.js`).

### Accounts and the admin dashboard

With `DATABASE_URL` blank, accounts are kept in `data/tweetaudit.db`. Set it to a Postgres address to use Postgres.
To see the Admin page, sign up in the app first, then run:

```bash
python -m scr.make_admin you@example.com
```

### Hosting for free

`Dockerfile` builds the site and backend into one app. `render.yaml` runs it on Render's free plan:

1. Create a free Postgres database at [Neon](https://neon.com) and copy its connection string.
2. Push this repository to GitHub.
3. In [Render](https://render.com), choose **New > Blueprint** and pick the repository.
4. Fill in `DATABASE_URL`, `OPENAI_API_KEY` and an `INVITE_CODE` to share with testers.
5. For "Forgot password" emails, make a free [Brevo](https://www.brevo.com) account, verify a sender address, and fill in
   `BREVO_API_KEY` and `EMAIL_FROM`.

The free plan sleeps after 15 minutes without visitors, and the next visit takes about a minute to load.

---

## Output Format

`flagged_tweets.csv` contains one row per flagged tweet:

| Column | Description |
|---|---|
| `tweet_url` | Direct link to the flagged tweet on Twitter/X |
| `category` | The policy or tone rule triggered by the persona |
| `reason` | Short explanatory justification generated by the model |
| `deleted` | Boolean tracking whether the post has been removed (for downstream scripts) |

---

## Privacy Architecture

- Only `data/tweets.js` is processed; media files (images, videos, direct messages) are ignored completely.
- The database holds only accounts, scan totals and usage. Tweets, reasons and links stay in the user's browser.
- Tweet text is sent to the configured AI provider for judging, and is covered by that provider's own data policy.
- Archives are read and parsed directly from memory byte streams without saving copies to disk or remote servers.
- The only local artifacts created are progress tracking files (`audit_state.json`) and the flagged results CSV.
