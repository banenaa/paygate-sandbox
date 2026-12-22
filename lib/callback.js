/**
 * Callback Service
 * 
 * Handles sending payment callbacks/webhooks to merchant backends.
 * Supports both 2C2P and Omise payment providers with automatic detection.
 * 
 * Features:
 * - Auto-detects provider from payment record
 * - Supports callback sequences with delays
 * - Tracks callback history with response times
 * - Handles duplicate callbacks for testing idempotency
 * 
 * @module callback
 */

import { getPayment, appendCallbackHistory } from './storage.js';
import { approvalCodeOf, referenceNoOf } from './tokenGenerator.js';
import { shouldDuplicateCallback } from './simulation.js';
import { logCallback } from './logger.js';
import { rewriteUrl } from './urlUtils.js';
import { buildOmiseEvent } from './omiseCharge.js';
import { assertCallbackTargetAllowed, BlockedCallbackUrlError } from './urlGuard.js';
import { 
  STATUS_TO_RESP_CODE, 
  STATUS_TO_RESP_DESC,
  RESP_CODES,
  getRespCodeForStatus,
  getRespDesc
} from './constants.js';

/**
 * Send callback to merchant's backend
 * @param {string} invoiceNo - Invoice number
 * @param {object} options - Additional options
 * @returns {object} Callback result
 */
export async function sendCallback(invoiceNo, options = {}) {
  const payment = await getPayment(invoiceNo);
  
  if (!payment) {
    throw new Error(`Payment not found: ${invoiceNo}`);
  }
  
  const callbackUrl = options.callbackUrl || payment.backendReturnUrl;
  
  if (!callbackUrl) {
    throw new Error('No callback URL configured for this payment');
  }
  
  // Build callback payload - auto-detects provider from payment.provider field
  const payload = withCustomFields(buildCallbackPayload(payment), options.customFields);
  
  // Send the callback (pass payment for User-Agent header)
  const result = await executeCallback(callbackUrl, payload, payment);
  
  // Record in history
  const historyEntry = {
    sentAt: new Date().toISOString(),
    url: result.url,
    responseStatus: result.status,
    responseTime: result.responseTime,
    success: result.success,
    error: result.error || null
  };
  
  // Appended through storage rather than composed here on purpose. `payment`
  // was read before `executeCallback` went out over the network, so building
  // the new history from it would append to a snapshot that is one full HTTP
  // round trip old — and two concurrent callbacks on one invoice would each
  // overwrite the other's entry while both were answered with success.
  await appendCallbackHistory(invoiceNo, historyEntry);
  
  // Check if we should send duplicate callback
  if (options.sendDuplicate !== false && await shouldDuplicateCallback(payment)) {
    // Send duplicate after short delay (using await for serverless compatibility)
    // This ensures the duplicate is sent before the function returns
    await sleep(1000); // Wait 1 second
    
    try {
      // Send the duplicate callback (with sendDuplicate: false to prevent infinite loop)
      const duplicateResult = await sendCallback(invoiceNo, { ...options, sendDuplicate: false });
      console.log('✅ Duplicate callback sent successfully:', { 
        invoiceNo, 
        status: duplicateResult.status,
        responseTime: duplicateResult.responseTime 
      });
    } catch (e) {
      console.error('❌ Duplicate callback failed:', e);
      // Don't throw - duplicate callback failure shouldn't break the main callback
    }
  }
  
  return {
    ...result,
    historyEntry
  };
}

/**
 * Build callback payload - auto-detects provider from payment.provider field
 * Uses stored respCode/respDesc if available, otherwise uses defaults
 */
export function buildCallbackPayload(payment) {
  // Auto-detect provider from payment record (not from request)
  const provider = payment.provider || '2c2p';
  
  if (provider === 'omise') {
    return buildOmiseEvent(payment);
  }
  
  // Default: 2C2P format
  return build2C2PCallbackPayload(payment);
}

/**
 * Build 2C2P callback payload (flat format)
 * @param {Object} payment - Payment record
 * @returns {Object} Formatted callback payload
 */
