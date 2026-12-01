/* This checks the mapping against the recordings, not the product. modeMapping.json was designed
   before the shell changed. For every recorded row, it must give the whole recording except
   `command`. The answer never comes from the row being checked: only the row's input and its
   `before` are used to work it out. */
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (name) => JSON.parse(readFileSync(new URL(`../e2e/fixtures/${name}`, import.meta.url), "utf8"));
const mapping = read("modeMapping.json");
const titles = read("cardData.json").cards.map((card) => card.title);
const sections = Object.entries(read("modeMatrix.json")).filter(([name]) => name !== "recordedFrom");
const rows = new Map(sections.flatMap(([, section]) => section).map((row) => [row.id, row]));
const explained = Object.values(mapping.rows).flat();

/** Work out the recording. Each step changes the same things as on the recording page. */
function workOut({ result, then }, { start, thenWorld }, before) {
  const state = structuredClone(before), actions = [], delays = [], log = [], waiting = [];
  const nameOf = (view) => start.without === view ? null : start.replaced === view ? `${view}-2` : view;
  const dashboard = nameOf("dashboard");
  let currentWorld = nameOf("world"), paused = start.paused ?? false;
  let after = null;   // the delay whose calls are being made

  function carryOut({ mode, actions: wanted }) {
    const world = currentWorld, modes = `${state.mode} → ${mode}`.toUpperCase();
    const record = (target, method, args) => target
      && actions.push({ target, method, args, after, mode: state.mode, openedCard: state.openedCard });

    function perform(steps, card) {
      for (const { call, args, ms, run, when } of steps) {
        if (when) continue;   // the recording page has no voice session, so it has no prompt either
        const values = {
          $card: card, $title: card, $index: titles.indexOf(card), $mode: mode, $modes: modes,
          $paused: dashboard && paused ? "PAUSED" : "RUNNING",
        };
        const given = JSON.parse(JSON.stringify(args ?? []), (_key, value) => values[value] ?? value);
        const [port, method] = call.split(".");
        if (port === "WorldControls") record(world, method, given);
        else if (port === "Dashboard") {
          record(dashboard, method, given);
          paused = { pause: true, resume: false, togglePause: !paused }[method] ?? paused;
        } else if (call === "Scheduler.schedule") {
          delays.push(ms);
          waiting.push({ ms, calls: () => perform(run, card) });
        } else if (call === "ActivityLog.write") log.push({ k: given[0], v: given[1], hot: given[2] });
        else if (call === "NavigationRepository.save") Object.assign(state, given[0]);
        else if (call === "WorkViews.showCard") state.shownCard = given[0];
        else if (call === "IdentityRepository.save") Object.assign(state.identity, given[0]);
        else if (call === "HelpPanel.toggle") state.help = !state.help;
        else throw new Error(`The test does not know ${call}`);
      }
    }

    const isFirst = ({ kind }) => mapping.beforeModeChange.includes(kind);
    for (const { kind, card } of wanted.filter(isFirst)) {
      if (kind === "needWorld" && !world) return;
      perform(mapping.actions[kind], card);
    }
    if (mode !== state.mode) perform(mapping.modeChange);
    for (const { kind, card } of wanted.filter((action) => !isFirst(action))) perform(mapping.actions[kind], card);
  }

  carryOut(result);
  if (thenWorld !== undefined) currentWorld = thenWorld;
  if (then) carryOut(then);
  for (const { ms, calls } of waiting.sort((a, b) => a.ms - b.ms)) {
    after = ms;
    calls();
  }
  return { before, after: state, actions, delays, log };
}

