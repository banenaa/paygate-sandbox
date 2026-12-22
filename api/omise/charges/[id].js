/**
 * GET /api/omise/charges/:id - Retrieve charge
 * Explicit route for GET requests with charge ID (Vercel catch-all doesn't work for multi-segment GET)
 */

import { getOmiseCharge } from '../../../lib/storage.js';
import { logRequest } from '../../../lib/logger.js';
import { buildOmiseCharge } from '../../../lib/omiseCharge.js';
import { applyDelay, checkForceError, getOmiseErrorResponse } from '../../../lib/simulation.js';
import { enforceRateLimit } from '../../../lib/rateLimit.js';

export default async function handler(request, response) {
  const startTime = Date.now();
  
  // Set CORS headers
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Mock-Delay, X-Mock-Error');
  
  if (request.method === 'OPTIONS') {
    return response.status(200).end();
  }

  if (enforceRateLimit(request, response)) return;
  
  if (request.method !== 'GET') {
    return response.status(405).json({
      object: 'error',
      code: 'method_not_allowed',
      message: 'Method not allowed'
    });
  }
  
  // Get charge ID from query parameter (Vercel passes [id] as request.query.id)
  const chargeId = request.query?.id;
  
  if (!chargeId) {
    return response.status(400).json({
      object: 'error',
      code: 'invalid_request',
      message: 'Charge ID is required'
    });
  }
  
  // Helper to log and respond
  const logAndRespond = async (statusCode, responseBody, invoiceNo = null) => {
    const duration = Date.now() - startTime;
    
    // Log request/response
    const logStartTime = Date.now();
    try {
      const logResult = await Promise.race([
        logRequest('omise-charge-get', invoiceNo, {
          method: request.method,
          path: `/api/omise/charges/${chargeId}`,
          headers: request.headers,
          body: null
        }, {
          status: statusCode,
          body: responseBody,
          duration
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Log timeout')), 2000))
      ]).catch(err => {
        console.error('❌ Omise charge GET logging error or timeout:', {
          error: err.message,
          chargeId,
          duration: `${Date.now() - logStartTime}ms`
        });
        return null;
      });
      
      if (logResult && logResult.id) {
        console.log('✅ Omise charge GET request logged successfully:', { 
          chargeId,
          logId: logResult.id,
          duration: `${Date.now() - logStartTime}ms`
        });
      }
    } catch (err) {
      console.error('❌ Error during logRequest for Omise charge GET:', {
        error: err.message,
        chargeId
      });
    }
    
    return response.status(statusCode).json(responseBody);
  };
  
  try {
    // This route answers instead of the catch-all beside it, which applies the
    // same two. Without them here, retrieving a charge, the call that checks a
    // webhook, was the one request that could not be made slow or failing.
    await applyDelay(request);
    const forceError = await checkForceError(request, 'omise');
    if (forceError) return logAndRespond(200, getOmiseErrorResponse(forceError), null);
    
    // Find payment by Omise charge ID or invoiceNo
    const payment = await getOmiseCharge(chargeId);
    
    if (!payment) {
      return logAndRespond(404, {
        object: 'error',
        code: 'not_found',
        message: `No such charge: ${chargeId}`
      }, null);
    }
    
    const chargeResponse = buildOmiseCharge(payment, request);
    
    console.log('✅ Omise charge retrieved:', { 
      chargeId, 
      invoiceNo: payment.invoiceNo,
      status: chargeResponse.status
    });
    
    return logAndRespond(200, chargeResponse, payment.invoiceNo);
    
  } catch (error) {
    console.error('Omise charge GET error:', error);
    return logAndRespond(500, {
      object: 'error',
      code: 'server_error',
      message: 'System error'
    }, null);
  }
}
