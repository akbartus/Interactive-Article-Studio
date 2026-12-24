/* Unit tests for the house-style rules engine (public/ias-style.js). Plain Node, no packages.
 *   node tools/style-tests.js
 * Each case: preset, input text, and either the expected text after "fix all safe" (fix),
 * rules that must fire (has) or must not fire (not).
 */
// package.json says "type": "module", so this is an ES module; ias-style.js is a classic browser
// script with a CommonJS export at the end, loaded here in a vm sandbox.
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";
var here = path.dirname(fileURLToPath(import.meta.url));
var sandbox = { module: { exports: {} }, console: console };
vm.runInNewContext(fs.readFileSync(path.join(here, "../public/ias-style.js"), "utf8"), sandbox, { filename: "ias-style.js" });
var S = sandbox.module.exports;

var cases = [
  // ── numbers: true positives ──
  { p: "wire", t: "The council has 5 members.", fix: "The council has five members." },
  { p: "wire", t: "She bought 3 apples and 12 pears.", fix: "She bought three apples and 12 pears." },
  { p: "wire", t: "They waited 3-day weeks.", fix: "They waited three-day weeks." },
  { p: "wire", t: "There were twenty-five protesters.", fix: "There were 25 protesters." },
  { p: "wire", t: "We counted eleven boats.", fix: "We counted 11 boats." },
  { p: "wire", t: "12 people were hurt.", fix: "Twelve people were hurt." },
  { p: "wire", t: "The vote passed. 7 members abstained.", fix: "The vote passed. Seven members abstained." },
  { p: "wire", t: "1998 was a dry year.", not: ["num-sentence-start"] },
  { p: "wire", t: "2,500 people came.", has: ["num-sentence-start"], fix: "2,500 people came." },
  // ── numbers: false-positive traps ──
  { p: "wire", t: "About 1 in 5 adults smoke.", not: ["num-one-nine"] },
  { p: "wire", t: "He won the Formula 1 title.", not: ["num-one-nine"] },
  { p: "wire", t: "The meeting is in Room 9 today.", not: ["num-one-nine"] },
  { p: "wire", t: "Music from the 1990s returned.", not: ["num-one-nine", "num-ten-up"] },
  { p: "wire", t: "A 5-year-old boy was found safe.", not: ["num-one-nine"] },
  { p: "wire", t: "The girl is 7 years old.", not: ["num-one-nine"] },
  { p: "wire", t: "Tickets cost $5 each.", not: ["num-one-nine"] },
  { p: "wire", t: "Prices rose 3% last year.", not: ["num-one-nine", "percent"] },
  { p: "wire", t: "The bus leaves at 5 p.m. daily.", not: ["num-one-nine", "time-form"] },
  { p: "wire", t: "They live at 5 Main St. in town.", not: ["num-one-nine"] },
  { p: "wire", t: "The Jets won 3-2 on Sunday.", not: ["num-one-nine"] },
  { p: "wire", t: "The wall is 6 feet tall.", not: ["num-one-nine"] },
  { p: "wire", t: "It happened on March 4 at noon.", not: ["num-one-nine"] },
  { p: "wire", t: "See page 4 for details.", not: ["num-one-nine"] },
  { p: "wire", t: "The rate is 2.5 points higher.", not: ["num-one-nine"] },
  { p: "wire", t: "“We lost 3 games,” the coach said.", not: ["num-one-nine:safe"] },
  { p: "wire", t: "Apollo 11 and Chapter 3 were cited.", not: ["num-one-nine"] },
  { p: "wire", t: "Only 4 percent agreed.", fix: "Only 4% agreed." },
  { p: "wire", t: "The Big Ten season starts.", not: ["num-ten-up"] },
  { p: "wire", t: "It runs from ten past six until dark.", not: ["num-ten-up"] },
  { p: "wire", t: "It opened in nineteen fifty-three and peaked in nineteen eighty-eight.", fix: "It opened in 1953 and peaked in 1988." },
  { p: "wire", t: "The law dates from nineteen oh five.", fix: "The law dates from 1905." },
  { p: "wire", t: "It ended seventy-four years of coal power.", fix: "It ended 74 years of coal power." },
  // ── percent by preset ──
  { p: "wire", t: "Sales fell 12 percent.", fix: "Sales fell 12%." },
  { p: "courtesy", t: "Sales fell 12%.", fix: "Sales fell 12 percent." },
  { p: "british", t: "Sales fell 12%.", fix: "Sales fell 12 per cent." },
  { p: "british", t: "Sales fell 12 percent.", fix: "Sales fell 12 per cent." },
  { p: "courtesy", t: "It rose ten percent.", fix: "It rose 10 percent." },
  // ── dates ──
  { p: "wire", t: "It opens March 1st.", fix: "It opens March 1." },
  { p: "british", t: "It opens on the 1st of March.", fix: "It opens on the 1 March." },
  { p: "wire", t: "The vote is on January 5, 2026.", fix: "The vote is on Jan. 5, 2026." },
  { p: "wire", t: "The vote is on Sep 5.", fix: "The vote is on Sept. 5." },
  { p: "wire", t: "The vote is on Mar. 5.", fix: "The vote is on March 5." },
  { p: "wire", t: "The plant closed in Jan. 2024.", fix: "The plant closed in January 2024." },
  { p: "wire", t: "It closes July 4.", not: ["month-abbr"] },
  { p: "courtesy", t: "The vote is on January 5.", not: ["month-abbr"] },
  // ── times ──
  { p: "wire", t: "Doors open at 10:00 a.m. sharp.", fix: "Doors open at 10 a.m. sharp." },
  { p: "wire", t: "Doors open at 10 AM sharp.", fix: "Doors open at 10 a.m. sharp." },
  { p: "wire", t: "Doors open at 7:30pm on Friday.", fix: "Doors open at 7:30 p.m. on Friday." },
  { p: "wire", t: "The shift ends at 12 noon.", fix: "The shift ends at noon." },
  { p: "wire", t: "The shift ends at 12 p.m. today.", fix: "The shift ends at noon today." },
  { p: "british", t: "Doors open at 10 a.m. sharp.", fix: "Doors open at 10am sharp." },
  { p: "british", t: "We met at 7:30 p.m. Then we left.", fix: "We met at 7.30pm. Then we left." },
  { p: "wire", t: "I am happy at 5 am.", fix: "I am happy at 5 a.m." },
  // ── money ──
  { p: "wire", t: "The plan costs $3,000,000 a year.", fix: "The plan costs $3 million a year." },
  { p: "wire", t: "The plan costs $2,500,000,000.", fix: "The plan costs $2.5 billion." },
  { p: "wire", t: "A fee of USD 5 applies.", fix: "A fee of $5 applies." },
  { p: "wire", t: "A fee of $5.00 applies.", fix: "A fee of $5 applies." },
  { p: "wire", t: "They raised $5m last year.", fix: "They raised $5 million last year." },
  { p: "british", t: "They raised £5m last year.", not: ["million-usage"] },
  { p: "wire", t: "About 3 millions people live there.", fix: "About 3 million people live there." },
  { p: "wire", t: "The grant was 5 dollars.", fix: "The grant was $5." },
  { p: "wire", t: "Call 5551234 now.", not: ["money-millions"] },
  // ── titles / names (flag only) ──
  { p: "wire", t: "He met president Joe Biden on Monday.", has: ["title-before-name"], fix: "He met president Joe Biden on Monday." },
  { p: "wire", t: "The company president Tim Cook spoke.", not: ["title-before-name"] },
  { p: "wire", t: "Ana Ruiz, Mayor of Springfield, spoke.", has: ["title-after-name"] },
  { p: "wire", t: "Later Mr. Ruiz left the hall.", has: ["courtesy-wire"], fix: "Later Mr. Ruiz left the hall." },
  { p: "courtesy", t: "Later Mr. Ruiz left the hall.", not: ["courtesy-wire"] },
  { p: "british", t: "Later Mr. Ruiz left with Dr. Patel.", fix: "Later Mr Ruiz left with Dr Patel." },
  // ── states ──
  { p: "wire", t: "She lives in Fresno, Calif., with her son.", fix: "She lives in Fresno, California, with her son." },
  { p: "wire", t: "She moved to Fresno, Calif. Then she left.", fix: "She moved to Fresno, California. Then she left." },
  { p: "wire", t: "She moved to Austin, TX last year.", has: ["state-names"], fix: "She moved to Austin, TX last year." },
  { p: "wire", t: "Dr. Jane Smith, MD, spoke.", not: ["state-names"] },
  { p: "courtesy", t: "She lives in Fresno, Calif., with her son.", not: ["state-names"] },
  // ── serial comma ──
  { p: "wire", t: "We bought apples, pears, and plums.", has: ["serial-comma"], fix: "We bought apples, pears, and plums." },
  { p: "wire", t: "We bought apples, pears, and plums.", o: { serialSafe: true }, fix: "We bought apples, pears and plums." },
  { p: "wire", t: "We bought apples, pears and plums.", not: ["serial-comma"] },
  // ── quotes ──
  { p: "wire", t: 'She said "we will win" and left.', fix: "She said “we will win” and left." },
  { p: "wire", t: "It's the players' choice.", fix: "It’s the players’ choice." },
  { p: "wire", t: "“It is over”, she said.", fix: "“It is over,” she said." },
  { p: "british", t: "“It is over”, she said.", not: ["quote-punct-us"] },
  { p: "british", t: "He called it “a disgrace.”", has: ["quote-punct-british"] },
  { p: "wire", t: "He was 6'2\" tall.", not: ["quotes-curly"] },
  // ── attribution ──
  { p: "wire", t: "“We are ready,” Smith claimed.", has: ["said-attribution"], fix: "“We are ready,” Smith claimed." },
  { p: "wire", t: "The report stated nothing new.", not: ["said-attribution"] },
  // ── spelling / usage ──
  { p: "wire", t: "There was alot of rain.", fix: "There was a lot of rain." },
  { p: "wire", t: "Irregardless of cost, they built it.", fix: "Regardless of cost, they built it." },
  { p: "wire", t: "The board is comprised of nine people.", fix: "The board is composed of nine people." },
  { p: "wire", t: "They walked towards the river.", fix: "They walked toward the river." },
  { p: "british", t: "They walked towards the river.", not: ["usage-us"] },
  { p: "wire", t: "Send an e-mail to the web site team.", fix: "Send an email to the website team." },
  { p: "wire", t: "The Internet is slow here.", fix: "The internet is slow here." },
  { p: "wire", t: "Internet Explorer crashed.", not: ["web-terms"] },
  // ── dashes ──
  { p: "wire", t: "The plan -- once secret -- leaked.", fix: "The plan — once secret — leaked." },
  { p: "british", t: "The plan -- once secret -- leaked.", fix: "The plan – once secret – leaked." },
  { p: "wire", t: "It rose from 10-20 people.", fix: "It rose from 10 to 20 people." },
  { p: "wire", t: "Ages 10–20 apply.", fix: "Ages 10-20 apply." },
  // ── spacing / repeats / redundancy ──
  { p: "wire", t: "It was  late .", fix: "It was late." },
  { p: "wire", t: "We saw the the river.", fix: "We saw the river." },
  { p: "wire", t: "He had had enough.", not: ["repeated-word"] },
  { p: "wire", t: "It is a very unique plan.", has: ["redundancy"], fix: "It is a very unique plan." },
  // ── headline / caption length ──
  { p: "wire", t: "A very long headline that keeps going and going far past what any phone screen can show", o: { role: "headline" }, has: ["headline-length"] },
  { p: "wire", t: "Short headline with 5 words", o: { role: "headline" }, not: ["headline-length", "num-one-nine"] },
  // ── custom words ──
  { p: "wire", t: "Our healthcare reporter wrote it.", o: { custom: [{ from: "healthcare", to: "health care" }] }, fix: "Our health care reporter wrote it." },
  { p: "custom", t: "Sales fell 12 percent.", o: { base: "british" }, fix: "Sales fell 12 per cent." },
  { p: "wire", t: "Sales fell 12 percent.", o: { rules: { percent: false } }, not: ["percent"] },
  // ── quotes inside quotation marks are never auto-changed ──
  { p: "wire", t: "“I saw 3 cars,” she said.", fix: "“I saw 3 cars,” she said." },
  // ── [bracketed] template placeholders and numbered labels are not checked ──
  { p: "wire", t: "For [eleven] years the hut stood.", fix: "For [eleven] years the hut stood." },
  { p: "wire", t: "[5] people came. 7 members abstained.", fix: "[5] people came. Seven members abstained." },
  { p: "wire", t: "1 · The spring runs all year.", not: ["num-sentence-start"] },
  { p: "wire", t: "We counted eleven boats.", fix: "We counted 11 boats." },
];

