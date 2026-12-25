# TweetAudit

**Find the old tweets that could hurt you, before someone else does.**

Years of tweets are hard to check by hand. TweetAudit reads your X (Twitter) archive with AI, picks out the posts worth deleting, tells you why, and puts the most serious ones first. You decide what goes.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/results-dark.png">
  <img alt="TweetAudit showing flagged tweets sorted into Delete first, Review, Optional and Done, each with a type, a reason and buttons to open it on X, mark it deleted or keep it" src="docs/results-light.png">
</picture>

<sub>The tweets in these pictures are made up.</sub>

## How it works

1. **Get your archive.** In X, go to Settings, Your account, then Download an archive of your data.
2. **Choose the .zip in TweetAudit.** Your browser takes out only the tweets. Photos, videos and messages never leave your device.
3. **Say what to check for.** Pick one of the options below, or describe your own.
4. **Clean up.** Start with **Delete first**, open each tweet on X and delete it there. TweetAudit never touches your X account.

## What it can check for

| Option | What it finds |
|---|---|
| **My work and career** | Posts that clients, employers or people in your field would hold against you |
| **Safe to open at work** | Sexual posts, strong swearing and graphic content |
| **Old drama and cringe** | Heartbreak posts, angst and awkward bragging |
| **Only real harm** | Hate, threats and fraud. Jokes, banter and strong opinions stay |
| **Bad takes** | False claims and reckless generalisations |
| **Custom** | Whatever you ask for, in your own words and any language |

Every option also looks for hate, real threats, harassment, scams and leaked private details.

## Make your own check

<img align="right" width="260" alt="The Custom option on a phone, listing what TweetAudit will look for and what it will leave alone" src="docs/custom.png">

Type what you want, or say it as a voice note. For example:

> Find tweets where I argue with strangers or insult people, but leave my jokes and football tweets alone.

TweetAudit turns that into a short list of what it will look for and what it will leave alone. You can check the list before the scan starts.

<br clear="right">

## Built to be fair

A tool like this is useless if it flags every joke. TweetAudit is told to:

- **Read the meaning, not just the words.** Friends insult each other for fun in many cultures, and sarcasm is not a threat.
- **Consider who is posting.** A sex therapist and a bank manager are not judged the same way. You can add what you do to your profile.
- **Leave opinions alone.** Blunt views on politics, religion or football are not a reason to delete a tweet, unless you ask for them.

The [`evals`](evals) folder holds labelled test tweets from many cultures and languages, to measure how often a model flags too much or misses something. AI still makes mistakes, so read each tweet before you delete it.

## More features

- Results appear while the scan runs, and you can pause and carry on later
- Upload the same archive again and your earlier results come back, so only new tweets are checked
- History of past scans, which you can reopen or delete
- Export the tweets to delete as a CSV, or everything as a full report
- Accounts with password reset, and an admin page with usage and cost
- Works on phones, in light, dark or the same theme as your device

## Your privacy

- **Tweets are never saved on the server.** Your results stay in your own browser.
- The database holds accounts, scan totals and usage. It has no tweets, reasons or links.
- Tweet text is sent to the AI provider you set up, and that provider's own data policy applies.
- Voice notes are sent to Groq or OpenAI to be turned into text. TweetAudit does not keep them.

## Run it on your computer

