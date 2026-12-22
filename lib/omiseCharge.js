/**
 * The Omise charge object and the webhook event that carries it.
 *
 * There were three copies of the charge: one for creating it, one for
 * retrieving it and one inside the webhook. They had drifted (the webhook's
 * had fields the other two lacked), and all three said `failure_code: null`
 * for a charge that had failed. One builder, so the charge a webhook announces
 * is the charge a retrieval returns.
 */

import { createHash } from 'node:crypto';
import { rewriteUrl, omiseAuthorizeUri } from './urlUtils.js';

const CHARGE_STATUS = {
  pending: 'pending',
  success: 'successful',
  failed: 'failed',
  cancelled: 'reversed',
  expired: 'expired'
};

/**
 * Omise's documented events (https://docs.omise.co/api-webhooks). There is no
 * event for a failed charge, and the documentation does not say which one a
 * failure arrives as. This sandbox uses `charge.complete`, the event for a
 * charge that has reached its outcome, with `data.status` saying which one.
 * It used to send `charge.failure`, which Omise does not define.
 */
const EVENT_KEY = {
  pending: 'charge.create',
  success: 'charge.complete',
  failed: 'charge.complete',
  cancelled: 'charge.reverse',
  expired: 'charge.expire'
};

/** Omise's documented failure codes (https://docs.omise.co/charges-api). */
const FAILURES = {
  insufficient_fund: 'insufficient funds in the account or the card has reached the credit limit',
  insufficient_balance: 'insufficient funds in the account or the card has reached the credit limit',
  payment_rejected: 'the payment was rejected by the issuer',
  payment_cancelled: 'the payment was cancelled by the payer',
  stolen_or_lost_card: 'the card was reported stolen or lost',
  expired_card: 'the card has expired',
  failed_fraud_check: 'the card was marked as fraudulent',
  invalid_account_number: 'no valid account was found for the payment method',
  timeout: 'the payment provider did not respond in time',
  failed_processing: 'the payment could not be processed'
};

/** The 2C2P decline codes a caller may settle an Omise charge with, and earlier names of this sandbox's own. */
const FAILURE_FOR = {
  4005: 'payment_rejected',
  4014: 'invalid_account_number',
  4041: 'stolen_or_lost_card',
  4043: 'stolen_or_lost_card',
  4051: 'insufficient_fund',
  4054: 'expired_card',
  5002: 'timeout',
  insufficient_funds: 'insufficient_fund',
  card_declined: 'payment_rejected',
  lost_card: 'stolen_or_lost_card',
  stolen_card: 'stolen_or_lost_card'
};

/**
 * Why a failed charge failed, in Omise's words.
 * @param {object} payment - Payment record
 * @returns {{ code: string, message: string } | null} Null unless it failed
 */
function failureOf(payment) {
  if (payment.status !== 'failed') return null;
  const given = FAILURE_FOR[payment.respCode] || payment.respCode;
  const code = Object.hasOwn(FAILURES, given) ? given : 'failed_processing';
  return { code, message: FAILURES[code] };
}

/**
 * Build the charge object for a payment.
 *
 * @param {object} payment - Payment record
 * @param {object} [request] - Request being answered, when there is one
 * @returns {object} Omise charge
 */
