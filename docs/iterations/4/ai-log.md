# Iteration 4 AI Log

## How we used AI

We used AI to generate code and tests, and to help plan new features. AI also handled most of the refactoring for the code smells we identified. Every AI output was reviewed twice: first by the team member developing the feature, then again in the pull request before it was merged. AI can get things wrong when it is given the wrong context, so we never accepted its output without checking it first.

## Examples of AI usage and what it got wrong

- **Banning users: where the ban lives.** We wanted a `ban` table so each ban keeps its reason, the admin who made it and its dates. AI pointed out that a `"user".is_banned` column already existed and asked which would be the source of truth. We proposed checking a ban through an `is_banned` function. AI made it a SQL function called with PostgreSQL's functional notation (`u.is_banned` means `is_banned(u)`) and dropped the column. Every query that wrote `u.is_banned` kept working, but the release already deployed read a bare `is_banned` in its authentication queries. Because the deploy runs migrations before it publishes the new code, that release would have failed on login and on every authenticated request during the deploy and after a rollback. A teammate caught this in the pull request review. We kept the column and added a trigger on the `ban` table that recalculates `is_banned` whenever a ban is added, lifted or deleted (`backend/db/migrations/018_ban.sql`). This specific case highlights how AI does not possess a critical atitude and will go along with whatever the user decides, without checking it end to end.

## Reflection on AI usage

AI helped us write and review code much faster. It was especially useful in reviews, where it found small problems we might otherwise have missed. Without it, we would be much less productive, although we do not feel we relied on it too much.

The ban example showed us that AI can follow an incorrect plan without challenging it. We now ask AI to propose implementation plans and review those plans before starting, instead of always giving it a plan we wrote ourselves. Working from a reviewed plan has given us more consistent results and fewer hallucinations, but we still need to check the plan and the resulting code.

We made major project decisions ourselves and wrote personal reflections, such as retrospectives, without AI.