export function build2C2PCallbackPayload(payment) {
  const respCode = payment.respCode || getRespCodeForStatus(payment.status);
  const respDesc = payment.respDesc || getRespDesc(payment.status);
  
  // Format transactionDateTime (YYYYMMDDHHmmss)
  const transactionDateTime = payment.updatedAt 
    ? payment.updatedAt.replace(/[-:]/g, '').replace('T', '').slice(0, 14)
    : new Date().toISOString().replace(/[-:]/g, '').replace('T', '').slice(0, 14);
  
  // Determine channelCode and agentCode
  const channelCode = payment.channelCode || payment.paymentChannel?.[0] || 'CC';
  const agentCode = payment.agentCode || (channelCode === 'QR' ? 'EMVQR' : '');
  
  // Every field of 2C2P's documented backend notification (flat format)
  return {
      cardNo: payment.cardNo || '',
      cardToken: payment.cardToken || '',
      loyaltyPoints: payment.loyaltyPoints || null,
      merchantID: payment.merchantID,
      invoiceNo: payment.invoiceNo,
      amount: parseFloat(payment.amount).toFixed(2),
      monthlyPayment: payment.monthlyPayment || null,
      userDefined1: payment.userDefined1 || '',
      userDefined2: payment.userDefined2 || '',
      userDefined3: payment.userDefined3 || '',
      userDefined4: payment.userDefined4 || '',
      userDefined5: payment.userDefined5 || '',
      currencyCode: payment.currencyCode,
      recurringUniqueID: payment.recurringUniqueID || '',
      tranRef: payment.tranRef,
      referenceNo: referenceNoOf(payment),
      approvalCode: payment.approvalCode || (payment.status === 'success' ? approvalCodeOf(payment) : null),
      eci: payment.eci || ' ',
      transactionDateTime: transactionDateTime,
      agentCode: agentCode,
      channelCode: channelCode,
      issuerCountry: payment.issuerCountry || '',
      issuerBank: payment.issuerBank || '',
      installmentMerchantAbsorbRate: payment.installmentMerchantAbsorbRate || null,
      cardType: payment.cardType || (channelCode === 'CC' || channelCode === '3DS' ? 'CREDIT' : ''),
      idempotencyID: payment.idempotencyID || '',
      paymentScheme: payment.paymentScheme || channelCode,
      displayProcessingAmount: payment.displayProcessingAmount !== undefined ? payment.displayProcessingAmount : false,
      respCode: respCode,
      respDesc: respDesc
  };
}

/**
 * Execute HTTP callback
 *
 * Every callback leaves through here, so this is where URL_REWRITE_RULES
 * (lib/urlUtils.js) apply: before the target is checked, and to every caller.
 * They used to be applied by two of the three callers, and a custom payload,
 * which is how a live one is replayed, went to the live address. The result's
 * `url` is where the request went.
 *
 * @param {string} requestedUrl - Callback URL, before rewriting
 * @param {object} payload - Callback payload (provider-specific format)
 * @param {object|string} paymentOrInvoiceNo - Payment object or invoice number
 */
