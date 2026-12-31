const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const today = () => iso(new Date());

const SENDER_EMAIL = 'growit.responses@gmail.com';
const STORAGE_KEY = 'growit_session_v4';
const REMINDER_WEBHOOK_URL = '';

const SECTION_LABELS = {
  today: 'Today’s Mission',
  progress: 'Progress & Deadline',
  activity: 'Streak & Activity',
  mastery: 'Mastery & Rating',
  insights: 'Coach & Insights'
};

// Always start cleanly from growit_session_v4 — never silently import old growit2 browser data
let profile = null;
try {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) profile = JSON.parse(raw);
} catch {}

let currentSection = 'today';
let currentState = null;

const savedTheme = (() => {
  try { return localStorage.getItem('growit_theme_v4') || 'light'; } catch { return 'light'; }
})();
document.documentElement.setAttribute('data-theme', savedTheme);

const saveProfile = () => {
  try {
    if (profile) localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    showToast('Browser storage is restricted; session may not persist.');
  }
};

let toastTimer = null;
function showToast(msg) {
  const el = $('#note');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
}

const cache = {};
let problemset = null;
let renderTicket = 0;

async function api(path) {
  const r = await fetch('https://codeforces.com/api/' + path);
  const j = await r.json().catch(() => { throw Error('Codeforces API is temporarily unreachable.'); });
  if (j.status !== 'OK') throw Error(j.comment || 'Codeforces returned an error.');
  return j.result;
}

async function registerReminder(p) {
  if (!REMINDER_WEBHOOK_URL || !p || p.demo || !p.email) return;
  try {
    await fetch(REMINDER_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: p.handle, email: p.email, title: p.title })
    });
  } catch {}
}

function buildDemoData() {
  const t = today();
  const solved = new Map();
  const demoProblems = [
    { contestId: 1927, index: 'A', name: 'Make it White', rating: 800, tags: ['greedy', 'strings'] },
    { contestId: 1915, index: 'C', name: 'Can I Square?', rating: 800, tags: ['binary search', 'math'] },
    { contestId: 1926, index: 'A', name: 'Vlad and the Best of Five', rating: 800, tags: ['implementation'] },
    { contestId: 1850, index: 'D', name: 'Balanced Round', rating: 900, tags: ['greedy', 'sortings'] },
    { contestId: 1883, index: 'B', name: 'Chemistry', rating: 900, tags: ['strings', 'math'] }
  ];

  const offsets = [0, 1, 2, 3, 5, 6, 8, 9, 11, 13, 15, 16, 19, 21, 24, 27, 30, 34];
  let idx = 1;
  for (const offset of offsets) {
    const d = shift(t, -offset);
    const n = offset === 0 ? 1 : (offset % 3 === 0 ? 3 : 2);
    for (let k = 0; k < n; k++) {
      const rating = idx < 12 ? 800 : idx < 24 ? 900 : 1000;
      const tags = [['implementation'], ['math'], ['greedy'], ['strings'], ['sortings']][idx % 5];
      solved.set(`18${10 + idx}A`, {
        date: d,
        ts: Math.floor(new Date(d + 'T14:00:00').getTime() / 1000) + k * 60,
        rating, tags, name: `Problem ${idx}`
      });
      idx++;
    }
  }
  solved.set('1927A', {
    date: t, ts: Math.floor(Date.now() / 1000), rating: 800,
    tags: ['greedy', 'strings'], name: 'Make it White'
  });

  const history = [
    { contestName: 'Codeforces Round 920 (Div. 3)', ratingUpdateTimeSeconds: Math.floor(new Date(shift(t, -55)).getTime() / 1000), oldRating: 0, newRating: 825 },
    { contestName: 'Codeforces Round 928 (Div. 4)', ratingUpdateTimeSeconds: Math.floor(new Date(shift(t, -38)).getTime() / 1000), oldRating: 825, newRating: 910 },
    { contestName: 'Codeforces Round 936 (Div. 3)', ratingUpdateTimeSeconds: Math.floor(new Date(shift(t, -22)).getTime() / 1000), oldRating: 910, newRating: 895 },
    { contestName: 'Codeforces Round 943 (Div. 3)', ratingUpdateTimeSeconds: Math.floor(new Date(shift(t, -8)).getTime() / 1000), oldRating: 895, newRating: 992 }
  ];

  problemset = demoProblems;
  return { user: { handle: 'sample_student', rating: 992, rank: 'newbie', maxRating: 992 }, history, solved };
}

