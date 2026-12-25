# Payments API

This service accepts payment requests from merchant applications, records them,
and reports their status. It is the sample project behind the DevDigest browser
tests, so the text here is short and describes nothing real.

## What it does

- Creates a payment for a merchant and returns its identifier.
- Reports whether a payment is pending, captured, refunded or failed.
- Sends a notification to the merchant when the status changes.

## How we work

Every change is reviewed before it is merged. The review guide in the
`.devdigest` folder lists what a reviewer looks for.
