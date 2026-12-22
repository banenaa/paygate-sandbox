/**
 * GET/POST /api/admin/config
 * GET /api/admin/response-codes (handled here via query param)
 * Get or update simulation configuration, or get response codes
 */

import { getConfig, updateConfig } from '../../lib/storage.js';
import { unauthorized } from '../../lib/auth.js';
import { refuseDemo, resolvePrincipal } from '../../lib/demoAccess.js';
import { enforceRateLimit } from '../../lib/rateLimit.js';
import { saveVisitorSettings, settingsForOwner, VISITOR_SETTING_KEYS } from '../../lib/demoSettings.js';
import { maxHeaderDelay } from '../../lib/simulation.js';

const OWNER_KEYS = ['globalDelay', 'forceError', 'forceError2c2p', 'forceErrorOmise', 'duplicateCallback', 'failureRate', 'logTTLDays', 'customFieldPresets', 'autoRefresh'];

/**
 * What is wrong with a settings update, or null when nothing is.
 *
 * One check for the owner and for a visitor, so the two cannot drift: a
 * visitor gets a shorter list of keys and a ceiling on the delay, and
 * otherwise the same rules.
 *
 * @param {unknown} updates - The request body
 * @param {{ keys: string[], maxDelay?: number }} limits - What this caller may set
 * @returns {string|null} The error, for a 400
 */
function invalidUpdate(updates, { keys, maxDelay = Infinity }) {
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    return 'The body must be a JSON object';
  }
  const invalidKeys = Object.keys(updates).filter(k => !keys.includes(k));
  if (invalidKeys.length > 0) return `Invalid config keys: ${invalidKeys.join(', ')}`;

  if (updates.globalDelay !== undefined && (typeof updates.globalDelay !== 'number' || updates.globalDelay < 0)) {
    return 'globalDelay must be a non-negative number';
  }
  if (updates.globalDelay !== undefined && updates.globalDelay > maxDelay) {
    return `globalDelay may be at most ${maxDelay} ms in the demo`;
  }
  if (updates.failureRate !== undefined && (typeof updates.failureRate !== 'number' || updates.failureRate < 0 || updates.failureRate > 100)) {
    return 'failureRate must be a number between 0 and 100';
  }
  if (updates.logTTLDays !== undefined && (typeof updates.logTTLDays !== 'number' || updates.logTTLDays < 1)) {
    return 'logTTLDays must be a number >= 1';
  }
  if (updates.autoRefresh !== undefined && typeof updates.autoRefresh !== 'boolean') {
    return 'autoRefresh must be true or false';
  }
  if (updates.duplicateCallback !== undefined && typeof updates.duplicateCallback !== 'boolean') {
    return 'duplicateCallback must be true or false';
  }
  for (const key of ['forceError', 'forceError2c2p', 'forceErrorOmise']) {
    const value = updates[key];
    if (value !== undefined && value !== null && (typeof value !== 'string' || !/^[A-Za-z0-9_]{0,40}$/.test(value))) {
      return `${key} must be an error code, empty, or null`;
    }
  }
  if (updates.customFieldPresets !== undefined) {
    const presets = updates.customFieldPresets;
    const isValid = Array.isArray(presets) && presets.every(p =>
      p && typeof p.name === 'string' && p.name.trim() !== '' &&
      p.fields && typeof p.fields === 'object' && !Array.isArray(p.fields)
    );
    if (!isValid) return 'customFieldPresets must be an array of { name: string, fields: object }';
  }
  return null;
}