// doc-level cases (second references, AI quote check)
var docCases = [
  {
    name: "wire: full name repeated",
    p: "wire",
    fields: [{ key: "a", text: "Ana Ruiz, a farmer, spoke first." }, { key: "b", text: "Later Ana Ruiz said the water was gone." }],
    has: ["second-ref-full"],
  },
  {
    name: "courtesy: bare surname on second reference",
    p: "courtesy",
    fields: [{ key: "a", text: "Ana Ruiz, a farmer, spoke first." }, { key: "b", text: "Ruiz said the water was gone." }],
    has: ["courtesy-second-ref"],
  },
  {
    name: "courtesy: Ms. Ruiz is fine",
    p: "courtesy",
    fields: [{ key: "a", text: "Ana Ruiz, a farmer, spoke first." }, { key: "b", text: "Ms. Ruiz said the water was gone." }],
    not: ["courtesy-second-ref"],
  },
  {
    name: "AI quote not in source",
    p: "wire",
    source: "The mayor said: “We will close the plant by 2030 and retrain every worker.” Officials agreed.",
    fields: [{ key: "a", text: "“We will shut it down tomorrow and fire everyone,” the mayor said.", isAI: true }],
    has: ["ai-quote"],
  },
  {
    name: "AI quote verbatim (curly vs straight, case)",
    p: "wire",
    source: 'The mayor said: "We will close the plant by 2030 and retrain every worker." Officials agreed.',
    fields: [{ key: "a", text: "“We will close the plant by 2030,” the mayor said.", isAI: true }],
    not: ["ai-quote"],
  },
  {
    name: "AI quote with ellipsis",
    p: "wire",
    source: "“We will close the plant by 2030 and retrain every worker,” the mayor said.",
    fields: [{ key: "q", role: "quote", text: "We will close the plant … and retrain every worker", isAI: true }],
    not: ["ai-quote"],
  },
  {
    name: "human sections are not quote-checked",
    p: "wire",
    source: "Something completely different was written in the source text here.",
    fields: [{ key: "a", text: "“We will shut it down tomorrow and fire everyone,” the mayor said.", isAI: false }],
    not: ["ai-quote"],
  },
];

