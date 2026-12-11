---
tagline: Runs matched trials, resumes them within a budget and grades them, stopping before any winner is named.
---
## What it does

It runs each arm on the same task and repeat in a fresh workspace outside the project, records the skills that actually loaded, and writes each trial atomically. An interrupted run resumes without repeating finished work, infrastructure errors are retried once and kept apart from real task failures, and a budget stops the launches. Outcomes are graded first; open-ended comparisons are judged blind in both orders. It records a verdict-ready run and does not say who won.
