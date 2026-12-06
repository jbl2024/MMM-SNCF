"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

function display(mode) {
  let definition;
  vm.runInNewContext(fs.readFileSync(require.resolve("../MMM-SNCF.js"), "utf8"), {
    Module: { register: (_, value) => { definition = value; } },
    document: { createElement: (tag) => ({ tag, children: [], appendChild(child) { this.children.push(child); }, addEventListener(name, fn) { this[name] = fn; } }) }
  });
  definition.config = { disruptionDetailsMode: mode };
  definition.expandedDetails = new Set();
  return definition;
}
const departure = { id: "train", status: "delayed", delayMinutes: 0, time: "16:16", baseTime: "16:16", direction: "Lyon", disruptionDetails: ["<script>message</script>"] };

test("détails ouverts sur miroir, texte API affiché comme texte", () => {
  const module = display("always");
  const details = module.buildDepartureRow(departure).children[1].children[2];
  assert.equal(details.open, true);
  assert.equal(details.children[1].textContent, departure.disruptionDetails[0]);
});

test("volet dépliable conserve son état et peut être masqué", () => {
  const module = display("toggle");
  const details = module.buildDepartureRow(departure).children[1].children[2];
  assert.equal(details.open, false);
  details.open = true;
  details.toggle();
  assert.equal(module.buildDepartureRow(departure).children[1].children[2].open, true);
  module.config.disruptionDetailsMode = "hidden";
  assert.equal(module.buildDepartureRow(departure).children[1].children.length, 2);
});