// Response codes organized by provider
// Reference: https://developer.2c2p.com/docs/response-code-payment (2C2P)
// Reference: https://docs.omise.co/api/errors (Omise)
const RESPONSE_CODES = {
  '2c2p': {
    success: [
      { code: '0000', desc: 'Successful' }
    ],
    pending: [
      { code: '0001', desc: 'Transaction is pending' },
      { code: '2001', desc: 'Transaction in progress' }
    ],
    cancelled: [
      { code: '0003', desc: 'Transaction is cancelled' },
      { code: '4080', desc: 'User Cancellation by Closing Internet Browser' }
    ],
    failed: [
      // Card declines: 40 followed by the ISO 8583 response code
      { code: '4001', desc: 'Refer to card issuer', category: 'Card' },
      { code: '4005', desc: 'Do not honor', category: 'Card' },
      { code: '4014', desc: 'Invalid Card Number', category: 'Card' },
      { code: '4041', desc: 'Lost Card - Pick Up', category: 'Card' },
      { code: '4043', desc: 'Stolen Card - Pick Up', category: 'Card' },
      { code: '4051', desc: 'Insufficient Funds', category: 'Card' },
      { code: '4054', desc: 'Expired Card', category: 'Card' },
      { code: '4057', desc: 'Transaction Not Permitted to Cardholder', category: 'Card' },
      { code: '4078', desc: 'Invalid Three Digits Format', category: 'Card' },
      
      // Transaction Issues
      { code: '2002', desc: 'Transaction not found', category: 'Transaction' },
      { code: '2003', desc: 'Payment / Inquiry Failed', category: 'Transaction' },
      { code: '4061', desc: 'Exceeds Withdrawal Amount Limits', category: 'Transaction' },
      { code: '4065', desc: 'Exceeds Withdrawal Frequency Limit', category: 'Transaction' },
      { code: '4094', desc: 'Duplicate Transmission', category: 'Transaction' },
      
      // System/Timeout
      { code: '0999', desc: 'System error', category: 'System' },
      { code: '5002', desc: 'Timeout', category: 'System' },
      { code: '5998', desc: 'Internal Error', category: 'System' },
      
      // Validation
      { code: '5005', desc: 'Duplicated Invoice', category: 'Validation' },
      { code: '5006', desc: 'Invalid Amount', category: 'Validation' },
      { code: '9009', desc: 'Amount is invalid', category: 'Validation' },
      { code: '9015', desc: 'Existing Invoice Number', category: 'Validation' },
      { code: '9035', desc: 'Payment failed', category: 'General' },
      { code: '9040', desc: 'The token is invalid', category: 'Validation' },
      
      // Backend
      { code: '9999', desc: 'Request to merchant backend has failed', category: 'Backend' }
    ],
    expired: [
      { code: '5009', desc: 'Payment Expired' },
      { code: '9020', desc: 'Payment Expired ( From V4 Payment API )' }
    ]
  },
  'omise': {
    success: [
      { code: 'successful', desc: 'Charge successful' }
    ],
    pending: [
      { code: 'pending', desc: 'Charge is pending' }
    ],
    failed: [
      // Authentication & Authorization
      { code: 'authentication_failure', desc: 'Authentication failed', category: 'Authentication' },
      { code: 'card_declined', desc: 'Card was declined by bank', category: 'Card' },
      { code: 'insufficient_fund', desc: 'Insufficient funds', category: 'Card' },
      { code: 'invalid_card', desc: 'Invalid card number', category: 'Card' },
      { code: 'invalid_card_number', desc: 'Invalid card number format', category: 'Card' },
      { code: 'invalid_card_token', desc: 'Invalid card token', category: 'Card' },
      { code: 'invalid_cvc', desc: 'Invalid CVC', category: 'Card' },
      { code: 'invalid_expiry_date', desc: 'Invalid expiry date', category: 'Card' },
      { code: 'expired_card', desc: 'Card has expired', category: 'Card' },
      { code: 'stolen_card', desc: 'Card reported as stolen', category: 'Card' },
      { code: 'lost_card', desc: 'Card reported as lost', category: 'Card' },
      
      // Processing Errors
      { code: 'processing_error', desc: 'Processing error occurred', category: 'System' },
      { code: 'failed', desc: 'Charge failed', category: 'General' },
      { code: 'api_error', desc: 'API error', category: 'System' },
      { code: 'network_error', desc: 'Network error', category: 'System' },
      { code: 'server_error', desc: 'Server error', category: 'System' },
      
      // Validation
      { code: 'invalid_amount', desc: 'Invalid amount', category: 'Validation' },
      { code: 'invalid_currency', desc: 'Invalid currency code', category: 'Validation' },
      { code: 'invalid_source', desc: 'Invalid source', category: 'Validation' },
      { code: 'duplicate_charge', desc: 'Duplicate charge', category: 'Validation' },
      
      // Charge Status
      { code: 'reversed', desc: 'Charge was reversed', category: 'Transaction' },
      { code: 'expired', desc: 'Charge expired', category: 'Validation' }
    ],
    cancelled: [
      { code: 'reversed', desc: 'Charge was reversed' }
    ],
    expired: [
      { code: 'expired', desc: 'Charge expired' }
    ]
  }
};

