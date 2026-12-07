import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import {
  DEFAULT_SETTINGS,
  NewRuleSchema,
  domainOf,
  getSettings,
  nerStatusItem,
  setSettings,
  sharingItem,
  updateDomain,
  watchSettings,
  type NerStatus,
  type VeilSettings,
} from '@/shared/settings';
import { EMPTY_STATS, StatsSchema, type ContentMessage, type Stats } from '@/shared/messages';
import type { Category } from '@/engine';

const CATS: { key: Category; label: string }[] = [
  { key: 'secrets', label: 'Secrets' },
  { key: 'pii', label: 'PII' },
  { key: 'financial', label: 'Financial' },
  { key: 'custom', label: 'Custom' },
];

async function activeTab() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab;
}

const send = async <T,>(msg: ContentMessage) => {
  const tab = await activeTab();
  return tab?.id != null
    ? (browser.tabs.sendMessage(tab.id, msg, { frameId: 0 }) as Promise<T>).catch(() => undefined)
    : undefined;
};

export default function App() {
  const [s, setS] = useState<VeilSettings>(DEFAULT_SETTINGS);
  const [stats, setStats] = useState<Stats>(EMPTY_STATS);
  const [sharing, setSharing] = useState(false);
  const [nerStatus, setNerStatus] = useState<NerStatus>({ state: 'idle' });
  const [host, setHost] = useState('');
  const [pattern, setPattern] = useState('');
  const [isRegex, setIsRegex] = useState(false);
  const [ruleError, setRuleError] = useState('');

  useEffect(() => {
    getSettings().then(setS);
    sharingItem.getValue().then(setSharing);
    nerStatusItem.getValue().then(setNerStatus);
    activeTab().then((t) => {
      if (!t?.url) return;
      try {
        setHost(new URL(t.url).hostname || 'local-file');
      } catch {
        setHost('local-file');
      }
    });
    const unwatchSettings = watchSettings(setS);
    const unwatchSharing = sharingItem.watch(setSharing);
    const unwatchNer = nerStatusItem.watch(setNerStatus);
    const poll = () =>
      send<unknown>({ type: 'veil:get-stats' }).then((r) => {
        const p = StatsSchema.safeParse(r);
        if (p.success) setStats(p.data);
      });
    poll();
    const id = setInterval(poll, 1000);
    return () => {
      unwatchSettings();
      unwatchSharing();
      unwatchNer();
      clearInterval(id);
    };
  }, []);

  const save = (next: VeilSettings) => {
    setS(next);
    setSettings(next).then(() => send({ type: 'veil:sync' }));
  };

  const addRule = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = NewRuleSchema.safeParse({ pattern, regex: isRegex });
    if (!parsed.success) {
      setRuleError(parsed.error.issues[0]?.message ?? 'Invalid rule');
      return;
    }
    setRuleError('');
    save({
      ...s,
      customRules: [
        ...s.customRules,
        {
          id: crypto.randomUUID().slice(0, 8),
          pattern: parsed.data.pattern,
          regex: parsed.data.regex,
          caseSensitive: false,
          enabled: true,
        },
      ],
    });
    setPattern('');
  };

  const domain = domainOf(s, host);

  return (
    <main>
      <header>
        <div className="title-row">
          <span className={`dot ${sharing ? 'sharing' : s.enabled ? 'on' : ''}`} />
          <h1>Veil</h1>
          {sharing && <span className="status-pill">Sharing</span>}
        </div>
        <input
          type="checkbox"
          className="switch"
          aria-label="Enable Veil"
          checked={s.enabled}
          onChange={(e) => save({ ...s, enabled: e.target.checked })}
        />
      </header>

      <div className="hero">
        <span className="hero-num">{stats.total}</span>
        <span className="hero-label">
          shielded on this tab{stats.shields > 0 ? ` (${stats.shields} manual)` : ''}
        </span>
      </div>

      <section className="card">
        <div className="seg">
          <button
            type="button"
            className={s.activation === 'always' ? 'active' : ''}
            onClick={() => save({ ...s, activation: 'always' })}
          >
            Always on
          </button>
          <button
            type="button"
            className={s.activation === 'sharing' ? 'active' : ''}
            onClick={() => save({ ...s, activation: 'sharing' })}
          >
            When sharing
          </button>
        </div>

        {CATS.map(({ key, label }) => (
          <label className="row" key={key}>
            <input
              type="checkbox"
              checked={s.categories[key]}
              onChange={(e) => save({ ...s, categories: { ...s.categories, [key]: e.target.checked } })}
            />
            {label} <span className="count">{stats[key]}</span>
          </label>
        ))}

        <label className="row">
          <input type="checkbox" checked={s.entropy} onChange={(e) => save({ ...s, entropy: e.target.checked })} />
          Entropy scan
        </label>

        <label className="row" title="Local in-browser NER (no data leaves your device)">
          <input
            type="checkbox"
            checked={s.localAi}
            onChange={(e) => {
              const next = e.target.checked;
              save({ ...s, localAi: next });
              if (next) browser.runtime.sendMessage({ type: 'veil:ner-warmup' }).catch(() => {});
            }}
          />
          Local AI (NER)
          <span className="count">~108 MB</span>
        </label>

        {s.localAi && (
          <div className="ner-status">
            {nerStatus.state === 'downloading' && (
              <>
                <div className="ner-meta">
                  <span>Downloading model...</span>
                  <span>{nerStatus.progress}%</span>
                </div>
                <div className="progress">
                  <div className="progress-fill" style={{ width: `${nerStatus.progress}%` }} />
                </div>
              </>
            )}
            {nerStatus.state === 'ready' && <span className="ner-ready">Model ready (cached offline)</span>}
            {nerStatus.state === 'idle' && <span className="ner-hint">Initializing local model...</span>}
            {nerStatus.state === 'error' && <span className="err">{nerStatus.message}</span>}
          </div>
        )}
      </section>

      <section className="card">
        <div className="sec-title">Custom blocklist</div>
        <form className="rule-form" onSubmit={addRule}>
          <input
            type="text"
            placeholder={isRegex ? 'Regex (e.g. PRJ-\\d+)' : 'Term to blur (e.g. Acme)'}
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
          />
          <button
            type="button"
            className={`rx-btn ${isRegex ? 'active' : ''}`}
            title="Toggle regex"
            onClick={() => setIsRegex(!isRegex)}
          >
            .*
          </button>
          <button type="submit" className="add-btn">
            Add
          </button>
        </form>
        {ruleError && <p className="err">{ruleError}</p>}
        {s.customRules.length > 0 && (
          <ul className="rules">
            {s.customRules.map((r) => (
              <li key={r.id}>
                <input
                  type="checkbox"
                  checked={r.enabled}
                  onChange={(e) =>
                    save({
                      ...s,
                      customRules: s.customRules.map((x) => (x.id === r.id ? { ...x, enabled: e.target.checked } : x)),
                    })
                  }
                />
                <code>{r.regex ? `/${r.pattern}/` : r.pattern}</code>
                <button
                  type="button"
                  className="del-btn"
                  aria-label="Remove rule"
                  onClick={() => save({ ...s, customRules: s.customRules.filter((x) => x.id !== r.id) })}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {host && (
        <label className="row domain-row">
          <input
            type="checkbox"
            checked={!domain.disabled}
            onChange={(e) =>
              updateDomain(host, (d) => ({ ...d, disabled: !e.target.checked })).then(() => send({ type: 'veil:sync' }))
            }
          />
          Active on {host}
        </label>
      )}

      <div className="actions">
        <button className="primary" onClick={() => send({ type: 'veil:start-picker' }).then(() => window.close())}>
          Shield element
        </button>
        {domain.shields.length > 0 && (
          <button className="secondary" onClick={() => updateDomain(host, (d) => ({ ...d, shields: [] }))}>
            Clear {domain.shields.length}
          </button>
        )}
      </div>

      <small>Hold Alt over blurred text to peek. 100% local.</small>
    </main>
  );
}
