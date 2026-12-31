const DAY = 864e5;

const iso = d => {
  const dt = d instanceof Date ? d : new Date(d);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const shift = (s, n) => {
  const d = new Date(s + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return iso(d);
};

const gap = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / DAY);
const pkey = p => String(p.contestId || p.problemsetName || '') + String(p.index || '');
const hashStr = s => [...String(s)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

function solves(subs) {
  const m = new Map();
  const ordered = [...(subs || [])].sort((a, b) => (a.creationTimeSeconds || 0) - (b.creationTimeSeconds || 0));
  for (const s of ordered) {
    if (!s || !s.problem) continue;
    const k = pkey(s.problem);
    if (s.verdict === 'OK' && !m.has(k)) {
      m.set(k, {
        date: iso(new Date(s.creationTimeSeconds * 1000)),
        ts: s.creationTimeSeconds,
        rating: s.problem.rating || 0,
        tags: Array.isArray(s.problem.tags) ? s.problem.tags : [],
        name: s.problem.name || k
      });
    }
  }
  return m;
}

function bestStreak(log) {
  const days = Object.entries(log || {})
    .filter(([, n]) => n > 0)
    .map(([d]) => d)
    .sort();
  if (!days.length) return 0;
  let best = 1, cur = 1;
  for (let i = 1; i < days.length; i++) {
    const diff = gap(days[i - 1], days[i]);
    if (diff === 1) {
      cur++;
      if (cur > best) best = cur;
    } else if (diff > 1) {
      cur = 1;
    }
  }
  return best;
}

function stats(g, log, today) {
  const entries = Object.entries(log || {}).filter(([, n]) => n > 0);
  const sum = from => entries.reduce((t, [d, n]) => t + (d >= from && d >= g.start && d <= today ? n : 0), 0);
  const total = sum(g.start);
  const todayN = (log && log[today]) || 0;
  const before = Math.max(0, total - todayN);
  const daysLeft = gap(today, g.end) + 1;
  const span = Math.max(1, gap(g.start, g.end) + 1);
  const elapsed = Math.max(1, Math.min(span, gap(g.start, today) + 1));
  const need = Math.ceil(Math.max(0, g.target - before) / Math.max(1, daysLeft));
  const expectedByNow = Math.floor(g.target * Math.min(span, Math.max(0, gap(g.start, today))) / span);
  const behind = Math.max(0, expectedByNow - total);
  const ahead = Math.max(0, total - expectedByNow);

  let streak = 0;
  let d = log && log[today] ? today : shift(today, -1);
  while (log && log[d] > 0) {
    streak++;
    d = shift(d, -1);
  }

  const activeDays = entries.filter(([day]) => day >= g.start && day <= today).length;
  const pastDays = entries.map(e => e[0]).filter(x => x <= today).sort();
  const last = pastDays[pastDays.length - 1];
  const idle = last ? Math.max(0, gap(last, today)) : Math.max(0, gap(g.start, today));
  const dailyPace = total > 0 && elapsed > 0 ? total / elapsed : g.target / span;
  const remaining = Math.max(0, g.target - total);
  const finish = remaining === 0
    ? today
    : shift(today, Math.max(0, Math.ceil(remaining / Math.max(0.25, dailyPace)) - 1));

  return {
    total, todayN, week: sum(shift(today, -6)), need, behind, ahead, expectedByNow,
    streak, bestStreak: bestStreak(log), activeDays, idle, daysLeft, span, elapsed,
    finish, done: total >= g.target
  };
}

function clampRound100(val, lo, hi) {
  return Math.max(lo, Math.min(hi, Math.round(val / 100) * 100));
}

function difficultyProfile(user, solvedMap) {
  const all = solvedMap ? [...solvedMap.values()] : [];
  const solvedCount = all.length;
  const rated = all.filter(x => x.rating >= 800).sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const recent = rated.slice(-15).map(x => x.rating).sort((a, b) => a - b);
  const recentMedian = recent.length ? recent[Math.floor(recent.length / 2)] : 0;
  const cfRating = (user && user.rating) ? user.rating : 0;

  if (solvedCount < 10) {
    return {
      stage: 'Foundation', base: 800, minR: 800, maxR: 800, stretchR: 800,
      summary: 'Strictly 800-rated fundamentals for your first 10 solves so you build confidence without sudden difficulty walls.'
    };
  }
  if (solvedCount < 30) {
    return {
      stage: 'Early Builder', base: 800, minR: 800, maxR: 900, stretchR: 900,
      summary: 'A measured 800–900 progression tailored for university students building implementation and math fluency.'
    };
  }
  if (solvedCount < 60) {
    const anchor = recentMedian
      ? Math.min(cfRating || recentMedian, recentMedian + 100)
      : Math.min(cfRating || 900, 1000);
    const base = clampRound100(anchor, 800, 1200);
    return {
      stage: 'Steady Climber', base, minR: Math.max(800, base - 100), maxR: base + 100, stretchR: base + 100,
      summary: `Anchored to your recent solves (${base} level) with a warm-up first and at most a +100 step.`
    };
  }
  const anchor = (cfRating && recentMedian)
    ? (cfRating * 0.55 + recentMedian * 0.45)
    : (cfRating || recentMedian || 1000);
  const base = clampRound100(anchor, 800, 3000);
  return {
    stage: 'Experienced', base, minR: Math.max(800, base - 100), maxR: base + 100, stretchR: base + 100,
    summary: `Balanced around your working level (${base}) with a warm-up, on-level core, and one measured stretch.`
  };
}

function pickProblems(problemset, user, solvedMap, today, count, recover) {
  const prof = difficultyProfile(user, solvedMap);
  const cleanPool = (problemset || []).filter(p => {
    if (!p || !p.contestId || !p.rating) return false;
    const prev = solvedMap && solvedMap.get(pkey(p));
    if (prev && prev.date < today) return false;
    return true;
  });

  const used = new Set();
  const pickFrom = (lo, hi, limit, tier) => {
    const candidates = cleanPool.filter(p => p.rating >= lo && p.rating <= hi && !used.has(pkey(p)));
    candidates.sort((a, b) => {
      const modA = a.contestId >= 1000 ? 0 : 1;
      const modB = b.contestId >= 1000 ? 0 : 1;
      if (modA !== modB) return modA - modB;
      return hashStr(today + pkey(a)) - hashStr(today + pkey(b));
    });
    const out = [];
    for (const p of candidates) {
      if (out.length >= limit) break;
      used.add(pkey(p));
      out.push({ ...p, tier });
    }
    return out;
  };

  if (recover) {
    const r = Math.max(800, prof.base - 100);
    let one = pickFrom(800, r, 1, 'Warm-up');
    if (!one.length) one = pickFrom(800, prof.maxR, 1, 'Warm-up');
    return one;
  }

  const targetCount = Math.max(1, Math.min(5, count || 3));
  const result = [];
  result.push(...pickFrom(prof.minR, prof.base, 1, 'Warm-up'));

  const wantStretch = targetCount >= 3 && prof.maxR > prof.base;
  const coreSlots = Math.max(0, targetCount - result.length - (wantStretch ? 1 : 0));

  if (coreSlots > 0) {
    result.push(...pickFrom(prof.base, prof.base, coreSlots, 'On Level'));
    if (result.length < 1 + coreSlots) {
      result.push(...pickFrom(prof.minR, prof.maxR, (1 + coreSlots) - result.length, 'On Level'));
    }
  }
  if (wantStretch && result.length < targetCount) {
    result.push(...pickFrom(prof.stretchR, prof.stretchR, 1, 'Stretch'));
  }
  if (result.length < targetCount) {
    result.push(...pickFrom(800, prof.maxR + 100, targetCount - result.length, 'On Level'));
  }
  return result.slice(0, targetCount);
}

function topicInsight(solvedMap, stage) {
  const coreTopics = stage === 'Foundation' || stage === 'Early Builder'
    ? ['implementation', 'math', 'strings', 'greedy', 'sortings', 'brute force']
    : ['greedy', 'binary search', 'two pointers', 'dp', 'graphs', 'number theory', 'trees'];

  const counts = {};
  for (const t of coreTopics) counts[t] = 0;
  if (solvedMap) {
    for (const s of solvedMap.values()) {
      for (const tag of (s.tags || [])) {
        if (tag in counts) counts[tag]++;
      }
    }
  }
  const sorted = Object.entries(counts).sort((a, b) => a[1] - b[1]);
  const weakest = sorted[0] || ['implementation', 0];
  const strongest = sorted[sorted.length - 1] || ['implementation', 0];
  return {
    focusTopic: weakest[0], focusCount: weakest[1],
    strongestTopic: strongest[0], strongestCount: strongest[1], counts
  };
}

function difficultyBands(solvedMap) {
  const bands = [
    { key: 'foundation', label: '800–900', name: 'Foundation', count: 0, cls: 'seg-forest' },
    { key: 'core', label: '1000–1100', name: 'Core', count: 0, cls: 'seg-navy' },
    { key: 'intermediate', label: '1200–1400', name: 'Intermediate', count: 0, cls: 'seg-slate' },
    { key: 'advanced', label: '1500+', name: 'Advanced', count: 0, cls: 'seg-brass' }
  ];
  let unrated = 0;
  if (solvedMap) {
    for (const x of solvedMap.values()) {
      if (!x.rating) unrated++;
      else if (x.rating <= 900) bands[0].count++;
      else if (x.rating <= 1100) bands[1].count++;
      else if (x.rating <= 1400) bands[2].count++;
      else bands[3].count++;
    }
  }
  return { bands, unrated, totalRated: bands.reduce((a, b) => a + b.count, 0) };
}

if (typeof module !== 'undefined') {
  module.exports = {
    iso, shift, gap, pkey, solves, bestStreak, stats,
    difficultyProfile, pickProblems, topicInsight, difficultyBands
  };
}
