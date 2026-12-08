# GitLab MR Review Checklist

Use this checklist against the actual changed code. Apply only the items relevant to the patch.

## Correctness and behavior

- Are conditions, state transitions, and return values correct?
- Are empty, null, malformed, duplicate, and out-of-range inputs handled?
- Are error paths consistent with the public contract?
- Could the change break existing callers, persisted data, or command-line behavior?
- Are asynchronous operations awaited and failures propagated?

## Security

- Is authorization checked at the correct resource boundary?
- Can untrusted input affect paths, commands, queries, or URLs?
- Are secrets, tokens, personal data, and internal response bodies excluded from logs and errors?
- Are permission checks enforced by the server rather than trusted to the client?
- Are unsafe defaults or bypasses introduced?

## Concurrency and lifecycle

- Can concurrent requests race on shared state?
- Are locks, cancellation, retries, and idempotency handled correctly?
- Are files, processes, sockets, timers, and other resources closed on every path?
- Can a child process or background task outlive its owner unexpectedly?

## Compatibility and maintainability

- Does the patch preserve the supported Node.js/runtime and platform baseline?
- Are API response fields optional or nullable where the remote contract permits?
- Are deprecated or version-specific API fields used as hard requirements?
- Is the implementation placed in the correct architectural layer?
- Does it duplicate existing shared behavior or introduce unnecessary dependencies?

## Tests

- Does each behavior change have a test?
- Are both success and failure paths covered?
- Do tests verify externally observable behavior rather than private implementation details?
- Are boundary conditions and regression scenarios covered?
- Do tests avoid real credentials, external network dependencies, and nondeterministic timing?

## Finding quality

Only report a finding when the patch provides concrete evidence of a defect or material risk.

For each finding, state:

- Severity.
- File and relevant changed lines or diff hunk.
- Triggering condition.
- Observable impact.
- Specific remediation.

Do not report personal style preferences as defects.
