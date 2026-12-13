import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import RelayLine from './RelayLine.jsx';
import './styles.css';

async function request(path, options = {}, token) {
  const headers = {
    'Content-Type': 'application/json',
    'X-RelayGuard-Operator': localStorage.getItem('relayguard_operator') || 'operator',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
  const response = await fetch(path, { ...options, headers: { ...headers, ...options.headers } });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'Request failed');
  return body;
}

// Sign in from a private link: https://host/#token=...&operator=Name
// The part after # is never sent to the server, so the token stays out of access logs.
// Read it once when the page loads, then remove it from the address bar and history.
// The token stays only in this page's memory, like a pasted one: a reload signs out.
function readLinkSignIn() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const linkToken = params.get('token') || '';
  if (!linkToken) return '';
  const name = (params.get('operator') || '').trim().slice(0, 100);
  if (name) localStorage.setItem('relayguard_operator', name);
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return linkToken;
}
const linkToken = readLinkSignIn();

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 8 });
function dollars(value) {
  return usd.format(Number(value || 0));
}

// ---------------------------------------------------------------- plain words
// The API speaks in system terms; the screen speaks in outcomes. The original
// value stays available as a tooltip for engineers.
const STATE_WORDS = {
  pending: 'On its way', retrying: 'Retrying', delivered: 'Delivered',
  expired: 'Expired', dead_lettered: 'Needs attention',
};
const CHANNEL_WORDS = { CHANNEL_SMS: 'Text message', CHANNEL_EMAIL: 'Email', CHANNEL_PUSH: 'Push' };
const PROVIDER_WORDS = { sms_primary: 'main provider', sms_secondary: 'backup provider', push: 'push provider', email: 'email provider' };
const words = (map, value) => map[value] || (value ? String(value).replace(/_/g, ' ') : '—');