var pass = 0, fail = 0, fails = [];
function rulesOf(list) { return list.map(function (i) { return i.rule; }); }
cases.forEach(function (c, n) {
  var o = Object.assign({ preset: c.p }, c.o || {});
  var issues = S.check(c.t, o);
  var ids = rulesOf(issues);
  var ok = true, why = [];
  (c.has || []).forEach(function (r) { if (ids.indexOf(r) < 0) { ok = false; why.push("missing " + r); } });
  (c.not || []).forEach(function (r) {
    var safeOnly = /:safe$/.test(r), id = r.replace(/:safe$/, "");
    var hit = issues.some(function (i) { return i.rule === id && (!safeOnly || i.safe); });
    if (hit) { ok = false; why.push("unexpected " + r); }
  });
  if (c.fix != null) {
    var got = S.fix(c.t, o).text;
    if (got !== c.fix) { ok = false; why.push("fix → " + JSON.stringify(got)); }
  }
  if (ok) pass++; else { fail++; fails.push("#" + (n + 1) + " [" + c.p + "] " + JSON.stringify(c.t) + ": " + why.join("; ") + " (fired: " + ids.join(",") + ")"); }
});
docCases.forEach(function (c) {
  var fields = c.fields.map(function (f) { return Object.assign({ role: "body" }, f); });
  var ids = rulesOf(S.checkDoc(fields, { preset: c.p, source: c.source }));
  var ok = true, why = [];
  (c.has || []).forEach(function (r) { if (ids.indexOf(r) < 0) { ok = false; why.push("missing " + r); } });
  (c.not || []).forEach(function (r) { if (ids.indexOf(r) >= 0) { ok = false; why.push("unexpected " + r); } });
  if (ok) pass++; else { fail++; fails.push("doc: " + c.name + ": " + why.join("; ")); }
});

