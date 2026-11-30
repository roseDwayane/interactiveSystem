/* Playwright also counts skipped tests, retries and any expected failure as a successful run.
   This fails the run unless every test ran exactly once, and allows an expected failure only for
   a known bug whose test compared the recorded wrong result. nexus.sh needs the file written at
   the end, because a spec that ends the process while loading also leaves an exit code of 0. */
import { writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestStep } from "@playwright/test/reporter";

/* Known bugs and the spec that reproduces each. Remove a bug here when its marker is removed. */
const KNOWN_BUGS: Record<string, string> = {
  B3: "b3.spec.ts", B4: "b4.spec.ts", B5: "b5.spec.ts", B6: "b6.spec.ts", B8: "b8.spec.ts",
};

const skippedStep = (step: TestStep): boolean =>
  step.annotations.some((a) => a.type === "skip" || a.type === "fixme") || step.steps.some(skippedStep);

export default class StrictReporter implements Reporter {
  private tests: TestCase[] = [];

  onBegin(_: FullConfig, suite: Suite) { this.tests = suite.allTests(); }

  async onEnd(run: FullResult) {
    const known: string[] = [], wrong: string[] = [];
    for (const test of this.tests) {
      const name = test.titlePath().filter(Boolean).join(" › ");
      const [result] = test.results;
      const marks = (type: string) => test.annotations.filter((a) => a.type === type).map((a) => a.description ?? "");
      const failing = marks("fail"), compared = marks("known-bug");

      if (!result || result.status === "skipped" || result.status === "interrupted") wrong.push(`did not run: ${name}`);
      else if (test.results.length > 1) wrong.push(`ran more than once: ${name}`);
      else if (result.steps.some(skippedStep)) wrong.push(`skipped a step: ${name}`);
      else if (test.expectedStatus !== "passed" || failing.length > 0 || compared.length > 0) {
        const [id] = failing;
        const valid = failing.length === 1 && compared.length === 1 && compared[0] === id && !known.includes(id)
          && id in KNOWN_BUGS && relative(test.parent.project()?.testDir ?? "", test.location.file) === join("repro", KNOWN_BUGS[id]);
        if (!valid) wrong.push(`expected to fail, but is not a known bug: ${name}`);
        else if (test.expectedStatus === "failed" && result.status === "failed") known.push(id);
        else wrong.push(`${id} did not fail as recorded (${result.status}); if it is fixed, remove its marker: ${name}`);
      }
    }
    if (this.tests.length === 0) console.log("No tests ran, so no known bug was checked.");
    else console.log(`Known bugs still present in the tests that ran: ${known.sort().join(", ") || "none"}`);
    if (wrong.length > 0) console.log(`Not a valid run:\n${wrong.map((line) => `  ${line}`).join("\n")}`);
    if (wrong.length > 0 || this.tests.length === 0) return { status: "failed" as const };

    const finished = process.env.NEXUS_TESTS_FINISHED;
    if (finished && run.status === "passed") writeFileSync(finished, `${this.tests.length}\n`);
    return undefined;
  }
}