export async function executeCallback(requestedUrl, payload, paymentOrInvoiceNo = null) {
  const url = rewriteUrl(requestedUrl);
  const startTime = Date.now();
  
  try {
    // Refuse to make the request at all when the target is not a safe public
    // endpoint, by its URL and by every address its name resolves to. This is
    // the single choke point for every outbound callback — which is only true
    // because the fetch below does not follow redirects. See the note on
    // `redirect` there, and the one at the top of urlGuard.js on what a check
    // before connecting cannot promise.
    await assertCallbackTargetAllowed(url);
    
    // Get payment object (if invoiceNo string is passed, fetch payment)
    let payment = typeof paymentOrInvoiceNo === 'string' 
      ? await getPayment(paymentOrInvoiceNo)
      : paymentOrInvoiceNo;
    
    // Determine provider for User-Agent header (for identification only)
    const provider = payment?.provider || '2c2p';
    const userAgent = provider === 'omise' ? 'Mock-Omise-Gateway/1.0' : 'Mock-2C2P-Gateway/1.0';
    
    // Get invoiceNo for logging (support both 2C2P and Omise payloads)
    const invoiceNo = payment?.invoiceNo || payload.invoiceNo || payload.data?.id || null;
    
    // Wrap 2C2P payload in { payload: ... } format
    // Omise uses its own webhook format (not wrapped)
    const wrappedPayload = provider === 'omise' ? payload : { payload };
    
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000); // 30s timeout
    
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': userAgent
      },
      body: JSON.stringify(wrappedPayload),
      signal: controller.signal,
      // Redirects are not followed, and this is a security boundary rather
      // than a preference.
      //
      // `fetch` defaults to `redirect: 'follow'`, which put every outbound
      // callback one Location header away from anywhere. The guard above runs
      // on the URL it was given; the runtime then followed whatever came back,
      // without asking again. A caller supplies a public backendReturnUrl that
      // passes the guard, their server answers 302 pointing at a private
      // address, and the request is made — the choke point this comment claims
      // to be, routed around by a header. Verified against
      // http://169.254.169.254/ before this was set.
      //
      // Following safely would mean re-validating each hop and capping the
      // chain. Not following is simpler and loses nothing worth having: a
      // 3xx is reported as the result, so an integration whose endpoint
      // redirects can see that and point the sandbox at the real one.
      redirect: 'manual'
    });
    
    clearTimeout(timeoutId);
    
    const responseTime = Date.now() - startTime;
    
    const result = {
      url,
      success: res.ok,
      status: res.status,
      responseTime,
      payload: wrappedPayload  // Log the wrapped payload that was actually sent
    };
    
    // Log the callback (async, don't block)
    if (invoiceNo) {
      logCallback(invoiceNo, url, wrappedPayload, result)
        .catch(err => console.error('Callback logging error:', err));
    }
    
    return result;
    
  } catch (error) {
    const responseTime = Date.now() - startTime;
    
    // Get invoiceNo for logging
    let payment = typeof paymentOrInvoiceNo === 'string' 
      ? await getPayment(paymentOrInvoiceNo)
      : paymentOrInvoiceNo;
    const invoiceNo = payment?.invoiceNo || payload.invoiceNo || payload.data?.id || null;
    
    const result = {
      url,
      success: false,
      status: 0,
      responseTime,
      error: error.message,
      payload
    };
    
    // Distinguish "we refused to send this" from "the send failed", so the
    // dashboard can explain a blocked target rather than showing a timeout.
    if (error instanceof BlockedCallbackUrlError) {
      result.blocked = true;
      result.code = error.code;
      console.warn(`🛑 Blocked callback to ${url}: ${error.message}`);
    }
    
    // Log the failed callback (async, don't block)
    if (invoiceNo) {
      logCallback(invoiceNo, url, payload, result)
        .catch(err => console.error('Callback logging error:', err));
    }
    
    return result;
  }
}

/**
 * Send a sequence of callbacks with custom status/respCode for each
 * NOTE: Sequences never auto-retry or duplicate - they send exactly what's defined
 * @param {string} invoiceNo - Invoice number
 * @param {Array} sequence - Array of { status, respCode, delayAfter }
 * @param {object} options - Additional options (sendDuplicate is always false for sequences)
 * @returns {Array} Array of callback results
 */
