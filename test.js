const fs = require('fs');
const assert = require('assert');
const { JSDOM } = require('jsdom');
const dir = __dirname + '/';
const L = require(dir + 'logic.js');

const now = Math.floor(Date.now() / 1000);
const P800 = { contestId: 1927, index: 'A', name: '<b>Safe</b>', rating: 800, tags: ['math'] };
const P1000 = { contestId: 1928, index: 'B', name: 'Harder', rating: 1000, tags: ['greedy'] };
assert.equal(L.solves([
  { verdict: 'OK', creationTimeSeconds: now, problem: P800 },
  { verdict: 'OK', creationTimeSeconds: now, problem: P800 }
]).size, 1);

const s = L.stats({ start: '2026-01-01', end: '2026-01-10', target: 20 }, { '2026-01-01': 2 }, '2026-01-05');
assert.deepEqual([s.need, s.behind, s.idle, s.streak], [3, 6, 4, 0]);

const rookieProfile = L.difficultyProfile({ rating: 1350 }, new Map());
assert.equal(rookieProfile.stage, 'Foundation');
assert.equal(rookieProfile.maxR, 800);

const wait = () => new Promise(r => setTimeout(r, 50));
(async () => {
  const html = fs.readFileSync(dir + 'index.html', 'utf8').replace(/<script.*<\/script>|<link.*>/g, '');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://growit.test' });
  const w = dom.window, d = w.document;
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  w.scrollTo = () => {};

  // Even if old growit2 exists in localStorage, fresh session MUST show Sign-In screen
  w.localStorage.setItem('growit2', JSON.stringify({ active: '1', goals: [{ id: '1', handle: 'olduser' }] }));

  w.fetch = async u => ({
    json: async () => ({
      status: 'OK',
      result: u.includes('info') ? [{ handle: 'student1', rating: 800, rank: 'newbie' }]
        : u.includes('status') ? []
        : u.includes('rating') ? []
        : { problems: [P800, P1000] }
    })
  });

  w.eval(fs.readFileSync(dir + 'logic.js', 'utf8') + fs.readFileSync(dir + 'app.js', 'utf8'));

  assert.ok(d.querySelector('#onboardForm'));
  assert.equal(d.querySelector('#onboardForm input[name="handle"]').value, '');

  const ob = d.querySelector('#onboardForm');
  ob.elements.handle.value = 'student1';
  ob.elements.email.value = 'student1@uni.edu';
  ob.elements.title.value = 'DSA Goal';
  ob.elements.target.value = '60';
  ob.elements.end.value = '2027-06-01';
  ob.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await wait();

  assert.match(d.querySelector('#workspaceView').textContent, /Today’s Curated Mission/);
  assert.equal(d.querySelector('.mission-list b'), null);

  // Switching sections works
  d.querySelector('[data-nav="progress"]').click();
  assert.match(d.querySelector('#workspaceView').textContent, /Deadline Runway/);

  console.log('All growIT luxury tests passed');
  process.exit(0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