const DEFAULT_CODES = {
  '2c2p': {
    success: '0000',
    pending: '0001',
    failed: '9035',
    cancelled: '0003',
    expired: '5009'
  },
  'omise': {
    success: 'successful',
    pending: 'pending',
    failed: 'failed',
    cancelled: 'reversed',
    expired: 'expired'
  }
};

export default async function handler(request, response) {
  // No CORS headers: the admin API answers this origin's own pages and
  // scripts, and neither needs one — decision 19 in docs/decisions.md.
  
  if (request.method === 'OPTIONS') {
    return response.status(200).end();
  }
  
  // A demo visitor reads and writes settings of their own (decision 31): the
  // instance's apply to every caller, so a visitor never reads or changes
  // those. The response codes are the same for everyone.
  const principal = await resolvePrincipal(request);
  if (!principal) {
    return unauthorized(response);
  }
  if (principal.role === 'demo') {
    if (enforceRateLimit(request, response)) return;
    if (request.method !== 'GET' && request.method !== 'POST') return refuseDemo(response);
  }
  
  try {
    // Handle response-codes endpoint (check URL path - handles both direct and rewritten routes)
    // Vercel rewrites route /api/admin/response-codes to /api/admin/config, so we check URL path
    const urlPath = request.url?.split('?')[0] || '';
    // Check if this is a response-codes request (either direct or rewritten via vercel.json)
    if (urlPath.endsWith('/response-codes') || urlPath.includes('/response-codes') || request.query?.type === 'response-codes' || request.headers['x-rewrite-target']?.includes('/response-codes')) {
      if (request.method === 'GET') {
        // Support provider filter via query parameter
        const provider = request.query?.provider || 'all';
        
        if (provider === 'all') {
          // Return all providers
          return response.status(200).json({
            success: true,
            responseCodes: RESPONSE_CODES,
            defaultCodes: DEFAULT_CODES
          });
        } else if (RESPONSE_CODES[provider]) {
          // Return specific provider
          return response.status(200).json({
            success: true,
            provider,
            responseCodes: RESPONSE_CODES[provider],
            defaultCodes: DEFAULT_CODES[provider]
          });
        } else {
          return response.status(400).json({
            success: false,
            error: `Invalid provider: ${provider}. Supported: 2c2p, omise, all`
          });
        }
      }
      return response.status(405).json({ error: 'Method not allowed' });
    }
    
    // Handle config endpoints (default)
    if (principal.role === 'demo') {
      const visitor = principal.visitor;
      if (request.method === 'GET') {
        return response.status(200).json({
          success: true,
          scope: 'visitor',
          config: await settingsForOwner(visitor.ownerId)
        });
      }
      const problem = invalidUpdate(request.body, { keys: VISITOR_SETTING_KEYS, maxDelay: maxHeaderDelay() });
      if (problem) return response.status(400).json({ success: false, error: problem });
      return response.status(200).json({
        success: true,
        scope: 'visitor',
        message: 'Configuration updated',
        config: await saveVisitorSettings(visitor, request.body)
      });
    }

    if (request.method === 'GET') {
      const config = await getConfig();
      return response.status(200).json({
        success: true,
        config
      });
    }
    
    if (request.method === 'POST') {
      const updates = request.body;
      const problem = invalidUpdate(updates, { keys: OWNER_KEYS });
      if (problem) return response.status(400).json({ success: false, error: problem });
      const newConfig = await updateConfig(updates);
      
      return response.status(200).json({
        success: true,
        message: 'Configuration updated',
        config: newConfig
      });
    }
    
    return response.status(405).json({ error: 'Method not allowed' });
    
  } catch (error) {
    console.error('Config error:', error);
    return response.status(500).json({
      success: false,
      error: 'Internal error'
    });
  }
}
