import React, { useEffect, useRef, useState } from 'react';

// The hero animation. One glowing cable through the stations a notification passes.
//  - Real pulses: one per delivery that finished since the last poll, on the path
//    of the provider that delivered it (main or backup). Driven by live data.
//  - Failover scene: a scripted loop (clearly labelled as an illustration) where the
//    main provider goes down and the pulse swerves to the backup and still arrives.
//  - Dead letters: when the count rises, a pulse drops from the worker into the tray.
//  - Rejected at ingest (e.g. the same message ID sent again): a red pulse bounces
//    off the queue, so duplicate protection is visible.
// Respects prefers-reduced-motion: no moving parts, the diagram stays readable.

const STATIONS = [
  { id: 'app', x: 70, y: 120, label: 'Your app', hint: 'asks to notify a customer' },
  { id: 'queue', x: 270, y: 120, label: 'Safe queue', hint: 'stored before anything is sent' },
  { id: 'worker', x: 470, y: 120, label: 'Worker', hint: 'in order, once per customer' },
  { id: 'primary', x: 690, y: 64, label: 'Main provider', hint: 'SMS · email · push' },
  { id: 'backup', x: 690, y: 176, label: 'Backup provider', hint: 'takes over on failure' },
  { id: 'customer', x: 920, y: 120, label: 'Customer', hint: 'gets it exactly once' },
];

const PATHS = {
  primary: 'M70 120 L470 120 C575 120 585 64 690 64 C795 64 815 120 920 120',
  backup: 'M70 120 L470 120 C575 120 585 176 690 176 C795 176 815 120 920 120',
  dlq: 'M70 120 L470 120 L470 214',
  reject: 'M70 120 L246 120 L150 120',   // bounces off the queue: a duplicate refused
};
const DURATION = 2.6; // seconds per pulse
const FAILOVER_EVERY = 20000;

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function Pulse({ route, tone, delay = 0, onDone }) {
  const motion = useRef(null);
  const dash = useRef(null);
  const head = useRef(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      head.current?.setAttribute('opacity', '1');
      motion.current?.beginElement?.();
      dash.current?.beginElement?.();
    }, delay);
    const hide = setTimeout(() => head.current?.setAttribute('opacity', '0'), delay + DURATION * 1000 - 30);
    const done = setTimeout(onDone, delay + DURATION * 1000 + 200);
    return () => { clearTimeout(timer); clearTimeout(hide); clearTimeout(done); };
  }, []);
  const id = `#rg-path-${route}`;
  return <g className={`pulse ${tone}`}>
    {/* the "whoosh": a short bright dash that rides the cable with the head */}
    <path d={PATHS[route]} pathLength="1000" className="pulse-trail" strokeDasharray="90 1910" strokeDashoffset="90">
      <animate ref={dash} attributeName="stroke-dashoffset" from="90" to="-910" dur={`${DURATION}s`} begin="indefinite" fill="remove" />
    </path>
    <circle ref={head} r="6" className="pulse-head" opacity="0">
      <animateMotion ref={motion} dur={`${DURATION}s`} begin="indefinite" fill="remove">
        <mpath href={id} />
      </animateMotion>
    </circle>
  </g>;
}