// AI draft processing
(function () {
  var plan = {
    title: "Town to close coal plant",
    sections: [
      { type: "text", heading: "The plan", body: "The town will close the plant in 5 years. It costs $3,000,000 and 12 percent of jobs." },
      { type: "quote", text: "We will close the plant by 2030", name: "Ana Ruiz", role: "Mayor" },
      { type: "quote", text: "Coal is dead and we killed it", name: "Bo Li", role: "worker" },
    ],
  };
  var src = "Mayor Ana Ruiz said: “We will close the plant by 2030.” Workers worry. The plan costs $3 million.";
  var r = S.processDraft(plan, src, { preset: "wire" });
  var ok = r.fixed >= 3 && plan.sections[0].body === "The town will close the plant in five years. It costs $3 million and 12% of jobs." && r.quotes.checked === 2 && r.quotes.missing.length === 1 && plan.sections[1].text === "We will close the plant by 2030";
  if (ok) pass++; else { fail++; fails.push("processDraft: " + JSON.stringify({ fixed: r.fixed, body: plan.sections[0].body, quotes: r.quotes })); }
})();
// brief stays short
(function () {
  var ok = ["wire", "courtesy", "british"].every(function (p) { var b = S.brief(p); return b.split("\n- ").length - 1 <= 8 && b.length < 900; });
  if (ok) pass++; else { fail++; fails.push("brief too long"); }
})();
// rule count
(function () {
  if (S.RULES.length >= 25) pass++; else { fail++; fails.push("only " + S.RULES.length + " rules"); }
})();

var total = pass + fail;
console.log("House style tests: " + pass + "/" + total + " passed (" + ((pass / total) * 100).toFixed(1) + "%), " + S.RULES.length + " rules");
if (fails.length) { console.log("Failures:"); fails.forEach(function (f) { console.log("  " + f); }); }
process.exitCode = fail ? 1 : 0;