async function cfData(handle, isDemo) {
  if (isDemo) return buildDemoData();
  if (cache[handle]) return cache[handle];
  const h = encodeURIComponent(handle);
  const [user] = await api('user.info?handles=' + h);
  const subs = await api('user.status?handle=' + h);
  const history = await api('user.rating?handle=' + h);
  problemset = problemset || (await api('problemset.problems')).problems;
  return (cache[handle] = { user, history, solved: solves(subs) });
}

function greetingByHour() {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 18) return 'Good afternoon';
  return 'Good evening';
}

function formatDateShort(isoStr) {
  const d = new Date(isoStr + 'T12:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/* -----------------------------------------------------
   SCROLL-REACTIVE HEADER (glides out on scroll down, returns on scroll up)
   ----------------------------------------------------- */
let lastScrollY = 0;
function handleScroll() {
  const bar = $('#topbar');
  if (!bar || bar.hidden) return;
  const y = window.scrollY || document.documentElement.scrollTop || 0;
  bar.classList.toggle('is-scrolled', y > 8);
  if (y > 72 && y > lastScrollY + 6) {
    bar.classList.add('is-hidden');
  } else if (y < lastScrollY - 4 || y <= 48) {
    bar.classList.remove('is-hidden');
  }
  lastScrollY = Math.max(0, y);
}
window.addEventListener('scroll', handleScroll, { passive: true });

/* -----------------------------------------------------
   1. FRESH SIGN-IN VIEW (Nothing pre-filled)
   ----------------------------------------------------- */
function renderAuth(errorMsg = '') {
  $('#topbar').hidden = true;
  $('#appFrame').hidden = true;
  const auth = $('#authView');
  auth.hidden = false;

  auth.innerHTML = `
    <div class="auth-hero">
      <div class="auth-hero__brand">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
          <rect x="1.5" y="1.5" width="25" height="25" rx="6" stroke="currentColor" stroke-width="1.3"/>
          <path d="M14 21V11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          <path d="M14 14.5C14 10.6 17 8.5 20.2 8.5C20.2 11.9 17.7 14.5 14 14.5Z" fill="currentColor"/>
          <path d="M14 16.5C14 13.5 11.5 11.4 8.4 11.4C8.4 14.2 10.7 16.5 14 16.5Z" fill="#9A7B4F"/>
        </svg>
        <span class="brand__wordmark" style="font-size:1.55rem;">grow<span>IT</span></span>
      </div>

      <h1 class="auth-hero__title">Quiet discipline for <em>deliberate</em> coding growth.</h1>
      <p class="auth-hero__lead">A calm Codeforces workspace built for university students. Set one meaningful goal, receive properly calibrated daily problems, and track your consistency without noise.</p>

      <ul class="auth-principles">
        <li>
          <strong>Measured Difficulty</strong>
          <span>New learners begin strictly at 800-rated fundamentals and step up only as real solves accumulate.</span>
        </li>
        <li>
          <strong>Three-Day Courtesy Reminder</strong>
          <span>If three days pass without a submission, <span class="mono">${SENDER_EMAIL}</span> sends one quiet warm-up prompt.</span>
        </li>
        <li>
          <strong>Focused Sections</strong>
          <span>Every part of your progress—mission, timeline, activity calendar, and rating—lives in its own uncluttered view.</span>
        </li>
      </ul>
    </div>

    <div class="auth-panel">
      <div class="auth-panel__head">
        <div>
          <p class="eyebrow">Student Sign In</p>
          <h2>Begin your goal</h2>
        </div>
        <button type="button" class="icon-btn" data-theme-toggle aria-label="Switch color theme">
          <svg class="icon-sun" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
          <svg class="icon-moon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
        </button>
      </div>

      ${errorMsg ? `<div class="auth-error" role="alert">${esc(errorMsg)}</div>` : ''}

      <form id="onboardForm" autocomplete="off">
        <div class="field-row">
          <label class="field">
            <span class="field__label">Codeforces handle</span>
            <input name="handle" type="text" required spellcheck="false" placeholder="e.g. your_handle">
          </label>
          <label class="field">
            <span class="field__label">Email address (required)</span>
            <input name="email" type="email" required placeholder="you@university.edu">
          </label>
        </div>

        <label class="field">
          <span class="field__label">Goal title</span>
          <input name="title" type="text" required maxlength="60" placeholder="e.g. Spring Semester Algorithms">
        </label>

        <div class="field-row">
          <label class="field">
            <span class="field__label">Total problems to solve</span>
            <input name="target" type="number" min="5" max="2000" required placeholder="e.g. 100">
          </label>
          <label class="field">
            <span class="field__label">Target deadline</span>
            <input name="end" type="date" required min="${today()}">
          </label>
        </div>

        <label class="field">
          <span class="field__label">Personal motivation (optional)</span>
          <textarea name="why" rows="2" placeholder="Why does this goal matter to you?"></textarea>
        </label>

        <button type="submit" class="btn-primary btn-primary--lg" style="width:100%;margin-top:4px;">Enter workspace</button>
      </form>

      <div class="auth-panel__foot">
        <span>Just exploring the design?</span>
        <button type="button" class="text-link" data-demo>View sample profile</button>
      </div>
    </div>
  `;
}

/* -----------------------------------------------------
   SECTION RENDERERS (One clean focused page per section)
   ----------------------------------------------------- */
function buildHeatmap(log, t) {
  const weeks = 16;
  const weekday = new Date(t + 'T12:00:00').getDay();
  const totalDays = weeks * 7 + weekday;
  let cells = '';
  for (let i = totalDays; i >= 0; i--) {
    const d = shift(t, -i);
    const n = log[d] || 0;
    const lvl = n === 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : 3;
    const dt = new Date(d + 'T12:00:00');
    const tip = `${dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} — ${n} problem${n === 1 ? '' : 's'} solved`;
    cells += `<i class="heat-cell" data-l="${lvl}" data-tip="${esc(tip)}" aria-label="${esc(tip)}"></i>`;
  }
  return `
    <div class="heatmap-scroll">
      <div class="heatmap-body">
        <div class="heatmap-days" aria-hidden="true">
          <span></span><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span>
        </div>
        <div class="heatmap-grid">${cells}</div>
      </div>
      <div class="heatmap-key" aria-hidden="true">
        <span>Less</span>
        <i data-l="0"></i><i data-l="1"></i><i data-l="2"></i><i data-l="3"></i>
        <span>More</span>
      </div>
    </div>
  `;
}

function buildRatingSvg(history) {
  if (!history || history.length < 2) {
    return `<p style="color:var(--ink-secondary);padding:24px 0;">Your Codeforces rating trajectory appears here automatically after two rated contests.</p>`;
  }
  const pts = history.slice(-18);
  const vals = pts.map(h => h.newRating);
  const lo = Math.min(...vals) - 40;
  const hi = Math.max(...vals) + 40;
  const span = Math.max(1, hi - lo);
  const w = 440, h = 165, padX = 14, padY = 18;

  const coords = pts.map((item, i) => {
    const x = padX + (i / (pts.length - 1)) * (w - padX * 2);
    const y = h - padY - ((item.newRating - lo) / span) * (h - padY * 2);
    const delta = item.newRating - (item.oldRating || item.newRating);
    const dStr = iso(new Date((item.ratingUpdateTimeSeconds || 0) * 1000));
    return { x, y, rating: item.newRating, name: item.contestName || 'Contest', delta: delta >= 0 ? `+${delta}` : `${delta}`, dStr };
  });

  const line = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const area = `${line} L${coords[coords.length - 1].x.toFixed(1)},${h - 6} L${coords[0].x.toFixed(1)},${h - 6} Z`;

  return `
    <svg class="rating-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Rating progression chart">
      <defs>
        <linearGradient id="luxArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--heading-forest)" stop-opacity="0.18"/>
          <stop offset="100%" stop-color="var(--heading-forest)" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <line x1="${padX}" y1="${padY}" x2="${w - padX}" y2="${padY}" stroke="var(--border-hairline)" stroke-dasharray="3 4"/>
      <line x1="${padX}" y1="${h / 2}" x2="${w - padX}" y2="${h / 2}" stroke="var(--border-hairline)" stroke-dasharray="3 4"/>
      <path d="${area}" fill="url(#luxArea)"/>
      <path d="${line}" fill="none" stroke="var(--heading-forest)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      ${coords.map(c => `
        <circle class="rating-dot" cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4" fill="var(--bg-surface)" stroke="var(--accent-brass)" stroke-width="2"
          data-tip="${esc(`${c.name} (${c.dStr}) — ${c.rating} (${c.delta})`)}"/>
      `).join('')}
    </svg>
  `;
}

function renderSectionView(section) {
  if (!currentState) return;
  currentSection = section in SECTION_LABELS ? section : 'today';
  const { cf, log, s, prof, bandsInfo, topics, dailyPicks, late, recover, todayTarget, leftToday, t } = currentState;

  // Update active sidebar item and topbar section breadcrumb
  $('#currentSectionLabel').textContent = SECTION_LABELS[currentSection];
  $$('.nav-item').forEach(el => {
    if (el.dataset.nav === currentSection) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });

  const view = $('#workspaceView');
  const overallPct = Math.min(100, Math.round((s.total / Math.max(1, profile.target)) * 100));
  const todayPct = Math.min(100, Math.round((s.todayN / Math.max(1, todayTarget)) * 100));

  if (currentSection === 'today') {
    const statusText = s.done ? 'Goal Reached' : late ? 'Deadline Passed' : recover ? `Recovery · ${s.idle}d away` : s.behind > 0 ? `${s.behind} behind pace` : 'On Track';
    const headline = s.done ? 'You have reached your goal.'
      : late ? 'Select a fresh deadline to continue.'
      : recover ? 'Welcome back. Begin with just one.'
      : leftToday === 0 ? 'Today’s mission is complete.'
      : `${leftToday} problem${leftToday === 1 ? '' : 's'} remaining today.`;
    const lead = s.done
      ? `You have completed ${s.total} problems since ${formatDateShort(profile.start)}. Use Modify Goal whenever you are ready for your next milestone.`
      : recover
        ? `It has been ${s.idle} days since your last solve. Clear one calm warm-up today to restore rhythm without pressure.`
        : leftToday === 0
          ? 'Consistency outweighs exhaustion. Review what you learned and return tomorrow.'
          : 'Start with the warm-up problem below. Every accepted Codeforces submission updates your workspace automatically.';

    view.innerHTML = `
      <header class="page-header">
        <div>
          <p class="eyebrow">${greetingByHour()}, @${esc(profile.handle)}</p>
          <h1 class="page-title">${esc(headline)}</h1>
          <p class="page-lead">${esc(lead)}</p>
        </div>
        <span class="status-label ${recover || late ? 'status-label--brass' : ''}">${esc(statusText)}</span>
      </header>

      <div class="daily-summary">
        <div>
          <p class="stat-figure__label">Today’s Progress</p>
          <p class="stat-figure__value">${s.todayN} <small>/ ${todayTarget}</small></p>
          <p class="stat-figure__note">${todayPct}% of today’s target</p>
        </div>
        <div>
          <p class="stat-figure__label">Current Streak</p>
          <p class="stat-figure__value">${s.streak} <small>day${s.streak === 1 ? '' : 's'}</small></p>
          <p class="stat-figure__note">Best streak: ${s.bestStreak}d</p>
        </div>
        <div>
          <p class="stat-figure__label">Overall Goal</p>
          <p class="stat-figure__value">${overallPct}<small>%</small></p>
          <p class="stat-figure__note">${s.total} of ${profile.target} solved</p>
        </div>
      </div>

      <section class="editorial-block">
        <div class="editorial-block__head">
          <h2 class="editorial-block__title">Today’s Curated Mission</h2>
          <span class="editorial-block__meta">${esc(prof.stage)} · ${prof.minR}${prof.maxR > prof.minR ? `–${prof.maxR}` : ''} rated</span>
        </div>

        <ol class="mission-list">
          ${dailyPicks.map((p, idx) => {
            const solvedNow = cf.solved.has(pkey(p));
            const tierCls = p.tier === 'Warm-up' ? 'tier-pill--warmup' : p.tier === 'Stretch' ? 'tier-pill--stretch' : '';
            const tags = (p.tags || []).slice(0, 2);
            return `
              <li class="mission-row ${solvedNow ? 'mission-row--solved' : ''}">
                <span class="mission-num mono">${solvedNow ? '✓' : idx + 1}</span>
                <div>
                  <a class="mission-name" target="_blank" rel="noopener" href="https://codeforces.com/problemset/problem/${p.contestId}/${encodeURIComponent(p.index)}">${esc(p.name)}</a>
                  <div class="mission-tags">
                    <span class="tag-item mono">${esc(p.contestId + p.index)}</span>
                    ${tags.map(tg => `<span class="tag-item">· ${esc(tg)}</span>`).join('')}
                  </div>
                </div>
                <span class="tier-pill ${tierCls}">${esc(p.tier)} · <span class="mono">${p.rating}</span></span>
                <a class="mission-ext btn-subtle" target="_blank" rel="noopener" href="https://codeforces.com/problemset/problem/${p.contestId}/${encodeURIComponent(p.index)}" aria-label="Open on Codeforces">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7"/><path d="M7 7h10v10"/></svg>
                </a>
              </li>
            `;
          }).join('')}
        </ol>

        <div class="mission-actions">
          <p class="editorial-block__meta">After submitting on Codeforces, check your submissions to record progress.</p>
          <button type="button" class="btn-primary" data-retry>Check my submissions</button>
        </div>
      </section>
    `;
  } else if (currentSection === 'progress') {
    const weekTarget = Math.max(1, s.need * 7);
    const weekPct = Math.min(100, Math.round((s.week / weekTarget) * 100));
    const expectedPct = Math.min(100, Math.round((s.expectedByNow / Math.max(1, profile.target)) * 100));
    const elapsedPct = Math.max(2, Math.min(98, Math.round((s.elapsed / Math.max(1, s.span)) * 100)));
    const projDays = Math.max(0, gap(profile.start, s.finish));
    const projPct = Math.max(4, Math.min(98, Math.round((projDays / Math.max(1, s.span)) * 100)));

    view.innerHTML = `
      <header class="page-header">
        <div>
          <p class="eyebrow">Goal Trajectory</p>
          <h1 class="page-title page-title--navy">Progress &amp; Deadline</h1>
          <p class="page-lead">${esc(profile.title)} — ${late ? `Deadline passed on ${formatDateShort(profile.end)}` : `${s.daysLeft} days remaining until ${formatDateShort(profile.end)}`}.</p>
        </div>
        <button type="button" class="btn-outline" data-edit>Adjust deadline</button>
      </header>

      <section class="editorial-block progress-list">
        <div>
          <div class="meter-row__top">
            <span class="meter-row__label">Today</span>
            <span class="meter-row__nums mono">${s.todayN} / ${todayTarget} problems</span>
          </div>
          <div class="meter-bar"><div class="meter-bar__fill" style="width:${todayPct}%"></div></div>
          <div class="meter-row__foot"><span>${todayPct}% complete</span><span>${leftToday ? `${leftToday} left today` : 'Daily target met'}</span></div>
        </div>

        <div>
          <div class="meter-row__top">
            <span class="meter-row__label">Last 7 Days</span>
            <span class="meter-row__nums mono">${s.week} / ${weekTarget} problems</span>
          </div>
          <div class="meter-bar"><div class="meter-bar__fill meter-bar__fill--navy" style="width:${weekPct}%"></div></div>
          <div class="meter-row__foot"><span>${weekPct}% weekly pace</span><span>${s.activeDays} active days logged</span></div>
        </div>

        <div>
          <div class="meter-row__top">
            <span class="meter-row__label">Overall Goal</span>
            <span class="meter-row__nums mono">${s.total} / ${profile.target} problems</span>
          </div>
          <div class="meter-bar">
            <div class="meter-bar__fill" style="width:${overallPct}%"></div>
            <span class="meter-bar__mark" style="left:${expectedPct}%" data-tip="Even-pace benchmark today: ${s.expectedByNow} problems"></span>
          </div>
          <div class="meter-row__foot">
            <span>${overallPct}% done</span>
            <span>${s.ahead > 0 ? `${s.ahead} ahead of schedule` : s.behind > 0 ? `${s.behind} behind schedule` : 'Right on pace'}</span>
          </div>
        </div>
      </section>

      <section class="runway-box">
        <div class="editorial-block__head">
          <h2 class="editorial-block__title">Deadline Runway</h2>
          <span class="editorial-block__meta">Projected finish: <strong class="mono">${formatDateShort(s.finish)}</strong></span>
        </div>
        <div class="runway-rail" aria-hidden="true">
          <div class="runway-elapsed" style="width:${elapsedPct}%"></div>
          <span class="runway-pin runway-pin--today" style="left:${elapsedPct}%" data-tip="Today · Day ${s.elapsed} of ${s.span}"></span>
          <span class="runway-pin runway-pin--finish" style="left:${projPct}%" data-tip="Projected completion: ${formatDateShort(s.finish)}"></span>
        </div>
        <div class="runway-legend">
          <span>Started: <strong>${formatDateShort(profile.start)}</strong></span>
          <span>Timeline: <strong>Day ${s.elapsed} of ${s.span}</strong></span>
          <span>Deadline: <strong>${formatDateShort(profile.end)}</strong></span>
        </div>
      </section>
    `;
  } else if (currentSection === 'activity') {
    view.innerHTML = `
      <header class="page-header">
        <div>
          <p class="eyebrow">Consistency</p>
          <h1 class="page-title">Streak &amp; Activity Calendar</h1>
          <p class="page-lead">Sixteen weeks of verified Codeforces submissions. Hover any day to inspect solved counts.</p>
        </div>
      </header>

      <div class="daily-summary">
        <div>
          <p class="stat-figure__label">Current Streak</p>
          <p class="stat-figure__value">${s.streak} <small>day${s.streak === 1 ? '' : 's'}</small></p>
          <p class="stat-figure__note">${s.streak > 0 ? 'Active chain' : 'Solve one today to start'}</p>
        </div>
        <div>
          <p class="stat-figure__label">Longest Streak</p>
          <p class="stat-figure__value">${s.bestStreak} <small>day${s.bestStreak === 1 ? '' : 's'}</small></p>
          <p class="stat-figure__note">Personal record</p>
        </div>
        <div>
          <p class="stat-figure__label">Active Days in Goal</p>
          <p class="stat-figure__value">${s.activeDays} <small>/ ${s.elapsed}</small></p>
          <p class="stat-figure__note">Since ${formatDateShort(profile.start)}</p>
        </div>
      </div>

      <section class="editorial-block">
        <h2 class="editorial-block__title">Activity Heatmap</h2>
        ${buildHeatmap(log, t)}
      </section>
    `;
  } else if (currentSection === 'mastery') {
    const peakRating = cf.history && cf.history.length ? Math.max(...cf.history.map(h => h.newRating)) : (cf.user.maxRating || 0);
    view.innerHTML = `
      <header class="page-header">
        <div>
          <p class="eyebrow">How Far You’ve Come</p>
          <h1 class="page-title page-title--navy">Mastery &amp; Rating Journey</h1>
          <p class="page-lead">A complete record of every problem you have mastered and how your Codeforces rating has evolved.</p>
        </div>
      </header>

      <div class="split-editorial">
        <div>
          <p class="stat-figure__label">Lifetime Problems Solved</p>
          <p class="stat-figure__value" style="font-size:2.7rem;">${cf.solved.size}</p>
          <p class="stat-figure__note">${s.total} completed within your current goal</p>

          <div class="stacked-bar" aria-label="Solved difficulty breakdown">
            ${bandsInfo.totalRated > 0
              ? bandsInfo.bands.filter(b => b.count > 0).map(b => `
                  <span class="${b.cls}" style="width:${(b.count / bandsInfo.totalRated * 100).toFixed(1)}%" data-tip="${b.name} (${b.label}): ${b.count} solved"></span>
                `).join('')
              : '<span style="width:100%"></span>'}
          </div>

          <div class="band-table">
            ${bandsInfo.bands.map(b => `
              <div class="band-row">
                <span class="band-row__left">
                  <span class="swatch ${b.cls}"></span>
                  <span><strong>${b.name}</strong> <span class="mono" style="color:var(--ink-muted);font-size:0.78rem;">${b.label}</span></span>
                </span>
                <span class="mono" style="font-weight:600;">${b.count}</span>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="split-editorial__right">
          <div class="editorial-block__head" style="margin-bottom:8px;">
            <div>
              <p class="stat-figure__label">Current Rating</p>
              <p class="stat-figure__value">${cf.user.rating ?? 'Unrated'}</p>
            </div>
            ${peakRating ? `<span class="status-label mono">Peak ${peakRating}</span>` : ''}
          </div>
          ${buildRatingSvg(cf.history)}
        </div>
      </div>
    `;
  } else if (currentSection === 'insights') {
    view.innerHTML = `
      <header class="page-header">
        <div>
          <p class="eyebrow">Personal Coach</p>
          <h1 class="page-title">Recommendations &amp; Insights</h1>
          <p class="page-lead">How growIT calibrates difficulty for your level, where to focus next, and your reminder settings.</p>
        </div>
      </header>

      <div class="insight-list">
        <article class="insight-entry">
          <div class="insight-entry__kicker">Difficulty Engine</div>
          <div>
            <h3>${esc(prof.stage)} Stage (${prof.minR}${prof.maxR > prof.minR ? `–${prof.maxR}` : ''})</h3>
            <p>${esc(prof.summary)}</p>
          </div>
        </article>

        <article class="insight-entry">
          <div class="insight-entry__kicker">Topic Balance</div>
          <div>
            <h3>Recommended Focus: ${esc(topics.focusTopic)}</h3>
            <p>You have solved <strong class="mono">${topics.focusCount}</strong> ${esc(topics.focusTopic)} problem${topics.focusCount === 1 ? '' : 's'} so far, compared with <strong class="mono">${topics.strongestCount}</strong> in ${esc(topics.strongestTopic)}. Working through two or three ${esc(topics.focusTopic)} problems at your calibrated level will balance your problem-solving toolkit.</p>
            <a class="text-link" target="_blank" rel="noopener" href="https://codeforces.com/problemset?tags=${encodeURIComponent(topics.focusTopic)},${prof.minR}-${prof.maxR}">
              Open ${esc(topics.focusTopic)} practice set (${prof.minR}–${prof.maxR}) →
            </a>
          </div>
        </article>

        <article class="insight-entry">
          <div class="insight-entry__kicker">3-Day Courtesy Mail</div>
          <div>
            <h3>Reminder Email Configuration</h3>
            <p>Your account is linked to <strong class="mono">${esc(profile.email || 'no email set')}</strong>. If three consecutive days pass without an accepted Codeforces submission, an automatic reminder is sent from <strong class="mono">${SENDER_EMAIL}</strong>.</p>
            <button type="button" class="text-link" data-edit>Modify email or goal →</button>
          </div>
        </article>

        <article class="insight-entry">
          <div class="insight-entry__kicker">Personal Note</div>
          <div>
            <h3>Why This Goal Matters</h3>
            <p>${esc(profile.why) || 'No personal note written yet. Add one in Modify Goal to keep your purpose visible.'}</p>
          </div>
        </article>
      </div>
    `;
  }

  // Smoothly scroll to top of new section and reveal header
  window.scrollTo({ top: 0, behavior: 'smooth' });
  $('#topbar').classList.remove('is-hidden');
}

/* -----------------------------------------------------
   MAIN RENDER LIFECYCLE
   ----------------------------------------------------- */
async function render() {
  const mine = ++renderTicket;

  if (!profile) {
    currentState = null;
    renderAuth();
    return;
  }

  $('#authView').hidden = true;
  $('#topbar').hidden = false;
  $('#appFrame').hidden = false;

  const view = $('#workspaceView');
  view.innerHTML = `
    <div class="state-center" role="status">
      <div class="spinner" aria-hidden="true"></div>
      <p style="color:var(--ink-secondary)">Reading Codeforces submissions for <strong>@${esc(profile.handle)}</strong>…</p>
    </div>
  `;

  let cf;
  try {
    cf = await cfData(profile.handle, profile.demo);
  } catch (e) {
    if (mine !== renderTicket) return;
    view.innerHTML = `
      <div class="state-center">
        <h2>Could not load @${esc(profile.handle)}</h2>
        <p style="color:var(--ink-secondary);max-width:44ch">${esc(e.message)}</p>
        <div style="display:flex;gap:10px;margin-top:8px;">
          <button class="btn-primary" data-retry>Try again</button>
          <button class="btn-outline" data-edit>Modify Goal</button>
        </div>
      </div>
    `;
    return;
  }

  if (mine !== renderTicket) return;

  const log = {};
  for (const x of cf.solved.values()) log[x.date] = (log[x.date] || 0) + 1;

  const t = today();
  const s = stats(profile, log, t);
  const prof = difficultyProfile(cf.user, cf.solved);
  const bandsInfo = difficultyBands(cf.solved);
  const topics = topicInsight(cf.solved, prof.stage);
  const late = s.daysLeft < 1;
  const recover = !s.done && !late && s.idle >= 2;
  const todayTarget = recover ? 1 : Math.max(1, s.need);
  const leftToday = Math.max(0, todayTarget - s.todayN);
  const missionCount = recover ? 1 : Math.min(5, Math.max(3, s.need));
  const dailyPicks = pickProblems(problemset, cf.user, cf.solved, t, missionCount, recover);

  currentState = { cf, log, s, prof, bandsInfo, topics, dailyPicks, late, recover, todayTarget, leftToday, t };

  const rankText = cf.user.rank ? `${cf.user.rank} · ${cf.user.rating || 'unrated'}` : 'unrated';
  $('#userBadge').innerHTML = `
    <span class="handle-tag">
      <strong>@${esc(profile.handle)}</strong>
      <span>${esc(rankText)}</span>
      ${profile.demo ? '<span style="color:var(--accent-brass)">· Sample</span>' : ''}
    </span>
  `;

  $('#sidebarFooter').innerHTML = `
    <strong>${esc(profile.title)}</strong>
    <span>${s.total} of ${profile.target} solved · Due ${formatDateShort(profile.end)}</span>
  `;

  renderSectionView(currentSection);
}

function openModifyModal() {
  if (!profile) return;
  const f = $('#goalForm');
  f.reset();
  f.elements.handle.value = profile.handle || '';
  f.elements.email.value = profile.email || '';
  f.elements.title.value = profile.title || '';
  f.elements.target.value = profile.target || 90;
  f.elements.start.value = profile.start || today();
  f.elements.end.value = profile.end || shift(today(), 90);
  f.elements.why.value = profile.why || '';
  const signOut = $('#signOutBtn');
  signOut.textContent = 'Sign out';
  signOut.dataset.confirm = '';
  $('#dialog').showModal();
}

function closeMobileSidebar() {
  $('#appFrame').classList.remove('mobile-sidebar-open');
  $('#sidebarOverlay').hidden = true;
}

// Tooltip delegation
const tooltipEl = $('#floatingTooltip');
document.addEventListener('mouseover', e => {
  const target = e.target.closest('[data-tip]');
  if (!target || !tooltipEl) return;
  const rect = target.getBoundingClientRect();
  tooltipEl.textContent = target.dataset.tip;
  tooltipEl.style.left = `${rect.left + rect.width / 2}px`;
  tooltipEl.style.top = `${rect.top}px`;
  tooltipEl.hidden = false;
});
document.addEventListener('mouseout', e => {
  if (e.target.closest('[data-tip]') && tooltipEl) tooltipEl.hidden = true;
});

// Click delegation
document.addEventListener('click', e => {
  if (e.target.id === 'sidebarOverlay') {
    closeMobileSidebar();
    return;
  }

  const navEl = e.target.closest('[data-nav]');
  if (navEl) {
    e.preventDefault();
    renderSectionView(navEl.dataset.nav);
    closeMobileSidebar();
    return;
  }

  const btn = e.target.closest('button');
  if (!btn) return;
  const d = btn.dataset;

  if ('toggleSidebar' in d) {
    const frame = $('#appFrame');
    if (window.innerWidth <= 920) {
      const open = frame.classList.toggle('mobile-sidebar-open');
      $('#sidebarOverlay').hidden = !open;
    } else {
      const collapsed = frame.classList.toggle('sidebar-collapsed');
      btn.setAttribute('aria-expanded', String(!collapsed));
    }
    return;
  }

  if ('themeToggle' in d) {
    const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('growit_theme_v4', next); } catch {}
    return;
  }

  if ('demo' in d) {
    profile = {
      handle: 'sample_student',
      email: 'student@university.edu',
      title: 'Spring Semester Algorithms',
      why: 'Build quiet, steady problem-solving fluency ahead of technical interviews.',
      target: 90,
      start: shift(today(), -34),
      end: shift(today(), 56),
      demo: true
    };
    currentSection = 'today';
    saveProfile();
    render();
    showToast('Viewing sample student profile.');
    return;
  }

  if ('edit' in d) { openModifyModal(); return; }
  if ('close' in d) { $('#dialog').close(); return; }

  if ('retry' in d) {
    if (profile && !profile.demo) delete cache[profile.handle];
    const icon = btn.querySelector('.spin-target');
    if (icon) icon.classList.add('is-spinning');
    render().finally(() => {
      if (icon) icon.classList.remove('is-spinning');
      showToast('Submissions synchronized.');
    });
    return;
  }

  if (btn.id === 'signOutBtn') {
    if (!btn.dataset.confirm) {
      btn.dataset.confirm = '1';
      btn.textContent = 'Confirm sign out';
      return;
    }
    profile = null;
    currentSection = 'today';
    saveProfile();
    $('#dialog').close();
    render();
  }
});

// Form submissions
document.addEventListener('submit', async e => {
  const f = e.target;
  if (f.id !== 'onboardForm' && f.id !== 'goalForm') return;
  e.preventDefault();

  const data = Object.fromEntries(new FormData(f));
  const handle = String(data.handle || '').trim();
  const email = String(data.email || '').trim();
  const start = data.start || today();
  const end = data.end;

  if (end < start) {
    f.elements.end.setCustomValidity('Deadline must be on or after the start date.');
    f.reportValidity();
    f.elements.end.setCustomValidity('');
    return;
  }

  if (f.id === 'onboardForm') {
    const submitBtn = f.querySelector('button[type="submit"]');
    const oldText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Verifying handle…';
    try {
      await cfData(handle, false);
      profile = {
        handle,
        email,
        title: String(data.title || 'Codeforces Practice').trim(),
        why: String(data.why || '').trim(),
        target: Math.max(5, +data.target || 90),
        start: today(),
        end,
        demo: false
      };
      currentSection = 'today';
      saveProfile();
      registerReminder(profile);
      render();
    } catch (err) {
      submitBtn.disabled = false;
      submitBtn.textContent = oldText;
      renderAuth(`Could not verify "${handle}": ${err.message}`);
    }
    return;
  }

  const handleChanged = profile && profile.handle !== handle;
  profile = {
    handle,
    email,
    title: String(data.title || 'Codeforces Practice').trim(),
    why: String(data.why || '').trim(),
    target: Math.max(5, +data.target || 90),
    start,
    end,
    demo: false
  };
  if (handleChanged) delete cache[handle];
  saveProfile();
  registerReminder(profile);
  $('#dialog').close();
  render();
  showToast('Goal preferences saved.');
});

render();
