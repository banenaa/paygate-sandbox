/**
 * Built-in callback inspector and the guided demo scenario.
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSandbox, postJson, adminHeaders, uniqueInvoice } from './helpers.js';

describe('callback inspector', () => {
  let sandbox;

  before(async () => {
    sandbox = await startSandbox();
  });

  after(async () => {
    await sandbox?.stop();
  });

  test('mints a session and its callback URL', async () => {
    const { status, body } = await postJson(`${sandbox.baseUrl}/api/inspect`, {});

    assert.equal(status, 200);
    assert.ok(body.sessionId, 'expected a session id');
    assert.ok(body.callbackUrl.endsWith(`/api/inspect/${body.sessionId}`));
  });

  test('captures a posted callback and reads it back', async () => {
    const { body: created } = await postJson(`${sandbox.baseUrl}/api/inspect`, {});
    const sessionId = created.sessionId;

    const posted = await postJson(`${sandbox.baseUrl}/api/inspect/${sessionId}`, {
      payload: { invoiceNo: 'INV-1', respCode: '0000' }
    });
    assert.equal(posted.status, 200);
    assert.equal(posted.body.received, true);

    const response = await fetch(`${sandbox.baseUrl}/api/inspect/${sessionId}`);
    const session = await response.json();

    assert.equal(session.captures.length, 1);
    assert.equal(session.captures[0].body.payload.invoiceNo, 'INV-1');
    assert.equal(session.captures[0].method, 'POST');
  });

  test('keeps sessions separate', async () => {
    const { body: a } = await postJson(`${sandbox.baseUrl}/api/inspect`, {});
    const { body: b } = await postJson(`${sandbox.baseUrl}/api/inspect`, {});

    await postJson(`${sandbox.baseUrl}/api/inspect/${a.sessionId}`, { marker: 'a' });

    const responseB = await fetch(`${sandbox.baseUrl}/api/inspect/${b.sessionId}`);
    const sessionB = await responseB.json();
    assert.equal(sessionB.captures.length, 0, 'session B must not see session A traffic');
  });

  test('clears a session on request', async () => {
    const { body: created } = await postJson(`${sandbox.baseUrl}/api/inspect`, {});
    await postJson(`${sandbox.baseUrl}/api/inspect/${created.sessionId}`, { marker: 1 });

    await fetch(`${sandbox.baseUrl}/api/inspect/${created.sessionId}`, { method: 'DELETE' });

    const response = await fetch(`${sandbox.baseUrl}/api/inspect/${created.sessionId}`);
    const session = await response.json();
    assert.equal(session.captures.length, 0);
  });

  test('rejects a session id outside the permitted character set', async () => {
    const { status } = await postJson(`${sandbox.baseUrl}/api/inspect/..%2Fetc%2Fpasswd`, {});
    assert.equal(status, 400);
  });

  /*
   * The per-session cap counts captures, not bytes.
   *
   * Before the byte cap, one POST of a 5 MB body was stored whole — the count
   * cap does not look at size, and the comment above it claimed it stopped a
   * noisy client exhausting storage. Measured against a running server, not
   * argued from the code.
   */
  test('truncates an oversized body instead of storing it whole', async () => {
    const { body: created } = await postJson(`${sandbox.baseUrl}/api/inspect`, {});
    const sessionId = created.sessionId;

    const posted = await postJson(`${sandbox.baseUrl}/api/inspect/${sessionId}`, {
      pad: 'A'.repeat(200 * 1024)
    });
    assert.equal(posted.status, 200, 'an oversized callback is still a delivered callback');

    const response = await fetch(`${sandbox.baseUrl}/api/inspect/${sessionId}`);
    const session = await response.json();
    const [capture] = session.captures;

    assert.equal(capture.body.truncated, true);
    assert.ok(capture.body.originalBytes > 200 * 1024);
    assert.ok(
      JSON.stringify(capture.body.preview).length < 70 * 1024,
      'the stored excerpt must be bounded, not merely flagged'
    );
    assert.ok(capture.body.preview.includes('AAAA'), 'the excerpt has to be readable');
  });

  test('stores a normal callback body untouched', async () => {
    const { body: created } = await postJson(`${sandbox.baseUrl}/api/inspect`, {});

    await postJson(`${sandbox.baseUrl}/api/inspect/${created.sessionId}`, {
      payload: { invoiceNo: 'INV-SMALL', respCode: '0000' }
    });

    const response = await fetch(`${sandbox.baseUrl}/api/inspect/${created.sessionId}`);
    const session = await response.json();

    // The pair matters: truncating everything would pass the test above.
    assert.equal(session.captures[0].body.truncated, undefined);
    assert.equal(session.captures[0].body.payload.invoiceNo, 'INV-SMALL');
  });

  test('keeps only the most recent captures once the count cap is reached', async () => {
    const { body: created } = await postJson(`${sandbox.baseUrl}/api/inspect`, {});
    const sessionId = created.sessionId;

    for (let i = 0; i < 55; i += 1) {
      await postJson(`${sandbox.baseUrl}/api/inspect/${sessionId}`, { i });
    }

    const response = await fetch(`${sandbox.baseUrl}/api/inspect/${sessionId}`);
    const session = await response.json();

    assert.equal(session.captures.length, 50);
    assert.equal(session.captures[0].body.i, 5, 'the oldest five must have rolled off');
    assert.equal(session.captures[49].body.i, 54);
  });

  test('keeps every callback when many arrive at once', async () => {
    const { body: created } = await postJson(`${sandbox.baseUrl}/api/inspect`, {});
    const url = `${sandbox.baseUrl}/api/inspect/${created.sessionId}`;

    const answers = await Promise.all(
      Array.from({ length: 30 }, (_, i) => postJson(url, { i }))
    );

    const session = await (await fetch(url)).json();
    assert.deepEqual(session.captures.map(c => c.body.i).sort((a, b) => a - b), [...Array(30).keys()]);
    assert.equal(new Set(answers.map(a => a.body.count)).size, 30, 'each is told a count of its own');
  });

  test('an end-to-end callback lands in the inspector', async () => {
    const { body: created } = await postJson(`${sandbox.baseUrl}/api/inspect`, {});
    const callbackUrl = `${sandbox.baseUrl}/api/inspect/${created.sessionId}`;
    const invoiceNo = uniqueInvoice();

    await postJson(`${sandbox.baseUrl}/api/2c2p/token`, {
      invoiceNo,
      amount: 1200,
      backendReturnUrl: callbackUrl
    });

    await postJson(
      `${sandbox.baseUrl}/api/admin/payments/${invoiceNo}/callback`,
      { sequence: [{ status: 'success', respCode: '0000', delayAfter: 0 }] },
      adminHeaders()
    );

    const response = await fetch(callbackUrl);
    const session = await response.json();

    assert.equal(session.captures.length, 1);
    assert.equal(session.captures[0].body.payload.invoiceNo, invoiceNo);
    assert.equal(session.captures[0].body.payload.respCode, '0000');
  });
});

