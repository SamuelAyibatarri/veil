import { useEffect, useMemo, useState } from 'react';
import { detect, type Category, type Detection } from '@engine';

const PRESETS: Record<string, string> = {
  '.env & keys': [
    '# Production environment',
    'AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE',
    'OPENAI_API_KEY=sk-proj-abcDEF1234567890ghijKLMN',
    'DATABASE_URL=postgres://admin:s3cretPw@db.internal:5432/prod',
    'X-Internal-Token: Zk9mQ2xpZW50U2VjcmV0X3Yy7Hq4',
  ].join('\n'),
  'Billing': [
    'Account: jane.doe@acme.io',
    'Monthly recurring revenue: $48,920.00',
    'Card on file: 4242 4242 4242 4242',
    'Payout IBAN: DE89 3704 0044 0532 0130 00',
    'Last invoice: 9.300,00 EUR',
  ].join('\n'),
  'Support log': [
    '[14:22:09] User ip=192.168.1.42 requested password reset',
    '[14:22:11] Sent reset link to marcus.chen@example.com',
    '[14:22:14] Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
  ].join('\n'),
};

function renderRedacted(text: string, dets: Detection[], altDown: boolean) {
  if (!dets.length) return text;
  const parts: React.ReactNode[] = [];
  let i = 0;
  dets.forEach((d, idx) => {
    if (d.start > i) parts.push(text.slice(i, d.start));
    parts.push(
      <span
        key={`${d.start}-${idx}`}
        className={`mask ${altDown ? 'peek' : ''}`}
        title={`${d.category} (${d.rule})`}
      >
        {text.slice(d.start, d.end)}
      </span>,
    );
    i = d.end;
  });
  if (i < text.length) parts.push(text.slice(i));
  return parts;
}

export default function App() {
  const [preset, setPreset] = useState<string>('.env & keys');
  const [text, setText] = useState<string>(PRESETS['.env & keys']!);
  const [cats, setCats] = useState<Record<Exclude<Category, 'custom'>, boolean>>({
    secrets: true,
    pii: true,
    financial: true,
  });
  const [entropy, setEntropy] = useState(true);
  const [altDown, setAltDown] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltDown(e.type === 'keydown');
    };
    const onBlur = () => setAltDown(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const dets = useMemo(() => detect(text, { categories: cats, entropy }), [text, cats, entropy]);

  const counts = useMemo(() => {
    const c = { secrets: 0, pii: 0, financial: 0 };
    for (const d of dets) {
      if (d.category in c) c[d.category as keyof typeof c]++;
    }
    return c;
  }, [dets]);

  return (
    <div className="page">
      <header className="nav">
        <div className="brand">
          <span className="dot" />
          <span>Veil</span>
        </div>
        <a className="nav-link" href="https://github.com/SamuelAyibatarri/veil" target="_blank" rel="noreferrer">
          GitHub
        </a>
      </header>

      <section className="hero">
        <h1>Blur secrets in the live DOM before they hit your screen share</h1>
        <p className="lead">
          100% client-side Chrome extension. Zero servers, zero telemetry, zero frames of exposure.
        </p>
      </section>

      <section className="sandbox">
        <div className="sandbox-bar">
          <div className="tabs">
            {Object.keys(PRESETS).map((name) => (
              <button
                key={name}
                type="button"
                className={preset === name ? 'active' : ''}
                onClick={() => {
                  setPreset(name);
                  setText(PRESETS[name]!);
                }}
              >
                {name}
              </button>
            ))}
          </div>

          <div className="toggles">
            {(['secrets', 'pii', 'financial'] as const).map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={cats[k]}
                  onChange={(e) => setCats({ ...cats, [k]: e.target.checked })}
                />
                <span>{k === 'pii' ? 'PII' : k[0]!.toUpperCase() + k.slice(1)}</span>
                <span className="num">{counts[k]}</span>
              </label>
            ))}
            <label>
              <input type="checkbox" checked={entropy} onChange={(e) => setEntropy(e.target.checked)} />
              <span>Entropy</span>
            </label>
          </div>
        </div>

        <div className="panes">
          <div className="pane">
            <div className="pane-head">Input text</div>
            <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
          </div>

          <div className="pane">
            <div className="pane-head">
              <span>Live Veil output</span>
              <span className="num">{dets.length} shielded</span>
            </div>
            <pre className="output">{renderRedacted(text, dets, altDown)}</pre>
          </div>
        </div>

        <p className="hint">Hold Alt to peek at blurred values. Runs the exact same engine as the extension.</p>
      </section>

      <section className="layers">
        <div className="layer-card">
          <h2>Layer 1: Deterministic rules</h2>
          <p>Catches cloud keys, JWTs, connection strings, emails, IPv4s, Luhn-checked cards, and currency totals.</p>
        </div>
        <div className="layer-card">
          <h2>Layer 2: Shannon entropy</h2>
          <p>Flags unknown high-entropy tokens in logs and terminals while ignoring UUIDs, URLs, and CSS classes.</p>
        </div>
        <div className="layer-card">
          <h2>Layer 3: Local ONNX NER</h2>
          <p>Optional in-browser Transformers.js model in an MV3 offscreen worker for names and street addresses.</p>
        </div>
      </section>
    </div>
  );
}
