# L02 P1 fixture walkthrough

The [3:01 demo video](l02-p1-fixture-demo.mp4) is recorded at 1920 × 1080 and shows the attached LMS P1 product flow in one isolated DevDigest session:

1. Run Scan produces three mechanically grounded candidates in the Conventions UI.
2. Accept two candidates and reject one.
3. Create an enabled Skill from the accepted candidates only and link it to General Reviewer. The Skills page and General Reviewer's Skills tab show the saved link.
4. Open seeded PR #501, choose General Reviewer from the readable Run Review menu, and inspect its completed review and run trace. The Skills block contains the two accepted rules and omits the rejected rule.

This is a deterministic fixture demonstration, **not** a fresh live provider extraction or review. The visible banner says so and notes that code selects the sampled files while the fixture model only proposes rules. The API injects mock providers for every configured model provider, injects an empty secrets provider, and uses a marked disposable Testcontainers database. The shown model name is seeded configuration; the run has no provider credentials and reports zero cost. The source sample and candidate responses are defined in [the demo entry point](../../../../server/demo/l02-p1.ts).

To reproduce from a clean native WSL checkout, install the package lockfiles with their own package managers, then run these in two terminals:

    cd server
    API_PORT=3101 WEB_PORT=3100 pnpm exec tsx demo/l02-p1.ts

    cd client
    NEXT_PUBLIC_API_BASE=http://localhost:3101 NEXT_PUBLIC_L02_FIXTURE_DEMO=1 pnpm exec next dev -H 127.0.0.1 -p 3100

Open http://localhost:3100. Use the Conventions page, then PR #501. Stop both terminals after the walkthrough. The demo entry point starts a fresh disposable database on every run.

The earlier, separate [real extraction evidence](https://github.com/SREDevOpsNL/aaen-dev-digest/blob/7d2f13cb5fc505f1ad3999106493ccccb372f1ca/docs/homework/L02/evidence/conventions-live-extraction.md) documents a provider-backed extraction; it is not shown as a live call in this video.
