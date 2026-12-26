# M3 (Verification): handoff

## PR description

**M3: answer verification**

Implements `IVerification` in `apps/server/src/verification/`.

- Each answer goes: answer bank (exact or typo match), then cache, then AI, then the host review list.
- AI calls use OpenAI Structured Outputs, 4 s timeout, at most 8 at once, identical answers share one call.
- Background work runs on pg-boss (Postgres). Failed jobs retry twice, then go to the host.
- No `LLM_API_KEY` / `LLM_MODEL`: every unknown answer goes to the host. The game still works.
- A retry never overwrites a host decision. Unchecked answers are picked up again after a restart.

Adds `openai`, `pg-boss`, `p-limit` to `apps/server`. No other shared files changed.

Tested: `pnpm -r test`, `pnpm -r typecheck`, `pnpm -r build`, lint. One 200-player game on real
Postgres and Redis with a **stand-in** AI (200 answers checked in under 1 s, 3 AI calls). That game
needed the fix in "Message for M2" point 2, faked inside the test.

**Not tested:** a real OpenAI call, and how long real AI answers take.

## Message for M2

> M3 is ready to plug in. Two things in your files:
>
> 1. In `apps/server/src/index.ts` `main()`, create and pass in the real modules:
>    ```ts
>    const repo = createRepo(env.DATABASE_URL);                 // ./db/repo.js
>    const verification = createVerification({ redis, repo });  // ./verification/index.js
>    const server = createServer({ env, redis, repo, verification, registerAdmin: ... });
>    ```
>    Call `await verification.close()` in `shutdown`, and remove the "in-memory stubs" warning.
>
> 2. **Blocker:** with the real database every answer fails
>    (`submissions_round_id_fkey`), because nothing creates the round row. Before answers are
>    accepted, someone needs to call `repo.ensureRound({ id: roundId, gameId, questionId,
>    state: 'QUESTION_OPEN' })`. `ensureRound` is on M6's `KrillionRepo`, not on `IRepo`,
>    so agree with M6 where it goes.

## Message for M6

> FYI: `ensureRound` is never called by the game server (see the message to M2). Also, the server
> derives its own `submissionId`, which differs from the UUID your table generates. M3 looks up the
> real id by round and player, so verification is unaffected, but check nothing else relies on it.

## For the team

- Confirm the AI provider and model, and who holds the API key.
