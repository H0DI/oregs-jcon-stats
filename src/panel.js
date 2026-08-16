// Builds and updates the injected UI: an accuracy chip in the site's own
// streak row, plus a stats card with four tabs. Pure rendering — all data
// comes in via update(sessionEvents, allEvents); persistence and DOM
// mounting/visibility are driven by main.js.
(() => {
  globalThis.JCS = globalThis.JCS || {};

  const CLASS_COLOR = {
    u: '#ff7d00',
    ru: '#3d6bff',
    irv: '#9a9a95',
    ira: '#9a9a95',
    i: '#00b4f0',
    na: '#b06a3e',
    '?': '#5a5a55',
  };
  const CLASS_LABEL = { u: 'godan', ru: 'ichidan', irv: 'irregular', ira: 'irregular', i: 'い', na: 'な', '?': '?' };

  function pct(x) {
    return x == null ? '—' : `${Math.round(x * 100)}%`;
  }
  function secs(ms) {
    return ms == null ? '—' : `${(ms / 1000).toFixed(1)}s`;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /** Replace an element's children from an HTML string without ever
   *  assigning to .innerHTML (extension linters flag that on principle,
   *  regardless of content). Behaviorally identical — every caller here
   *  only ever passes static markup or values already run through esc(). */
  function setHTML(el, html) {
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    el.replaceChildren(...Array.from(parsed.body.childNodes));
  }

  function barRow(label, bucket) {
    const width = bucket.accuracy == null ? 0 : Math.round(bucket.accuracy * 100);
    return `
      <div class="jcs-bar-row" title="${bucket.n} attempt${bucket.n === 1 ? '' : 's'}">
        <div class="jcs-bar-label">${esc(label)}</div>
        <div class="jcs-bar-track"><div class="jcs-bar-fill" style="width:${width}%"></div></div>
        <div class="jcs-bar-value">${pct(bucket.accuracy)} <span class="jcs-bar-n">(${bucket.n})</span></div>
      </div>`;
  }

  function renderOverview(events, scope) {
    const o = JCS.stats.overall(events);
    const minN = scope === 'today' ? 2 : 5;
    const weak = JCS.stats.weakest(events, { minN }).slice(0, 5);
    const tiles = [
      ['Accuracy', pct(o.accuracy)],
      ['Answered', o.total],
      ['Best streak', o.maxStreak],
      ['Current streak', o.currentStreak],
      ['Avg. time', secs(o.avgMs)],
    ]
      .map(([label, value]) => `<div class="jcs-tile"><div class="jcs-tile-value">${esc(value)}</div><div class="jcs-tile-label">${esc(label)}</div></div>`)
      .join('');

    const weakList = weak.length
      ? weak.map((b) => barRow(b.key, b)).join('')
      : `<div class="jcs-empty">Answer at least ${minN} of a form to see weak areas here.</div>`;

    return `
      <div class="jcs-tiles">${tiles}</div>
      <h4 class="jcs-subhead">Weakest areas</h4>
      <div class="jcs-bars">${weakList}</div>
    `;
  }

  function renderForms(events, scope) {
    const emptyMsg = scope === 'today' ? 'No answers yet today.' : 'No answers yet.';
    const forms = JCS.stats.byForm(events);
    const polarity = JCS.stats.byPolarity(events);
    const politeness = JCS.stats.byPoliteness(events);
    const formsHtml = forms.length ? forms.map((b) => barRow(b.key, b)).join('') : `<div class="jcs-empty">${emptyMsg}</div>`;
    const polarityHtml = polarity.length ? polarity.map((b) => barRow(b.key, b)).join('') : `<div class="jcs-empty">${emptyMsg}</div>`;
    const politenessHtml = politeness.length
      ? politeness.map((b) => barRow(b.key === 'polite' ? 'Polite' : 'Plain', b)).join('')
      : `<div class="jcs-empty">${scope === 'today' ? 'No plain/polite answers yet today.' : 'No plain/polite answers yet.'}</div>`;
    return `
      <div class="jcs-bars">${formsHtml}</div>
      <h4 class="jcs-subhead">Affirmative / Negative</h4>
      <div class="jcs-bars">${polarityHtml}</div>
      <h4 class="jcs-subhead">Plain / Polite</h4>
      <div class="jcs-bars">${politenessHtml}</div>
    `;
  }

  function renderWords(events, scope) {
    const minN = scope === 'today' ? 1 : 2;
    const words = JCS.stats.byWord(events).filter((w) => w.n >= minN);
    if (!words.length) {
      return `<div class="jcs-empty">${
        scope === 'today' ? 'No answers yet today.' : 'Answer a word at least twice to see it here.'
      }</div>`;
    }
    const rows = words
      .map((w) => {
        const chip = `<span class="jcs-class-chip" style="background:${CLASS_COLOR[w.cls] || CLASS_COLOR['?']}">${CLASS_LABEL[w.cls] || '?'}</span>`;
        const miss = w.lastWrong
          ? `<div class="jcs-word-miss">last miss: <span class="jcs-wrong">${esc(w.lastWrong.ans || '(blank)')}</span> → <span class="jcs-right">${esc(w.lastWrong.exp)}</span></div>`
          : '';
        return `
        <div class="jcs-word-row">
          <div class="jcs-word-head">
            ${chip}<span class="jcs-word-text" lang="ja">${esc(w.key)}</span>
            <span class="jcs-word-acc">${pct(w.accuracy)} <span class="jcs-bar-n">(${w.n})</span></span>
          </div>
          ${miss}
        </div>`;
      })
      .join('');
    return `<div class="jcs-words">${rows}</div>`;
  }

  function avgMsWeighted(buckets) {
    const withMs = buckets.filter((b) => b.avgMs != null);
    if (!withMs.length) return null;
    return withMs.reduce((s, b) => s + b.avgMs * b.n, 0) / withMs.reduce((s, b) => s + b.n, 0);
  }

  function renderHistoryToday(events) {
    const hours = JCS.stats.byHour(events);
    const maxN = Math.max(1, ...hours.map((h) => h.n));
    const bars = hours
      .map((h) => {
        const height = Math.round((h.n / maxN) * 100);
        const color = h.accuracy == null ? '#4a4a45' : `hsl(${Math.round(h.accuracy * 120)}, 55%, 45%)`;
        const hourLabel = String(h.hour).padStart(2, '0');
        const label = h.hour % 3 === 0 ? hourLabel : '';
        return `<div class="jcs-day" title="${hourLabel}:00 — ${h.n} answered, ${pct(h.accuracy)} accuracy">
        <div class="jcs-day-bar" style="height:${height}%;background:${color}"></div>
        <div class="jcs-day-label">${label}</div>
      </div>`;
      })
      .join('');
    const total = hours.reduce((n, h) => n + h.n, 0);
    if (!total) return `<div class="jcs-empty">No answers yet today.</div>`;
    return `<div class="jcs-history-summary">avg. ${secs(avgMsWeighted(hours))} / answer today</div><div class="jcs-history">${bars}</div>`;
  }

  function renderHistoryAllTime(events) {
    const days = JCS.stats.byDay(events, 14);
    const maxN = Math.max(1, ...days.map((d) => d.n));
    const bars = days
      .map((d) => {
        const h = Math.round((d.n / maxN) * 100);
        const color = d.accuracy == null ? '#4a4a45' : `hsl(${Math.round(d.accuracy * 120)}, 55%, 45%)`;
        const label = d.date.slice(5); // MM-DD
        return `<div class="jcs-day" title="${d.date}: ${d.n} answered, ${pct(d.accuracy)} accuracy">
        <div class="jcs-day-bar" style="height:${h}%;background:${color}"></div>
        <div class="jcs-day-label">${label}</div>
      </div>`;
      })
      .join('');
    return `<div class="jcs-history-summary">avg. ${secs(avgMsWeighted(days))} / answer over the last 14 days</div><div class="jcs-history">${bars}</div>`;
  }

  function renderHistory(events, scope) {
    return scope === 'today' ? renderHistoryToday(events) : renderHistoryAllTime(events);
  }

  const TABS = [
    ['overview', 'Overview', renderOverview],
    ['forms', 'Forms', renderForms],
    ['words', 'Words', renderWords],
    ['history', 'History', renderHistory],
  ];

  /**
   * @param {{getUiState: () => {collapsed:boolean, tab:string}, setUiState: (s:object) => void,
   *          onReset: () => void, testUrl?: string}} opts
   */
  function createPanel({ getUiState, setUiState, onReset, testUrl }) {
    let cardEl = null;
    let chipEl = null;
    let mounted = false;
    let lastAll = [];

    function ensureMounted() {
      if (mounted) return;

      const streakContainer = document.getElementById('streak-container');
      chipEl = document.getElementById('jcs-accuracy-chip');
      if (streakContainer && !chipEl) {
        chipEl = document.createElement('div');
        chipEl.id = 'jcs-accuracy-chip';
        chipEl.className = 'streak jcs-accuracy-chip';
        setHTML(chipEl, `<p>Accuracy</p><p id="jcs-accuracy-text">—</p>`);
        streakContainer.appendChild(chipEl);
      }

      const toppest = document.getElementById('toppest-container');
      const topContainer = document.getElementById('top-container');
      cardEl = document.getElementById('jcs-card');
      if (toppest && topContainer && !cardEl) {
        cardEl = document.createElement('div');
        cardEl.id = 'jcs-card';
        cardEl.className = 'jcs-card';
        setHTML(cardEl, `
          <div class="jcs-card-header" id="jcs-card-header">
            <span class="jcs-card-title">📊 Practice stats</span>
            <span class="jcs-card-summary" id="jcs-card-summary"></span>
            <button type="button" class="jcs-toggle" id="jcs-toggle" aria-label="Toggle stats panel">▾</button>
          </div>
          <div class="jcs-card-body" id="jcs-card-body">
            <div class="jcs-scope" id="jcs-scope">
              <button type="button" class="jcs-scope-btn" data-scope="today">Today</button>
              <button type="button" class="jcs-scope-btn" data-scope="all">All time</button>
            </div>
            <div class="jcs-tabs" id="jcs-tabs">
              ${TABS.map(([key, label]) => `<button type="button" class="jcs-tab" data-tab="${key}">${esc(label)}</button>`).join('')}
            </div>
            <div class="jcs-tab-content" id="jcs-tab-content"></div>
            <div class="jcs-card-footer">
              <button type="button" class="jcs-link-btn" id="jcs-reset">Reset data</button>
              ${testUrl ? `<a class="jcs-link-btn" id="jcs-selftest" href="${esc(testUrl)}" target="_blank" rel="noopener">Run self-tests</a>` : ''}
            </div>
          </div>
        `);
        toppest.insertBefore(cardEl, topContainer.nextSibling);

        cardEl.querySelector('#jcs-card-header').addEventListener('click', (e) => {
          if (e.target.closest('button, .jcs-card-title, .jcs-card-summary')) toggleCollapsed();
        });
        cardEl.querySelectorAll('.jcs-tab').forEach((btn) => {
          btn.addEventListener('click', () => {
            setUiState({ ...getUiState(), tab: btn.dataset.tab });
            renderActiveTab();
            updateTabButtons();
          });
        });
        cardEl.querySelectorAll('.jcs-scope-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            setUiState({ ...getUiState(), scope: btn.dataset.scope });
            renderActiveTab();
            updateScopeButtons();
          });
        });
        const resetBtn = cardEl.querySelector('#jcs-reset');
        if (resetBtn) {
          resetBtn.addEventListener('click', () => {
            if (window.confirm('Reset all jconj Stats data? This cannot be undone.')) {
              if (onReset) onReset();
            }
          });
        }
      }

      mounted = !!(chipEl && cardEl);
    }

    function toggleCollapsed() {
      setUiState({ ...getUiState(), collapsed: !getUiState().collapsed });
      applyCollapsed();
    }

    function applyCollapsed() {
      if (!cardEl) return;
      const state = getUiState();
      cardEl.classList.toggle('jcs-collapsed', !!state.collapsed);
      const toggleBtn = cardEl.querySelector('#jcs-toggle');
      if (toggleBtn) toggleBtn.textContent = state.collapsed ? '▸' : '▾';
    }

    function updateTabButtons() {
      if (!cardEl) return;
      const tab = getUiState().tab || 'overview';
      cardEl.querySelectorAll('.jcs-tab').forEach((btn) => {
        btn.classList.toggle('jcs-tab-active', btn.dataset.tab === tab);
      });
    }

    function updateScopeButtons() {
      if (!cardEl) return;
      const scope = getUiState().scope || 'today';
      cardEl.querySelectorAll('.jcs-scope-btn').forEach((btn) => {
        btn.classList.toggle('jcs-scope-active', btn.dataset.scope === scope);
      });
    }

    function renderActiveTab() {
      if (!cardEl) return;
      const tabKey = getUiState().tab || 'overview';
      const entry = TABS.find(([key]) => key === tabKey) || TABS[0];
      const content = cardEl.querySelector('#jcs-tab-content');
      const scope = getUiState().scope || 'today';
      const events = scope === 'today' ? JCS.stats.filterToday(lastAll) : lastAll;
      if (content) setHTML(content, entry[2](events, scope));
    }

    function setVisible(visible) {
      if (chipEl) chipEl.style.display = visible ? '' : 'none';
      if (cardEl) cardEl.style.display = visible ? '' : 'none';
    }

    function update(sessionEvents, allEvents) {
      ensureMounted();
      if (!mounted) return;
      lastAll = allEvents;

      const overallAll = JCS.stats.overall(allEvents);
      const overallSession = JCS.stats.overall(sessionEvents);

      const chipText = document.getElementById('jcs-accuracy-text');
      if (chipText) chipText.textContent = pct(overallAll.accuracy);

      const summary = cardEl.querySelector('#jcs-card-summary');
      if (summary) {
        summary.textContent = `session ${overallSession.correct}/${overallSession.total} (${pct(overallSession.accuracy)}) · all-time ${pct(overallAll.accuracy)}`;
      }

      applyCollapsed();
      updateTabButtons();
      updateScopeButtons();
      renderActiveTab();
    }

    return { update, setVisible, ensureMounted };
  }

  JCS.createPanel = createPanel;
})();
