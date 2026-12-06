import assert from "node:assert/strict";
import { test } from "node:test";
import { locate, probesFor, squeeze } from "../src/core/locate.ts";

interface Fake {
  tag: string;
  textContent: string;
  children: Fake[];
}

/** A minimal stand-in for DOM elements: text plus children. */
function node(children: (Fake | string)[], tag = "div"): Fake {
  const kids = children.filter((c): c is Fake => typeof c !== "string");
  const text = children.map((c) => (typeof c === "string" ? c : c.textContent)).join("");
  return { tag, textContent: text, children: kids };
}

test("Markdown source and its rendered text squeeze to the same string", () => {
  assert.equal(squeeze("Run **`kinit`** then\n- aklog"), squeeze("Run kinit then aklog"));
});

test("finds the paragraph holding the hit, not the whole message or the page", () => {
  const stored = "The cluster needs a token.\n\nRun **`kinit`** and then `aklog` before you submit.\n\nThen retry.";
  const hitPara = node(["Run ", node(["kinit"], "code"), " and then ", node(["aklog"], "code"), " before you submit."], "p");
  const page = node([
    node(["Chat about tokens"], "nav"),
    node([node(["Why does qsub fail?"], "p")]),
    node([node(["The cluster needs a token."], "p"), hitPara, node(["Then retry."], "p")]),
  ]);
  const hit = locate(page, probesFor(stored, ["aklog"]));
  assert.ok(hit);
  assert.equal(hit.probe, 0);
  // The deepest element containing the whole window is the paragraph (the code span holds only the word).
  assert.equal(hit.element, hitPara);
});

test("falls back to a shorter probe when the page renders the surrounding text differently", () => {
  const stored = "see the table: | a | b | and the value zebrafish here plus more words after it";
  const page = node([node(["…completely different rendering… zebrafish …"], "p")]);
  const hit = locate(page, probesFor(stored, ["zebrafish"]));
  assert.ok(hit);
  assert.ok(hit.probe > 0);
});

test("with no query the start of the message is the probe", () => {
  const page = node([node(["first message"], "p"), node(["Second message begins here and continues"], "p")]);
  const hit = locate(page, probesFor("Second message begins here and continues", []));
  assert.equal(hit?.element, page.children[1]);
});

test("reports nothing when the text is not on the page", () => {
  assert.equal(locate(node([node(["hello"], "p")]), probesFor("goodbye world", ["goodbye"])), null);
});

test("a hit inside a formula still lands in the right message through a neighbouring plain line", () => {
  const stored = "The transform pair is below.\n\n$$X(\\omega)=\\sum_n x[n]e^{-j\\omega n}$$\n\nIt is periodic with period two pi.";
  // The page renders the formula as glyphs that do not match the source at all.
  const target = node(["It is periodic with period two pi."], "p");
  const page = node([node(["omega appears in another chat title"], "nav"), node([node(["The transform pair is below."], "p"), node(["X(ω)=∑x[n]e−jωn"], "span"), target])]);
  const probes = probesFor(stored, ["omega"]);
  const hit = locate(page, probes);
  assert.ok(hit);
  // Not the bare term (which would have matched the unrelated nav text first).
  assert.ok(hit.probe < probes.length - 1);
  assert.ok([target, page.children[1].children[0]].includes(hit.element));
});
