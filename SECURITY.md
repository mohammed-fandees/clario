# Security Policy

## Reporting a vulnerability

Please **don't** open a public issue for security problems.

Report them privately through
[GitHub Security Advisories](https://github.com/mohammed-fandees/clario/security/advisories/new),
with steps to reproduce and the impact you see. You'll get a first reply within a few days.

## Scope

Clario reads source code it didn't write, often from repositories its user didn't write either. It
runs locally, makes no network requests during analysis, and never executes the code it analyzes.
Reports we especially want:

- analyzing a crafted repository leads to code execution, file writes outside the output path, or
  reads outside the project root;
- a crafted `.cgraph` file runs script in the viewer or reaches the local file system through it;
- the local viewer server is reachable from other machines or other origins;
- risks in the build, release or npm publishing pipeline.

## Supported versions

Before 1.0, only the latest release gets security fixes.
