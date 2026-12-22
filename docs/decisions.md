# Decisions

Why this sandbox is shaped the way it is. Read this first if something looks strange — the
reasoning is here rather than scattered through the code.

Every entry carries a **trade-off**. A decision with no stated cost is usually a decision nobody
has examined, and it is the section to press on hardest.

Most of what follows was not designed up front. It was learned from a bug, and the bug is named
where that is true — a decision that cost something to arrive at is worth more to a reader than
one that was obvious.

**Contents**

1. [A sandbox earns its keep only when failure is reachable on demand](#1-a-sandbox-earns-its-keep-only-when-failure-is-reachable-on-demand)
2. [Two providers, one engine, and no encryption](#2-two-providers-one-engine-and-no-encryption)
3. [Every input is attacker-controlled, and the password is published](#3-every-input-is-attacker-controlled-and-the-password-is-published)
4. [A choke point that can be walked around is not one](#4-a-choke-point-that-can-be-walked-around-is-not-one)
5. [An address is matched structurally; a spelling is not an address](#5-an-address-is-matched-structurally-a-spelling-is-not-an-address)
6. [The rate limit keys on the socket, and trusts a header only when told to](#6-the-rate-limit-keys-on-the-socket-and-trusts-a-header-only-when-told-to)
7. [A requirement in a table is not a requirement](#7-a-requirement-in-a-table-is-not-a-requirement)
8. [Redaction matches the shape of a name, not a list of names](#8-redaction-matches-the-shape-of-a-name-not-a-list-of-names)
9. [Simulation lives in headers, and a caller-chosen number gets a ceiling](#9-simulation-lives-in-headers-and-a-caller-chosen-number-gets-a-ceiling)
10. [Two storage backends, and the places they were allowed to disagree](#10-two-storage-backends-and-the-places-they-were-allowed-to-disagree)
11. [A callback delivered and not recorded is this tool failing](#11-a-callback-delivered-and-not-recorded-is-this-tool-failing)
12. [Caps count what fills the disk, and one cap is deliberately absent](#12-caps-count-what-fills-the-disk-and-one-cap-is-deliberately-absent)
13. [Nine writers were right and one was wrong, so the one moved](#13-nine-writers-were-right-and-one-was-wrong-so-the-one-moved)
14. [Constant time, and what it does not buy](#14-constant-time-and-what-it-does-not-buy)
15. [What is stated outranks what is inferred](#15-what-is-stated-outranks-what-is-inferred)
16. [The pattern all of this keeps producing](#16-the-pattern-all-of-this-keeps-producing)
17. [A demo password that can be published, because of what it opens](#17-a-demo-password-that-can-be-published-because-of-what-it-opens)
18. [The browser holds a session, not the password](#18-the-browser-holds-a-session-not-the-password)
19. [The admin API answers no other origin, and a page says who may frame it](#19-the-admin-api-answers-no-other-origin-and-a-page-says-who-may-frame-it)
20. [Escaping text is not the same as vetting an address](#20-escaping-text-is-not-the-same-as-vetting-an-address)
21. [The pages share the portfolio's type, a neutral primary and one name](#21-the-pages-share-the-portfolios-type-a-neutral-primary-and-one-name)
22. [Every control has a name, a dialog is a dialog, and what happens is announced](#22-every-control-has-a-name-a-dialog-is-a-dialog-and-what-happens-is-announced)
23. [The payments page is a title and a strip, and the payment page is a title and a list](#23-the-payments-page-is-a-title-and-a-strip-and-the-payment-page-is-a-title-and-a-list)
24. [The words: one name for one thing, sentence case, and nothing the page cannot do](#24-the-words-one-name-for-one-thing-sentence-case-and-nothing-the-page-cannot-do)
25. [A toast stays to be read, tabs take the arrow keys, and the page behind a dialog is inert](#25-a-toast-stays-to-be-read-tabs-take-the-arrow-keys-and-the-page-behind-a-dialog-is-inert)
26. [A row of tabs is one Tab stop, and the row's buttons say what they do at every width](#26-a-row-of-tabs-is-one-tab-stop-and-the-rows-buttons-say-what-they-do-at-every-width)
27. [What an anonymous caller stores has a size, a type and an end](#27-what-an-anonymous-caller-stores-has-a-size-a-type-and-an-end)
28. [A name is judged by where it points](#28-a-name-is-judged-by-where-it-points)
29. [The review's lows: ids, error text, the dev server and the log write](#29-the-reviews-lows-ids-error-text-the-dev-server-and-the-log-write)
30. [The demo is the front door, and the owner's sign-in is folded away](#30-the-demo-is-the-front-door-and-the-owners-sign-in-is-folded-away)
31. [A visitor has settings and a request log of their own](#31-a-visitor-has-settings-and-a-request-log-of-their-own)
32. [A repeat is the same callback, and a failure is one the provider sends](#32-a-repeat-is-the-same-callback-and-a-failure-is-one-the-provider-sends)

---

## 1. A sandbox earns its keep only when failure is reachable on demand

**Context.** A provider's own sandbox will take a payment and approve it. What it will not
reliably do is decline with a specific issuer code, hang an inquiry, deliver the same webhook
twice out of order, or answer a callback after the caller has already committed its own
transaction. Those are the cases an integration gets wrong, and they are the cases nobody can
reproduce on demand.

**Decision.** Build the failures first and treat the happy path as the easy half. Every scenario
this sandbox exists for is selectable per request — a forced error code, a delay, a duplicate
callback, a sequence delivered out of order — so a test can ask for the bad case instead of
waiting to be unlucky.

**Trade-off.** Emulating a provider means the emulation can be wrong, and a test that passes here
is not evidence the real gateway agrees. The shapes come from the providers' public documentation,
which is a snapshot rather than a subscription: when a provider changes a field, this finds out
when someone notices. That limit is stated in the README alongside the one thing this
cannot exercise at all — payload encryption and signing, which still needs a test against the
provider's own sandbox.

---

## 2. Two providers, one engine, and no encryption

**Context.** 2C2P and Omise differ in more than field names. Amounts are major units in one and
subunits in the other; identity is merchant-supplied in one and gateway-generated in the other;
an outcome is a response code string in one and a status plus boolean flags in the other.

**Decision.** One storage model and one callback pipeline underneath, with a thin adaptation layer
per provider. The differences are data, not code paths — which is why `checkForceError` takes a
provider and why the dashboard can list both kinds of payment in one table.

**Trade-off.** A shared engine means a bug in it is a bug in both providers, and a provider-shaped
quirk has nowhere natural to live. It also means the provider is sometimes inferred rather than
known, which is how the 2C2P error dropdown came to do nothing, unnoticed — see
[decision 15](#15-what-is-stated-outranks-what-is-inferred).

---

## 3. Every input is attacker-controlled, and the password is published

**Context.** This is deployed publicly and its default admin password is in the repository. The
data is invented, so the instinct is that nothing here is worth attacking.

**Decision.** Treat the data as worthless and the *instance* as valuable, because it is: an
outbound callback is a request from this server to an address of the caller's choosing, the admin
dashboard renders caller-supplied strings into an authenticated page, and a request handler will
sleep for a number a caller sends. None of those care that the payments are fake.

That framing is why the security work in this repo is about reachability rather than
confidentiality. The questions are *what can a stranger make this server do* and *what can a
stranger put on the admin's screen*, and both have had real answers — decisions 4, 5 and 6, and
the stored cross-site scripting that reached the admin page through an invoice number.

**Trade-off.** It makes the code more defensive than a sandbox looks like it should be, and a
reader who assumes "it is fake data" will find the guards disproportionate. The alternative is a
public instance that is a usable proxy into someone's private network, which is the failure mode
that does not stay a sandbox problem.

---

## 4. A choke point that can be walked around is not one

**Context.** `executeCallback` validates the callback URL before sending, and the comment above
that call described it as the single choke point for every outbound callback. It was not one. The
`fetch` underneath defaults to following redirects, so the guard saw the first URL and the runtime
followed whatever came back without asking again.

A caller supplies a genuinely public callback URL — it passes, correctly — and their server
answers `302` toward a private range or a cloud metadata address. Verified rather than reasoned
about: a local server answering a redirect toward the metadata address produced a result with
nothing marked blocked, and a second local server used as the target received the POST.

**Decision.** Redirects are not followed. The `3xx` is reported as the result, which an
integration can see and act on.

**Trade-off.** An integration whose real endpoint sits behind a redirect has to point the sandbox
at the final URL itself. Following safely would mean re-validating every hop and capping the
chain — more code and more places to be wrong, for a convenience nobody has asked for.

Two tests hold it, and the second matters more than it looks: one that a redirect toward a
*refused* address is not followed, and one that a redirect toward an *allowed* address is not
followed either. The second fails if someone later decides to follow redirects "just to the safe
ones", which is the change that would quietly restore the hole.

---

## 5. An address is matched structurally; a spelling is not an address

**Context.** The always-blocked list was documented as hostnames that can never be reached
regardless of mode, and a test asserted exactly that for the cloud metadata address. Both were
true. Neither was the whole truth: it was a set of strings, so the guarantee held for the
spellings somebody had thought to list, and an IP address has several. The IPv6-mapped form
reached the identical service and was allowed.

**Decision.** The address is matched structurally, through the same IPv4-mapped decoding the
private-range check already did. The string set keeps the metadata *names*, where a string match
is the right tool.

**Trade-off.** Structural matching is more code than a set literal and harder to read at a glance.
It is also the only version that is true — and the decimal, hex, octal and short-form spellings
that look like the next omission are not: the URL parser normalises them to dotted quads before
this code runs. That is recorded in a comment rather than left for the next reader to re-derive,
because an absent check that is actually someone else's job looks identical to a missing one.

---

## 6. The rate limit keys on the socket, and trusts a header only when told to

**Context.** The limiter read the forwarded-for header first and fell back to the socket address.
That header is sent by the client, so the bucket was keyed on a value the caller chooses. Verified
against a running server: five plain requests then a refusal, as intended — and eight requests
carrying eight different forwarded-for values, never refused once.

Both the module header and the deployment guide scoped out a "distributed attacker" while claiming
the limit still stops the runaway script it exists for. A runaway script setting one header is
neither distributed nor stopped, and nothing said so.

**Decision.** The socket address is the key. The header is trusted only when `TRUST_PROXY=true`.

The asymmetry is the point: trusting the header where nothing overwrites it removes the limit
entirely, while refusing to trust it merely groups everyone behind a shared proxy into one
bucket — too strict rather than absent.

**Trade-off.** Behind a proxy, and without the opt-in, every client shares one allowance. That is
a real cost paid by the correct deployment to protect the careless one. Whether a given platform
lets a client prepend to the header it sets is that platform's business and not something this
code can check, so opting in is a statement that the operator knows — and the comment says that is
the limit of what was verified, rather than implying it away.

---

## 7. A requirement in a table is not a requirement

**Context.** The deployment guide marked `ADMIN_PASSWORD` as "something long and random — the
default is public knowledge" and `ALLOW_PRIVATE_CALLBACKS=false` as required for a public
instance. Nothing enforced either. A deployment that forgot them served its dashboard, its logs
and its config API to anyone who had read the README, with the callback guard in its permissive
mode — and looked like it was working, which is the whole problem with a requirement that lives
in a table.

**Decision.** Enforce at the two chokepoints every affected path already passes through, and
change no handler: authentication refuses every password, the default included, when deployed
without one set; the URL guard treats an unset private-callback flag as `false` once deployed.

The companion dashboard solved the same problem with middleware that refuses every request with a
`503` naming the fault. That shape needs a single entry point and this has none — each file under
`api/` is its own function. Copying it would have meant an import-time throw, turning a
configuration mistake into an opaque `500`, or a check in every handler, which is a wide diff and
one more thing to forget.

**Trade-off.** Refusing the default password locks the owner out of their own deployment until
they set one. That is recoverable in a single redeploy; an admin surface open to everyone is not.
Neither rule applies locally, because the quick start depends on the default working and on
loopback callbacks being allowed, and a check that breaks the quick start is a check people
disable. `VERCEL=1` is the signal, and it covers preview deployments deliberately: a preview URL
is as reachable as a production one.

Two further settings are reported and not enforced: `TRUST_PROXY` (unset, every client behind the
platform's proxy shares one rate-limit bucket) and the KV pair (unset, storage falls back to files a
serverless instance cannot keep). Neither has a direction in which refusing is the safe default.
Refusing to serve because `TRUST_PROXY` is unset would take a working instance down over a
setting whose absence only makes the limiter stricter. What an instance without KV does depends on
the platform's filesystem, which this code does not probe, so naming what is missing says less than
a guess about what will happen and is true either way. So they are logged, once per
instance and again if the list changes, by the rate limiter every API request passes. The cost is
the one this decision began with, in a milder form: a log line is a requirement in a log, and an
owner who never reads their function logs runs with the problem.

---

## 8. Redaction matches the shape of a name, not a list of names

**Context.** Header sanitisation existed to keep credentials out of the request log, and it
worked — for the four header names somebody thought of in advance. The name of *this
application's own password* was not among them. Measured against a running sandbox, a request
carrying both stored one as redacted and the other in plaintext, in a log that is readable through
the dashboard and sits on disk for a week.

The redaction was not broken. It had never been told about the secret this sandbox uses.

**Decision.** The explicit list keeps its entries, and anything whose name contains password,
secret, token, api-key, auth, credential or signature is redacted whether or not it was listed. A
four-name denylist was wrong the moment a fifth header existed, and the next one would be wrong
the same way.

**Trade-off.** The pattern over-matches, deliberately. A header genuinely called `x-token-count`
is redacted and someone loses a number from a log; the other error publishes a secret into a store
that renders in a browser. Those are not comparable, so it leans to the harmless side.

---

## 9. Simulation lives in headers, and a caller-chosen number gets a ceiling

**Context.** Per-request simulation belongs in headers rather than the body, because it must work
against every route without changing the provider payloads those routes exist to emulate. The
delay header took a number from whoever sent the request and slept for it, with nothing checking
the value. Measured: a large enough number was still sleeping when the client gave up — roughly
27 hours. Serverless, that burns the function's whole budget; self-hosted, nothing stops it.

It is the same shape as the rate limit in [decision 6](#6-the-rate-limit-keys-on-the-socket-and-trusts-a-header-only-when-told-to):
a value the caller chooses, trusted because it arrived in a header.

**Decision.** Clamp to 30 seconds — the timeout on this sandbox's own outbound callbacks, and so
the longest wait anything here is designed to survive. Clamped rather than refused: the header is
a testing affordance, and answering `400` to a number that used to work breaks callers to make a
point, where a shorter delay does not.

**Trade-off.** A genuinely slower gateway can no longer be simulated through the header. The admin
config's global delay is deliberately left unbounded for that, because it is behind the admin
password and whoever holds it already has more destructive options than sleeping.

Both headers were undocumented before this; they are in `docs/api.md` now, with the ceiling and
its reason. Two things about the tests came from getting them wrong first. The ceiling is
configurable so the test can lower it to a second, instead of making the suite sleep for thirty
to prove something a lower bound shows just as well. And the long-delay test carries an explicit
timeout: without one, removing the clamp does not fail the test, it *hangs* it for the 27 hours
the header asked for. A suite that hangs in CI is worse than one that goes red, because nobody
gets a failure to read.

---

## 10. Two storage backends, and the places they were allowed to disagree

**Context.** Storage is Vercel KV when deployed and JSON files locally. That split is what lets
the repository be cloned and run with no account anywhere, and it is the reason two bugs lived as
long as they did: a test run never takes the deployed branch, so a divergence is invisible to the
suite by construction.

The inspector's session TTL was the clearest case. The save function said it refreshed the TTL,
and on KV it did — every write set a fresh 24-hour expiry. The local store expires from creation
and does not. So a session receiving one callback a day lived indefinitely on the deployed
backend and expired in development, while the module's own documentation promised a shared demo
never accumulates. Three claims, two implementations, no agreement.

**Decision.** Where the backends can differ, the documented intent wins and both are made to match
it. The TTL is absolute on both; what KV is handed is what remains of the original window rather
than a new one, and a session already past its window is not rewritten — which an unconditional
expiry would have resurrected for another day.

**Trade-off.** A debugging session running longer than a day loses its captures mid-flight with no
warning. For a sandbox whose sessions are minted freely, that is the cheaper side.

The testing consequence is the durable part: the expiry tests call the remaining-TTL helper
directly, because the divergence lives in a branch a test run never takes. Anything that behaves
differently per backend needs a test at the level where both halves are reachable, or only the
half that was already right gets tested.

_Later:_ the KV half is no longer out of the suite's reach. `test/storage-kv.test.js` runs it against a
stand-in (decision 27).

_Later, 22 December 2026:_ the helper is gone, and so is the write it served. A session was one JSON
value, read whole and written whole, so on KV two callbacks landing together could each erase the
other, on the page that exists to show what arrived. A capture is now an entry in a Redis list, added
with `RPUSH`, and the expiry is set once, by the first write, so there is nothing left to compute. The
window is the same 24 hours. [Decision 11](#11-a-callback-delivered-and-not-recorded-is-this-tool-failing)
leaves a payment's history as it was, because payments last a week and would have had to be moved;
sessions last a day, and those open at the deploy lose what they had captured.

_Later:_ Vercel retired KV in December 2024 and moved existing stores to Upstash, which answers the same
REST API, so nothing here changed. A new deployment installs Upstash from the Marketplace
([deployment.md](deployment.md#storage)).

---

## 11. A callback delivered and not recorded is this tool failing

**Context.** `sendCallback` read the payment, sent the callback over the network, then appended
the history entry to that snapshot. The read and the write were separated by a full outbound HTTP
round trip, so two concurrent callbacks on one invoice each overwrote the other's entry — while
the API answered success to both.

Measured against a running sandbox, with the built-in inspector as an independent witness rather
than trusting the record to describe itself:

```
6 concurrent callbacks, one invoice
  delivered (the receiver saw)   6
  recorded in history            3
```

This sandbox exists to show an integrator which callbacks went out. A callback that arrives and is
not written down is that job failing in the quietest possible way: the caller is told it worked,
the receiver has it, and the dashboard does not.

**Decision.** The append lives in one function in storage, and every callback path uses it — the
plain callback and the custom-payload callback, as well as the sequence sender, which the paragraph
below describes. (The custom-payload path was missed the first time, and found by the state review:
six concurrent custom callbacks were delivered and one was recorded.) Forty
lines further down the same file, the sequence sender already re-read the payment immediately
before appending — which is why sequences were correct under identical load and single callbacks
were not. Same file, same problem, solved in one place and not the other.

**Trade-off, stated in the code rather than implied away.** On the local store the append is
genuinely atomic: the read and write are synchronous, so with no await between them an interleave
has nowhere to happen. On KV it is not: a payment is one JSON value, read whole and written whole, and
two serverless instances share nothing but the store. The window becomes two adjacent calls instead of
a network round trip. That is the whole of the improvement, and the comment says so.

It could be closed. The history could be a Redis list of its own, appended with `RPUSH`, or the append a
Lua script; the client has both. That would give the two stores different shapes and leave the payments
already stored to be moved, to save one line of a sandbox's history when two callbacks land together. It
was not worth it here, and would be in a service that had to account for every callback. (Until 22
December 2026 this said KV could not do it, which was wrong.) A payment's `statusHistory` has the same
window on KV: two status changes at the same moment can lose one.

The test that earns this is not the one that asserts the fix. It is the mutation that inserts a
single yield between the read and the write: one is enough to lose six of thirty, which is what
tests the atomicity claim instead of restating it.

---

## 12. Caps count what fills the disk, and one cap is deliberately absent

**Context.** The per-session capture cap was a count of captures, with a comment saying one noisy
client could not exhaust storage. Measured: a single request carrying a 5 MB body was stored
whole. The cap never looked at size.

**Decision.** Bodies are bounded once serialised — at 64 KB, 35 to 110 times the size of the callbacks
sent from here — and an oversized one is truncated to a readable excerpt rather than refused. A `413`
would tell a gateway its delivery failed and leave nothing to inspect, which is the opposite of
what this endpoint is for.

**And one cap that is deliberately missing.** Nothing limits the *number* of sessions: 300
distinct ones created in under a second, in one file. That is not fixed, because a cap means
refusing new callers once a shared demo fills up, or evicting someone mid-debug — and ids are
chosen by the caller, so there is no fair eviction order. What actually bounds it is the rate
limit on the endpoint and the TTL that reclaims.

**Trade-off.** The honest version of this decision is that the second half is unresolved, and the
comment above the constant now says what bounds session count instead of claiming a protection the
constant does not provide. A reader deciding what to point at a shared instance needs that, and a
comment that quietly overstates it is worse than silence.

---

## 13. Nine writers were right and one was wrong, so the one moved

**Context.** Status history is written in ten places. Nine of them write the shape the dashboard's
timeline reads. The seeded demo data wrote a different one — its own key names, its own prose
field. For a seeded payment the sort comparator compared two undefined dates and returned `NaN`,
the time column rendered `Invalid Date`, the author fell through to "unknown", and the one piece
of prose those entries carried was the only thing the renderer had no field for.

That is on the seeded data, which exists so a visitor to a shared deployment sees something real
instead of an empty table — the worst possible place for a timeline that reads `Invalid Date`.

**Decision.** The one moved. When a shape is written in ten places and read in one, the reader
defines the contract and a majority of writers is evidence, not proof — but nine against one is
not a close call.

**Trade-off.** Nothing enforces the shape; it is a convention held by a test that asserts on what
was stored. That test exists because the realistic mistake is not writing the wrong shape, it is
writing the *new* keys while leaving the old ones behind — which passes a naive check and leaves
two shapes in one array. The mutation that proves it is exactly that one.

---

## 14. Constant time, and what it does not buy

**Context.** Comparing the admin password with `===` returns as soon as two bytes differ, so how
long a rejection takes correlates with how much of the prefix was right. It is the textbook shape
of a timing oracle, and the authentication module is the first file a reader checks for one.

**Decision.** Compare in constant time. Not because the attack is realistic here — nobody is
extracting this password by timing a public sandbox that holds invented payments and sits behind a
rate limit, where network jitter dwarfs the signal — but because the alternative is a comment
explaining why the obvious thing was skipped, and that costs a reader more than the five lines it
replaces.

**Trade-off.** It buys one channel and no more, and pretending otherwise would be the real cost.
The password is still a single shared secret, compared in full on every request, with no hashing,
no rotation and no lockout.

Two guards around it carry more practical weight than the timing does: without the length check,
any wrong-length password is a `500` instead of a `401`; without the type guard, so is a non-string
from a JSON body. Both are mutation-tested. Reverting to `===` fails none of the tests — stated
plainly, because it is the limit of what they protect. They pin behaviour; timing is not assertable
without a flaky test, so the constant-time property itself rests on review.

---

## 15. What is stated outranks what is inferred

**Context.** Provider detection guessed 2C2P from a path prefix this repository does not serve.
Every 2C2P endpoint lives under a different prefix, so the guess returned nothing for all of them
and the dashboard's 2C2P error dropdown could never apply. The dashboard offered it, saved the
value, read it back, and nothing happened. The Omise half matched its prefix and worked throughout,
which is why this went unnoticed: anyone exercising the feature at all was likely to exercise the
half that was fine.

**Decision.** The path matches reality, and — the durable half — the force-error check takes the
provider from its caller when the caller knows it. The Omise route was already passing its provider
as a second argument the function ignored, which reads as the intent this restores. Inference from
paths is the weaker signal, and it has now broken silently once.

**Trade-off.** Two sources of truth for the same fact, with the explicit one winning. That is one
more thing to keep straight than a single inference, and it needs a test at the level where the
stated provider and the path can actually disagree — because correcting the path alone makes every
route-level test green, which would leave the argument as redundancy with nothing pinning it. That
is the shape that rots: nothing tells you when it stops working.

Each provider test has a partner asserting the *other* provider is untouched. Without that pair,
forcing an error for everything would pass.

---

## 16. The pattern all of this keeps producing

Sixteen bugs here have had the same shape: **a defence that is present, correct and documented,
sitting beside a path that goes around it.**

| The defence | The path around it |
| --- | --- |
| A guard on the callback URL | `fetch` followed redirects past it |
| An always-blocked metadata address | One spelling of it was not in the list |
| A rate limit | Keyed on a header the caller sends |
| A per-session capture cap | Counted rows while one row held 5 MB |
| A TTL that stops a demo accumulating | Slid forward on the backend that is deployed |
| Header redaction | Never told the name of this application's own password |
| A callback history | Appended to a snapshot taken before the network call |
| A force-error setting | Detected a provider by a path this repo does not serve |
| Escaping every invoice number in the dashboard | The QR image drew it raw into an SVG on the same origin |
| A limit of ten sign-in guesses a minute | Every admin route took the password in a header, uncounted |
| Decoding an encoded invoice number on both sides of the admin API | The payment page read it back out of its own URL undecoded |
| One table of 2C2P descriptions, so no code is described three ways | The status route kept tables of its own, and stored "Unknown" for the rest |
| The metadata address refused in every spelling | A name that resolves to it, such as `169.254.169.254.nip.io` |
| Rewrite rules that keep a replayed payload off a live host | A custom payload, the way a live one is replayed, skipped them |
| A size limit on what an anonymous caller stores | Two 2C2P routes had none, and Omise checked it after logging |
| Header redaction, again | Bodies were never looked at, and one held a card number and its security code |

Most were found not by reading but by a probe against a running server, asking whether
the thing the comment claimed was actually true — which is why `CLAUDE.md` says to go and check a
claimed protection rather than believe it, and why the numbers in this repository's commit
messages are measurements rather than estimates.

**Trade-off.** Probing costs more than reading and does not scale: it finds what you thought to
ask about, and the audit is only as good as the questions. Six of the first twelve were found while
looking for something else.

---

## 17. A demo password that can be published, because of what it opens

**Context.** The landing page offered "Open the dashboard", and on a public deployment that led to a
login nobody but the owner could pass: [decision 7](#7-a-requirement-in-a-table-is-not-a-requirement)
made the admin password mandatory, correctly, because it opens everything — the shared config,
every caller's request log, deleting every payment, and callbacks to any address. A visitor could
use the provider APIs with `curl`, but never see the part that shows what a sandbox is for.

The companion dashboard solved the same problem with a role whose password is public, one click
away on its sign-in screen, and which can never dispatch a real run. The lesson carried over:
publishing a password is safe exactly when what it grants is narrow enough to hand to anyone.

**Decision.** `demo` signs in a *visitor*, not an admin. Each sign-in mints a random token of its
own, ten sample payments owned by it, and an inspector session for their callbacks, all expiring
after a day. The token, never the shared password, is the credential after that.

- **Refused unless allowed.** `isAuthenticated` still means the admin and nothing else, so every
  admin route that has not been written with visitors in mind turns them away. The ones that
  have opted in: the payment list, one payment's routes (status, callback, inquiry config,
  delete) and reading the config. Clearing all payments, writing the config and reading the
  request log answer `403`. (Since [decision 31](#31-a-visitor-has-settings-and-a-request-log-of-their-own)
  a visitor reads and writes settings of their own, and reads the log entries for their own
  invoices; the instance's config and the rest of the log stay out of reach.)
- **Ownership is checked where the payment is read.** Each payment route reads through one
  `loadPayment`, which answers "not found" for a payment that is not the visitor's, so the routes
  cannot be used to learn which invoice numbers exist.
- **Nothing a visitor sends decides where a request goes.** Their callbacks go to the inspector
  session fixed at sign-in; naming another address is refused. A visitor's payment also gets the
  30-second ceiling [decision 9](#9-simulation-lives-in-headers-and-a-caller-chosen-number-gets-a-ceiling)
  gave the delay header, on its inquiry delay and its simulated timeout, because it is exactly the
  stranger that decision was written for.
- **Each side sees only its own.** The admin's list leaves visitors' payments out, because two
  hundred copies of the same ten samples are no use there. That is not what keeps a stranger's
  strings off the admin's screen — anyone can create a payment through the public provider APIs
  with whatever description they like, and the admin's list shows it. What makes those strings
  harmless is that the dashboard escapes what it renders.
- **Bounded.** Sign-in has its own rate-limit bucket of ten a minute, a visitor on the admin
  routes is held to the provider APIs' limit, and the instance refuses new visitors past 2,000
  live visitor payments. Each seeded payment measured 0.83–1.06 KB serialised, about 9.2 KB a
  visitor, so the ceiling is about 1.8 MB before any callback history. Expired visitors' payments
  carry their visitor's expiry and the store drops them at it (decision 27); they used to be
  swept by the next demo sign-in, which read every payment to find them.
- **The admin password can never be `demo`.** Refused everywhere, not only when deployed: nothing
  depends on it locally, and the failure it prevents is the published password opening the admin
  surface.

Building it found a bug that had nothing to do with visitors: the inquiry `timeout` simulation
answered `200 {"_timeout":true}` in 8ms and only then hung, so the client timeout it exists to
exercise never fired. It now sends nothing.

**Trade-off.** The admin surface now has two principals, and every new admin route has to decide
which it serves. Refusing by default makes forgetting safe, not free: a route that opts in has to
check ownership itself, and that rule lives in three handlers rather than one place.

The ceiling on visitor payments refuses rather than evicts, so someone signing in from many
addresses can fill the demo for a day and turn everyone else away. Evicting the oldest instead
would let them delete other visitors' sandboxes, which is worse. On KV the count and the seeding
are not atomic, so simultaneous sign-ins can overshoot the ceiling by a few visitors.

Visitors share the admin's global config — a global delay or a forced error the owner sets
applies to their payments too, and they can see it but not change it. The ten-a-minute sign-in
limit covers admin attempts as well, so an owner who mistypes ten times waits a minute. And the
admin can no longer see what visitors did, except by opening a visitor invoice number directly.

*Later:* visitors have settings of their own, which start at the defaults, and the owner's no longer apply to
their payments (decision 31).

---

## 18. The browser holds a session, not the password

**Context.** Signing in on the dashboard stored the admin password in `localStorage`, and in a
cookie readable by script for thirty days, and sent it on every request. The dashboard renders
strings chosen by anyone who can call the provider APIs — invoice numbers, descriptions, request
headers — so every one of its sixty `innerHTML` writes was one missed `escapeHtml` away from
handing the password to whoever planted the string. A probe putting markup in every
caller-controlled field of `POST /api/2c2p/token` found the escaping holds today. The design still
made a single future slip cost the password itself, which does not expire and opens everything
[decision 17](#17-a-demo-password-that-can-be-published-because-of-what-it-opens) lists.

**Decision.** A browser signs in once and receives an `HttpOnly; SameSite=Strict` session cookie,
`Secure` behind HTTPS. The page keeps a marker that it is signed in and nothing secret.

- **Signed, not stored.** The cookie holds an expiry, a nonce and an HMAC keyed by a hash of
  `ADMIN_PASSWORD`. Nothing is written server-side, so `isAuthenticated` stays synchronous for
  every route that calls it, and changing the password ends every session.
- **Twelve hours**, down from the thirty days the password cookie lasted.
- **The password cookie is refused**, not merely no longer set, so a browser still carrying one
  from before signs in again rather than riding it. Its `localStorage` copy is deleted the next
  time any page loads the sign-in or dashboard scripts.
- **Scripts keep the header.** `X-Admin-Password` is unchanged: a script holds the password
  anyway, and has no page to steal it from.
- **Signing in as demo ends an admin session** in the same browser. The admin wins when a request
  carries both, and only the server can clear an `HttpOnly` cookie.

**Trade-off.** Signing out clears the cookie in that browser, but a copy taken before then stays
valid until it expires; the only early revocation is rotating the password, which signs out every
browser at once. A stored session could be revoked one at a time, at the price of a storage read
on every admin request and an `async` `isAuthenticated` threaded through every route.

`HttpOnly` does not make a script on the page harmless: while the page is open, injected script
can still call the admin API as the admin. What it removes is carrying the credential away, and
what the lifetime bounds is how long a stolen one is worth.

A cookie is sent on requests the page did not make, the reason
[decision 17](#17-a-demo-password-that-can-be-published-because-of-what-it-opens) keeps demo
tokens in a header. `SameSite=Strict` is what answers that here: probed in Chromium from another
site, a credentialed `POST` to the clear route arrived without the cookie and every payment
survived. That protection is only as good as the browser's — an old one that ignores `SameSite`
sends the cookie, where a header would never have been sent. The usual cost of `Strict`, a link
from another site landing signed out, does not apply: the dashboard's HTML is public and its data
comes from its own same-site requests, which carry the cookie — also probed.

---

## 19. The admin API answers no other origin, and a page says who may frame it

**Context.** `Access-Control-Allow-Origin: *` covered all of `/api/*`, and the allowed request
headers included `X-Admin-Password`. It was set three times over: by `vercel.json`, by each admin
handler, and by the dev server's own preflight answer. A wildcard sends no cookies, so the session
from [decision 18](#18-the-browser-holds-a-session-not-the-password) was never exposed. The
password header was. A local instance accepts the published default `mockpay`, so any site a
developer visited could send that header to `localhost` and read the answer. Probed in Chromium
from a page on another port, it read that instance's payments, its request log and its config.
Nothing on a public deployment's side stops this either. The attack needs a password the attacker
knows, and only a local instance has one.

The pages sent no security headers at all. The same probe that
[decision 18](#18-the-browser-holds-a-session-not-the-password) describes was run again here. It
put markup in every caller-controlled field of a 2C2P and an Omise payment, then opened the
dashboard, three payment pages and the mock payment page signed in as the admin. Every payload
showed as text and none ran.

**Decision.**

- **The admin API sends no CORS headers anywhere.** `vercel.json` grants them only to the provider
  and sandbox APIs (`2c2p`, `omise`, `inspect`, `demo`), and no longer offers `X-Admin-Password` to
  anything. The admin handlers stopped setting their own. With no grant the preflight fails, so a
  cross-origin request carrying the header is never sent. Probed again afterwards: the reads were
  refused, a `POST` to the clear route never arrived and all seven payments survived. The
  dashboard, on its own origin, works as before.
- **The dev server reads `vercel.json`** (`lib/vercelHeaders.js`) instead of keeping its own copy.
  The copy is how the dev server came to grant more than it needed, and tests that run against the
  dev server were testing the copy.
- **Pages get `frame-ancestors 'none'`, `base-uri 'self'`, `object-src 'none'` and `nosniff`.**

**Trade-offs.**

- **A browser app on another origin can no longer drive the admin API.** Nothing here does that.
  A script or CI job is unaffected, because CORS binds only browsers. The cost lands on someone
  who wanted to build a separate admin front-end in a browser. They would need a proxy, or an
  allow-list entry here.
- **No script CSP.** The pages carry 83 inline `onclick` handlers, in the HTML and in markup
  the scripts build, and five inline `<script>` blocks, so a policy that blocks injected script would block the pages' own script
  too. Moving them out is a refactor of every page. The probe found the escaping holding, so a
  script CSP would be a second line behind one that currently holds, at the cost of that
  refactor. It is not done, and that is the reason.
- **Framing protection is mostly a second line.** `SameSite=Strict` already means a dashboard
  framed by another site is signed out. The mock payment page needs no sign-in, but paying there
  moves no money.
- **`vercel.json` sources are read as regular expressions** by the dev server. Vercel reads them
  as path-to-regexp patterns. The two agree on the patterns used here (`(.*)`, an alternation, a
  lookahead) and would disagree on `:name`. A test pins the outcome for every admin, API and page
  path, so a pattern the two read differently fails there rather than in production.

---

## 20. Escaping text is not the same as vetting an address

**Context.** [Decision 19](#19-the-admin-api-answers-no-other-origin-and-a-page-says-who-may-frame-it)
records a probe that put markup in every caller-controlled field and found it all rendered as text.
That was true, and it was a probe of one kind of sink. A field that is *navigated to* is a different
sink: the mock payment page's "Return to Merchant" button assigned `frontendReturnUrl` to
`window.location.href` after adding two query parameters. The value is whatever the caller of the
public token API sent. `javascript:alert(document.domain)//` is accepted and stored as it stands, and
on the button press it ran on this origin. Measured in Chromium: the dialog opened and said
`localhost`. The `//` comments out the parameters the page appends, so adding them does not break
the script. The payment page in the dashboard had already refused such an address when it drew a
link, so one sink was guarded and its sibling was not.

**Decision.** The page follows the address only when it parses as `http:` or `https:`; anything else
tells the reader there is nowhere to send them and does nothing. The check is an allow-list of
schemes, not a block-list of `javascript:`, because `data:` and `vbscript:` are the next names on
the list a block-list would have to learn. The token API still stores the value unchanged.

**Trade-offs.**

- **The API still accepts and stores an address that is not a web address.** The check is at the
  one place that navigates, not where the value arrives. Rejecting it on creation would also be
  right, and would break a caller that sends a template placeholder such as `{{returnUrl}}` to a
  sandbox that has so far never complained about one. Nothing else navigates to the value
  today (every assignment to `location` under `public/` was read), but a second place that did would
  need its own check, and nothing would notice if it did not.
- **A merchant whose return address is a custom scheme (`myapp://done`) gets no redirect.** A
  mobile app that registers its own scheme is a plausible integration, and this sandbox now
  refuses it with an alert. The cost is real for that caller; allowing it would mean allowing every
  scheme but the dangerous ones, which is the block-list the decision was made to avoid.

## 21. The pages share the portfolio's type, a neutral primary and one name

**Context.** A review of the pages against the other projects in the portfolio, and an axe run over
every page in both themes and at 1280 and 375 px, found that this was the project that looked least
like the rest and the one with the most small inconsistencies. The text was Inter where the others use
Manrope. The accent was green on dark and blue on light, and the primary button was the accent, so
"Send Callback" was the same green as a "Success" badge: a button and an outcome could not be told apart
at a glance. The admin pages were called "Paygate Sandbox" except the payment page, which was "Mock
Payment Gateway" with an "MP" mark. The dashboard and the login page had no `h1`, and the dashboard and
the hosted payment page shared the title "Paygate Sandbox". Seventeen distinct `rem` sizes had grown up
in the stylesheet (0.8rem, 0.85rem, 0.875rem and 0.9rem for text that differs by a pixel), and 57 more
were written inline in the markup and the scripts. axe found `link-in-text-block` on the dashboard and the
payment page: a link in a sentence told from the text by colour alone.

**Decision.** Text is Manrope and code is JetBrains Mono. The accent is a neutral (`#e5e7eb` on dark,
`#1f2937` on light), which keeps the primary button a plain light or dark button; green, red, blue and
amber are left to mean success, failure, pending and warning, and nothing else. The admin pages are all
"Paygate Sandbox". The hosted payment page keeps "Mock Payment Gateway" on purpose, because it is the
page of the gateway this sandbox imitates and is not part of the admin. Every page has a title of its own,
the page first and the site after it, and exactly one `h1`; a loaded payment is titled with its invoice
and provider. Every font size is one of 12, 13, 15, 16, 22 and 28 px, with 32, 40 and 64 px kept for the
big numbers on the dashboard, the landing page and the 404. `test/design-system.test.js` holds each of
these, and each was proven able to fail by putting the old value back and watching the right test go red
(22 changes, 22 red).

**Trade-off.**

- **A neutral accent cannot mark a link by colour.** The two links this step touched are underlined:
  the one in the demo notice and the invoice number in each row. Other places that were coloured by the
  accent (the landing page's footer links, the inspector's address) now read as plain text. They sit in
  lists of links and next to controls rather than in running sentences, and they were not each audited
  for another cue, so a link there may be harder to find than it was.
- **Text is a pixel bigger.** The 14 px text (22 declarations) became 15 px. Nothing overflowed at 1280
  or 375 px (no page was wider than the window), but a table on a width in between
  was not measured.
- **The fonts still come from Google Fonts.** Manrope replaces Inter in the same request, so nothing
  about what a visitor's browser contacts has changed; self-hosting them is a separate decision and was
  not made here.
- **Not fixed here:** the `select` with no name on the payment page, the landing page's scrollable code
  block and small targets, the unlabelled number fields and the `×` buttons. They are the next step, and
  the long, boxed layout of the dashboard and the payment page is the one after.

## 22. Every control has a name, a dialog is a dialog, and what happens is announced

**Context.** After [decision 21](#21-the-pages-share-the-portfolios-type-a-neutral-primary-and-one-name),
6 of the 24 axe runs (6 pages, two themes, two widths) still had findings: `select-name`, critical, on the
payment page, and on the landing page at 375 px a code block that scrolled and could not be reached by
keyboard, and two links under the minimum target size. axe does not see everything, so the dashboard was also
probed in Chromium, which found: nine fields and six close buttons ("×") with no accessible name; six dialogs
that were a `div` with a class and nothing else, so nothing told a screen reader a dialog had opened;
tabs that were buttons; toasts nothing announced; and, measured, that after the status dialog opened
`document.activeElement` was still the button behind it. Tab then walked on into the page under the dialog, and
closing it left the focus nowhere. Row buttons were fifty copies of "Status" and "Callback". The login page's
"Password" label was not tied to its field: the page passed axe only because a placeholder counts as a name
there, and the placeholder is gone as soon as someone types. A test written for this step found that one.

**Decision.** Every field has a name from a label tied to it (`for`), a label around it or `aria-label`, and
`test/accessibility.test.js` reads every page for one. Each overlay holds `role="dialog" aria-modal="true"
aria-labelledby` pointing at its own title, close buttons are `aria-label="Close"`, and a pictograph in a
title is `aria-hidden`. `public/js/dialog.js` is the one place a dialog is opened and closed: the focus goes
to the first field of the body (not the close button before it), Tab and Shift+Tab stay inside while it is open,
and closing returns the focus to what opened it; Escape and a press on the dimmed area close the top dialog.
The first version asked for the focus as the class was added and did nothing, because the overlay fades in over
0.2 s and a hidden control cannot take focus, so it asks again, up to eight more times at 30 ms. Tabs are tabs
(`role`, `aria-selected` kept true by the scripts, `aria-controls` and a labelled panel). The toast container
is a polite live region and a failure toast is a `role="alert"`. A row's buttons say whose they are ("Change
status of INV-1"). The landing page's code block can take focus and says what it is, and a link that is a
target is at least 32 px tall, 44 px on a touch screen. axe afterwards: 24 runs, 0 with findings; keyboard
probe in Chrome: focus enters the dialog, 14 Tabs leave it 0 times, Escape, a press outside and the Close
button each close it and return the focus. 34 changes to the markup, scripts and stylesheet were each put back
and each turned a test red; two of them first survived (a press on an `active` tab inside a dialog was never
tried, and a regular expression for `switchTab` read the rest of the file), and each got a stronger test.

**Trade-off.**

- **Tabs have no arrow-key movement.** Each tab is a tab stop of its own, which works and is not what the
  authoring practices ask for; Left and Right between tabs would be a next step.
- **The page behind a dialog is not made inert.** Tab is held inside by hand and `aria-modal` tells a screen
  reader the rest is out of play, but a screen reader's own cursor can still be moved onto the page behind in
  a browser that does not honour `aria-modal`. `inert` on the page behind would close that and was not used.
- **The row's "⋯" menu was not touched.** It is a button with `aria-haspopup` and now a name; its items have no
  menu roles and no arrow keys.
- **A toast still leaves after three seconds.** It is announced, but someone who needs longer to read it
  does not get it. That is a decision about time limits, not about names.
- **Checked in Chrome only,** by axe, by the probe above and by reading the markup; not with a screen reader.
- **The badges were first checked only on the card, not under the pointer.** A table row's hover colour is
  lighter in dark and darker in light, and a badge's background is a tint with alpha, so what is behind it
  changes the contrast: a FAILED badge was 4.22:1 on a hovered row in light and 3.98:1 in dark, found on the
  deployed site after this decision was merged. `test/contrast.test.js` now checks every badge on both the card
  and the hover colour (34 pairs failed at first), and the text colours moved by a few steps of lightness,
  not by a change of hue. Hovering each row of the demo data in Chrome, light and dark, finds no contrast
  violation; the same check on the site before the fix finds 19 in dark.

*Later:* the first four are closed. Tabs take the arrow keys, the page behind a dialog is inert, the row's "⋯" is a
disclosure and a failure toast stays until dismissed (decision 25), and a row of tabs is one Tab stop (decision 26).

## 23. The payments page is a title and a strip, and the payment page is a title and a list

**Context.** The mockups of decision 21 drew both pages tighter than they were built. Seen at 1,280 px with the
demo's ten payments, the payments page was 1,404 px tall: a tab with one tab in it and the same word as a
heading under it, four stat cards 130 px tall for four numbers, a provider and a method each in a box of
its own, and labels in capitals. The payment page was 1,979 px: twelve facts as tiles in two equal columns, a
status history stretched to the height of the tiles (a card of white space beside a single entry), five emoji
in headings and buttons, and Delete in the row of actions that can be undone.

**Decision.** The payments page is one h1 and a line saying what the page is for; the four counts are a strip
with a rule between them (two by two on a phone); the filter row ends with Refresh; the table's provider and
method are words and the status is the only thing in a row that is coloured; the column heads and the labels
over the fields are words, not capitals; the tabs and the owner's Clear payments are for the owner only,
because a visitor has one section. The payment page is a breadcrumb back to the list, the invoice number as the
h1 with its status beside it, and one line saying provider, method and date; the facts are a description list
(`dl`) with a hairline between rows, in the wider of two columns, with the history as tall as its content;
Delete is set apart at the foot with what it does. "Logout" and "Back to List" became "Sign out" and a
breadcrumb, and the emoji went. At 1,280 px the payments page is 1,278 px tall (it was 1,404) and the payment
page 1,718 (it was 1,979); at 375 px neither overflows sideways.

**Found in the review of this change, before it was merged.** Four things, each fixed and held by a test:
the stats strip drew its rules for four in a row between 641 and 768 px, where an older rule already put the
counts two by two (a rule on the left of the third card, none above it); the heading stayed "Payments" when the
owner switched to the logs, so `switchTab` now sets the heading, its line and the window's title from one
table; the status badge was drawn empty ("-") beside "Loading…" until the payment arrived, and `.badge` sets a
display that beat the `hidden` attribute, so it now has a rule of its own; and at 700 px the filters were one
column of four full-width fields, 400 px of form above the first payment, so between 481 and 768 px they are
two columns with the search across both.

**Trade-off.**

- **The owner's view was not looked at.** It is the same markup with the tabs and Clear payments shown, and the
  tests read it, but signing in as the owner needs a password this work does not use, so the page with its two
  tabs was not seen in a browser.
- **The provider is no longer a colour.** The 2C2P and Omise badges told the two apart at a glance; the words
  do, a little less quickly, and the status colour is no longer competing with them.
- **Row actions were not touched.** Status and Callback still carry a dot and an icon, because below 900 px the
  labels give way to them; taking them out means a different way to name the buttons there.
  *Later:* the labels stay at every width and the dot is gone (decision 26).
- **The Logs tab, the dialogs, the inspector and the mock payment page were not redrawn.** They share the
  stylesheet, so the table heads and filter labels changed in the logs; nothing else was looked at for this.
- **Copy was left for its own pass.** "Total Payments", "Not paid" and the dialog texts are as they were.
- **Checked in Chrome only,** at 1,280, 820 and 375 px, in both themes: axe has no violation on either page,
  hovering every row finds no contrast failure, and the status dialog takes the focus.

## 24. The words: one name for one thing, sentence case, and nothing the page cannot do

**Context.** Every visible string of the payments page, the payment page, their dialogs, toasts and empty
states was read against the code. One was untrue: the callback dialog told the owner to set presets in
"Settings → Custom field presets", and there is no such screen; presets are a key of the config API. One
method had three names (the table's "Machine", the filter's "Self Service", the page's "Self Service
Machine"), and the action that changes a status was "Update status", "Update Status", "Update Payment
Status" and "Status". The rest was register: Title Case on some labels and not others, "Yes, Clear All
Payments", "Failed to …" beside "Callback failed: …", "payment(s)", three emoji.

**Decision.** Sentence case everywhere. A status change is "Change status" on the page's button, the
dialog's title and its button. The method filter offers each method by the name the table shows (Card, 3DS
card, QR, Wallet, Counter, Kiosk, Banking); the payment page keeps the long name, which says more. A toast
that reports a failure says what could not be done ("Couldn't change the status: …"); none says "Please" or
"successfully". A destructive dialog asks a question in its title and names the action on its button
("Clear all payments?" / "Clear all payments"). The count under the list is "10 payments", "1 payment" or
"21–40 of 45 payments". The delete confirmation says the callback history goes too, which it does: the
history is on the payment's record. The presets note names the key and the endpoint and says there is no
form. "Global Configuration" is "Settings", which is what the demo banner already called it.

**Found on the way.** With the callback dialog open, axe found two selects with no name and a remove button
named "✕" in the list of callbacks the scripts write. The accessibility pass of decision 22 ran axe with the
dialogs closed, so it never saw them. They are named by the callback's number now.

**Then, before merging, the four things this entry first left open.** An Omise payment now says that its
charge lookup, `GET /api/omise/charges/{id}`, does not read the inquiry setting; only the 2C2P inquiry does
(a test reads every Omise handler for the setting's fields). The wait in a callback row says "ms" beside the
number. The owner's view was signed into on a local server with the development password from
`.env.example`, and axe found four things the visitor's view does not have: the danger button's red on its tint
was 4.11:1 in dark and white on the filled red 3.35:1, both now on the theme's own text colours and held by the
contrast test; and with no payments the empty row kept the width of eight columns on a phone, so the table
scrolled (it is a block now, and its sentence wraps), its span was 7 of 8 and the error row's 6, and the error
message went into the page unescaped. The settings' warning of "Vercel rate limits (100 requests/hour on Hobby
plan)" was checked against Vercel's limits page, which names no hourly cap on requests for Hobby; it now says
what the page does, once a minute, 60 requests an hour, and that this counts towards the plan's usage. The
other claim about the plan in the code, twelve functions a deployment, is on Vercel's runtimes page and stays.

**Trade-off.**

- **The owner's view was seen only on a local server with no payments of its own.** The empty and error rows
  were looked at; a full list as the owner was not.
- **Two names stay for the same method in two places.** The table and filter say "Card"; the payment page says
  "Credit card (non-3DS)". The page has the room to say more.


**Later: the landing page's footer links.** Decision 21 made the accent neutral and underlined the invoice links
and the banner's, and left the four links in the landing page's footer as they were: no underline, told from the
dots between them by colour alone, so they read as text. They are underlined now, at rest and not only under the
pointer, and a test holds it.

**Later: the inquiry card is a 2C2P payment's only.** The note added above, saying an Omise payment's charge lookup
does not read the inquiry setting, described a control that did nothing on that page. The owner chose to take the
control away instead: an Omise payment shows no inquiry card, and the note is gone. A 2C2P payment is unchanged.

## 25. A toast stays to be read, tabs take the arrow keys, and the page behind a dialog is inert

**Context.** Decision 22 named four things and left them: tabs with no arrow keys, the page behind a dialog not
made inert, the row's "⋯" announced as a menu it did not behave as, and a toast that left after three seconds,
a failure included.

**Decision.**

- **Toasts** come from one file, `toast.js`, for both pages (each page had its own copy). A failure stays until it
  is dismissed; a confirmation stays five seconds, and not while the pointer or the focus is on it. Each has a
  24px "Dismiss" button, at most three are on the screen (the oldest leaves first), and the message is set as
  text, never markup.
- **Tabs** (`tabs.js`): Left and Right move to the tab beside, round from the end, Home and End to the first and
  the last, and the tab moved to is chosen by its own click, as the WAI-ARIA tabs pattern does with automatic
  activation.
- **Dialogs** (`dialog.js`): while one is open, everything under `<body>` that is not a dialog or the toasts is
  `inert`, and it comes back when the last dialog closes. Only what the file made inert is given back.
- **The row's "⋯"** is a disclosure: `aria-expanded` and `aria-controls`, no `aria-haspopup`; opening it puts the
  focus on its first item, and Escape closes it and gives the focus back to the button.

Checked in Chrome: opening "⋯" with Enter focuses "View details" and Escape returns to the button; with the callback
dialog open the banner, header and main are inert and nothing is after it closes; ArrowRight on "Sequence" chooses
"Custom payload" and shows its panel, Home goes back; after six seconds a failure toast is still there and a
success has gone; the dismiss button is 24 by 24 and removes it. axe has no violation on either page or in either
dialog.

**Trade-off.**

- **The tabs keep every tab as its own Tab stop.** The pattern asks for one stop with the arrows moving inside; the
  arrows are added and the stops left, because the tabs' own scripts set `aria-selected` and would have to set
  `tabindex` as well.
  *Later:* one stop per row, set by `tabs.js` from `aria-selected`, so those scripts were not touched (decision 26).
- **A failure that stays has to be dismissed,** and three of them fill the corner until it is. Three is the cap so
  they cannot fill the side of the page.
- **`inert` is a browser feature.** A browser without it gets what it had: the focus held by hand and `aria-modal`.


---

## 26. A row of tabs is one Tab stop, and the row's buttons say what they do at every width

**Context.** Two things decisions 23 and 25 left. Every tab was its own Tab stop: the arrow keys moved between tabs,
but Tab also went through each of them before reaching what followed. And below 900 px the row's Status and
Callback lost their words, "before the table starts scrolling" as the stylesheet put it, which left Status as a 7 px
coloured dot.

Measured before changing it, in Chrome with the demo's payments: the table scrolls from 1,024 px down whether the
words are there or not. At 820 px it was 293 px wider than its box without them and 385 px with them. The words
were not stopping the scroll; they were 92 px of it.

**Decision.**

- **One Tab stop per row of tabs.** The chosen tab has `tabindex="0"` and the others `-1` (the first, if none is
  chosen), as the WAI-ARIA tabs pattern asks. `tabs.js` sets it when the page loads and again whenever an
  `aria-selected` changes, through a `MutationObserver`, so the scripts that choose a tab still only set
  `aria-selected`.
- **Status and Callback keep their words at every width.** The rule that hid them below 900 px, and the one that
  brought them back on a phone's cards, are gone.
- **The dot is gone.** It repeated, in colour alone, the status the row's badge already gives in words.

Checked in Chrome: Tab from the chosen tab goes to the next control after the row (the payments page's section
tabs as the owner, and the callback dialog on both pages); ArrowRight moves the stop with the choice, and Shift+Tab
then Tab comes back to the newly chosen tab. The buttons read "Status" and "Callback" at 1,280, 820, 700 and
390 px, with no page overflow and no axe violation. axe once reported low contrast inside the callback dialog when
it ran within 0.2 s of the dialog opening: the overlay was still fading in (opacity 0.58). After the fade it
reported none, twice. Eight mutations, each failing a test in `keyboard.test.js`.

**Trade-off.**

- **Between 641 and 900 px the table scrolls 92 px further** than it did. It already scrolled there, so this
  is more of a scroll a visitor already has, not a new one. Above 900 px it scrolls 14 px less, the dot's width.
- **The status is no longer beside the button that changes it.** It is two columns to the left, in the badge.
- **The Tab stop depends on `MutationObserver`.** Without it, the stop is set once when the page loads and does not
  follow a change of tab; the arrows still work.
---

## 27. What an anonymous caller stores has a size, a type and an end

**Context.** The provider APIs are unauthenticated on purpose (decision 3), and a security review on
14 October 2026 found three ways that cost the admin, none of which needed a sign-in:

- **A type.** `"invoiceNo": 12345` was stored as a number. The dashboard's Payments and Logs tabs called
  `.slice` on it and stopped rendering, and the admin search called `.toLowerCase` on it and answered 500,
  until the row was deleted by hand.
- **A size.** Every field was stored at whatever length it arrived. One request could hold megabytes.
- **An end.** Nothing was ever dropped. And the routes that look a payment up by something other than
  its key, the 2C2P payment page by token and the Omise charge routes by charge id, read every payment
  to do it, one KV request each. So every anonymous request cost more for as long as the instance lived.
  Demo sign-in read the whole store twice: once to delete expired visitors' payments one at a time, once
  to count the live ones. On the deployed instance one demo sign-in took 10.5 seconds, and three more
  had no answer within 30.

**Decision.**

- **Type and size are checked first.** `invoiceNo` must be a string of at most 50 characters (2C2P's own
  limit) with no control characters, and a request body over 16 KB is refused with 413. Both checks run
  before anything else reads the body, so the forced-error path cannot log what they refuse. Records
  stored before this are read back with the invoice number as a string, log entries are written that
  way, and the dashboard turns what it is given into a string before shortening it.
- **Every payment has a deadline, a week after it is first saved** (`PAYMENT_TTL_SECONDS`). It is
  absolute, like the inspector's (decision 10): later saves keep it. KV is told to drop the key then.
  The local store leaves it out of every read. A demo visitor's payments take their visitor's expiry.
- **Lookups do not read every payment.** KV keeps a `payref:` key per payment token and Omise charge id,
  written beside the payment and expiring with it. Payments saved before the index existed are added
  to it by the first lookup that misses, once. After that a miss is an answer. Reading every payment,
  which the admin list still does, fetches 200 keys a request instead of one each.
- **Demo sign-in counts visitors, not payments**, from a sorted set scored by expiry. The sweep is gone.

Tested against an in-memory stand-in for the KV client (`test/storage-kv.test.js`), because every other
test runs on local files and the KV half, the half that is deployed, had no test at all. Twenty-one
mutations across this decision and the next, each failing its test.

**Trade-off.**

- **A payment needed for longer than a week has to be created again.** For a sandbox that is cheap, and
  the alternative was a store that only grows.
- **Payments stored before this have no deadline** and stay until deleted, as before. Only a later
  save gives them one.
- **Visitors signed in before the index are not counted**, so for one day after deploying the ceiling
  can admit up to that many more.
- **50 characters and 16 KB are this sandbox's limits.** A test suite that sends longer invoice numbers
  than 2C2P accepts will now hear about it here, which is the earlier place to hear it.

---

## 28. A name is judged by where it points

**Context.** Decision 5 made the guard match the metadata address in every spelling. It still judged
only spellings. `169.254.169.254.nip.io` is a public DNS name that answers with the address written in
it, and it went through in every mode, beside a comment and a doc saying the metadata address is refused
"regardless of mode". So did `localtest.me`, which answers 127.0.0.1, on a deployment that refuses
loopback. So did `localhost.` and `metadata.google.internal.` with their trailing dots, and IPv6 forms the
prefix checks did not know: `fe90::1` (link-local runs from fe80 to febf, and the check was
`startsWith('fe80')`), `64:ff9b::a9fe:a9fe` (NAT64) and `2002:a9fe:a9fe::1` (6to4), the last two
both carrying the metadata address. The finding came from running the guard against those inputs, not
from sending anything.

**Decision.** Before a callback is sent, its host's name is resolved, and every address it has is judged
by the same rules as an address written in the URL. Trailing dots are removed before any check. IPv6
literals are parsed into their eight groups, and the ranges are checked by mask. NAT64, 6to4,
IPv4-mapped and IPv4-compatible addresses are judged by the IPv4 address they carry. Teredo,
documentation and site-local addresses are refused where private ones are. A name that does not resolve
is reported as a failed callback, not a blocked one.

**Trade-off.**

- **The address is not pinned.** `fetch` resolves the name again when it connects, so a name that
  answers a public address to the check and a private one a moment later (DNS rebinding) still gets
  through. Pinning means connecting to the checked address, which the built-in `fetch` cannot do
  without another dependency. The worst case left is a POST whose answer is never shown. That limit is
  stated in `lib/urlGuard.js` and in docs/architecture.md, not implied away.
- **Every callback to a name costs a lookup first**, a few milliseconds that the connection would have
  spent anyway.

---

## 29. The review's lows: ids, error text, the dev server and the log write

**Context.** The 14 October review's low findings, after decisions 27 and 28 had taken its mediums:

- **Two capabilities came from `Math.random`.** An Omise payment token is what the mock-pay page acts on, so
  whoever holds it can pay or cancel the payment. An inspector session id is all that stands between a stranger and
  what it captured. Both were the time plus nine or six characters of `Math.random`. The comment above the inspector
  said its ids had "enough entropy".
- **Answers carried the error's own text.** `'System error: ' + error.message` and its relatives, in eleven places,
  told any caller what had broken inside.
- **The dev server served any path.** It took the path as sent, `..` and all, so `/../.env` answered with the
  repository's own `.env`, which holds the admin password. It listened on every interface too.
- **Every logged answer waited on four KV calls in a row**: `set`, `zadd`, a `zscore` to check the `zadd`, and a
  `zcard` to decide on cleanup. On the deployed instance an answer refused before any other work still took 1.3 to
  2 seconds.

**Decision.**

- **Both ids come from `randomBytes`**: 192 bits for the Omise token, as 2C2P's already had, and 128 for an
  inspector session.
- **An answer says `System error` or `Internal error`**, and the message goes to the server's log. A test scans every
  route for an error's message outside a `console` call.
- **The dev server resolves each path inside `public/`** and answers 404 to anything that resolves outside it. It
  listens on `127.0.0.1` unless `HOST` says otherwise.
- **A log write is `set` and `zadd` together**, one round trip. One write in twenty also trims the index back to
  500, deleting the trimmed entries with it.
- **The simulation config is read once a request** (15 October). `applyDelay` and `checkForceError` each read it,
  two round trips in a row at the top of every provider route. That is why Omise stayed about half a second slower
  than 2C2P after the change above: a refused 2C2P request is turned away before either read, and an Omise one is
  not. Measured on the deployed instance by sending `X-Mock-Delay: 1`, which skips one read: the median Omise answer
  over ten went from 1.19 s to 0.86 s. The read is shared within a request and not across them, so a config change
  still applies to the next request.

Nine mutations, each failing its test. One survived at first: putting the `zscore` back went unnoticed because the
KV stand-in had no `zscore`, so the call failed quietly inside the log write's own error handling. The stand-in has
one now, and the mutation fails.

**Trade-off.**

- **Between trims the log index can run a few entries over 500.** Each entry still expires after seven days.
- **A failed index write is logged, not checked.** The `zscore` that checked it cost a round trip on every answer.
- **A caller who hits a 500 learns less.** The server's log has what the answer used to say.
- **The dev server is not reachable from another machine by default.** Running it in a container, or for a phone on
  the same network, needs `HOST=0.0.0.0`.

## 30. The demo is the front door, and the owner's sign-in is folded away

**Context.** The login page opened on a password field with the focus in it, and under that, a secondary "Try the
demo" button and a sentence giving the password `demo`. Almost everyone who reaches that page from the portfolio is a
visitor, and the first thing they met was a lock they had no key to. The companion run dashboard had just moved to a
single "Log in to demo" button for the same audience, so the two portfolio apps also disagreed about how to get in.

**Decision.**

- **"Log in to demo" is the page's primary button, first under the title.** It signs in with the published password
  from the page itself; a visitor never types or reads it. The API is unchanged: `POST /api/admin/login` still takes
  `{"password":"demo"}` (docs/api.md), so a script that uses it keeps working.
- **The owner's password form sits in a `<details>` labelled "Owner sign-in", shut by default**, with no autofocus.
  Its button is secondary.
- **The admin password stays.** The run dashboard removed its real roles altogether, because it is only ever a demo.
  This is a tool people deploy for themselves (docs/deployment.md), and on their copy the admin password is what
  guards the config, the request log and clearing every payment. On the public instance it is the owner's way in to
  run it.

Five mutations, each failing its test in `test/login-page.test.js`: the demo button moved under the form, made
secondary, the form opened by default, autofocus put back on the password, and the demo sign-in filling the owner's
form again.

**Trade-off.**

- **The public instance still holds one real secret.** Unlike the dashboard, `ADMIN_PASSWORD` is set there and opens
  more than a visitor can see. Everything decision 7 and decision 18 say about it still applies.
- **The owner takes one more click.** Opening "Owner sign-in" before typing. A self-hosted copy with no visitors pays
  that on every sign-in.
- **A visitor still cannot see settings or the request log.** Those stay the owner's, as decision 17 set out; the
  page now says so beside the button instead of under a password.
  *Later:* they have settings and a request log of their own (decision 31); the owner's are still the owner's.

## 31. A visitor has settings and a request log of their own

**Context.** Decision 17 kept the settings and the request log from visitors, and rightly: the settings apply to
every caller of the instance, and the log holds every caller's traffic, callback addresses included. So a visitor
saw half the product. The settings button and the Request logs tab were simply not there, and the banner said
"Settings and logs stay with the owner". The run dashboard had just shown the other way: every visitor gets a
sandbox where every control works on their own data.

**Decision.**

- **Each visitor has settings of their own**, in `lib/demoSettings.js`, keyed by the owner id in their invoice
  numbers and kept until they expire. They start at the defaults, never the owner's: starting from the owner's
  would show a stranger how the instance is set, and change under them when the owner changed it.
- **They apply to what is the visitor's.** A provider request carrying a live visitor's `X-Demo-Token` gets that
  visitor's delay, forced errors and failure rate, and never the instance's; without the header a request is
  answered as before. A callback for a visitor's payment is duplicated by that visitor's setting, whoever sends it.
  Auto-refresh and the custom-field presets are the visitor's dashboard's.
- **Not retention.** `logTTLDays` stays the owner's; a visitor setting it gets `400`.
- **A visitor's delay is held to the ceiling twice**: refused past `MOCK_MAX_DELAY_MS` when it is saved, and cut to
  it where the request actually waits. The second is the one that holds if a stored value ever gets past the first.
- **One check for both.** The owner's and the visitor's updates go through the same `invalidUpdate`; a visitor gets
  fewer keys and a ceiling. Writing it once tightened the owner's side too: `duplicateCallback` must now be a
  boolean and a forced error a code (letters, digits and underscores), empty, or null, where before anything was
  stored.
- **The log is filtered by invoice number.** A visitor reads the entries whose invoice starts with their own
  `DEMO-<owner id>-`, counted as theirs, across the whole log rather than among the newest page of everyone's.
  Clearing the log stays the owner's.
- **The page shows them.** The settings button and the Request logs tab are there for a visitor; the dialog says the
  settings are theirs and what they reach; the log says it is the requests for their payments. Clear is the owner's
  alone, so it is not drawn for a visitor.

Fifteen mutations, each failing its own test: ten on the server (the token ignored, settings starting from the
owner's, a visitor's save writing the owner's config, the owner's keys allowed, no ceiling on save, duplicates
ignoring the visitor, the log unfiltered, the log filtered only within the newest page, no ceiling where the delay
is applied, a visitor clearing the log) and five on the page.

**Trade-off.**

- **A provider request with the header costs two more reads**, the visitor and their settings. One without it costs
  what it did.
- **A visitor's settings reach their requests only when the request says whose it is.** A visitor who tries the
  provider API with `curl` and forgets `X-Demo-Token` gets the instance's settings, and may think theirs do nothing.
  The dialog says the header is needed.
- **A payment a visitor creates through the provider API is not theirs.** It has no owner, so it is not in their
  list or their log. Their world is the ten payments they were given.
- **A stranger can write into a visitor's log.** The invoice numbers are not secret, so anyone can send a provider
  request naming one, and its entry shows in that visitor's log. It is the stranger's own request, escaped when
  drawn; a visitor never reads anyone else's traffic.
- **"Duplicate callbacks" does not touch a sequence.** The Send callback dialog sends a sequence, and a sequence
  sends exactly what it lists, as it always has for the owner too. A visitor sees the duplicate on a callback sent
  with a status change. The docs say so, and since 1 December the setting itself does: "Send each single
  callback twice", with a line on what a sequence does instead.

---

## 32. A repeat is the same callback, and a failure is one the provider sends

**Context.** A review on 22 December 2026 followed the scenario guide as a stranger would, and the
duplicate-webhook scenario did not send a duplicate. When a payment had no reference number or
approval code stored, each callback drew new random ones, and every Omise webhook got a new event
id. A handler that correctly ignores an event it has seen, or an approval it has booked, saw two
different payments. The scenario failed good handlers.

The same review compared the Omise side with Omise's documentation. Creating a charge answered
`{"data": {…}}` where Omise answers with the charge. A failed charge was sent as `charge.failure`, an
event Omise does not have, with a null `failure_code`. The code for insufficient funds had an "s"
Omise's does not.

**Decision.**

- **What a repeat has to repeat is worked out, not drawn.** The reference number and approval code
  come from a hash of the payment when none is stored, so a callback, its repeat, an inquiry and a
  later status change all name the same approval. An Omise event's id comes from the charge, the
  event, the outcome and when the payment last changed.
- **One builder for the Omise charge** (`lib/omiseCharge.js`). There were three, and they disagreed.
- **A failure is `charge.complete`, with the status and one of Omise's failure codes.** The
  documentation names no event for a failure, so this one is a choice, and api.md says so.
- **Rewriting happens inside `executeCallback`**, where every callback passes, not in two of its three
  callers.
- **Card numbers and security codes are redacted from logged bodies**, and the 16 KB limit of
  [decision 27](#27-what-an-anonymous-caller-stores-has-a-size-a-type-and-an-end) holds on every
  provider route.
- **Retrieving a charge takes the simulation headers.** It has a route file of its own, which applied
  neither.

Ten tests hold it, and all ten fail on the code before it.

**Trade-off.**

- **A client written against the old Omise shape breaks.** Code that reads `response.data.id`, or
  listens for `charge.failure`, has to change. It would have broken against Omise too, and finding
  that out here is what a sandbox is for.
- **Two deliberate events with the same outcome cannot be told apart by id.** Sending "success" twice
  is always a repeat. A second, different success needs a second payment, as it does in life.
- **A forced Omise error still answers 200.** Omise uses 4xx and 5xx. The README says so.

---

## How to add a decision

Write it while the reasoning is still fresh, and include the cost. If the trade-off section reads
as "no real downside", the decision has not been examined hard enough — go back and find who it
makes life worse for.

Add it to the Contents at the top. `test/decisions-doc.test.js` checks that the list and the
headings agree, so a decision that never reaches the index fails the suite rather than quietly
becoming unfindable.