export default function RelayLine({ deliveredEvents, dlqCount, rejectCount, live }) {
  const [pulses, setPulses] = useState([]);
  const [primaryDown, setPrimaryDown] = useState(false);
  const [scene, setScene] = useState('');
  const seq = useRef(0);
  const lastDlq = useRef(null);
  const lastReject = useRef(null);
  const busy = useRef(false);   // a live caption is showing; the scripted scene waits
  const [queueHit, setQueueHit] = useState(false);
  const still = reducedMotion();

  const add = (route, tone, delay) =>
    setPulses(list => [...list.slice(-24), { key: ++seq.current, route, tone, delay }]);

  // Real deliveries -> pulses (capped so a big batch stays readable).
  useEffect(() => {
    if (still || !deliveredEvents.length) return;
    deliveredEvents.slice(0, 12).forEach((event, i) =>
      add(/secondary|backup/.test(event.provider || '') ? 'backup' : 'primary', 'live', i * 260));
  }, [deliveredEvents]);

  // New dead letters -> drop into the tray.
  useEffect(() => {
    if (lastDlq.current != null && dlqCount > lastDlq.current && !still) add('dlq', 'fail', 0);
    lastDlq.current = dlqCount;
  }, [dlqCount]);

  // New ingest rejections -> bounce off the queue.
  useEffect(() => {
    const n = Number(rejectCount);
    if (lastReject.current != null && n > lastReject.current && !still) {
      for (let i = 0; i < Math.min(n - lastReject.current, 5); i++) add('reject', 'fail', i * 300);
      busy.current = true;
      setTimeout(() => { setQueueHit(true); setScene('Same message sent again: refused, so no customer is messaged twice.'); }, 1000);
      setTimeout(() => { setQueueHit(false); setScene(''); busy.current = false; }, 5000);
    }
    lastReject.current = n;
  }, [rejectCount]);

  // Scripted failover scene, every 20 s while the tab is visible.
  useEffect(() => {
    if (still) return;
    const run = () => {
      if (document.hidden || busy.current) return;
      setScene('Main provider stops answering…');
      add('backup', 'scene', 0);
      const down = setTimeout(() => setPrimaryDown(true), DURATION * 1000 * 0.42);
      const swerve = setTimeout(() => setScene('…so RelayGuard switches to the backup. Delivered.'), DURATION * 1000 * 0.62);
      const reset = setTimeout(() => { setPrimaryDown(false); setScene(''); }, DURATION * 1000 + 1800);
      return () => { clearTimeout(down); clearTimeout(swerve); clearTimeout(reset); };
    };
    const first = setTimeout(run, 3500);
    const loop = setInterval(run, FAILOVER_EVERY);
    return () => { clearTimeout(first); clearInterval(loop); };
  }, []);

  return <div className={`relay ${still ? 'still' : ''}`}>
    <svg viewBox="0 0 1000 250" role="img" aria-label="How a notification travels: your app, safe queue, worker, main or backup provider, customer. Failed messages wait in a tray for a human.">
      <defs>
        <linearGradient id="rg-cable" x1="0" x2="1">
          <stop offset="0" stopColor="#2de2c3" stopOpacity=".35" />
          <stop offset=".6" stopColor="#5fb8ff" stopOpacity=".35" />
          <stop offset="1" stopColor="#2de2c3" stopOpacity=".55" />
        </linearGradient>
        <radialGradient id="rg-node">
          <stop offset="0" stopColor="#14324d" />
          <stop offset="1" stopColor="#0b2236" />
        </radialGradient>
        <filter id="rg-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="4" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <path id="rg-path-primary" d={PATHS.primary} />
        <path id="rg-path-backup" d={PATHS.backup} />
        <path id="rg-path-dlq" d={PATHS.dlq} />
        <path id="rg-path-reject" d={PATHS.reject} />
      </defs>

      {/* cables */}
      <path d={PATHS.primary} className={`cable ${primaryDown ? 'down' : ''}`} />
      <path d={PATHS.backup} className={`cable backup ${primaryDown ? 'hot' : ''}`} />
      <path d="M470 120 L470 205" className="cable dlq" />
      {!still && <path d={PATHS.primary} className="cable shimmer" pathLength="1000" />}

      {/* pulses */}
      <g filter="url(#rg-glow)">
        {pulses.map(p => <Pulse key={p.key} {...p} onDone={() => setPulses(list => list.filter(x => x.key !== p.key))} />)}
      </g>

      {/* stations */}
      {STATIONS.map((s, i) => {
        const down = (s.id === 'primary' && primaryDown) || (s.id === 'queue' && queueHit);
        const below = s.id === 'backup';
        return <g key={s.id} className={`station ${s.id} ${down ? 'down' : ''}`} transform={`translate(${s.x} ${s.y})`}>
          <circle r="24" className="ring" />
          <circle r="19" fill="url(#rg-node)" className="core" />
          <text className="num" y="5">{down && s.id === 'primary' ? '✕' : i < 3 ? i + 1 : i === 5 ? '✓' : '4'}</text>
          <text className="label" y={below ? 42 : -50}>{s.label}</text>
          <text className="hint" y={below ? 57 : -34}>{s.hint}</text>
        </g>;
      })}

      {/* dead-letter tray */}
      <g className={`tray ${dlqCount ? 'has' : ''}`} transform="translate(470 222)">
        <rect x={dlqCount ? -84 : -74} y="-14" width={dlqCount ? 168 : 148} height="28" rx="14" />
        <text y="5">{dlqCount ? `${dlqCount} waiting for a human` : 'Needs-attention tray'}</text>
      </g>
    </svg>
    <div className="relay-caption" aria-live="polite">
      <span className={`scene ${scene ? 'on' : ''}`}>{scene || ' '}</span>
      <span className="legend">
        <i className="dot live" /> real deliveries{live ? '' : ' (waiting for traffic)'}
        <i className="dot amber" /> failover illustration, every 20 s
      </span>
    </div>
  </div>;
}
