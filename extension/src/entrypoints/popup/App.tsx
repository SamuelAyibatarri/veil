import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { DEFAULT_SETTINGS, domainOf, getSettings, setSettings, updateDomain, watchSettings, type VeilSettings } from '@/shared/settings';
import { EMPTY_STATS, StatsSchema, type ContentMessage, type Stats } from '@/shared/messages';
import type { Category } from '@/engine';

const CATS: { key: Category; label: string }[] = [
  { key: 'secrets', label: 'Secrets' },
  { key: 'pii', label: 'PII' },
  { key: 'financial', label: 'Financial' },
];

async function activeTab() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab;
}
const send = async <T,>(msg: ContentMessage) => {
  const tab = await activeTab();
  return tab?.id != null ? (browser.tabs.sendMessage(tab.id, msg) as Promise<T>).catch(() => undefined) : undefined;
};

// Minimal functional popup — full UI comes in the next step.
export default function App() {
  const [s, setS] = useState<VeilSettings>(DEFAULT_SETTINGS);
  const [stats, setStats] = useState<Stats>(EMPTY_STATS);
  const [host, setHost] = useState('');

  useEffect(() => {
    getSettings().then(setS);
    activeTab().then((t) => t?.url && setHost(new URL(t.url).hostname));
    const unwatch = watchSettings(setS);
    const poll = () => send<unknown>({ type: 'veil:get-stats' }).then((r) => {
        const p = StatsSchema.safeParse(r);
        if (p.success) setStats(p.data);
      });
    poll();
    const id = setInterval(poll, 1000);
    return () => (unwatch(), clearInterval(id));
  }, []);

  const save = (next: VeilSettings) => (setS(next), setSettings(next));
  const domain = domainOf(s, host);

  return (
    <main>
      <header>
        <h1>Veil</h1>
        <input type="checkbox" checked={s.enabled} onChange={(e) => save({ ...s, enabled: e.target.checked })} />
      </header>
      <p className="total">{stats.total} shielded on this tab</p>
      {CATS.map(({ key, label }) => (
        <label key={key}>
          <input
            type="checkbox"
            checked={s.categories[key]}
            onChange={(e) => save({ ...s, categories: { ...s.categories, [key]: e.target.checked } })}
          />
          {label} <span>{stats[key]}</span>
        </label>
      ))}
      <label>
        <input type="checkbox" checked={s.entropy} onChange={(e) => save({ ...s, entropy: e.target.checked })} />
        Entropy scan
      </label>
      {host && (
        <label>
          <input
            type="checkbox"
            checked={!domain.disabled}
            onChange={(e) => updateDomain(host, (d) => ({ ...d, disabled: !e.target.checked }))}
          />
          On for {host}
        </label>
      )}
      <button onClick={() => send({ type: 'veil:start-picker' }).then(() => window.close())}>Click-to-Shield</button>
      {domain.shields.length > 0 && (
        <button onClick={() => updateDomain(host, (d) => ({ ...d, shields: [] }))}>
          Clear {domain.shields.length} shield(s)
        </button>
      )}
      <small>Hold Alt to peek</small>
    </main>
  );
}