describe('guided demo', () => {
  let sandbox;

  before(async () => {
    sandbox = await startSandbox();
  });

  after(async () => {
    await sandbox?.stop();
  });

  test('seeds an empty instance and refuses to re-seed', async () => {
    const first = await postJson(`${sandbox.baseUrl}/api/demo/seed`, {});
    assert.equal(first.status, 200);
    assert.equal(first.body.seeded, true);
    assert.ok(first.body.count > 0);

    const second = await postJson(`${sandbox.baseUrl}/api/demo/seed`, {});
    assert.equal(second.body.seeded, false, 'seeding must not duplicate existing data');
  });

  /*
   * The timeline the dashboard draws from seeded data.
   *
   * `lib/demo.js` wrote `{ status, timestamp, note }` while every other writer
   * of this array wrote `{ status, respCode, respDesc, changedAt, changedBy }`.
   * The renderer reads the latter, so a seeded payment's timeline sorted on a
   * missing key (a comparator returning NaN), showed "Invalid Date" and
   * "unknown", and dropped `note` entirely — on the data a first-time visitor
   * sees before anything else.
   *
   * Asserted on the shape rather than through a browser: the renderer is the
   * consumer, and what broke was the contract between them.
   */
  test('seeded payments carry a timeline the dashboard can render', async () => {
    await postJson(`${sandbox.baseUrl}/api/demo/seed`, {});

    const response = await fetch(`${sandbox.baseUrl}/api/admin/payments?limit=50`, {
      headers: adminHeaders()
    });
    const { payments } = await response.json();
    const seeded = payments.filter((p) => p.isDemo);

    assert.ok(seeded.length > 0, 'seeding must have produced demo payments');

    for (const payment of seeded) {
      for (const entry of payment.statusHistory || []) {
        assert.ok(entry.changedAt, `${payment.invoiceNo}: a timeline entry has no changedAt`);
        assert.ok(
          !Number.isNaN(new Date(entry.changedAt).getTime()),
          `${payment.invoiceNo}: changedAt does not parse as a date`
        );
        assert.ok(entry.changedBy, `${payment.invoiceNo}: a timeline entry has no changedBy`);

        // The pair: writing changedAt while leaving the old keys behind would
        // pass everything above and leave two shapes in one array.
        assert.equal(entry.timestamp, undefined, 'the legacy `timestamp` key is still being written');
        assert.equal(entry.note, undefined, 'the legacy `note` key is still being written');
      }
    }
  });

  test('runs a payment end to end and captures its callback', async () => {
    const { status, body } = await postJson(`${sandbox.baseUrl}/api/demo/scenario`, {});

    assert.equal(status, 200);
    assert.equal(body.steps.length, 5, 'the scenario narrates five steps');
    assert.ok(body.invoiceNo.startsWith('DEMO-RUN-'));

    // The callback must actually have been delivered to the built-in inspector.
    assert.equal(body.received.length, 1, 'the scenario captures its own callback');
    assert.equal(body.received[0].body.payload.invoiceNo, body.invoiceNo);
    assert.equal(body.received[0].body.payload.respCode, '0000');
    assert.match(body.steps[3].result, /Delivered/);
  });

  test('the guided payment\'s history ends at the status it shows', async () => {
    // The scenario settled the payment without recording it, so its page
    // showed a success badge above a timeline that stopped at pending, and an
    // empty response description beside code 0000.
    const { body } = await postJson(`${sandbox.baseUrl}/api/demo/scenario`, {});

    const response = await fetch(`${sandbox.baseUrl}/api/admin/payments/${body.invoiceNo}`, {
      headers: adminHeaders()
    });
    const { payment } = await response.json();

    assert.equal(payment.status, 'success');
    assert.equal(payment.statusHistory.at(-1).status, payment.status, 'the timeline stops short of the status');
    assert.ok(payment.respDesc, 'a settled payment has no response description');
  });
});
