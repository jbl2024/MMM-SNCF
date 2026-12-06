"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

function display(mode) {
  const timers = new Map();
  let nextTimer = 0;
  let definition;
  vm.runInNewContext(fs.readFileSync(require.resolve("../MMM-SNCF.js"), "utf8"), {
    setInterval: (fn, delay) => { timers.set(++nextTimer, { fn, delay }); return nextTimer; },
    clearInterval: (id) => timers.delete(id),
    Module: { register: (_, value) => { definition = value; } },
    document: { createElement: (tag) => ({ tag, children: [], appendChild(child) { this.children.push(child); }, addEventListener(name, fn) { this[name] = fn; } }) }
  });
  definition.config = { disruptionDetailsMode: mode };
  definition.detailsVisible = false;
  definition.detailsTimer = null;
  definition.timers = timers;
  definition.departures = [departure];
  definition.updateDom = () => {};
  return definition;
}
const departure = { id: "train", status: "delayed", delayMinutes: 0, time: "16:16", baseTime: "16:16", direction: "Lyon", disruptionDetails: ["<script>message</script>"] };

test("détails permanents sans contrôle cliquable, texte API affiché comme texte", () => {
  const module = display("always");
  const details = module.buildDepartureRow(departure).children[1].children[2];
  assert.equal(details.tag, "div");
  assert.equal(details.children[0].textContent, departure.disruptionDetails[0]);
});

test("alterne automatiquement toutes les 15 secondes et nettoie le minuteur", () => {
  const module = display("intermittent");
  module.scheduleDetails();
  assert.equal(module.buildDepartureRow(departure).children[1].children.length, 2);
  const timer = [...module.timers.values()][0];
  assert.equal(timer.delay, 15000);
  timer.fn();
  assert.equal(module.buildDepartureRow(departure).children[1].children.length, 3);
  timer.fn();
  assert.equal(module.buildDepartureRow(departure).children[1].children.length, 2);
  module.scheduleDetails();
  assert.equal(module.timers.size, 1);
  module.suspend();
  assert.equal(module.timers.size, 0);
});

test("les modes permanent et masqué n'activent pas l'alternance", () => {
  for (const mode of ["always", "hidden"]) {
    const module = display(mode);
    module.scheduleDetails();
    assert.equal(module.timers.size, 0);
  }
  assert.equal(display("hidden").buildDepartureRow(departure).children[1].children.length, 2);
});
