#!/usr/bin/env node

const expectedStatus = 401;
const receivedStatus = 200;

console.log("OnPath Phase 3 fixture: protected route auth status");
console.error("FAIL test/auth-status.test.mjs");
console.error(`Expected status ${expectedStatus}, received ${receivedStatus}`);
console.error("Assertion: protected route should reject anonymous requests.");

process.exit(1);
