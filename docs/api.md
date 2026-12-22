# API reference

Three groups of endpoints:

- **Provider APIs** (`/api/2c2p/*`, `/api/omise/*`) — what your integration calls. Unauthenticated,
  because that is what makes the sandbox a drop-in replacement for the real gateway.
- **Admin API** (`/api/admin/*`) — drives the sandbox itself. Requires the admin password, or a
  demo token for the routes that accept one.
- **Sandbox APIs** (`/api/inspect/*`, `/api/demo/*`) — the callback receiver and the guided demo.

All requests and responses are JSON. Provider and sandbox APIs are rate limited per client IP
(`RATE_LIMIT_MAX`, 60/minute by default) and answer `429` with a `Retry-After` header when exceeded.
A test suite in CI is one client: against a shared instance it meets this limit quickly, and
`/api/demo/*` has a lower one, ten a minute. Run your own copy with `RATE_LIMIT_MAX=0`.

---

## Authentication

A script sends the admin password in a header:

```bash
curl http://localhost:3000/api/admin/payments \
  -H 'X-Admin-Password: mockpay'
```

A browser signs in with `POST /api/admin/login` instead, which answers with an `HttpOnly` session
cookie lasting twelve hours; `POST /api/admin/logout` ends it. The password itself is not accepted
from a cookie — see [decision 18](decisions.md#18-the-browser-holds-a-session-not-the-password).
Anything else returns `401`. So does the right password after ten wrong ones from one client, until
the minute is up: a limit that let the right guess through would not stop a guesser.

### Demo visitors

`POST /api/admin/login` with the published password `demo` signs in a visitor instead of the admin:

```bash
curl -X POST http://localhost:3000/api/admin/login \
  -H 'Content-Type: application/json' -d '{"password":"demo"}'
# {"success":true,"role":"demo","token":"demo_…","expiresAt":"…","inspectorSessionId":"s_demo_…"}
```

The visitor gets ten sample payments of their own and an inspector session for their callbacks,
for 24 hours. Send the token as `X-Demo-Token`. What it can reach:

| Route | Demo visitor |
| --- | --- |
| `GET /api/admin/payments` | Their own payments only |
| `GET`, `DELETE /api/admin/payments/:invoiceNo` | Their own; anyone else's is `404` |
| `POST /api/admin/payments/:invoiceNo/status` | Their own |
| `POST /api/admin/payments/:invoiceNo/callback` | Their own, delivered to their inspector session; naming a `callbackUrl` is `403` |
| `GET`, `POST /api/admin/payments/:invoiceNo/inquiry-config` | Their own; delays and timeouts stop at the `MOCK_MAX_DELAY_MS` ceiling |
| `GET`, `POST /api/admin/config` | Their own settings, not the instance's — see below |
| `GET /api/admin/response-codes` | The same as anyone's |
| `GET /api/admin/logs` | Entries for their own invoices only |
| `DELETE /api/admin/logs`, `POST /api/admin/payments/clear` | `403` |

A visitor is held to `RATE_LIMIT_MAX` on these routes. Sign-in, admin or demo, allows ten attempts
a minute per client in a bucket of its own. Past 2,000 live visitor payments, sign-in answers `503`
until older visitors expire. Why it is shaped this way: [decisions.md](decisions.md), decision 17.

**A visitor's settings are their own** (decision 31). They start at the defaults, last as long as the
visitor, and may not set `logTTLDays` or a `globalDelay` past the `MOCK_MAX_DELAY_MS` ceiling (`400`).
They apply to:

- a provider request that carries the visitor's `X-Demo-Token` — the delay, the forced errors and
  the failure rate. Without the header, a request gets the instance's settings as before;
- a callback for one of the visitor's payments, whoever sends it — `duplicateCallback`;
- the visitor's dashboard — `autoRefresh` and `customFieldPresets`.

```bash
# Force a decline on your own requests only
curl -X POST http://localhost:3000/api/admin/config \
  -H "X-Demo-Token: $TOKEN" -H 'Content-Type: application/json' -d '{"forceError2c2p":"4005"}'
curl http://localhost:3000/api/2c2p/token -H "X-Demo-Token: $TOKEN" \
  -H 'Content-Type: application/json' -d '{"invoiceNo":"MINE-1","amount":100}'
# → "respCode": "4005"; the same request without the header still succeeds
```

---

## Per-request simulation headers

Two headers change how a single request behaves, without touching the shared
config. They work on every provider endpoint except `GET /api/2c2p/info` and
`GET /api/2c2p/qr/:invoiceNo`, which only read back what is stored. They need no admin password, and
outrank whatever the dashboard has set — which is the point: one caller can
test its timeout handling without making every other caller slow.

| Header | Effect |
| --- | --- |
| `X-Mock-Delay` | Milliseconds to wait before responding |
| `X-Mock-Error` | Respond with this error code instead of succeeding |

```bash
curl http://localhost:3000/api/2c2p/token \
  -H 'Content-Type: application/json' \
  -H 'X-Mock-Delay: 2000' \
  -d '{"invoiceNo":"INV-1","amount":100}'
```

**`X-Mock-Delay` is capped at 30 seconds.** It takes a number from whoever sent
the request, and unbounded it was a way to hold a request open for as long as
you liked — `X-Mock-Delay: 99999999` slept for about 27 hours, burning a
serverless function's whole budget or, self-hosted, nothing stopping it at all.
A larger value is clamped rather than refused, because answering `400` to a
number that used to work would break callers to make a point.

Set `MOCK_MAX_DELAY_MS` to change the ceiling. `globalDelay` in the admin
config is deliberately left unbounded for a genuinely slower simulation — it
is behind the admin password, so whoever sets it already has more destructive
options than sleeping.

---

## 2C2P

> **Plain JSON, not JWT.** 2C2P's production API wraps request and response payloads in
> JWT/JWE signed with a merchant key pair. This sandbox accepts and returns unwrapped JSON, and
> refuses a request that carries only a signed `payload` (`9005`). Point an integration at it with
> encryption disabled in test configuration. The signing step is not exercised here, and neither is
> checking the signature on a callback; both need their own test.

### `POST /api/2c2p/token`

Creates a payment and returns a token plus the URL a customer would be redirected to.

| Field | Type | Notes |
| --- | --- | --- |
| `invoiceNo` | string | **Required.** Your reference; must be unique. At most 50 characters; anything other than a string is `9004` |
| `amount` | number | **Required.** Major units, e.g. `1500` for ฿1,500.00 |
| `currencyCode` | string | Defaults to `THB` |
| `description` | string | Free text |
| `backendReturnUrl` | string | Where the callback is POSTed |
| `frontendReturnUrl` | string | Where the customer returns after paying |
| `paymentChannel` | string[] | e.g. `["CC"]`, `["QR"]`. Defaults to `["CC"]` |
| `paymentExpiry` | string | `YYYY-MM-DD HH:mm:ss` or ISO 8601 |
| `merchantID` | string | Defaults to `MOCK_MERCHANT` |
| `locale` | string | Defaults to `en` |

A body over 16 KB is refused with `413`. The payment is kept for a week, then dropped.

```bash
curl -X POST http://localhost:3000/api/2c2p/token \
  -H 'Content-Type: application/json' \
  -d '{
    "invoiceNo": "INV-0001",
    "amount": 1500,
    "currencyCode": "THB",
    "paymentChannel": ["CC"],
    "backendReturnUrl": "https://your-app.example.com/payment/callback"
  }'
```

```json
{
  "paymentToken": "mock_token_V86pR9Xh0sSqrER9PIAT",
  "webPaymentUrl": "http://localhost:3000/mock-pay/mock_token_V86pR9Xh0sSqrER9PIAT",
  "respCode": "0000",
  "respDesc": "Success"
}
```

Payment channels: `CC` (card), `3DS` (3-D Secure), `QR` (PromptPay), `DPAY` (wallet),
`PC` (pay at counter), `SSM` (self-service machine), `IB` (internet banking).

### `POST /api/2c2p/inquiry`

Returns the current state of a payment.

```bash
curl -X POST http://localhost:3000/api/2c2p/inquiry \
  -H 'Content-Type: application/json' \
  -d '{"invoiceNo": "INV-0001"}'
```

```json
{
  "merchantID": "MOCK_MERCHANT",
  "invoiceNo": "INV-0001",
  "amount": "1500.00",
  "currencyCode": "THB",
  "tranRef": "TXN890564821043",
  "referenceNo": "REF5595365",
  "approvalCode": "540203",
  "transactionDateTime": "20260901143022",
  "channelCode": "CC",
  "cardType": "CREDIT",
  "respCode": "0000",
  "respDesc": "Success"
}
```

A payment that does not exist returns `respCode` `2002` with HTTP 200 — the provider's own
behaviour, not an HTTP error.

### Paying by QR, without the hosted page

The token response's `webPaymentUrl` is the hosted page. An integration that draws its own
checkout calls the Direct API routes instead, with the token from `/token`:

```bash
# 1. A payment that declares QR as a channel
curl -X POST http://localhost:3000/api/2c2p/token \
  -H 'Content-Type: application/json' \
  -d '{"invoiceNo": "INV-QR-1", "amount": 250, "paymentChannel": ["QR"]}'

# 2. Which options this token offers (optional)
curl -X POST http://localhost:3000/api/2c2p/optionDetails \
  -H 'Content-Type: application/json' \
  -d '{"paymentToken": "<paymentToken from step 1>"}'

# 3. Ask for the QR code
curl -X POST http://localhost:3000/api/2c2p/payment \
  -H 'Content-Type: application/json' \
  -d '{"paymentToken": "<paymentToken from step 1>",
       "payment": {"code": {"channelCode": "PPQR"}, "data": {"qrType": "URL", "name": "Somchai"}}}'
```

`optionDetails` lists what the token's `paymentChannel` allows: `QR` gives PromptPay and
TrueMoney QR, `CC` and `3DS` give Visa and Mastercard, `DPAY` (and `CC`) the wallets, `IB`
SCB and Bangkok Bank. `categoryCode` and `groupCode` in the body narrow the list.

`payment` answers with the QR code's address and leaves the payment `pending`:

```json
{
  "type": "URL",
  "expiryDescription": "Please scan the QR code and complete the payment before 2026-09-01 14:45:00",
  "data": "http://localhost:3000/api/2c2p/qr/INV-QR-1?t=1788273600000",
  "channelCode": "PPQR",
  "respCode": "1005",
  "respDesc": "Pending for user scan QR."
}
```

`data` is an SVG showing the invoice number and amount: something to put on a screen, not a
code a banking app will scan. Nobody pays it. Move the payment with
[`/status`](#post-apiadminpaymentsinvoicenostatus) and, if your integration waits for one,
[deliver a callback](#post-apiadminpaymentsinvoicenocallback).

Details the example does not show:

- `channelCode` may be `PPQR`, `QRCS`, `EMVQR` or `QR`, and defaults to `PPQR`. Anything else is
  answered `9058` with HTTP 200, as 2C2P answers its own errors.
- The expiry is the token's `paymentExpiry`, or fifteen minutes from the request.
- `name`, `email` and `mobileNo` under `data` are stored on the payment record, which
  `GET /api/admin/payments/:invoiceNo` returns. The dashboard does not show them.
- A missing `paymentToken` is `9005`; one that matches no payment is `9040`.

### Other 2C2P routes

| Route | Purpose |
| --- | --- |
| `POST /api/2c2p/payment` | QR payment request, above. Answers `9040` for a token whose payment is no longer `pending`: it never moves a settled payment back (the code is this sandbox's choice, not checked against 2C2P) |
| `GET /api/2c2p/qr/:invoiceNo` | The QR image for a payment |
| `POST /api/2c2p/optionDetails` | Available payment options, above |
| `GET /api/2c2p/info` | Payment details by `?token=` |

---

## Omise

### `POST /api/omise/charges`

```bash
curl -X POST http://localhost:3000/api/omise/charges \
  -H 'Content-Type: application/json' \
  -d '{
    "amount": 150000,
    "currency": "thb",
    "card": "tokn_test_5xyz",
    "description": "Order #1234",
    "return_uri": "https://your-app.example.com/payment/return"
  }'
```

Amounts are in **subunits** (satang), matching Omise. The response is the charge object itself, as
Omise returns it:

```json
{
  "object": "charge",
  "id": "chrg_test_ahfdyq5lbjporso",
  "amount": 150000,
  "currency": "thb",
  "status": "pending",
  "paid": false,
  "failure_code": null,
  "authorize_uri": "http://localhost:3000/mock-pay/...",
  "created_at": "2026-09-01T14:30:22.000Z"
}
```

| Route | Purpose |
| --- | --- |
| `GET /api/omise/charges/:id` | Retrieve a charge |
| `POST /api/omise/tokens` | Create a card token |
| `POST /api/omise/sources` | Create a source (PromptPay, internet banking, …) |

An Omise payment here takes its callback address and its name in the admin routes from the charge:

| Field | Effect |
| --- | --- |
| `webhook_endpoints` | The first URL receives the webhooks |
| `metadata.callbackUrl` | Used when `webhook_endpoints` is absent |
| `metadata.invoiceNo` | The `:invoiceNo` to use in `/api/admin/payments/:invoiceNo/…`; without it one is generated |

`return_uri` is where the customer's browser goes, not where webhooks go. A charge with neither of the
first two, on an instance with no `DEFAULT_CALLBACK_URL`, has nowhere to send a webhook, and
`/callback` answers `No callback URL configured`.

Omise webhooks are delivered in the provider's event format, with the charge under `data`. Custom
fields are merged into `data.metadata`.

A failed charge arrives as `charge.complete` with `data.status` of `failed` and a `failure_code` from
Omise's list, such as `insufficient_fund` for a decline of `4051`. Omise's documentation names no
event for a failure, so read the status, not the event name. The same outcome announced twice is the
same event: same `id`, same content.

---

## Admin API

### `GET /api/admin/payments`

Lists payments, newest first.

| Query | Default | Notes |
| --- | --- | --- |
| `page` | `1` | |
| `limit` | `50` | At most `100` |
| `provider` | all | `2c2p` or `omise` |
| `status` | all | `pending`, `success`, `failed`, `cancelled`, `expired` |
| `method` | all | Channel code |
| `search` | — | Matches the invoice number and the description |

### `GET /api/admin/payments/:invoiceNo`

Full record, including `statusHistory` and `callbackHistory`.
Add `?preview=callback` to see the payload that *would* be sent without sending it.

### `POST /api/admin/payments/:invoiceNo/status`

```bash
curl -X POST http://localhost:3000/api/admin/payments/INV-0001/status \
  -H 'Content-Type: application/json' \
  -H 'X-Admin-Password: mockpay' \
  -d '{"status": "failed", "respCode": "4051"}'
```

`respCode` is optional. Without one the payment gets the code a callback for that status carries:
`0000` success, `2001` pending, `2003` failed, `0003` cancelled, `5009` expired. Moving a payment to
`success` generates an approval code and reference number if it does not already have them.

### `POST /api/admin/payments/:invoiceNo/callback`

Delivers one or more callbacks. **It does not change the payment's status** — a callback saying
`success` for a payment still stored as `pending` is delivered as asked, and an inquiry afterwards
still answers `2001`, in progress. Use [`/status`](#post-apiadminpaymentsinvoicenostatus) to move the payment.

| Field | Type | Notes |
| --- | --- | --- |
| `sequence` | array | Ordered callbacks: `{ status, respCode, delayAfter }` |
| `customFields` | object | Extra key/value pairs merged into the payload, with a `sequence` or without |
| `callbackUrl` | string | Overrides the payment's `backendReturnUrl` |
| `customPayload` | object | Send these exact fields instead of a generated payload (single callback only) |

`delayAfter` is milliseconds to wait *after* that callback before sending the next; the delay on
the final entry is never applied.

Limits, because a sequence is delivered synchronously and must finish inside the platform's
function timeout: at most **10 callbacks**, at most **8000ms** per delay, and at most **8000ms**
total across the sequence. Anything larger is rejected with `400` rather than silently truncated
by a timeout.

`customFields` cannot overwrite the fields that identify the transaction or state its outcome —
`invoiceNo`, `amount`, `currencyCode`, `merchantID`, `respCode`, `respDesc`, `tranRef`,
`referenceNo` and `approvalCode`. Reserved keys are ignored with a warning; use `customPayload`
when you need to send something arbitrary.

```bash
curl -X POST http://localhost:3000/api/admin/payments/INV-0001/callback \
  -H 'Content-Type: application/json' \
  -H 'X-Admin-Password: mockpay' \
  -d '{
    "sequence": [
      { "status": "pending", "respCode": "2001", "delayAfter": 2000 },
      { "status": "success", "respCode": "0000", "delayAfter": 0 }
    ],
    "customFields": { "orderRef": "ORD-42" }
  }'
```

2C2P callbacks arrive wrapped as `{ "payload": { … } }`. Omise webhooks use the provider's own
event envelope. `customPayload` replaces the payload's contents, not the envelope.

### `POST /api/admin/payments/:invoiceNo/inquiry-config`

Makes inquiries on one payment misbehave. 2C2P only: on an Omise payment it answers success and
changes nothing, because Omise has no inquiry. A field left out is reset to its default.

| Field | Values | Notes |
| --- | --- | --- |
| `behavior` | `normal`, `delay`, `error`, `timeout` | `timeout` sends no answer at all: the inquiry is logged with status 0 and left open until your client gives up |
| `delay` | milliseconds | Used when `behavior` is `delay` |
| `errorCode` | response code | Required when `behavior` is `error`; without it the inquiry answers normally |

### `GET` / `POST /api/admin/config`

Global simulation settings for the admin; a demo visitor's own for a visitor (above).

| Key | Type | Effect |
| --- | --- | --- |
| `globalDelay` | number | Milliseconds added to every provider response |
| `failureRate` | number | Percentage of requests that fail randomly (0–100) |
| `duplicateCallback` | boolean | Send a single callback twice; a sequence sends exactly what it lists |
| `forceError2c2p` | string | Force this response code on 2C2P |
| `forceErrorOmise` | string | Force this error on Omise |
| `logTTLDays` | number | How long request logs are kept, in days. The deployed store never keeps one longer than 7, and keeps at most 500 |
| `customFieldPresets` | array | `[{ name, fields }]` saved presets |

### Other admin routes

| Route | Purpose |
| --- | --- |
| `DELETE /api/admin/payments/:invoiceNo` | Delete one payment |
| `POST /api/admin/payments/clear` | Delete all payments |
| `GET /api/admin/logs` | Request log, newest first. `type`, `invoiceNo`, `page`, `limit` (max 100); filters match across every retained log, not just the page shown |
| `GET /api/admin/response-codes` | Every supported code, by provider |
| `POST /api/admin/login` | Sign in: checks the password and sets the session cookie |
| `POST /api/admin/logout` | End the session |
| `DELETE /api/admin/logs` | Clear the request log |

---

## Callback inspector

A callback endpoint built into the sandbox. Sessions expire after 24 hours and keep the 50 most
recent callbacks.

| Route | Purpose |
| --- | --- |
| `POST /api/inspect` | Mint a session; returns `sessionId` and `callbackUrl` |
| `POST /api/inspect/:sessionId` | Receive a callback (this is the URL you point at) |
| `GET /api/inspect/:sessionId` | Read back what arrived |
| `DELETE /api/inspect/:sessionId` | Discard a session |

```bash
curl -s -X POST http://localhost:3000/api/inspect
# {"success":true,"sessionId":"s_4f1c…","callbackUrl":"http://localhost:3000/api/inspect/s_4f1c…"}

curl http://localhost:3000/api/inspect/s_4f1c…
```

```json
{
  "success": true,
  "sessionId": "s_4f1c…",
  "captures": [
    {
      "receivedAt": "2026-09-01T14:31:02.145Z",
      "method": "POST",
      "headers": { "content-type": "application/json", "user-agent": "Mock-2C2P-Gateway/1.0" },
      "body": { "payload": { "invoiceNo": "INV-0001", "respCode": "0000" } }
    }
  ]
}
```

The UI for this is at `/inspector`.

---

## Demo

| Route | Purpose |
| --- | --- |
| `POST /api/demo/scenario` | Run one payment end to end and return the narrated steps |
| `POST /api/demo/seed` | Populate an empty instance with sample payments |

Seeding refuses to run when payments already exist, so it never overwrites your data.

---

## Response codes

`GET /api/admin/response-codes` returns the full set. The ones you will reach for most:

| Code | Meaning |
| --- | --- |
| `0000` | Successful |
| `0001` | Transaction is pending |
| `2001` | Transaction in progress |
| `0003` | Transaction is cancelled |
| `2002` | Transaction not found |
| `4014` | Invalid Card Number |
| `4051` | Insufficient Funds |
| `4054` | Expired Card |
| `5002` | Timeout |
| `5009` | Payment Expired |
| `9005` | Some mandatory fields are missing |
| `9009` | Amount is invalid |
| `9015` | Existing Invoice Number |
| `9040` | The token is invalid |
| `0999` | System error |

Descriptions are the provider's own, word for word. A card decline is `40` followed by the ISO 8583
response code, so any code in that range the provider lists can be sent in a callback sequence.

References: [2C2P response codes](https://developer.2c2p.com/docs/response-code-payment) ·
[Omise errors](https://docs.omise.co/api/errors)
