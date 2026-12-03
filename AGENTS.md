# BelizeMap agent workflow

## Independent verification

After each batch of implementation changes, ask a dedicated code reviewer to
inspect the diff and independently verify the affected behavior before reporting
the work complete. Reuse the code reviewer when available.

For changes that affect what users see or do, also ask a separate UI reviewer to
exercise the affected screens and controls in the running app. Use iOS and
Android as available and check English and Spanish in light and dark mode where
the affected screens support them. Review color and contrast, the accuracy and
presentation of displayed content, buttons and their behavior, visible text,
layout, and the complete user flow. Ask the UI reviewer to report the observed
issue, platform, language, appearance, reproduction steps, and screenshot
evidence where available.

Give each reviewer the intended behavior, review scope, and applicable test and
device constraints. Reviewers report findings and verification gaps. The
implementing agent addresses actionable findings, runs the affected checks, and
sends the revisions back to the relevant reviewer. Repeat until reviewers have
no actionable findings or an external blocker prevents verification. Report any
remaining verification gaps in the handoff.
