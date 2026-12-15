---
name: secure-coding
description: Apply defensive controls at CarePlus trust boundaries. Use for uploads, exports, rich text, integrations, secrets and defensive security review.
---

# Secure Coding and Vulnerability Prevention

## Purpose

Apply defensive controls at CarePlus trust boundaries.

## When to use

Use for uploads, exports, rich text, integrations, secrets and defensive security review.

## Development procedure

Trace data to SQL, browser, filesystem or network. Apply destination-specific controls and map them to ASVS evidence in the security policy.

## Rules

Validate types and sizes, encode content for its destination, use safe headers, and protect logs and caches. Allow only approved outbound destinations.

## Security requirements

Quarantine attachments before release, generate private keys for stored objects, check record scope on download, constrain egress, and protect credentials.

## Common mistakes

Avoid extension-only file checks, reflective credentialed CORS, shell interpolation, arbitrary URL fetching and weakened shared-environment controls.

## Testing requirements

Check rejected files, unauthorized downloads, unsafe text handling, invalid origins or destinations, redacted errors, and relevant scan results.

## Completion criteria

Controls have evidence and outstanding security findings are recorded with owners and release impact.

See [Agent rules](../../AGENTS.md), [Strict constraints](../../CONSTRAINTS.md), and [Security policy](../../SECURITY.md).