export function buildOmiseCharge(payment, request = null) {
  const id = payment.omiseChargeId || `chrg_test_${payment.invoiceNo}`;
  const createdAt = payment.createdAt || new Date().toISOString();
  const updatedAt = payment.updatedAt || createdAt;

  // Stored in the main unit; Omise states amounts in the smallest one.
  const amount = Math.round((payment.amount || 0) * 100);
  const currency = (payment.currencyCode || 'THB').toLowerCase();
  const feeRate = 1.0;
  const vatRate = 7.0;
  const fee = Math.round(amount * feeRate / 100);

  const expiresAt = new Date(createdAt);
  expiresAt.setDate(expiresAt.getDate() + 7);

  const paid = payment.status === 'success';
  const expired = payment.status === 'expired';
  const reversed = payment.status === 'cancelled';
  const failure = failureOf(payment);

  return {
    object: 'charge',
    id,
    location: `/charges/${id}`,
    amount,
    authorization_type: null,
    authorized_amount: paid ? amount : null,
    captured_amount: paid ? amount : null,
    acquirer_reference_number: null,
    net: amount - fee,
    fee,
    fee_vat: Math.round(fee * vatRate / 100),
    interest: 0,
    interest_vat: 0,
    funding_amount: amount,
    refunded_amount: 0,
    transaction_fees: {
      fee_flat: '0.0',
      fee_rate: feeRate.toString(),
      vat_rate: vatRate.toString()
    },
    platform_fee: { fixed: null, amount: null, percentage: null },
    currency,
    funding_currency: currency,
    ip: request?.headers?.['x-forwarded-for']?.split(',')[0]?.trim()
      || request?.headers?.['x-real-ip']
      || null,
    refunds: {
      object: 'list',
      data: [],
      limit: 20,
      offset: 0,
      total: 0,
      location: `/charges/${id}/refunds`,
      order: 'chronological',
      from: '1970-01-01T00:00:00Z',
      to: updatedAt
    },
    link: null,
    description: payment.description || null,
    metadata: payment.omiseMetadata || {},
    card: payment.omiseCard || null,
    source: payment.omiseSource || null,
    schedule: null,
    linked_account: null,
    customer: null,
    dispute: null,
    transaction: payment.tranRef || null,
    failure_code: failure?.code ?? null,
    failure_message: failure?.message ?? null,
    merchant_advice: null,
    status: CHARGE_STATUS[payment.status] || 'pending',
    authorize_uri: omiseAuthorizeUri(payment, request),
    return_uri: payment.frontendReturnUrl ? rewriteUrl(payment.frontendReturnUrl) : null,
    created_at: createdAt,
    paid_at: paid ? updatedAt : null,
    authorized_at: paid ? updatedAt : null,
    expires_at: expiresAt.toISOString(),
    expired_at: expired ? updatedAt : null,
    reversed_at: reversed ? updatedAt : null,
    multi_capture: false,
    zero_interest_installments: false,
    branch: null,
    terminal: null,
    device: null,
    authorized: paid,
    capturable: false,
    capture: true,
    disputable: paid,
    livemode: false,
    refundable: paid,
    partially_refundable: paid,
    reversed,
    reversible: false,
    voided: reversed,
    paid,
    expired,
    can_perform_void: false,
    approval_code: payment.approvalCode || null
  };
}

/**
 * Build the webhook event announcing a payment's current outcome.
 *
 * Its id comes from what it announces — the charge, the event, the outcome and
 * when the payment last changed — so announcing the same thing twice sends the
 * same event twice, which is what a duplicate delivery is. A random id made
 * every "duplicate" a new event, and a handler that correctly ignores an event
 * id it has seen treated it as a second payment.
 *
 * @param {object} payment - Payment record
 * @returns {object} Omise event
 */
export function buildOmiseEvent(payment) {
  const charge = buildOmiseCharge(payment);
  const key = EVENT_KEY[payment.status] || EVENT_KEY.pending;
  const at = payment.statusHistory?.at(-1)?.changedAt || payment.updatedAt || charge.created_at;
  const digest = createHash('sha256')
    .update(JSON.stringify([charge.id, key, charge.status, charge.failure_code, at]))
    .digest('hex');
  const id = `evnt_test_${digest.slice(0, 19)}`;

  return {
    object: 'event',
    id,
    livemode: false,
    location: `/events/${id}`,
    webhook_deliveries: [],
    data: charge,
    key,
    created_at: at,
    team_uid: 'team_mock',
    user_uid: 'acct_mock'
  };
}
