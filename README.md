# growIT — Deliberate Coding Mastery

Luxury editorial Codeforces practice workspace for university students, featuring formal multi-section navigation, beginner-safe adaptive difficulty, and automated 3-day inactivity reminders sent from `growit.responses@gmail.com`.

## Deploy on GitHub Pages
1. Create a public GitHub repository named `growit`.
2. Upload all files inside this `growit/` folder—including the hidden `.github/workflows/remind.yml` file.
3. Open **Settings → Pages**, set **Branch** to `main` and folder to `/ (root)`, and click **Save**.
4. Visit `https://YOUR-USERNAME.github.io/growit/`.

## Turn On 3-Day Emails (`growit.responses@gmail.com`)
1. Sign into `growit.responses@gmail.com` → **Manage your Google Account → Security**.
2. Turn on **2-Step Verification**, then search for **App passwords** and generate a 16-character password for `growIT`.
3. In your GitHub repo: **Settings → Secrets and variables → Actions → New repository secret**:
   - `GROWIT_EMAIL` = `growit.responses@gmail.com`
   - `GROWIT_APP_PASSWORD` = *(the 16-character App Password, no spaces)*
4. Edit `students.json` with student Codeforces handles and email addresses.
5. Go to **Actions → Daily 3-day reminder → Run workflow** (with `Send a test email now` checked) to verify delivery.