You need [Python](https://www.python.org) 3.10 or newer, [Node.js](https://nodejs.org) 20.9 or newer, and a key from one AI provider.

**1. Get the code**

```bash
git clone https://github.com/Jammijuix/tweet_audit.git
cd tweet_audit
```

**2. Add your key**

```bash
cp .env.example .env
```

Open `.env`, set `LLM_PROVIDER`, and fill in the key for that provider. Never commit this file.

**3. Start the backend**

```bash
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn scr.main:app --port 8000
```

**4. Start the website in a second terminal**

```bash
cd frontend
npm install
npm run dev
```

Open <http://localhost:3000>, create an account and choose your archive.

### AI providers

| `LLM_PROVIDER` | Key to fill in |
|---|---|
| `openai` | `OPENAI_API_KEY` |
| `groq` | `GROQ_API_KEY` |
| `gemini` | `GEMINI_API_KEY` |
| `anthropic` | `ANTHROPIC_API_KEY` |
| `grok` | `XAI_API_KEY` |
| `openrouter` | `OPENROUTER_API_KEY` |
| `ollama` | None. It runs on your own computer |

Set `LLM_MODEL` to use a different model from the provider's default.

**Backups.** Set `LLM_BACKUPS` to a list such as `anthropic, openrouter:qwen/qwen3.8-27b`, and the app moves work to the next AI when one is busy, down or out of credit. It goes back by itself once the first one recovers. All of them get the same instructions, but they do not judge exactly alike, so run `python -m evals.run` on a backup before you rely on it.

Voice notes need a Groq or OpenAI key, whichever provider does the checking. [`.env.example`](.env.example) lists every setting.

### Database and admin page

Accounts are kept in a local file unless you set `DATABASE_URL` to a Postgres address. To open the admin page, sign up in the app first, then run:

```bash
python -m scr.make_admin you@example.com
```

## Put it online

The [`Dockerfile`](Dockerfile) builds the website and backend into one app that runs on Heroku or Render.

### Heroku

[![Deploy to Heroku](https://www.herokucdn.com/deploy/button.svg)](https://www.heroku.com/deploy?template=https://github.com/Jammijuix/tweet_audit)

The button uses [`app.json`](app.json) to set up a Basic server and a Postgres database, about $12 a month together. Fill in your OpenAI key and make up an invite code. If you are not using tweetaudit.app, change `APP_URL` to your own address.

To open the admin page, sign up on the site, then choose **More > Run console** in the Heroku dashboard and run `python -m scr.make_admin you@example.com`.

### Render

[`render.yaml`](render.yaml) sets it up on Render's free plan.

1. Create a free Postgres database at [Neon](https://neon.com) and copy its connection string.
2. In [Render](https://render.com), choose **New > Blueprint** and pick your copy of this repository.
3. Fill in `DATABASE_URL`, `OPENAI_API_KEY`, and an `INVITE_CODE` to share with the people you invite. The OpenAI key also handles voice notes. Groq (`GROQ_API_KEY`) is used for them only when there is no OpenAI key.
4. For password reset emails, verify a sender address at [Brevo](https://www.brevo.com), then fill in `BREVO_API_KEY` and `EMAIL_FROM`.

The free plan sleeps when nobody is visiting, so the first visit after a break is slow.

### Sign up with Google

This is free and optional. The button appears once both settings below are filled in.

1. Open the [Google Cloud console](https://console.cloud.google.com/auth/clients), create a project, and fill in the app name and your email when asked. Choose **External** as the audience.
2. Choose **Create client**, then **Web application**.
3. Under **Authorized redirect URIs**, add these two. They must match exactly:
   - `https://tweetaudit.app/api/auth/google/callback` (use your own address)
   - `http://localhost:8000/api/auth/google/callback`
4. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, in your host's settings and in `.env`. Never commit them.
5. On the **Audience** page, choose **Publish app**. Until then only the test users you list can use the button.

Someone who already has a password account with the same Gmail address keeps the account, but uses Google from then on.

## For developers

**Built with** FastAPI, SQLAlchemy and Pydantic on the backend, and Next.js, React and Tailwind CSS on the website.

### Project files

```text
tweet_audit/
├── scr/                          Backend (FastAPI)
│   ├── main.py                   Web addresses for scans, and serves the website when hosted
│   ├── evaluator.py              Sends tweets to the AI in batches and reads its answers
│   ├── gateway.py                Switches to another AI when one is busy or down
│   ├── persona.py                Judging rules for each option
│   ├── custom.py                 Turns a person's own words into scan rules
│   ├── voice.py                  Turns voice notes into text
│   ├── tweet_text.py             Shortens tweets before sending, to save money
│   ├── throttle.py               Keeps scans under the AI provider's speed limits
│   ├── pricing.py                AI prices, for the admin page
│   ├── usage.py                  Adds up AI costs and watches the credit left
│   ├── accounts.py               Sign up, log in, profile and password reset
│   ├── google_login.py           Sign up and log in with Google
│   ├── activity.py               Scan history, allowances and admin totals
│   ├── db.py                     Database tables
│   ├── web_address.py            Keeps visitors on one secure address
│   ├── website.py                Sends the website's files quickly
│   ├── mailer.py                 Sends password reset emails
│   ├── make_admin.py             Gives an account access to the admin page
│   ├── config.py                 Reads the settings in .env
│   ├── models.py                 Shapes of the data passed around
│   ├── parser.py                 Reads tweets from an archive file
│   ├── runner.py                 Small scan from the terminal, without the website
│   └── state.py                  Remembers progress for terminal scans
│
├── frontend/                     Website (Next.js)
│   ├── app/
│   │   ├── page.tsx              Shows the home page, sign up or the app
│   │   ├── what-it-finds/        Page about what gets flagged and what stays
│   │   ├── how-it-works/         Page with the three steps and the video
│   │   ├── not-found.tsx         Page for addresses that do not exist
│   │   ├── layout.tsx            Page frame and fonts
│   │   └── globals.css           Colours and animations
│   ├── images/                   3D people
│   ├── public/                   Video on the How it works page, and its cover picture
│   ├── components/
│   │   ├── HomePage.tsx          What visitors see first
│   │   ├── HomeParts.tsx         Main button and page ending, shared by the pages for visitors
│   │   ├── TweetLayers.tsx       The tweet that comes apart on What it finds
│   │   ├── site.module.css       Colours, layout and movement of the pages for visitors
│   │   ├── SiteHeader.tsx        Top bar for visitors
│   │   ├── ThemeButton.tsx       Switches light, dark and system
│   │   ├── AuthScreen.tsx        Sign up, log in and forgot password
│   │   ├── HeaderBar.tsx         Top bar of the tool
│   │   ├── Logo.tsx              Logo
│   │   ├── AuditWorkspace.tsx    Runs a scan from start to finish
│   │   ├── StartHere.tsx         What the tool shows before the first scan
│   │   ├── UploadDropzone.tsx    Archive upload
│   │   ├── ArchiveCard.tsx       Summary of the uploaded archive
│   │   ├── SeenBeforeNotice.tsx  Notice for archives checked before
│   │   ├── AuditConfigPanel.tsx  Scan settings
│   │   ├── MonthRange.tsx        Month and year picker
│   │   ├── CustomPersona.tsx     Custom option
│   │   ├── WishBox.tsx           Box for typing or talking
│   │   ├── ResultsDashboard.tsx  Flagged tweets
│   │   ├── HistoryView.tsx       Past scans
│   │   ├── ProfileView.tsx       Profile page
│   │   ├── AdminView.tsx         Admin page
│   │   ├── AiSpending.tsx        AI costs and credit on the admin page
│   │   ├── Collapse.tsx          Sections that open and close
│   │   └── useConfirm.tsx        Confirm pop-up
│   └── lib/
│       ├── api.ts                Talks to the backend
│       ├── beforePaint.ts        Sets the theme before the page is drawn
│       ├── theme.ts              Light, dark and system themes
│       ├── member.ts             Remembers who has logged in on this browser
│       ├── auditStream.ts        Receives results while a scan runs
│       ├── auditState.ts         Saves results in the browser
│       ├── scanLinks.ts          Links History to saved results
│       ├── archivePreview.ts     Opens the .zip and reads the tweets
│       ├── custom.ts             Saves custom requests in the browser
│       ├── useVoiceNote.ts       Records voice notes
│       ├── liveWords.ts          Shows the words while you speak
│       ├── exports.ts            CSV and full report
│       ├── categories.ts         Names and colours of each problem type
│       ├── types.ts              Shared types
│       └── ui.ts                 Shared button and box styles
│
├── evals/                        Measures how fairly a model judges
│   ├── run.py                    Runs the check
│   ├── tweets.json               Test tweets from Nigeria
│   ├── world.json                Test tweets from many cultures
│   ├── hard.json                 Tweets that are easy to misjudge
│   ├── holdout.json              Tweets set aside for a final check
│   └── profiles.json             Tweets where the author's job matters
│
├── tests/                        Backend tests
├── docs/                         Pictures in this README
├── Dockerfile                    Builds the website and backend into one app
├── render.yaml                   Hosting setup for Render
├── heroku.yml                    Tells Heroku to use the Dockerfile
├── app.json                      Hosting setup for Heroku
├── share.sh                      Runs the whole app on one port to share it
├── requirements.txt              Python packages
├── config.example.json           Example settings file from the first version
├── .env.example                  Every setting, ready to copy
└── tradeoff.md                   Design notes from the first version
```

### Tests

```bash
python -m pytest       # run the tests
python -m evals.run    # measure the judging (uses your AI provider)
```

## License

[MIT](LICENSE)
