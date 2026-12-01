'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const database = process.env.AGENT_TEST_DATABASE_URL;
test('PostgreSQL migrations, concurrent budget, evaluate API and approval boundary', { skip: !database }, async () => {
  if (new URL(database).pathname !== '/relayguard_agent_test') throw new Error('Requires dedicated relayguard_agent_test database');
  process.env.DATABASE_URL = database;
  process.env.REPLAY_DAILY_CAP = '2';
  process.env.AGENT_PROVIDER = 'gemini';
  process.env.AGENT_PROMPT_VERSION = 'dlq-v2';
  process.env.AGENT_MODEL = 'gemini-3.5-flash-lite';
  process.env.GEMINI_API_KEY = 'test-only';
  process.env.AGENT_INPUT_USD_PER_MILLION = '0.40';
  process.env.AGENT_OUTPUT_USD_PER_MILLION = '1.60';
  process.env.AGENT_DAILY_USD_BUDGET = '0.01';
  const { app, pool } = require('../server');
  const agent = require('../agent');
  const nativeFetch = global.fetch;
  let server;
  try {
    for (const file of ['001_schema.sql', '002_sequence_range.sql', '003_ingest_recovery.sql',
      '004_ingest_rejection_identity.sql', '005_delivery_replay.sql', '005_ops_console.sql', '006_agent_harness.sql',
      '007_replay_dispatch.sql', '008_dlq_discard.sql', '009_agent_economics.sql', '009_agent_economics.sql']) {
      await pool.query(fs.readFileSync(path.join(__dirname, '../../../infra/postgres/init', file), 'utf8'));
    }
    // Upgrade is idempotent on existing Lane 4 databases.
    await pool.query(fs.readFileSync(path.join(__dirname, '../../../infra/postgres/init/006_agent_harness.sql'), 'utf8'));
    const budget = agent.accounting(pool);
    const tickets = await Promise.all(Array.from({ length: 20 }, () => budget.reserve(100, 500)));
    assert.equal(tickets.filter(Boolean).length, 5);
    await pool.query('DELETE FROM agent_daily_usage');
    const paidTickets = (await Promise.all(Array.from({ length: 20 }, () =>
      budget.reserve(100, 10000, 0.0021, 0.01)))).filter(Boolean);
    assert.equal(paidTickets.length, 4);
    await budget.settle(paidTickets[0], 100, 50, 40, 10, 0.0001, 0.0021);
    assert.ok(await budget.reserve(100, 10000, 0.0021, 0.01));
    assert.equal(await budget.reserve(100, 10000, 0.0021, 0.01), undefined);
    await pool.query('DELETE FROM agent_daily_usage');
    const id = '00000000-0000-4000-8000-000000000019';
    await pool.query(`INSERT INTO ingested_events(event_id,account_id,sequence,producer,payload_sha256)
      VALUES($1,'secret-account',1,'test',decode(repeat('00',32),'hex'))`, [id]);
    await pool.query(`INSERT INTO deliveries(event_id,account_id,sequence,priority,state) VALUES($1,'secret-account',1,2,'dead_lettered')`, [id]);
    await pool.query(`INSERT INTO dead_letters(event_id,reason) VALUES($1,'poison_after_fix')`, [id]);
    await pool.query(`INSERT INTO delivery_attempts(event_id,attempt,channel,provider,succeeded,error)
      VALUES($1,1,'sms','sms_primary',false,'rejected')`, [id]);
    let calls = 0;
    global.fetch = async (url, options) => {
      calls++;
      assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
      const body = JSON.parse(options.body);
      assert.equal(body.messages[0].role, 'system');
      assert.ok(body.messages[0].content.includes('dlq-v2'));
      assert.ok(!options.body.includes('secret-account'));
      assert.ok(!options.body.includes(id));
      return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: {
        content: JSON.stringify({ action: 'replay', rationale: 'Fixed; human approval required.', risk: 'medium' }) } }],
        usage: { prompt_tokens: 300, completion_tokens: 40 } }) };
    };
    server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    const response = await nativeFetch(`${base}/api/agent/evaluate/${id}`, { method: 'POST' });
    assert.equal(response.status, 201);
    const proposal = await response.json();
    assert.equal(proposal.model, 'gemini-3.5-flash-lite'); assert.equal(proposal.prompt_version, 'dlq-v2');
    assert.equal(Number(proposal.input_tokens), 300); assert.equal(Number(proposal.output_tokens), 40);
    assert.equal(proposal.approved, null); assert.equal(calls, 1);
    assert.equal((await nativeFetch(`${base}/api/agent/evaluate/${id}`, { method: 'POST' })).status, 201);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM replay_requests')).rows[0].n, 0);
    const usage = await (await nativeFetch(`${base}/api/agent/usage`)).json();
    assert.equal(Number(usage.budget_tokens), 680);
    assert.equal(Number(usage.cost_usd), 0.000368);
    assert.equal(Number(usage.reserved_usd), 0);
    assert.equal(usage.daily_usd_budget, 0.01);
    const openItems = await (await nativeFetch(`${base}/api/dlq`)).json();
    const item = openItems.items.find(item => item.event_id === id);
    assert.equal(Number(item.agent_evaluations), 2);
    assert.equal(Number(item.agent_cost_usd), 0.000368);
    assert.equal(item.agent_usage_uncertain, false);
    const listed = await (await nativeFetch(`${base}/api/agent/proposals`)).json();
    assert.equal(listed.items[0].model, 'gemini-3.5-flash-lite');
    const hold = await budget.reserve(1, 100000, 0.009, 0.01);
    assert.ok(hold);
    const exhausted = await nativeFetch(`${base}/api/agent/evaluate/${id}`, { method: 'POST' });
    assert.equal(exhausted.status, 201);
    assert.equal((await exhausted.json()).source, 'budget_exhausted');
    assert.equal(calls, 2);
    await budget.settle(hold, 1, 0, 0, 0, 0, 0.009);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM ops_audit WHERE action='agent_proposal_created'")).rows[0].n, 3);
    // Queueing must retain the version that produced the proposal, not the current default.
    await pool.query("UPDATE agent_proposals SET prompt_version='dlq-v1' WHERE id=$1", [proposal.id]);
    const approved = await nativeFetch(`${base}/api/agent/proposals/${proposal.id}/approve`, { method: 'POST' });
    assert.equal(approved.status, 200);
    assert.equal((await approved.json()).replay_status, 'approved');
    const queued = (await pool.query('SELECT status, prompt_version FROM replay_requests')).rows;
    assert.deepEqual(queued, [{ status: 'approved', prompt_version: 'dlq-v1' }]);
    assert.equal((await nativeFetch(`${base}/api/agent/proposals/${proposal.id}/approve`, { method: 'POST' })).status, 409);
    assert.equal((await nativeFetch(`${base}/api/dlq/${id}/replay`, { method: 'POST' })).status, 409);
    assert.equal((await nativeFetch(`${base}/api/agent/evaluate/${id}`, { method: 'POST' })).status, 404);
    assert.equal(calls, 2);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM ops_audit WHERE action='replay_approved'")).rows[0].n, 1);
    const seed = async (id, expired = false) => {
      const account = `test-${id}`;
      await pool.query(`INSERT INTO ingested_events(event_id,account_id,sequence,producer,payload_sha256)
        VALUES($1,$2,1,'test',decode(repeat('00',32),'hex'))`, [id,account]);
      await pool.query(`INSERT INTO deliveries(event_id,account_id,sequence,priority,state,expires_at)
        VALUES($1,$2,1,2,'dead_lettered',CASE WHEN $3 THEN now()-interval '1 second' ELSE NULL END)`, [id,account,expired]);
      await pool.query("INSERT INTO dead_letters(event_id,reason) VALUES($1,'poison')", [id]);
    };
    const expired = '00000000-0000-4000-8000-000000000020';
    await seed(expired, true);
    const expiredProposal = (await pool.query(`INSERT INTO agent_proposals(event_id,action,rationale,prompt_version)
      VALUES($1,'replay','test','dlq-v2') RETURNING id`, [expired])).rows[0];
    assert.equal((await nativeFetch(`${base}/api/agent/proposals/${expiredProposal.id}/approve`, { method: 'POST' })).status, 422);
    assert.equal((await pool.query('SELECT approved FROM agent_proposals WHERE id=$1', [expiredProposal.id])).rows[0].approved, null);
    assert.equal((await nativeFetch(`${base}/api/dlq/${expired}/replay`, { method: 'POST' })).status, 422);
    const escalation = (await pool.query(`INSERT INTO agent_proposals(event_id,action,rationale,prompt_version)
      VALUES($1,'escalate','test','dlq-v2') RETURNING id`, [expired])).rows[0];
    assert.equal((await nativeFetch(`${base}/api/agent/proposals/${escalation.id}/approve`, { method: 'POST' })).status, 200);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM replay_requests')).rows[0].n, 1);
    // An approved discard removes the item from the DLQ list and blocks any later replay.
    const doomed = '00000000-0000-4000-8000-000000000024';
    await seed(doomed);
    const discardProposal = (await pool.query(`INSERT INTO agent_proposals(event_id,action,rationale,prompt_version)
      VALUES($1,'discard','test','dlq-v2') RETURNING id`, [doomed])).rows[0];
    const discarded = await nativeFetch(`${base}/api/agent/proposals/${discardProposal.id}/approve`, { method: 'POST' });
    assert.equal(discarded.status, 200);
    assert.equal((await discarded.json()).discarded, true);
    assert.ok((await pool.query('SELECT discarded_at FROM dead_letters WHERE event_id=$1', [doomed])).rows[0].discarded_at);
    const dlq = await (await nativeFetch(`${base}/api/dlq`)).json();
    assert.ok(!dlq.items.some(item => item.event_id === doomed));
    assert.equal((await nativeFetch(`${base}/api/dlq/${doomed}/replay`, { method: 'POST' })).status, 409);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM ops_audit WHERE action='dlq_discarded'")).rows[0].n, 1);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM replay_requests')).rows[0].n, 1);
    // Three concurrent approvals compete for the one remaining daily allowance.
    const ids = ['00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000022', '00000000-0000-4000-8000-000000000023'];
    for (const nextID of ids) await seed(nextID);
    const statuses = await Promise.all(ids.map(async id => (await nativeFetch(`${base}/api/dlq/${id}/replay`, { method: 'POST' })).status));
    assert.equal(statuses.filter(s => s === 202).length, 1);
    assert.equal(statuses.filter(s => s === 429).length, 2);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM replay_requests')).rows[0].n, 2);

  } finally {
    global.fetch = nativeFetch;
    if (server) await new Promise(resolve => server.close(resolve));
    await pool.end();
  }
});