function ago(value) {
  if (!value) return '—';
  const seconds = Math.max(0, Math.round((Date.now() - new Date(value)) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  return new Date(value).toLocaleTimeString();
}

// The Oracle report is plain text; pull the three guarantees out of it.
function parseOracle(text) {
  const grab = (re) => { const m = text.match(re); return m ? { pass: m[1] === 'PASS', n: Number(m[2]) } : null; };
  return {
    lost: grab(/no loss\s+(PASS|FAIL)\s+.*?(\d+) missing/),
    duplicates: grab(/no duplicates\s+(PASS|FAIL)\s+.*?(\d+) delivered more than once/),
    order: grab(/per-account order\s+(PASS|FAIL)\s+.*?(\d+) out of order/),
    total: Number((text.match(/no loss\s+\w+\s+(\d+) expected/) || [])[1] || 0),
    latency: (text.match(/latency\s+(PASS|FAIL)\s+(.*)/) || []).slice(1),
  };
}

function useCountUp(target) {
  const [shown, setShown] = useState(Number(target) || 0);
  const from = useRef(shown);
  useEffect(() => {
    const to = Number(target) || 0;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setShown(to); from.current = to; return; }
    const start = performance.now(); const begin = from.current;
    let frame;
    const step = (now) => {
      const t = Math.min(1, (now - start) / 700);
      const value = Math.round(begin + (to - begin) * (1 - Math.pow(1 - t, 3)));
      setShown(value); from.current = value;
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}

function Logo() {
  return <img className="logo" src="/relayguard-logo.svg" alt="" />;
}

function Guarantee({ title, check, unit, explain }) {
  const ok = check?.pass;
  return <article className={`guarantee ${check ? (ok ? 'ok' : 'bad') : 'unknown'}`}>
    <span className="seal">{check ? (ok ? '✓' : '!') : '…'}</span>
    <div>
      <strong>{check ? check.n : '—'} <em>{unit}</em></strong>
      <b>{title}</b>
      <small>{explain}</small>
    </div>
  </article>;
}

function Stat({ label, value, tone, explain, tech }) {
  const shown = useCountUp(value);
  return <article className={`stat ${tone || ''}`} title={tech}>
    <span>{label}</span>
    <strong>{value === '—' ? '—' : shown.toLocaleString()}</strong>
    <small>{explain}</small>
  </article>;
}

function App() {
  const [metrics, setMetrics] = useState({});
  const [dlq, setDlq] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [controls, setControls] = useState({ producers: [], guardrails: [] });
  const [proposals, setProposals] = useState([]);
  const [usage, setUsage] = useState({});
  const [oracle, setOracle] = useState(null);
  const [account, setAccount] = useState('');
  const [notice, setNotice] = useState('');
  const [publicDemo, setPublicDemo] = useState(false);
  const [operatorTokenRequired, setOperatorTokenRequired] = useState(false);
  const [token, setToken] = useState(linkToken);
  const [connected, setConnected] = useState(false);   // the server accepted the token
  const [operator, setOperator] = useState(localStorage.getItem('relayguard_operator') || 'operator');
  const [demoStatus, setDemoStatus] = useState({ active: false, cooldown_seconds: 0 });
  const [showAll, setShowAll] = useState(false);
  const [fresh, setFresh] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const seen = useRef(null);

  const api = (path, options) => request(path, options, token);

  async function loadOracle() {
    try {
      const response = await fetch('/api/results', { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (response.ok) setOracle(parseOracle(await response.text()));
    } catch { /* the Oracle is optional */ }
  }

  // Remember which deliveries were already animated; new ones become pulses.
  function trackFresh(items) {
    const delivered = items.filter(d => d.state === 'delivered');
    if (seen.current) {
      const added = delivered.filter(d => !seen.current.has(d.event_id));
      if (added.length) setFresh(added);
    }
    seen.current = new Set(delivered.map(d => d.event_id));
  }

  async function refresh() {
    try {
      const config = await api('/api/config');
      setPublicDemo(config.publicDemo);
      setOperatorTokenRequired(config.operatorTokenRequired);
      if (config.operatorTokenRequired && !token) return;
      const [m, d, t, c, p, u, demo] = await Promise.all([
        api('/api/metrics'), api('/api/dlq'), api('/api/deliveries'),
        api('/api/controls'), api('/api/agent/proposals'), api('/api/agent/usage'), api('/api/demo/status').catch(error => ({ active: false, cooldown_seconds: 0, error: error.message })),
      ]);
      setMetrics(m); setDlq(d.items); setDeliveries(t.items); setControls(c); setProposals(p.items); setUsage(u);
      setDemoStatus(demo); trackFresh(t.items); setLoaded(true);
      if (config.operatorTokenRequired) setConnected(true);
    } catch (error) {
      if (error.message === 'unauthorized') {
        // Stop retrying with a token the server refused, and show the form again.
        setToken(''); setConnected(false);
        return setNotice(linkToken && token === linkToken
          ? 'This sign-in link is no longer valid. Ask the team for a new one.'
          : 'That token was not accepted. Copy it again and paste it in Operator token.');
      }
      setNotice(error.message);
    }
  }

  useEffect(() => {
    refresh(); loadOracle();
    const timer = setInterval(refresh, 5000);
    const slow = setInterval(loadOracle, 30000);
    return () => { clearInterval(timer); clearInterval(slow); };
  }, [token]);

  async function replay(eventId) {
    if (!confirm(`Replay ${eventId}? The original event_id will be reused.`)) return;
    try { await api(`/api/dlq/${eventId}/replay`, { method: 'POST' }); setNotice('Replay approved and recorded'); await refresh(); }
    catch (error) { setNotice(error.message); }
  }

  async function evaluate(eventId) {
    try { await api(`/api/agent/evaluate/${eventId}`, { method: 'POST' }); setNotice('Agent proposal created'); await refresh(); }
    catch (error) { setNotice(error.message); }
  }

  async function approve(id) {
    const proposal = proposals.find(p => p.id === id);
    if (proposal?.action === 'replay' && !confirm(`Approve replay of ${proposal.event_id}? The original event_id will be reused.`)) return;
    if (proposal?.action === 'discard' && !confirm(`Discard ${proposal.event_id}? This closes the DLQ item.`)) return;
    try { await api(`/api/agent/proposals/${id}/approve`, { method: 'POST' }); setNotice(proposal?.action === 'replay' ? 'Replay approved and queued for the delivery worker' : 'Proposal approved'); await refresh(); }
    catch (error) { setNotice(error.message); }
  }

  async function updateProducer(producer, patch) {
    try { await api(`/api/controls/producers/${encodeURIComponent(producer)}`, { method: 'PUT', body: JSON.stringify(patch) }); await refresh(); }
    catch (error) { setNotice(error.message); }
  }

  async function searchTimeline(event) {
    event.preventDefault();
    try { const data = await api(`/api/deliveries${account ? `?account=${encodeURIComponent(account)}` : ''}`); setDeliveries(data.items); }
    catch (error) { setNotice(error.message); }
  }

  async function runDemo() {
    try {
      const result = await api('/api/demo/run', { method: 'POST' });
      setNotice(`Test started: up to ${result.max_events} messages (${result.status}).`);
      await refresh();
    } catch (error) { setNotice(error.message); }
  }

  const inFlight = (metrics.pending || 0) + (metrics.retrying || 0);
  const health = !loaded ? ['wait', 'Connecting…']
    : dlq.length ? ['warn', dlq.length === 1 ? '1 message needs attention' : `${dlq.length} messages need attention`]
    : metrics.retrying ? ['warn', 'Retrying some deliveries']
    : ['ok', 'All systems delivering'];
  const recent = [...deliveries].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  const rows = showAll ? recent : recent.slice(0, 25);
  const fullPath = demoStatus.target === 'iggy';
  const p99 = metrics.p99_latency_ms;

  return <main>
    <header className="topbar">
      <div className="brand">
        <Logo />
        <div><b>RelayGuard</b><span>Reliable notifications, guaranteed.</span></div>
      </div>
      <div className="operator">
        <span className={`health ${health[0]}`}><i />{health[1]}</span>
        {operatorTokenRequired && connected && token
          ? <span className="signed-in"><i>✓</i>Connected as <b>{operator}</b>
              {/* The token lives only in this page, so a reload signs out. */}
              <button type="button" className="link" onClick={() => window.location.reload()}>Sign out</button></span>
          : <>
            {!publicDemo && <label>Operator <input value={operator} onChange={e => { setOperator(e.target.value); localStorage.setItem('relayguard_operator', e.target.value); }} /></label>}
            {operatorTokenRequired && <form onSubmit={event => {
              event.preventDefault();
              setToken(new FormData(event.currentTarget).get('token'));
              event.currentTarget.reset();
              setNotice('');
            }}>
              <input name="token" type="password" required aria-label="Operator token" placeholder="Operator token" />
              <button className="primary" type="submit">Connect</button>
            </form>}
          </>}
      </div>
    </header>

    {notice && <div className="notice"><span>{notice}</span><button onClick={() => setNotice('')}>Dismiss</button></div>}

    <section className="hero">
      <div className="hero-copy">
        <p className="eyebrow">Live · watching every notification</p>
        <h1>Every message arrives. <span>Once. In order.</span></h1>
        <p className="lede">Even when an SMS or email provider goes down. Each pulse below is a real notification moving through the system right now.</p>
      </div>
      <RelayLine deliveredEvents={fresh} dlqCount={dlq.length} rejectCount={metrics.ingest_rejections} live={fresh.length > 0} />
    </section>

    <section className="guarantees" aria-label="Guarantees checked by the independent Oracle">
      <Guarantee title="Lost" unit="messages" check={oracle?.lost} explain={oracle ? `${oracle.total.toLocaleString()} sent, every one accounted for` : 'Checked by the independent Oracle'} />
      <Guarantee title="Duplicates" unit="sent twice" check={oracle?.duplicates} explain="No customer gets the same message twice" />
      <Guarantee title="Out of order" unit="messages" check={oracle?.order} explain="Each customer's messages arrive in the order sent" />
      <a className="oracle-link" href="/api/results" target="_blank" rel="noopener">Full Oracle report →
        {oracle?.latency?.length ? <small>Speed target: {oracle.latency[0] === 'PASS' ? 'met' : 'not met yet'} ({oracle.latency[1]})</small> : null}
      </a>
    </section>

    {publicDemo && <section className="panel try">
      <div>
        <p className="eyebrow">Try it yourself</p>
        <h2>Send 3 test messages</h2>
        <p>{fullPath
          ? 'They travel the full path (queue → worker → provider). Watch the pulses and the Delivered count.'
          : 'They go straight to the SMS provider to check it is up (the counts below stay the same).'} Then it rests for 30 seconds. Nothing here can change or delete data.</p>
        {fullPath && <p className="hint">Each click sends 3 new messages, then sends the same 3 again, like an app retrying. Watch “Delivered” go up by 3 while the repeats are refused and “Blocked at the door” goes up by 3. That is the duplicate protection.</p>}
        {demoStatus.last_result && <small className="last">Last test: {demoStatus.last_error || `${demoStatus.last_result.acked || demoStatus.last_result.accepted || 0} of ${demoStatus.last_result.events} accepted${demoStatus.last_result.repeated ? `, ${demoStatus.last_result.repeated} repeats sent` : ''}`}</small>}
      </div>
      <div className="try-actions">
        <button className="cta" disabled={demoStatus.active || demoStatus.cooldown_seconds > 0} onClick={runDemo}>
          {demoStatus.active ? 'Sending…' : demoStatus.cooldown_seconds > 0 ? `Ready again in ${demoStatus.cooldown_seconds}s` : 'Send test messages'}
        </button>
        <button className="ghost" onClick={refresh}>Refresh</button>
      </div>
    </section>}

    <section className="stats">
      <Stat label="Delivered" value={metrics.delivered ?? '—'} tone="green" explain="Reached the customer" tech="deliveries.state = delivered" />
      <Stat label="On the way" value={loaded ? inFlight : '—'} tone="blue" explain="Queued or retrying automatically" tech="pending + retrying" />
      <Stat label="Waiting for a human" value={metrics.dlq ?? '—'} tone="red" explain="Gave up after retries; an operator decides" tech="dead-letter queue" />
      <Stat label="Blocked at the door" value={metrics.ingest_rejections ?? '—'} explain="Duplicates or invalid requests, refused before entry" tech="ingest rejections" />
      <article className="stat" title="p99 provider latency, last 15 minutes">
        <span>Provider speed</span>
        <strong>{!loaded ? '—' : p99 ? `${p99.toLocaleString()} ms` : 'Idle'}</strong>
        <small>{p99 ? 'Slowest 1% of provider replies, last 15 min' : 'No provider calls in the last 15 min'}</small>
      </article>
    </section>

    <section className="grid">
      <article className="panel attention">
        <div className="panel-head"><div><p className="eyebrow">Recovery</p><h2>Needs attention</h2><span className="sub">Messages that failed every retry. Nothing is dropped: they wait here until a person replays or closes them.</span></div><span className={`count ${dlq.length ? 'on' : ''}`}>{dlq.length}</span></div>
        <div className="table-wrap">
          <table><thead><tr><th>Message</th><th>Why it failed</th><th>Tries</th><th>Since</th>{!publicDemo && <th></th>}</tr></thead>
            <tbody>{dlq.map(item => <tr key={item.event_id}>
              <td><code title={item.event_id}>{item.event_id.slice(0, 8)}</code><small>{item.account_id} · #{item.sequence}</small>
                {!publicDemo && Number(item.agent_evaluations) > 0 && <small>
                  AI cost so far {dollars(item.agent_cost_usd)} {item.agent_usage_uncertain ? '(estimate, includes unconfirmed usage)' : '(estimate)'}
                </small>}
              </td>
              <td>{item.reason}</td><td>
                <details className="attempt-details">
                  <summary>{item.attempts.length} {item.attempts.length === 1 ? 'try' : 'tries'}</summary>
                  {item.attempts.map(attempt => <div className="attempt-entry" key={attempt.attempt}>
                    <b>#{attempt.attempt} · {words(CHANNEL_WORDS, attempt.channel)} via {words(PROVIDER_WORDS, attempt.provider)}</b>
                    <span>{attempt.succeeded ? 'Succeeded' : 'Failed'}{attempt.latency_ms != null ? ` · ${attempt.latency_ms} ms` : ''}</span>
                    {attempt.error && <span>{attempt.error}</span>}
                  </div>)}
                </details>
              </td>
              <td>{ago(item.dead_lettered_at)}</td>
              {!publicDemo && <td className="actions">
                <button className="ghost" disabled={!!item.replayed_at || !!item.replay_status || item.state !== 'dead_lettered'} onClick={() => evaluate(item.event_id)}>Ask AI</button>
                <button className="primary" disabled={!!item.replayed_at || !!item.replay_status} onClick={() => replay(item.event_id)}>{item.replayed_at ? 'Replayed' : item.replay_status || 'Replay'}</button>
                {item.replay_status && <small>Replay {item.replay_status}: {item.replay_reason}</small>}
              </td>}
            </tr>)}</tbody>
          </table>
          {!dlq.length && <div className="empty"><span>✓</span>Nothing needs attention. Every message got through.</div>}
        </div>
      </article>

      {!publicDemo && <aside className="panel controls-panel">
        <div className="panel-head"><div><p className="eyebrow">Guardrails</p><h2>Senders</h2><span className="sub">Pause a sender that misbehaves.</span></div></div>
        {controls.producers.map(p => <div className="producer" key={p.producer}>
          <div><b>{p.producer}</b><span>up to {p.max_per_minute} / minute</span></div>
          <button className={p.enabled ? 'switch on' : 'switch'} onClick={() => updateProducer(p.producer, { enabled: !p.enabled, max_per_minute: p.max_per_minute })} aria-label={`${p.enabled ? 'Pause' : 'Resume'} ${p.producer}`}><i /></button>
        </div>)}
      </aside>}
    </section>

    {!publicDemo && <section className="panel proposals-panel">
      <div className="panel-head"><div><p className="eyebrow">Human in the loop</p><h2>AI assistant suggestions</h2>
        <span className="sub">The AI reads a failed message and suggests replay or close. Nothing happens until a person approves.</span>
        <small>Today (UTC) · {Number(usage.input_tokens || 0) + Number(usage.output_tokens || 0)} tokens · {dollars(usage.cost_usd)} estimated ·
          budget {usage.budget_tokens ?? 0}/{usage.daily_budget ?? '—'} tokens
          {usage.daily_usd_budget != null && <> · {dollars(Number(usage.cost_usd) + Number(usage.reserved_usd))}/{dollars(usage.daily_usd_budget)}</>}
        </small>
      </div></div>
      {!proposals.length ? <div className="empty">No suggestions yet. Click “Ask AI” on a message that needs attention.</div> : proposals.map(p => <div className="proposal" key={p.id}>
        <div><span className={`action ${p.action}`}>{p.action}</span><code>{p.event_id?.slice(0, 8)}</code><small>Prompt {p.prompt_version} · {p.model} · {p.input_tokens} in / {p.output_tokens} out · {dollars(p.cost_usd)} {p.usage_uncertain ? 'estimated upper bound' : 'estimated'} · {p.source}</small></div>
        <p>{p.rationale}<small>Risk: {p.risk}</small>{p.replay_status && <small>Replay {p.replay_status}: {p.replay_reason}<br />{p.replay_workflow_id}</small>}</p>
        {p.approved == null ? <button className="primary" onClick={() => approve(p.id)}>Approve</button> : <span className="decision">{p.approved ? `Approved by ${p.approved_by}` : 'Rejected'}</span>}
      </div>)}
    </section>}

    <section className="panel timeline-panel">
      <div className="panel-head"><div><p className="eyebrow">Trace</p><h2>Recent deliveries</h2><span className="sub">Newest first. Each customer's numbers always go up in order.</span></div>
        <form onSubmit={searchTimeline}><input aria-label="Customer ID" placeholder="Filter by customer ID" value={account} onChange={e => setAccount(e.target.value)} /><button>Filter</button></form>
      </div>
      <div className="table-wrap"><table><thead><tr><th>Customer</th><th>#</th><th>Status</th><th>Sent as</th><th>Tries</th><th>When</th></tr></thead>
        <tbody>{rows.map(d => <tr key={d.event_id}>
          <td><span className="acct">{d.account_id}</span><small title={d.event_id}>{d.event_id.slice(0, 8)}</small></td>
          <td className="seq">{d.sequence}</td>
          <td><span className={`state ${d.state}`} title={d.state}>{words(STATE_WORDS, d.state)}</span></td>
          <td>{words(CHANNEL_WORDS, d.channel)}<small>{d.provider ? `via ${words(PROVIDER_WORDS, d.provider)}` : ''}</small></td>
          <td>{d.attempts}</td><td title={new Date(d.updated_at).toLocaleString()}>{ago(d.updated_at)}</td></tr>)}</tbody>
      </table>
      {!rows.length && <div className="empty">No deliveries yet.</div>}
      {recent.length > 25 && <button className="more" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show latest 25' : `Show all ${recent.length}`}</button>}
      </div>
    </section>

    <footer className="footer">
      <div><Logo /><b>RelayGuard</b><span>Exactly-once, in-order notifications with automatic failover.</span></div>
      <nav>
        <a href="/jaeger/" target="_blank" rel="noopener">Traces (Jaeger)</a>
        <a href="/api/results" target="_blank" rel="noopener">Oracle report</a>
        <span>CMPE 273 · San José State University</span>
      </nav>
    </footer>
  </main>;
}

function LandingPage() {
  return <main className="landing-page">
    <header className="landing-nav">
      <a className="landing-brand" href="/" aria-label="RelayGuard home">
        <span className="brandmark">RG</span>
        <span><b>RelayGuard</b><small>Reliable notification delivery</small></span>
      </a>
      <a className="nav-cta" href="/console">Open ops console <span aria-hidden="true">↗</span></a>
    </header>

    <section className="landing-hero">
      <span className="eyebrow">NOTIFICATION DELIVERY, UNDER CONTROL</span>
      <h1>Messages<br /><em>in motion.</em></h1>
      <p>Track each message from intake to delivery, and respond to failures with clear status and guarded recovery.</p>
      <a className="hero-primary" href="/console">Open ops console <span aria-hidden="true">→</span></a>
    </section>

    <section className="landing-overview" aria-labelledby="overview-title">
      <div className="overview-heading">
        <span className="eyebrow">A QUICK OVERVIEW</span>
        <h2 id="overview-title">One reliable path from event to customer.</h2>
        <p>RelayGuard connects producers to delivery providers, with durable processing and clear recovery at every step.</p>
      </div>
      <ol className="overview-flow">
        <li><span className="flow-number">01</span><b>Receive</b><span>Java, Python and Ruby producers publish a shared event contract.</span></li>
        <li><span className="flow-number">02</span><b>Buffer &amp; order</b><span>Iggy and Kafka keep events durable and ordered by customer.</span></li>
        <li><span className="flow-number">03</span><b>Deliver &amp; recover</b><span>Temporal retries failures and can fail over across providers.</span></li>
        <li><span className="flow-number">04</span><b>See the outcome</b><span>The Ops Console tracks delivery; failed messages wait for review.</span></li>
      </ol>
      <p className="overview-note">Idempotency helps prevent duplicate sends. The independent Oracle checks delivery, duplicates and ordering.</p>
    </section>

    <section className="landing-benefits" aria-label="RelayGuard capabilities">
      <div><b>In order</b><span>Per-account sequencing</span></div>
      <div><b>In view</b><span>Delivery status and attempts</span></div>
      <div><b>In control</b><span>Guarded failure recovery</span></div>
    </section>

    {/* <footer className="landing-footer"><span>RelayGuard</span><a href="/console">Ops console <span aria-hidden="true">↗</span></a></footer> */}
  </main>;
}

const isConsoleRoute = window.location.pathname === '/console' || window.location.pathname.startsWith('/console/');
document.title = isConsoleRoute ? 'RelayGuard Ops Console' : 'RelayGuard — Reliable notification delivery';
createRoot(document.getElementById('root')).render(isConsoleRoute ? <App /> : <LandingPage />);