export async function sendCallbackSequence(invoiceNo, sequence, options = {}) {
  const payment = await getPayment(invoiceNo);
  
  if (!payment) {
    throw new Error(`Payment not found: ${invoiceNo}`);
  }
  
  const callbackUrl = options.callbackUrl || payment.backendReturnUrl;
  
  if (!callbackUrl) {
    throw new Error('No callback URL configured for this payment');
  }
  
  const results = [];
  
  // Sequences never auto-retry or duplicate - send exactly what's defined
  console.log(`📋 Starting callback sequence: ${sequence.length} callback(s) for invoice ${invoiceNo}`);
  
  for (let i = 0; i < sequence.length; i++) {
    const item = sequence[i];
    const callbackStartTime = Date.now();
    console.log(`📤 [${new Date().toISOString()}] Sending callback ${i + 1}/${sequence.length}: status=${item.status}, respCode=${item.respCode}, delayAfter=${item.delayAfter}ms`);
    
    // Get fresh payment data for each callback in sequence
    const currentPayment = await getPayment(invoiceNo);
    if (!currentPayment) {
      throw new Error(`Payment not found: ${invoiceNo}`);
    }
    
    const payload = withCustomFields(buildOutcomePayload(currentPayment, item), options.customFields);
    
    // Execute callback directly (no duplicate logic for sequences)
    // Continue even if callback fails (404, etc.) - record the result
    let result;
    try {
      result = await executeCallback(callbackUrl, payload, currentPayment);
      console.log(`✅ Callback ${i + 1}/${sequence.length} completed: status=${result.status}, success=${result.success}`);
    } catch (error) {
      console.error(`❌ Callback ${i + 1}/${sequence.length} failed:`, error);
      // Create error result but continue with sequence
      result = {
        url: callbackUrl,
        success: false,
        status: 0,
        responseTime: 0,
        error: error.message,
        payload: payload
      };
    }
    
    // Record in history
    const historyEntry = {
      sentAt: new Date().toISOString(),
      url: result.url,
      responseStatus: result.status,
      responseTime: result.responseTime,
      success: result.success,
      error: result.error || null,
      sequenceIndex: i + 1,
      sequenceTotal: sequence.length,
      customStatus: item.status,
      customRespCode: item.respCode
    };
    
    // Re-reading here was what kept sequences correct while single callbacks
    // lost entries; this is the same fix moved into storage, where the local
    // path can do it without an await in the middle at all.
    await appendCallbackHistory(invoiceNo, historyEntry);
    
    results.push({
      ...result,
      historyEntry,
      sequenceIndex: i + 1
    });
    
    // Wait for delay before next callback (if not last)
    // delayAfter is already in milliseconds from the UI
    if (i < sequence.length - 1 && item.delayAfter > 0) {
      const delayStartTime = Date.now();
      console.log(`⏳ [${new Date().toISOString()}] Waiting ${item.delayAfter}ms before next callback (${i + 2}/${sequence.length})`);
      await sleep(item.delayAfter);
      const actualDelay = Date.now() - delayStartTime;
      console.log(`✅ [${new Date().toISOString()}] Delay completed (actual: ${actualDelay}ms), sending next callback`);
    } else if (i < sequence.length - 1) {
      console.log(`⏭️  No delay configured for callback ${i + 1}, proceeding immediately to next`);
    } else if (i === sequence.length - 1 && item.delayAfter > 0) {
      console.log(`ℹ️  Note: delayAfter=${item.delayAfter}ms on last callback (${i + 1}) will not be applied (no next callback)`);
    }
  }
  
  return results;
}

/**
 * Build a callback that states an outcome other than the stored one.
 *
 * @param {object} payment - Payment record
 * @param {object} item - The outcome: { status, respCode }
 * @returns {object} Payload in the payment's provider's format
 */
function buildOutcomePayload(payment, item) {
  const status = item.status || payment.status;
  const respCode = item.respCode || getRespCodeForStatus(status);
  return buildCallbackPayload({ ...payment, status, respCode, respDesc: getRespDesc(respCode) || getRespDesc(status) });
}

/**
 * Merge merchant-specific fields into a payload: beside the 2C2P fields, or
 * into an Omise charge's metadata, which is where Omise carries such data.
 *
 * Fields that carry the transaction's identity and outcome are not
 * overridable: silently rewriting respCode or invoiceNo here would make the
 * callback disagree with the stored payment and with what the dashboard
 * shows, which is worse than useless when the point is to reproduce a
 * provider's behaviour faithfully. Use `customPayload` to send something
 * arbitrary instead.
 */
function withCustomFields(payload, customFields) {
  if (!customFields) return payload;
  const extra = omitReservedFields(customFields);
  if (payload.object !== 'event') return { ...payload, ...extra };
  return { ...payload, data: { ...payload.data, metadata: { ...payload.data.metadata, ...extra } } };
}

/**
 * Fields a custom-field merge must never overwrite.
 * These identify the transaction and state its outcome.
 */
const RESERVED_CALLBACK_FIELDS = new Set([
  'invoiceNo', 'amount', 'currencyCode', 'merchantID',
  'respCode', 'respDesc', 'tranRef', 'referenceNo', 'approvalCode'
]);

/**
 * Drop reserved keys from a custom-field object.
 *
 * @param {object} fields - Caller-supplied fields
 * @returns {object} Fields safe to merge
 */
function omitReservedFields(fields) {
  const safe = {};
  for (const [key, value] of Object.entries(fields)) {
    if (RESERVED_CALLBACK_FIELDS.has(key)) {
      console.warn(`[callback] Ignoring reserved custom field "${key}"`);
      continue;
    }
    safe[key] = value;
  }
  return safe;
}

/**
 * Sleep helper
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Get callback history for a payment
 */
export async function getCallbackHistory(invoiceNo) {
  const payment = await getPayment(invoiceNo);
  if (!payment) return [];
  
  return payment.callbackHistory || [];
}
