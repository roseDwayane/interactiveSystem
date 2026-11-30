/* Says exactly which product is being recorded, and refuses any other. It only reads from git. */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CLIENT = fileURLToPath(new URL("../..", import.meta.url));
const FOLDER = "personaplex/client";
const SHELL = `${FOLDER}/src/nexus/NexusShell.tsx`;

/* Since this commit, only this file of the product has changed, to pass lint. */
const BASELINE = "34f6322";
const LINT_ONLY: Record<string, string> = {
  [`${FOLDER}/src/tracking/gestures.ts`]: "d814a0d4432dd2f2a1f7074e40af593b092a4e52",
};
const SHELL_BLOB = "156e4138a26a514ff2bfd80dc895ed34d4a2d68c";
const PRODUCT = ["src", "index.html", "public", "vite.config.ts", ":(exclude,glob)src/**/*.test.ts"];

// without the option, `git status` may write to the index while another git command is running
const git = (...args: string[]) =>
  execFileSync("git", ["--no-optional-locks", ...args], { cwd: CLIENT, encoding: "utf8" }).trim();

export type RecordedFrom = {
  label: string;
  commit: string;
  nexusShellBlob: string;
  baseline: string;
  changedSinceBaseline: { file: string; blob: string }[];
};

export function checkProduct(): RecordedFrom {
  const uncommitted = git("status", "--porcelain", "--untracked-files=all", "--", ...PRODUCT);
  if (uncommitted) throw new Error(`Not recorded: the product has changes that are not committed:\n${uncommitted}`);

  const blob = (file: string) => git("rev-parse", `HEAD:${file}`);
  const changed = git("diff", "--name-only", "--no-renames", BASELINE, "--", ...PRODUCT).split("\n").filter(Boolean);
  const other = [...new Set([...changed, ...Object.keys(LINT_ONLY)])]
    .filter((file) => !changed.includes(file) || blob(file) !== LINT_ONLY[file]);
  if (other.length > 0) {
    const stat = git("diff", "--stat", BASELINE, "--", ...PRODUCT);
    throw new Error(`Not recorded: this is not the lint-fixed shell. Unexpected: ${other.join(", ")}\n${stat}`);
  }
  if (blob(SHELL) !== SHELL_BLOB) throw new Error("Not recorded: NexusShell.tsx is not the expected version");

  return {
    label: "lint-fixed shell",
    commit: git("rev-parse", "HEAD"),
    nexusShellBlob: blob(SHELL),
    baseline: git("rev-parse", BASELINE),
    changedSinceBaseline: changed.map((file) => ({ file, blob: blob(file) })),
  };
}