test("the mapping explains every recorded row exactly once, and has no other rows or actions", () => {
  expect(mapping.status).toMatch(/^DESIGNED, NOT RECORDED\./);
  expect(Object.keys(mapping.rows)).toEqual(sections.map(([name]) => name));
  expect([mapping.rows.matrix.length, mapping.rows.gate.length]).toEqual([72, 7]);
  for (const [name, section] of sections) {
    expect(mapping.rows[name].map(({ id }) => id).sort(), name).toEqual(section.map(({ id }) => id).sort());
  }
  // a second result only, and always, where there is a second input
  for (const row of explained) {
    expect(Object.keys(row), row.id).toEqual(rows.get(row.id).then ? ["id", "result", "then"] : ["id", "result"]);
  }
  const used = explained.flatMap(({ result, then }) => [result, then ?? { actions: [] }])
    .flatMap(({ actions }) => actions.map(({ kind }) => kind));
  expect([...new Set(used)].sort()).toEqual(Object.keys(mapping.actions).sort());
});

/* The recordings do not show all of these calls and orders, so this only checks that the design has
   not changed. shell.spec.ts records some of them on the real page. */
test("calls and orders that the recordings do not fully show are as designed", () => {
  const calls = (steps) => steps.map(({ call }) => call);
  expect(mapping.beforeModeChange).toEqual(["needWorld", "showCard"]);
  expect(calls(mapping.modeChange)).toEqual(["NavigationRepository.save", "ActivityLog.write"]);
  expect(calls(mapping.actions.showCard)).toEqual(["WorkViews.showCard", "NavigationRepository.save"]);
  expect(calls(mapping.actions.resume)).toEqual(["Dashboard.resume", "ActivityLog.write"]);
  expect(mapping.actions.requestGuest).toStrictEqual([
    { call: "IdentityRepository.save", args: [{ status: "guest", name: null, method: "manual" }] },
    { call: "ActivityLog.write", args: ["GATE", "GUEST ACCESS", true] },
    { call: "VoiceSessionPort.setPrompt", args: ["$guestPrompt"], when: "default prompt" },
    { call: "VoiceSessionPort.reconnect", args: [], when: "default prompt and booted" },
  ]);
  expect(mapping.values.$guestPrompt).toBe("NEXUS_GUEST_PROMPT");
});

/* A recording cannot show everything in a result, such as a card that was already shown or a World
   check that passed. A row that does show it, like one with another card or no World, must agree. */
test("results differ only where the mapping says the rule may tell inputs apart", () => {
  const results = new Map();
  for (const { id, result, then } of explained) {
    const { intent, then: second, opening, source, recording: { before } } = rows.get(id);
    const inputs = [{ mode: before.mode, ...(intent ?? { kind: "onOpen", card: opening }), result }];
    if (then) inputs.push({ mode: result.mode, ...second, result: then });

    for (const { mode, kind, card, result: given } of inputs) {
      const title = card?.toUpperCase(), isCard = titles.includes(title);
      const has = (name) => given.actions.some((action) => action.kind === name);
      expect(has("needWorld"), id).toBe(kind === "open_card" && isCard && !has("refuse"));
      // being refused, or naming no card, leads to nothing else, and guest only asks
      if (has("refuse")) expect(given.actions, id).toStrictEqual([{ kind: "refuse" }]);
      else if (title !== undefined && !isCard) expect(given.actions, id).toStrictEqual([]);
      if (kind === "guest") expect(given.actions.filter((action) => action.kind !== "requestGuest"), id).toStrictEqual([]);

      const isUnknown = (kind === "guest" || has("refuse")) && before.identity.status === "unknown";
      const input = JSON.stringify(kind === "onOpen" ? kind
        : [mode, kind, isCard, kind === "pause" && source === "gesture", isUnknown]);
      const anyCard = JSON.parse(JSON.stringify(given), (key, value) => key === "card" && value === title ? "$title" : value);
      if (!results.has(input)) results.set(input, anyCard);
      expect(anyCard, id).toStrictEqual(results.get(input));
    }
  }
});

test.each(explained.map((row) => [row.id, row]))("%s", (id, row) => {
  const { start, thenWorld, recording: { command, ...recorded } } = rows.get(id);
  expect(workOut(row, { start, thenWorld }, recorded.before)).toStrictEqual(recorded);
  expect(command).toBeDefined();
});
