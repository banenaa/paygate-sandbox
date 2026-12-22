/**
 * A callback has to be what the provider would have sent.
 *
 * Three ways it was not. A callback sent twice named two different approvals,
 * so a handler that correctly ignores a repeat failed the test written to
 * prove it does. A custom payload skipped URL_REWRITE_RULES, so replaying a
 * live payload, the reason the rules exist, went to the live host. And a
 * failed Omise charge arrived as an event Omise does not have, with no reason.
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSandbox, postJson, adminHeaders, uniqueInvoice } from './helpers.js';

describe('faithful callbacks', () => {
  let sandbox;

  before(async () => {
    // `live.invalid` never resolves, so only a rewritten callback can arrive.
    sandbox = await startSandbox({ URL_REWRITE_RULES: 'live.invalid=>127.0.0.1' });
  });

  after(async () => {
    await sandbox?.stop();
  });

  const inbox = async () => {
    const { body } = await postJson(`${sandbox.baseUrl}/api/inspect`, {});
    const url = `${sandbox.baseUrl}/api/inspect/${body.sessionId}`;
    return {
      url,
      received: async () => (await (await fetch(url)).json()).captures.map(c => c.body)
    };
  };

  const admin = (invoiceNo, action, body) =>
    postJson(`${sandbox.baseUrl}/api/admin/payments/${invoiceNo}/${action}`, body, adminHeaders());

  const payment2c2p = async backendReturnUrl => {
    const invoiceNo = uniqueInvoice();
    await postJson(`${sandbox.baseUrl}/api/2c2p/token`, { invoiceNo, amount: 100, backendReturnUrl });
    return invoiceNo;
  };

  const chargeOmise = async url => {
    const invoiceNo = uniqueInvoice();
    const { body } = await postJson(`${sandbox.baseUrl}/api/omise/charges`, {
      amount: 10050, currency: 'thb', webhook_endpoints: [url], metadata: { invoiceNo, order: 'A-1' }
    });
    return { invoiceNo, charge: body };
  };

  const success = { status: 'success', respCode: '0000', delayAfter: 0 };

  test('2C2P: a repeat is the same callback, and an inquiry names the same approval', async () => {
    const { url, received } = await inbox();
    const invoiceNo = await payment2c2p(url);

    await admin(invoiceNo, 'callback', { sequence: [success, success] });
    await admin(invoiceNo, 'status', { status: 'success' });
    await admin(invoiceNo, 'callback', {});

    const [first, second, afterSettling] = (await received()).map(b => b.payload);
    assert.match(first.referenceNo, /^REF\d{7}$/);
    assert.match(first.approvalCode, /^\d{6}$/);
    assert.deepEqual(second, first);
    assert.equal(afterSettling.approvalCode, first.approvalCode);

    const inquiry = await postJson(`${sandbox.baseUrl}/api/2c2p/inquiry`, { invoiceNo });
    assert.equal(inquiry.body.referenceNo, first.referenceNo);
    assert.equal(inquiry.body.approvalCode, first.approvalCode);
  });

  test('2C2P: two payments do not share an approval', async () => {
    const { url, received } = await inbox();
    for (const invoiceNo of [await payment2c2p(url), await payment2c2p(url)]) {
      await admin(invoiceNo, 'callback', { sequence: [success] });
    }
    const [a, b] = (await received()).map(x => x.payload);
    assert.notEqual(a.referenceNo, b.referenceNo);
    assert.notEqual(a.approvalCode, b.approvalCode);
  });

  test('Omise: a repeat is the same event, and another outcome is another event', async () => {
    const { url, received } = await inbox();
    const { invoiceNo } = await chargeOmise(url);
    await admin(invoiceNo, 'callback', {
      sequence: [success, success, { status: 'failed', respCode: '4051', delayAfter: 0 }]
    });

    const [first, second, third] = await received();
    assert.match(first.id, /^evnt_test_[0-9a-f]{19}$/);
    assert.deepEqual(second, first);
    assert.notEqual(third.id, first.id);
  });

  test('Omise: a failed charge is an event Omise defines, and says why it failed', async () => {
    const { url, received } = await inbox();
    const { invoiceNo, charge } = await chargeOmise(url);
    assert.equal(charge.failure_code, null);

    for (const respCode of ['4051', 'insufficient_fund', '9035']) {
      await admin(invoiceNo, 'callback', { sequence: [{ status: 'failed', respCode, delayAfter: 0 }] });
    }
    const events = await received();
    assert.deepEqual(events.map(e => e.key), Array(3).fill('charge.complete'));
    assert.deepEqual(events.map(e => e.data.status), Array(3).fill('failed'));
    assert.deepEqual(events.map(e => e.data.failure_code), ['insufficient_fund', 'insufficient_fund', 'failed_processing']);
    assert.ok(events.every(e => e.data.failure_message));
  });

  test('Omise: the charge a webhook announces is the charge a retrieval returns', async () => {
    const { url, received } = await inbox();
    const { invoiceNo, charge } = await chargeOmise(url);
    await admin(invoiceNo, 'status', { status: 'failed', respCode: '4054' });
    await admin(invoiceNo, 'callback', {});

    const [event] = await received();
    const retrieved = await (await fetch(`${sandbox.baseUrl}/api/omise/charges/${charge.id}`)).json();
    assert.equal(retrieved.failure_code, 'expired_card');
    assert.deepEqual(event.data, retrieved);
  });

  test('every kind of callback goes where URL_REWRITE_RULES send it, and is recorded there', async () => {
    const { url, received } = await inbox();
    const invoiceNo = await payment2c2p('https://unused.example/hook');
    const callbackUrl = url.replace('127.0.0.1', 'live.invalid');

    for (const body of [
      {},
      { sequence: [success] },
      { customPayload: { invoiceNo, amount: '100.00' } }
    ]) {
      await admin(invoiceNo, 'callback', { ...body, callbackUrl });
    }

    assert.equal((await received()).length, 3);
    const { payment } = await (
      await fetch(`${sandbox.baseUrl}/api/admin/payments/${invoiceNo}`, { headers: adminHeaders() })
    ).json();
    assert.deepEqual(payment.callbackHistory.map(entry => entry.url), [url, url, url]);
  });

  test('custom fields travel with a single callback as they do with a sequence', async () => {
    const { url, received } = await inbox();
    const invoiceNo = await payment2c2p(url);
    const { invoiceNo: omiseInvoice } = await chargeOmise(url);
    const customFields = { orderRef: 'ORD-42', respCode: '0000' };

    await admin(invoiceNo, 'callback', { customFields });
    await admin(omiseInvoice, 'callback', { customFields });

    const [plain, event] = await received();
    assert.equal(plain.payload.orderRef, 'ORD-42');
    assert.equal(plain.payload.respCode, '2001', 'a reserved field was overwritten');
    assert.equal(event.data.metadata.orderRef, 'ORD-42');
    assert.equal(event.data.metadata.order, 'A-1');
  });
});
