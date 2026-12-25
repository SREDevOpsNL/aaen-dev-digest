# Payments API review guide

This guide tells a reviewer what matters in a change to the payments API. It is
a sample document for the DevDigest browser tests and describes no real system.

## Money and amounts

Amounts are whole numbers in the smallest unit of the currency. A change that
stores or compares an amount as a floating point number is a defect, because
rounding differences add up over many payments. Every amount travels together
with its currency code. Code that adds two amounts must first check that both
use the same currency. A conversion between currencies records the rate that was
used and the time at which it was read, so that the result can be explained
later. A negative amount is never accepted from a client. A refund is its own
record that points at the payment it returns, and the sum of all refunds for one
payment must not exceed the captured amount.

## Idempotency

A client may send the same request twice, for example after a lost connection.
Every request that creates or changes a payment carries an idempotency key. The
first request with a key does the work and stores the answer. A later request
with the same key and the same body returns the stored answer without doing the
work again. A later request with the same key and a different body is rejected
with a clear error. The key is scoped to one merchant, so two merchants may use
the same value without seeing each other. The stored answer is kept for at least
one day.

## Status changes

A payment moves from pending to captured or to failed, and from captured to
refunded. No other move is allowed. The code that changes a status states which
status it expects to find, and the change happens only if the payment still has
that status. This prevents two workers from capturing the same payment. Every
change of status is written to an append-only history with the time, the cause
and the person or service that made it.

## Secrets and personal data

Keys for payment providers come from the environment or from a secret store.
They never appear in the source code, in a test fixture, in a log line or in an
error message. Card numbers are not stored by this service. A log line may name
a payment identifier and a merchant identifier, but it must not contain a name,
an address, an email or any part of a card. Error answers sent to clients say
what the client can correct and nothing about internal tables or queries.

## Limits and abuse

Public endpoints limit how many requests one merchant may send in a minute. The
answer to a request over the limit says when to try again. Limits are counted in
a shared store, so that adding a server does not raise the limit. A request body
has a maximum size, and a list endpoint returns at most one page at a time.

## Database changes

A list of payments is read with one query, not with one query for each row. A
new filter comes with an index that supports it. A migration that changes a large
table is split into steps that keep the service running: add the new column,
write to both, copy the old values, move the readers, and only then remove what
is no longer used.

## Notifications to merchants

A notification is signed, so that the merchant can check where it came from. If
delivery fails, the service tries again with growing pauses and gives up after a
day. A merchant may receive the same notification more than once, and the
documentation says so.

## Tests

A change comes with tests for the success case and for the ways it can fail. A
test for money uses exact values. A test never calls a real payment provider.
When a defect is fixed, a test that fails without the fix is added beside it.

## Calls to payment providers

A call to a provider has a time limit. A time limit that runs out does not tell
us whether the money moved, so the payment stays pending until the provider
confirms the result. The service asks again about pending payments on a
schedule and never guesses the outcome. A retry of a charge is sent with the
same provider reference as the first attempt, so that the provider can recognise
it. Errors from a provider are mapped to a small set of our own error codes, and
the original answer is kept for support staff after secrets are removed from it.

## Records and reporting

Every captured and refunded payment appears in the daily report for its
merchant. The report is built from the status history, not from the current
state, so that a report for an earlier day does not change later. Totals are
grouped by currency and are never added across currencies. The day boundary of a
report is defined in one time zone that is written in the merchant's settings.

## Changes to public answers

A field that clients already receive is not removed or renamed without a new
version of the interface. Adding an optional field is allowed. A new value in a
list of statuses is announced before it is sent, because clients may treat an
unknown value as an error.

## What a review should say

A finding names the file and the line, explains what can go wrong for a merchant
or a customer, and suggests a concrete fix. A remark about style alone is not a
finding.
