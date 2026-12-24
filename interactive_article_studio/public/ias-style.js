/* ias-style.js — newsroom "House style" + Style check (plain JS, classic script, window.IAS).
 *
 * Rule-based: works WITHOUT AI. The presets approximate common newsroom conventions in our own
 * words; they are not the AP Stylebook, the NYT Manual or the WSJ Guide.
 *
 *   Presets   wire      "News wire style (AP-like)" (default)
 *             courtesy  "Courtesy-title style (NYT/WSJ-like)"
 *             british   "British style"
 *             custom    "Custom" (conventions of a base preset + your own rule switches)
 *
 *   Rule      { id, cat, label, explain, presets:[…], sev:"style"|"info"|"warning", safeFix,
 *               test(text, ctx) → [{start, end, suggest?, note?}] }   (doc rules: testDoc(fields, ctx))
 *
 * Public API (also usable from Node: module.exports = the engine):
 *   IAS.style.check(text, opts)   → issues [{rule, label, explain, sev, start, end, found, suggest, safe, sentence}]
 *   IAS.style.fix(text, opts)     → {text, applied, remaining}
 *   IAS.style.checkDoc(fields, opts)  cross-field rules (second references, AI quotes vs source)
 *   IAS.style.brief(preset?)      short style brief for AI prompts (≤ 8 bullets)
 *   IAS.style.processDraft(obj, source)  fix AI draft JSON in place, check quotes → report
 *   IAS.style.run() / issues / fixAllSafe() / settings() / setSettings(o)       (browser)
 *   opts: {preset, base, rules:{id:bool}, custom:[{from,to}], serialSafe, role, source}
 *
 * Project data: captureSceneData() gains `houseStyle` {v, preset, base, rules, serialSafe, custom,
 * ignored, sourceText}; restoreScene() reads it (editor only — never written into exports).
 */
(function (root) {
  "use strict";
  var isNode = typeof module !== "undefined" && module.exports && typeof document === "undefined";
  var IAS = isNode ? {} : (root.IAS = root.IAS || {});
  if (IAS.style) return;

  /* ───────────────────────── presets ───────────────────────── */
  var PRESETS = {
    wire: { key: "wire", label: "News wire style (AP-like)", percent: "%", dash: " — ", time: "us", dmy: false, quotePunct: "inside" },
    courtesy: { key: "courtesy", label: "Courtesy-title style (NYT/WSJ-like)", percent: " percent", dash: " — ", time: "us", dmy: false, quotePunct: "inside" },
    british: { key: "british", label: "British style", percent: " per cent", dash: " – ", time: "uk", dmy: true, quotePunct: "outside" },
    custom: { key: "custom", label: "Custom" },
  };
  var PRESET_ORDER = ["wire", "courtesy", "british", "custom"];
  var ALL = ["wire", "courtesy", "british"], US = ["wire", "courtesy"];

  /* ───────────────────────── helpers ───────────────────────── */
  var ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
  var TEENS = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
  var TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  function numWords(n) {
    if (n < 10) return ONES[n];
    if (n < 20) return TEENS[n - 10];
    var t = Math.floor(n / 10), o = n % 10;
    return TENS[t] + (o ? "-" + ONES[o] : "");
  }
  var WORDNUM = {};
  ONES.forEach(function (w, i) { WORDNUM[w] = i; });
  TEENS.forEach(function (w, i) { WORDNUM[w] = 10 + i; });
  TENS.forEach(function (w, i) { if (w) WORDNUM[w] = i * 10; });
  function wordsToNum(s) {
    var p = String(s).toLowerCase().split(/[-\s]+/);
    var n = 0;
    for (var i = 0; i < p.length; i++) { if (WORDNUM[p[i]] == null) return null; n += WORDNUM[p[i]]; }
    return n;
  }
  function cap1(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function caseLike(src, s) {
    if (/[A-Z]/.test(s)) return s; // the suggestion has its own capitals (Caribbean, PIN)
    if (src.length > 1 && src === src.toUpperCase() && /[A-Z]/.test(src)) return s.toUpperCase();
    if (/^[A-Z]/.test(src)) return cap1(s);
    return s;
  }
  function reEsc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function fmtNum(q) { return String(Math.round(q * 100) / 100); }
  function commas(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function wordCount(t) { var m = String(t || "").match(/\S+/g); return m ? m.length : 0; }

  var ABBR_BEFORE = /\b(No|Nos|Mr|Mrs|Ms|Dr|St|Jan|Feb|Aug|Sept|Sep|Oct|Nov|Dec|Gov|Sen|Rep|Gen|Lt|Col|Sgt|Capt|vs|approx|ca|Fig|Vol|pp?|Prof|Inc|Co|Corp|Ltd|U\.S|a\.m|p\.m)\.\s+$/;
  function isSentenceStart(text, i) {
    var b = text.slice(0, i).replace(/[“"‘'(\[]+$/, "");
    if (!b.trim()) return true;
    if (ABBR_BEFORE.test(b)) return false;
    return /([.!?…]["”’)\]]*\s+|\n\s*|:\s*\n)$/.test(b);
  }
  // after a match that swallowed a sentence-final period: does the sentence end there?
  function needsStop(text, end) {
    var a = text.slice(end);
    return !a.trim() || /^\s*\n/.test(a) || /^\s+["“‘]?[A-Z]/.test(a);
  }
  function quoteRanges(text) {
    var out = [], i, j;
    for (i = 0; i < text.length; i++) {
      if (text[i] === "“") { j = text.indexOf("”", i + 1); if (j < 0) j = text.length - 1; out.push([i, j + 1]); i = j; }
    }
    var st = [];
    for (i = 0; i < text.length; i++) if (text[i] === '"' && !/\d/.test(text[i - 1] || "")) st.push(i);
    for (i = 0; i + 1 < st.length; i += 2) out.push([st[i], st[i + 1] + 1]);
    return out;
  }
  // [Bracketed] template placeholders: the user replaces them, so they are not checked
  function bracketRanges(text) {
    var out = [], re = /\[[^\[\]\n]{1,80}\]/g, m;
    while ((m = re.exec(text))) out.push([m.index, m.index + m[0].length]);
    return out;
  }
  function overlapsRanges(r, s, e) {
    for (var i = 0; i < r.length; i++) if (s < r[i][1] && e > r[i][0]) return true;
    return false;
  }
  function inRanges(r, s, e) {
    for (var i = 0; i < r.length; i++) if (s >= r[i][0] && e <= r[i][1]) return true;
    return false;
  }
  function sentenceAt(text, s, e) {
    var a = s, b = e;
    while (a > 0 && !/[.!?\n]/.test(text[a - 1]) ) a--;
    while (a < s && /\s/.test(text[a])) a++;
    while (b < text.length && !/[.!?\n]/.test(text[b])) b++;
    if (b < text.length && text[b] !== "\n") b++;
    var sent = text.slice(a, b);
    var off = s - a;
    if (sent.length > 200) {
      var from = Math.max(0, off - 90), to = Math.min(sent.length, off + (e - s) + 90);
      return { text: (from > 0 ? "…" : "") + sent.slice(from, to) + (to < sent.length ? "…" : ""), at: off - from + (from > 0 ? 1 : 0), len: e - s };
    }
    return { text: sent, at: off, len: e - s };
  }
  function scan(re, text, fn) {
    var out = [], m;
    re.lastIndex = 0;
    while ((m = re.exec(text))) {
      var r = fn(m);
      if (r) out.push(r);
      if (m[0] === "") re.lastIndex++;
    }
    return out;
  }

  /* ───────────────────────── word lists ───────────────────────── */
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var MON_ABBR = { January: "Jan.", February: "Feb.", August: "Aug.", September: "Sept.", October: "Oct.", November: "Nov.", December: "Dec." };
  var MON_SHORT = { jan: "January", feb: "February", mar: "March", apr: "April", may: "May", jun: "June", jul: "July", aug: "August", sep: "September", sept: "September", oct: "October", nov: "November", dec: "December" };
  var MON_RE = "(January|February|March|April|May|June|July|August|September|October|November|December|Jan\\.?|Feb\\.?|Mar\\.?|Apr\\.?|Jun\\.?|Jul\\.?|Aug\\.?|Sept\\.?|Sep\\.?|Oct\\.?|Nov\\.?|Dec\\.?)";
  function fullMonth(m) { var k = String(m).replace(/\.$/, "").toLowerCase(); return MON_SHORT[k] || MON_SHORT[k.slice(0, 3)] || m; }

  var STOP_CAP = {};
  ("In On At For By With From To After Before About Of The A An And But Or Nearly Some Only Just All More Than Over Under Around Almost Every Each These Those Its Their His Her Our Your My We They He She It I Last Next First Another When While Since Until As If Then There Here Now Up Down Within Without Between Among During Into Onto Upon Per Via Like Unlike Despite Although Though Because So Yet Also Even Still Already Roughly Approximately Least Most Exactly Barely Fewer Less Monday Tuesday Wednesday Thursday Friday Saturday Sunday Today Yesterday Tomorrow Another Both Either Neither Any Many Few Several Top Only Nearly")
    .split(" ").forEach(function (w) { STOP_CAP[w] = 1; });
  var DESIG_RE = /\b(no\.|nos\.|number|num\.|room|rooms|route|rte\.|page|pages|p\.|pp\.|chapter|ch\.|section|sec\.|article|art\.|act|scene|level|grade|category|cat\.|class|gate|platform|terminal|floor|game|round|stage|phase|step|figure|fig\.|table|episode|ep\.|season|volume|vol\.|issue|item|line|district|ward|precinct|unit|apartment|apt\.|suite|ste\.|channel|track|version|ver\.|size|type|bus|flight|lot|block|exit|highway|hwy\.|interstate|zone|region|division|book|part|verse|psalm|amendment|clause|paragraph|para\.|option|model|batch|lap|hole|pier|berth|bay|row|seat|tier|band|week|day|year|lane)\s$/i;
  var STREET_RE = /^\s(?:[A-Z][\w'’-]*\s){1,3}(St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Ln|Lane|Dr|Drive|Way|Pl|Place|Ct|Court|Ter|Terrace|Sq|Square|Pkwy|Parkway|Hwy|Highway|Cir|Circle)\b/;
  var DIM_RE = /^[\s-]?(feet|foot|ft\b|inch|inches|in\.|meters?\b|metres?\b|m\b|centimet|cm\b|millimet|mm\b|kilomet|km\b|miles?\b|mi\b|yards?\b|yd\b|kilograms?|kilos?\b|kg\b|grams?\b|g\b|pounds?\b|lbs?\b|ounces?\b|oz\b|tons?\b|tonnes?\b|liters?\b|litres?\b|gallons?\b|acres?\b|hectares?\b|square\b|cubic\b|degrees?\b|°|mph\b|km\/h|kph\b|knots?\b|by\s\d|x\s?\d|×|gb\b|mb\b|kb\b|tb\b|ghz\b|mhz\b|kw\b|mw\b|gw\b|kwh\b|mwh\b|mg\b|ml\b|l\b|k\b)/i;

  function oneNineException(b, a) {
    if (/^\s?(%|percent\b|per cent\b|percentage\b|pct\b)/i.test(a)) return true;
    if (/^\s?(million|billion|trillion|thousand|bn\b)/i.test(a)) return true;
    if (/^[\s-](years?|yrs?|months?|weeks?|days?)[\s-]old\b/i.test(a)) return true;
    if (/\b(aged?|ages)\s$/i.test(b)) return true;
    if (DIM_RE.test(a)) return true;
    if (/^\s?(cents?\b|dollars?\b|euros?\b|yen\b|pence\b|p\b)/i.test(a)) return true;
    if (/^\s?(a\.?\s?m\b|p\.?\s?m\b|o['’]clock)/i.test(a)) return true;
    if (/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s$/.test(b)) return true;
    if (/^\s(January|February|March|April|May|June|July|August|September|October|November|December|Jan\.|Feb\.|Aug\.|Sept\.|Oct\.|Nov\.|Dec\.)/.test(a)) return true;
    if (/\d\s?[-–:\/]\s?$/.test(b) || /^\s?[-–:\/]\s?\d/.test(a)) return true; // scores, ranges, ratios
    if (/^\s(in|out of)\s\d/i.test(a) || /\d\s(in|out of)\s$/i.test(b)) return true; // 1 in 5
    if (/^\s(to|and|or)\s\d{2,}/i.test(a)) return true; // 5 to 15
    if (/(#|\bNo\.?)\s?$/i.test(b) || DESIG_RE.test(b)) return true; // Room 9, page 3
    var cw = /([A-Z][\w-]*)\.?\s$/.exec(b);
    if (cw && !STOP_CAP[cw[1]]) return true; // Formula 1, Apollo 9
    if (STREET_RE.test(a)) return true; // 5 Main St.
    return false;
  }

  var SPELL = {
    "alot": "a lot", "irregardless": "regardless", "comprised of": "composed of", "could of": "could have", "should of": "should have",
    "would of": "would have", "must of": "must have", "supposably": "supposedly", "for all intensive purposes": "for all intents and purposes",
    "untill": "until", "recieve": "receive", "recieved": "received", "seperate": "separate", "seperately": "separately", "occured": "occurred",
    "occuring": "occurring", "occurence": "occurrence", "definately": "definitely", "accomodate": "accommodate", "accomodation": "accommodation",
    "goverment": "government", "publically": "publicly", "wierd": "weird", "thier": "their", "acheive": "achieve", "acheived": "achieved",
    "beleive": "believe", "embarass": "embarrass", "existance": "existence", "foriegn": "foreign", "neccessary": "necessary", "persue": "pursue",
    "posession": "possession", "reccomend": "recommend", "tommorow": "tomorrow", "tommorrow": "tomorrow", "truely": "truly", "begining": "beginning",
    "concensus": "consensus", "millenium": "millennium", "noticable": "noticeable", "priviledge": "privilege", "relevent": "relevant",
    "succesful": "successful", "sucessful": "successful", "threshhold": "threshold", "independant": "independent", "arguement": "argument",
    "cemetary": "cemetery", "commitee": "committee", "comittee": "committee", "enviroment": "environment", "familar": "familiar", "finaly": "finally",
    "freind": "friend", "grammer": "grammar", "harrass": "harass", "hieght": "height", "immediatly": "immediately", "liason": "liaison",
    "libary": "library", "maintainance": "maintenance", "mispell": "misspell", "occassion": "occasion", "parliment": "parliament",
    "playwrite": "playwright", "pronounciation": "pronunciation", "questionaire": "questionnaire", "refered": "referred", "religous": "religious",
    "rythm": "rhythm", "sieze": "seize", "supercede": "supersede", "suprise": "surprise", "temperture": "temperature", "tendancy": "tendency",
    "witheld": "withheld", "firey": "fiery", "gaurd": "guard", "momento": "memento", "teh": "the", "adress": "address", "agressive": "aggressive",
    "apparant": "apparent", "basicly": "basically", "buisness": "business", "carribean": "Caribbean", "collegue": "colleague", "concious": "conscious",
    "dilemna": "dilemma", "excercise": "exercise", "fourty": "forty", "guage": "gauge", "knowlege": "knowledge", "minature": "miniature",
    "mischievious": "mischievous", "neice": "niece", "percieve": "perceive", "perseverence": "perseverance", "realy": "really", "remeber": "remember",
    "resistence": "resistance", "sentance": "sentence", "speach": "speech", "strenght": "strength", "succeded": "succeeded", "tounge": "tongue",
    "vaccum": "vacuum", "vehical": "vehicle",
  };
  var USAGE_US = { "towards": "toward", "afterwards": "afterward", "amongst": "among", "whilst": "while", "backwards": "backward", "judgement": "judgment" };
  var WEB = { "e-mail": "email", "e-mails": "emails", "e-mailed": "emailed", "e-mailing": "emailing", "web site": "website", "web sites": "websites", "on-line": "online", "cell phone": "cellphone", "cell phones": "cellphones", "web page": "webpage", "web pages": "webpages" };
  var REDUNDANT = {
    "very unique": "unique", "most unique": "unique", "completely unique": "unique", "past history": "history", "future plans": "plans",
    "end result": "result", "free gift": "gift", "added bonus": "bonus", "close proximity": "proximity", "advance warning": "warning",
    "advance planning": "planning", "true facts": "facts", "unexpected surprise": "surprise", "join together": "join", "revert back": "revert",
    "ATM machine": "ATM", "PIN number": "PIN", "each and every": "each", "absolutely essential": "essential", "basic fundamentals": "fundamentals",
    "final outcome": "outcome", "general consensus": "consensus", "consensus of opinion": "consensus", "past experience": "experience",
    "new innovation": "innovation", "completely destroyed": "destroyed", "totally destroyed": "destroyed", "completely finished": "finished",
    "a.m. in the morning": "a.m.", "p.m. in the afternoon": "p.m.", "p.m. in the evening": "p.m.", "still remains": "remains",
    "repeat again": "repeat", "brief summary": "summary", "collaborate together": "collaborate", "mutual cooperation": "cooperation",
    "personal opinion": "opinion", "sum total": "total", "first began": "began", "postpone until later": "postpone", "armed gunman": "gunman",
    "fellow colleague": "colleague", "invited guest": "guest", "over exaggerate": "exaggerate",
  };
  var STATES_DOT = {
    "Ala.": "Alabama", "Ariz.": "Arizona", "Ark.": "Arkansas", "Calif.": "California", "Colo.": "Colorado", "Conn.": "Connecticut", "Del.": "Delaware",
    "Fla.": "Florida", "Ga.": "Georgia", "Ill.": "Illinois", "Ind.": "Indiana", "Kan.": "Kansas", "Ky.": "Kentucky", "La.": "Louisiana",
    "Md.": "Maryland", "Mass.": "Massachusetts", "Mich.": "Michigan", "Minn.": "Minnesota", "Miss.": "Mississippi", "Mo.": "Missouri",
    "Mont.": "Montana", "Neb.": "Nebraska", "Nev.": "Nevada", "N.H.": "New Hampshire", "N.J.": "New Jersey", "N.M.": "New Mexico",
    "N.Y.": "New York", "N.C.": "North Carolina", "N.D.": "North Dakota", "Okla.": "Oklahoma", "Ore.": "Oregon", "Pa.": "Pennsylvania",
    "R.I.": "Rhode Island", "S.C.": "South Carolina", "S.D.": "South Dakota", "Tenn.": "Tennessee", "Vt.": "Vermont", "Va.": "Virginia",
    "Wash.": "Washington", "W.Va.": "West Virginia", "Wis.": "Wisconsin", "Wyo.": "Wyoming",
  };
  var STATES_POSTAL = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida",
    GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine",
    MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska",
    NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio",
    OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas",
    UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  };
  function phraseRe(map, flags) {
    var keys = Object.keys(map).sort(function (a, b) { return b.length - a.length; });
    return new RegExp("(?<![\\w-])(" + keys.map(function (k) { return reEsc(k).replace(/ /g, "\\s+"); }).join("|") + ")(?![\\w-])", flags || "gi");
  }
  var SPELL_RE = phraseRe(SPELL), USAGE_RE = phraseRe(USAGE_US), WEB_RE = phraseRe(WEB), RED_RE = phraseRe(REDUNDANT);
  function lookup(map, found) {
    var k = found.replace(/\s+/g, " ");
    if (map[k] != null) return map[k];
    var lk = k.toLowerCase();
    for (var x in map) if (x.toLowerCase() === lk) return map[x];
    return null;
  }
  function mapRule(re, map) {
    return function (text) {
      return scan(re, text, function (m) {
        var v = lookup(map, m[0]);
        return v == null ? null : { start: m.index, end: m.index + m[0].length, suggest: caseLike(m[0], v) };
      });
    };
  }

  /* ───────────────────────── rules ───────────────────────── */
  var RULES = [];
  function rule(o) { o.presets = o.presets || ALL; o.sev = o.sev || "style"; RULES.push(o); return o; }

  // ── numbers ──
  rule({
    id: "num-one-nine", cat: "Numbers", label: "Spell out one to nine",
    explain: "Spell out whole numbers below 10 in running text. Figures stay for ages, money, percentages, dimensions, dates, times, scores, addresses and names (Formula 1, Room 9).",
    safeFix: true, skipRoles: { headline: 1, title: 1, label: 1 },
    test: function (text) {
      return scan(/(?<![\w$£€¥.,:\/#'’\-–])([1-9])(?![\w%°'’]|[.,:\/]\d|\s?[-–]\s?\d)/g, text, function (m) {
        var s = m.index, e = s + 1;
        if (isSentenceStart(text, s)) return null; // the sentence-start rule handles it
        if (oneNineException(text.slice(Math.max(0, s - 48), s), text.slice(e, e + 48))) return null;
        return { start: s, end: e, suggest: ONES[+m[1]] };
      });
    },
  });
  rule({
    id: "num-ten-up", cat: "Numbers", label: "Figures for 10 and above",
    explain: "Use figures for 10 and higher (10, 25, 99). Spelled-out numbers stay at the start of a sentence and in names.",
    safeFix: true, skipRoles: { label: 1 },
    test: function (text) {
      return scan(/\b(ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/gi, text, function (m) {
        var s = m.index, e = s + m[0].length, w = m[1];
        var tens = WORDNUM[w.toLowerCase()] >= 20;
        var NW = "(?:ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|one|two|three|four|five|six|seven|eight|nine|oh|hundred|thousand)";
        if (new RegExp("\\b" + NW + "[\\s-]$", "i").test(text.slice(Math.max(0, s - 12), s))) return null; // continues an earlier number word
        if (tens) { var u = /^[-\s](one|two|three|four|five|six|seven|eight|nine)\b/i.exec(text.slice(e)); if (u) e += u[0].length; }
        // a year written in words: nineteen fifty-three → 1953, twenty twenty-four → 2024, nineteen oh five → 1905
        var hi = wordsToNum(text.slice(s, e));
        var yr = hi >= 10 && hi <= 20 ? /^\s(?:(oh)\s(one|two|three|four|five|six|seven|eight|nine)|(ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:-(one|two|three|four|five|six|seven|eight|nine))?)\b/i.exec(text.slice(e)) : null;
        if (yr) {
          var lo = yr[1] ? WORDNUM[yr[2].toLowerCase()] : wordsToNum(yr[3] + (yr[4] ? "-" + yr[4] : ""));
          return { start: s, end: e + yr[0].length, suggest: String(hi * 100 + lo) };
        }
        if (isSentenceStart(text, s)) return null;
        if (/^[A-Z]/.test(w)) return null; // Big Ten, Ten Downing Street
        var a = text.slice(e, e + 20);
        if (/^\s?(%|percent\b|per cent\b)/i.test(a) || /^[\s-](hundred|thousand|million|billion)/i.test(a)) return null;
        if (/^\s(past|to|after|before)\s(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|midnight)\b/i.test(a) || /\b(quarter|half)\s(past|to)\s$/i.test(text.slice(Math.max(0, s - 16), s))) return null; // ten past six
        var n = wordsToNum(text.slice(s, e));
        return n == null ? null : { start: s, end: e, suggest: String(n) };
      });
    },
  });
  rule({
    id: "num-sentence-start", cat: "Numbers", label: "Spell out a number that starts a sentence",
    explain: "Do not start a sentence with a figure: spell it out, or rewrite the sentence. A year may start a sentence.",
    safeFix: true, skipRoles: { headline: 1, title: 1, label: 1 },
    test: function (text) {
      return scan(/\d[\d,]*(?:\.\d+)?/g, text, function (m) {
        var s = m.index, e = s + m[0].length;
        if (/[\w$£€.,]/.test(text[s - 1] || "")) return null;
        if (!isSentenceStart(text, s)) return null;
        var a = text.slice(e, e + 12);
        if (/^[\w:]/.test(a) || /^\.\d/.test(a)) return null;
        if (/^\s*[·•)]\s/.test(a)) return null; // a numbered label: 1 · The spring
        if (/^\d{4}$/.test(m[0]) && +m[0] >= 1000 && +m[0] <= 2199) return null; // a year
        var n = +m[0].replace(/,/g, "");
        if (/^[\d]+$/.test(m[0]) && n > 0 && n < 100) return { start: s, end: e, suggest: cap1(numWords(n)) };
        return { start: s, end: e, suggest: null, note: "Rewrite so the sentence does not start with a figure." };
      });
    },
  });
  rule({
    id: "percent", cat: "Numbers", label: "Percent form",
    explain: "Wire style: 5%. Courtesy-title style: 5 percent. British style: 5 per cent. Percentages always take figures.",
    safeFix: true,
    test: function (text, ctx) {
      var form = ctx.conv.percent;
      var out = scan(/(\d[\d,]*(?:\.\d+)?)(\s?%|\s?percent\b|\s?per\s?cent\b|\s?pct\b\.?)/gi, text, function (m) {
        var want = m[1] + form;
        return m[0] === want ? null : { start: m.index, end: m.index + m[0].length, suggest: want };
      });
      return out.concat(scan(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:-(one|two|three|four|five|six|seven|eight|nine))?(\s?%|\s?percent\b|\s?per\s?cent\b)/gi, text, function (m) {
        if (isSentenceStart(text, m.index)) return null;
        var n = wordsToNum(m[1] + (m[2] ? "-" + m[2] : ""));
        return n == null ? null : { start: m.index, end: m.index + m[0].length, suggest: n + form };
      }));
    },
  });
  rule({
    id: "money-millions", cat: "Money", label: "Millions and billions in words",
    explain: "Write large round amounts as $3 million or 2.5 billion, not $3,000,000.",
    safeFix: true,
    test: function (text) {
      return scan(/(US\$|[$£€])?(?<![\d,.])(\d{1,3}(?:,\d{3}){2,}|\d{7,})(\.\d+)?(?![\d,]*\d)(\s(?:dollars|euros))?/g, text, function (m) {
        var pre = m[1] || "", raw = m[2];
        if (!pre && !/,/.test(raw) && !m[4]) return null; // an ID or code, not an amount
        var v = parseFloat(raw.replace(/,/g, "") + (m[3] || ""));
        if (!(v >= 1e6)) return null;
        var unit = v >= 1e12 ? [1e12, "trillion"] : v >= 1e9 ? [1e9, "billion"] : [1e6, "million"];
        var q = v / unit[0];
        if (pre === "US$") pre = "$";
        if (!pre && m[4]) pre = /euro/.test(m[4]) ? "€" : "$";
        if (Math.abs(Math.round(q * 100) / 100 - q) > 1e-9) return { start: m.index, end: m.index + m[0].length, suggest: null, note: "Consider rounding: about " + pre + (Math.round(q * 10) / 10) + " " + unit[1] + "." };
        return { start: m.index, end: m.index + m[0].length, suggest: pre + fmtNum(q) + " " + unit[1] };
      });
    },
  });
  rule({
    id: "money-currency", cat: "Money", label: "Currency symbols",
    explain: "Write $5, not USD 5, 5 USD, $5.00 or 5 dollars. No space after the symbol.",
    safeFix: true,
    test: function (text) {
      var SYM = { USD: "$", EUR: "€", GBP: "£" };
      var out = scan(/\b(USD|EUR|GBP)\s?(\d[\d,]*(?:\.\d+)?)/g, text, function (m) { return { start: m.index, end: m.index + m[0].length, suggest: SYM[m[1]] + m[2] }; });
      out = out.concat(scan(/(?<![\w$£€])(\d[\d,]*(?:\.\d+)?)\s?(USD|EUR|GBP)\b/g, text, function (m) { return { start: m.index, end: m.index + m[0].length, suggest: SYM[m[2]] + m[1] }; }));
      out = out.concat(scan(/\bUS\$\s?(?=\d)/g, text, function (m) { return { start: m.index, end: m.index + m[0].length, suggest: "$" }; }));
      out = out.concat(scan(/(?<!US)([$£€])\s+(?=\d)/g, text, function (m) { return { start: m.index, end: m.index + m[0].length, suggest: m[1] }; }));
      out = out.concat(scan(/([$£€]\d[\d,]*)\.00(?!\d)/g, text, function (m) { return { start: m.index, end: m.index + m[0].length, suggest: m[1] }; }));
      out = out.concat(scan(/(?<![\w$£€.,])(\d[\d,]*(?:\.\d+)?)\sdollars\b/g, text, function (m) { return { start: m.index, end: m.index + m[0].length, suggest: "$" + m[1] }; }));
      out = out.concat(scan(/([$]\d[\d,.]*\s(?:million|billion|trillion))\s+dollars\b/g, text, function (m) { return { start: m.index, end: m.index + m[0].length, suggest: m[1] }; }));
      return out;
    },
  });
  rule({
    id: "million-usage", cat: "Money", label: "“million” and “billion” usage",
    explain: "Write million and billion as words after a figure: $5 million, not $5m or $5bn (British style keeps £5m). Use the singular after a figure: 3 million, not 3 millions.",
    safeFix: true,
    test: function (text, ctx) {
      var out = scan(/(\d(?:[\d,.]*\d)?)\s(millions|billions|trillions)\b/g, text, function (m) {
        return { start: m.index, end: m.index + m[0].length, suggest: m[1] + " " + m[2].slice(0, -1) };
      });
      if (ctx.conv.key === "british") return out;
      return out.concat(scan(/([$£€])(\d+(?:\.\d+)?)\s?(mn|mln|m|bn|b|k)\b(?![\w.]\w)/g, text, function (m) {
        var u = m[3].toLowerCase();
        if (u === "k") return { start: m.index, end: m.index + m[0].length, suggest: m[1] + commas(Math.round(parseFloat(m[2]) * 1000)) };
        return { start: m.index, end: m.index + m[0].length, suggest: m[1] + m[2] + (u === "bn" || u === "b" ? " billion" : " million") };
      }));
    },
  });

  // ── dates and times ──
  rule({
    id: "date-ordinal", cat: "Dates & times", label: "No 1st, 2nd, 3rd in dates",
    explain: "Write March 1, not March 1st (British style: 1 March).",
    safeFix: true,
    test: function (text, ctx) {
      var out = scan(new RegExp("\\b" + MON_RE + "\\s+(\\d{1,2})(st|nd|rd|th)\\b", "g"), text, function (m) {
        return { start: m.index, end: m.index + m[0].length, suggest: ctx.conv.dmy ? m[2] + " " + fullMonth(m[1]) : m[1] + " " + m[2] };
      });
      return out.concat(scan(new RegExp("\\b(\\d{1,2})(st|nd|rd|th)\\s+(?:of\\s+)?" + MON_RE + "(?![a-z])", "g"), text, function (m) {
        return { start: m.index, end: m.index + m[0].length, suggest: ctx.conv.dmy ? m[1] + " " + fullMonth(m[3]) : m[3] + " " + m[1] };
      }));
    },
  });
  rule({
    id: "month-abbr", cat: "Dates & times", label: "Month abbreviations with a date",
    explain: "With a specific date, abbreviate Jan., Feb., Aug., Sept., Oct., Nov. and Dec.; spell out March to July. Spell out every month without a day: January 2025.",
    presets: ["wire"], safeFix: true,
    test: function (text) {
      var out = scan(/\b(January|February|August|September|October|November|December)\s+(\d{1,2})\b(?![:\d])/g, text, function (m) {
        return { start: m.index, end: m.index + m[0].length, suggest: MON_ABBR[m[1]] + " " + m[2] };
      });
      out = out.concat(scan(/\b(Jan|Feb|Aug|Sept|Sep|Oct|Nov|Dec)(\.?)\s+(\d{1,2})\b(?![:\d])/g, text, function (m) {
        var want = MON_ABBR[fullMonth(m[1])];
        return m[1] + m[2] === want ? null : { start: m.index, end: m.index + m[0].length, suggest: want + " " + m[3] };
      }));
      out = out.concat(scan(/\b(Mar|Apr|Jun|Jul)\.?\s+(\d{1,2})\b(?![:\d])/g, text, function (m) {
        return { start: m.index, end: m.index + m[0].length, suggest: fullMonth(m[1]) + " " + m[2] };
      }));
      out = out.concat(scan(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)\.?\s+(\d{4})\b/g, text, function (m) {
        return { start: m.index, end: m.index + m[0].length, suggest: fullMonth(m[1]) + " " + m[2] };
      }));
      return out.concat(scan(/\b(January|February|March|April|May|June|July|August|September|October|November|December),\s(\d{4})\b/g, text, function (m) {
        return { start: m.index, end: m.index + m[0].length, suggest: m[1] + " " + m[2] };
      }));
    },
  });
  rule({
    id: "time-form", cat: "Dates & times", label: "Time of day",
    explain: "US presets: 10 a.m., 3:30 p.m. (no :00, lowercase with periods). British style: 10am, 3.30pm.",
    safeFix: true,
    test: function (text, ctx) {
      var uk = ctx.conv.time === "uk";
      return scan(/\b(\d{1,2})(?:([:.])(\d{2}))?\s?([ap])\.?\s?m\b(\.?)/gi, text, function (m) {
        var hh = +m[1], mm = m[3], ap = m[4].toLowerCase();
        if (hh > 12 || hh === 0 || (mm && +mm > 59)) return null;
        if (hh === 12 && (!mm || mm === "00")) return null; // noon / midnight rule
        var want = uk ? hh + (mm && mm !== "00" ? "." + mm : "") + ap + "m" : hh + (mm && mm !== "00" ? ":" + mm : "") + " " + ap + ".m.";
        var e = m.index + m[0].length;
        if (m[5] && !/\.$/.test(want) && needsStop(text, e)) want += ".";
        return m[0] === want ? null : { start: m.index, end: e, suggest: want };
      });
    },
  });
  rule({
    id: "time-noon", cat: "Dates & times", label: "Noon and midnight",
    explain: "Write noon and midnight, not 12 noon, 12 p.m. or 12 a.m.",
    safeFix: true,
    test: function (text) {
      var out = scan(/\b12(?::00)?\s?(noon|midnight)\b/gi, text, function (m) { return { start: m.index, end: m.index + m[0].length, suggest: m[1].toLowerCase() }; });
      return out.concat(scan(/\b12(?:[:.]00)?\s?([ap])\.?\s?m\b(\.?)/gi, text, function (m) {
        var w = m[1].toLowerCase() === "p" ? "noon" : "midnight", e = m.index + m[0].length;
        if (m[2] && needsStop(text, e)) w += ".";
        return { start: m.index, end: e, suggest: w };
      }));
    },
  });

  // ── names and titles ──
  var TITLE_LC = "former |then-|ex-";
  rule({
    id: "title-before-name", cat: "Names & titles", label: "Capitalize a formal title before a name",
    explain: "A formal title directly before a name is capitalized: Mayor Ana Ruiz, President Joe Biden. Flag only — names are never changed automatically.",
    safeFix: false, sev: "info", skipInQuotes: true,
    test: function (text) {
      return scan(new RegExp("\\b(" + TITLE_LC + ")?(president|vice president|senator|sen\\.|governor|gov\\.|mayor|prime minister|chancellor|secretary of state|pope|judge|king|queen|prince|princess|archbishop|bishop|rabbi|cardinal|general|gen\\.|attorney general|representative|rep\\.|sheriff|police chief|superintendent)\\s+(?=[A-Z][a-z])", "g"), text, function (m) {
        var s = m.index;
        var name = /^[A-Z][a-z'’-]+(?:\s[A-Z][a-z'’-]+)*/.exec(text.slice(s + m[0].length));
        if (!name) return null;
        var before = text.slice(Math.max(0, s - 30), s);
        var pw = /(\S+)\s+$/.exec(before);
        if (pw && !/^(former|then|said|says|told|by|with|and|to|from|for|met|when|as|of|that|after|before|including|like|between|asked|thanked|called)$/i.test(pw[1]) && !/[,;:—–(“"]$/.test(pw[1])) return null;
        var t = m[2].split(" ").map(cap1).join(" ").replace(/^Secretary Of State$/, "Secretary of State").replace(/^Attorney General$/, "Attorney General");
        return { start: s, end: s + m[0].length + name[0].length, suggest: (m[1] || "") + t + " " + name[0] };
      });
    },
  });
  rule({
    id: "title-after-name", cat: "Names & titles", label: "Lowercase a title after a name",
    explain: "A title after a name, or standing alone, is lowercase: Ana Ruiz, mayor of Springfield. Flag only.",
    safeFix: false, sev: "info", skipInQuotes: true,
    test: function (text) {
      return scan(/\b([A-Z][a-z]+ [A-Z][a-z'’-]+), (?:the )?(President|Vice President|Senator|Governor|Mayor|Prime Minister|Chancellor|Secretary|Chairman|Chairwoman|Chair|Chief Executive Officer|Chief Executive|Executive Director|Director|Professor|Spokesman|Spokeswoman|Spokesperson|Superintendent|Commissioner|Treasurer|Manager|Founder)\b(?= of\b|,|\.|\s(?:and|at|for)\b)/g, text, function (m) {
        var s = m.index + m[0].length - m[2].length;
        return { start: s, end: s + m[2].length, suggest: m[2].toLowerCase() };
      });
    },
  });
  rule({
    id: "courtesy-wire", cat: "Names & titles", label: "No courtesy titles (wire style)",
    explain: "Wire style uses the last name alone on second reference (Ruiz), not Mr. or Ms. Ruiz — except in direct quotes. Flag only.",
    presets: ["wire"], safeFix: false, sev: "info", skipInQuotes: true,
    test: function (text) {
      return scan(/\b(Mr|Mrs|Ms|Miss)\.?\s([A-Z][a-z'’-]+)/g, text, function (m) {
        return { start: m.index, end: m.index + m[0].length, suggest: m[2] };
      });
    },
  });
  rule({
    id: "british-title-stop", cat: "Names & titles", label: "No full stop in Mr, Dr (British)",
    explain: "British style writes Mr, Mrs, Ms, Dr and Prof without a full stop.",
    presets: ["british"], safeFix: true,
    test: function (text) {
      return scan(/\b(Mr|Mrs|Ms|Dr|Prof)\.(?=\s[A-Z])/g, text, function (m) { return { start: m.index, end: m.index + m[0].length, suggest: m[1] }; });
    },
  });
  rule({
    id: "state-names", cat: "Names & titles", label: "Spell out US state names",
    explain: "Wire style spells out state names in body text: Fresno, California — not Calif. or CA.",
    presets: ["wire"], safeFix: true, skipRoles: { label: 1 },
    test: function (text) {
      var out = scan(/\b([A-Z][a-z]+(?:\s[A-Z][a-z]+)*),\s(Ala|Ariz|Ark|Calif|Colo|Conn|Del|Fla|Ga|Ill|Ind|Kan|Ky|La|Md|Mass|Mich|Minn|Miss|Mo|Mont|Neb|Nev|N\.H|N\.J|N\.M|N\.Y|N\.C|N\.D|Okla|Ore|Pa|R\.I|S\.C|S\.D|Tenn|Vt|Va|Wash|W\.Va|Wis|Wyo)\.(?=$|[\s,;:)\]”"])/g, text, function (m) {
        var s = m.index + m[1].length + 2, e = m.index + m[0].length;
        var full = STATES_DOT[m[2] + "."];
        if (!full) return null;
        return { start: s, end: e, suggest: full + (needsStop(text, e) ? "." : "") };
      });
      return out.concat(scan(/\b([A-Z][a-z]+(?:\s[A-Z][a-z]+)*),\s([A-Z]{2})\b(?![\w.'’-])/g, text, function (m) {
        var full = STATES_POSTAL[m[2]];
        if (!full || /^(MD|DO|PA|IN|OR|ME|OK|HI|ID)$/.test(m[2])) return null;
        var s = m.index + m[1].length + 2;
        return { start: s, end: s + 2, suggest: full, safe: false };
      }));
    },
  });

  // ── punctuation ──
  rule({
    id: "serial-comma", cat: "Punctuation", label: "No serial (Oxford) comma in simple lists",
    explain: "In a simple list, no comma before the final and/or: red, white and blue. Lists with complex items may need it, so the fix is only automatic if you allow it in More options.",
    safeFix: function (ctx) { return !!ctx.opts.serialSafe; },
    test: function (text) {
      var BAD = /^(said|says|however|which|who|but|although|though|then|too|also|well|yes|no|so|because|and|or|if|when)$/i;
      return scan(/(?<![\w'’-])([\w'’-]+(?: [\w'’-]+)?), ([\w'’-]+(?: [\w'’-]+)?), (and|or) (?=[\w'’-])/g, text, function (m) {
        var words = (m[1] + " " + m[2]).split(" ");
        if (words.some(function (w) { return BAD.test(w); })) return null;
        var s = m.index + m[1].length + 2, e = s + m[2].length + 2 + m[3].length;
        return { start: s, end: e, suggest: m[2] + " " + m[3] };
      });
    },
  });
  function curlAt(text, i) {
    var c = text[i], p = text[i - 1] || "", n = text[i + 1] || "";
    var openCtx = !p || /[\s(\[{—–\-\/\n“‘]/.test(p);
    if (c === '"') return openCtx ? "“" : "”";
    if (/\s|^$/.test(p) && /^\d\ds/.test(text.slice(i + 1, i + 4))) return "’"; // ’90s
    if (/[\w]/.test(p)) return "’";
    return openCtx ? "‘" : "’";
  }
  rule({
    id: "quotes-curly", cat: "Punctuation", label: "Curly quotes and apostrophes",
    explain: "Use typographic quotes and apostrophes: “ ” ‘ ’ instead of straight \" and '.",
    safeFix: true, quoteOk: true,
    test: function (text) {
      var pos = [];
      for (var i = 0; i < text.length; i++) {
        var c = text[i];
        if ((c === '"' || c === "'") && !/\d/.test(text[i - 1] || "")) pos.push(i);
      }
      // one issue per quoted passage / sentence (not one per character)
      var out = [], g = null;
      pos.forEach(function (i) {
        var gap = g ? text.slice(g.end, i) : "";
        var open = g && g.dq % 2 === 1;
        if (g && i - g.end < 300 && gap.indexOf("\n") < 0 && (open || !/[.!?]["”’]?\s+["“]?[A-Z]/.test(gap))) g.end = i + 1;
        else { if (g) out.push(g); g = { start: i, end: i + 1, dq: 0 }; }
        if (text[i] === '"') g.dq++;
      });
      if (g) out.push(g);
      return out.map(function (r) {
        var s = "";
        for (var k = r.start; k < r.end; k++) s += text[k] === '"' || (text[k] === "'" && !/\d/.test(text[k - 1] || "")) ? curlAt(text, k) : text[k];
        return { start: r.start, end: r.end, suggest: s };
      });
    },
  });
  rule({
    id: "quote-punct-us", cat: "Punctuation", label: "Commas and periods inside quotes",
    explain: "US presets put commas and periods inside closing quotation marks: “It’s over,” she said.",
    presets: US, safeFix: true, quoteOk: true,
    test: function (text) {
      return scan(/(?<=\S)([”"])([.,])/g, text, function (m) {
        if (m[1] === '"' && /[\s(]/.test(text[m.index - 1] || " ")) return null;
        return { start: m.index, end: m.index + 2, suggest: m[2] + m[1] };
      });
    },
  });
  rule({
    id: "quote-punct-british", cat: "Punctuation", label: "Punctuation outside quoted fragments (British)",
    explain: "British style puts a full stop or comma inside the quote marks only when it belongs to the quoted words; after a quoted fragment it goes outside. Flag only.",
    presets: ["british"], safeFix: false, sev: "info", quoteOk: true,
    test: function (text) {
      return scan(/([.,])([”’])/g, text, function (m) {
        var open = m[2] === "”" ? "“" : "‘";
        var o = text.lastIndexOf(open, m.index);
        if (o < 0 || m.index - o > 300) return null;
        if (!/^[a-z]/.test(text.slice(o + 1, o + 2))) return null; // a full quoted sentence: fine
        return { start: m.index, end: m.index + 2, suggest: m[2] + m[1] };
      });
    },
  });
  rule({
    id: "british-single", cat: "Punctuation", label: "Single quotation marks (British, optional)",
    explain: "Some British newsrooms use ‘single’ quotation marks first and “double” ones inside. Off unless you switch it on.",
    presets: ["british"], defaultOff: true, safeFix: true, quoteOk: true,
    test: function (text) {
      return scan(/“([^“”‘’\n]{1,400})”/g, text, function (m) { return { start: m.index, end: m.index + m[0].length, suggest: "‘" + m[1] + "’" }; });
    },
  });
  rule({
    id: "dashes", cat: "Punctuation", label: "Dashes",
    explain: "US presets: a spaced em dash ( — ) between words. British style: a spaced en dash ( – ). Never two hyphens (--).",
    safeFix: true,
    test: function (text, ctx) {
      var d = ctx.conv.dash;
      var out = scan(/(?<![-<!])\s*--\s*(?![->])/g, text, function (m) {
        var s = m.index, e = s + m[0].length;
        return { start: s, end: e, suggest: s === 0 || e === text.length ? d.trim() : d };
      });
      if (d === " — ") {
        out = out.concat(scan(/(?<=\S)—(?=\S)/g, text, function (m) { return { start: m.index, end: m.index + 1, suggest: " — " }; }));
        out = out.concat(scan(/(?<=[^\d\s]) – (?=[^\d\s])/g, text, function (m) { return { start: m.index, end: m.index + 3, suggest: " — " }; }));
      } else {
        out = out.concat(scan(/ ?— ?/g, text, function (m) { return { start: m.index, end: m.index + m[0].length, suggest: " – " }; }));
      }
      return out.concat(scan(/(?<=[A-Za-z][,.]?) - (?=[A-Za-z])/g, text, function (m) { return { start: m.index, end: m.index + 3, suggest: d }; }));
    },
  });
  rule({
    id: "number-range", cat: "Punctuation", label: "Number ranges",
    explain: "Write from 10 to 20 and between 10 and 20, not from 10-20. US presets use a hyphen in ranges (10-20); British style an en dash (10–20).",
    safeFix: true,
    test: function (text, ctx) {
      var out = scan(/\b(from|between) (\$?\d[\d,.]*%?)\s?[-–]\s?(\$?\d[\d,.]*%?)/gi, text, function (m) {
        return { start: m.index, end: m.index + m[0].length, suggest: m[1] + " " + m[2] + (m[1].toLowerCase() === "from" ? " to " : " and ") + m[3] };
      });
      if (ctx.conv.key === "british") {
        return out.concat(scan(/(?<![\d\-–\/.:])(\d{1,4})-(\d{1,4})(?![\d\-–\/.:])/g, text, function (m) {
          return { start: m.index, end: m.index + m[0].length, suggest: m[1] + "–" + m[2], safe: false };
        }));
      }
      return out.concat(scan(/(?<=\d)–(?=\d)/g, text, function (m) { return { start: m.index, end: m.index + 1, suggest: "-" }; }));
    },
  });
  rule({
    id: "spacing", cat: "Punctuation", label: "Double spaces and space before punctuation",
    explain: "One space between words and sentences; no space before a comma, colon, semicolon or full stop.",
    safeFix: true, quoteOk: true,
    test: function (text) {
      var out = scan(/(?<=\S) {2,}(?=\S)/g, text, function (m) { return { start: m.index, end: m.index + m[0].length, suggest: " " }; });
      return out.concat(scan(/(?<=[A-Za-z”’)]) +(?=[,;:.](?:\s|$))/g, text, function (m) { return { start: m.index, end: m.index + m[0].length, suggest: "" }; }));
    },
  });

  // ── words ──
  rule({
    id: "said-attribution", cat: "Words", label: "Prefer “said” for attribution",
    explain: "“Said” is neutral. Stated, claimed, exclaimed, declared and similar verbs add a judgement (claimed suggests doubt). Use them only when that is meant.",
    safeFix: false, sev: "info", skipInQuotes: true,
    test: function (text) {
      return scan(/\b(stated|claimed|exclaimed|remarked|declared|asserted|opined|proclaimed|quipped|averred|commented)\b/gi, text, function (m) {
        var b = text.slice(Math.max(0, m.index - 100), m.index), a = text.slice(m.index + m[0].length, m.index + m[0].length + 60);
        if (!(/[”"]/.test(b) || /[“"]/.test(a) || /[A-Z][a-z]+\s(?:[A-Z][a-z]+\s)?$/.test(b) || /^\s(?:that\b|,)/.test(a))) return null;
        return { start: m.index, end: m.index + m[0].length, suggest: caseLike(m[0], "said") };
      });
    },
  });
  rule({ id: "spelling", cat: "Words", label: "Common misspellings", explain: "Frequent misspellings and mix-ups (alot → a lot, irregardless → regardless, comprised of → composed of).", safeFix: true, test: mapRule(SPELL_RE, SPELL) });
  rule({ id: "usage-us", cat: "Words", label: "US word forms", explain: "US presets: toward, afterward, among, while, judgment (not towards, afterwards, amongst, whilst, judgement).", presets: US, safeFix: true, test: mapRule(USAGE_RE, USAGE_US) });
  rule({
    id: "web-terms", cat: "Words", label: "Email, website, online, internet",
    explain: "Write email, website, webpage, online, cellphone and internet (lowercase).",
    safeFix: true,
    test: function (text) {
      var out = mapRule(WEB_RE, WEB)(text);
      return out.concat(scan(/\bInternet\b(?!\s[A-Z])/g, text, function (m) {
        if (isSentenceStart(text, m.index)) return null;
        return { start: m.index, end: m.index + 8, suggest: "internet" };
      }));
    },
  });
  rule({
    id: "repeated-word", cat: "Words", label: "Repeated word",
    explain: "The same word twice in a row (the the) is usually a typo.",
    safeFix: true, quoteOk: true,
    test: function (text) {
      var OK = { had: 1, that: 1, is: 1, bye: 1, ha: 1, no: 1, boo: 1, knock: 1, tsk: 1, ho: 1, chop: 1, yada: 1, pom: 1, very: 1, so: 1, really: 1 };
      return scan(/\b([A-Za-z]+)[ \t]+\1\b/gi, text, function (m) {
        if (OK[m[1].toLowerCase()]) return null;
        return { start: m.index, end: m.index + m[0].length, suggest: m[1] };
      });
    },
  });
  rule({ id: "redundancy", cat: "Words", label: "Redundant phrases", explain: "Phrases that say the same thing twice (very unique, past history, end result, 12 noon). Information only.", safeFix: false, sev: "info", test: mapRule(RED_RE, REDUNDANT) });
  rule({
    id: "custom-words", cat: "Words", label: "Newsroom word list (Custom words)",
    explain: "Your newsroom's own spellings and preferred terms, from Publish › Style › More options › Custom words.",
    safeFix: true,
    test: function (text, ctx) {
      var list = (ctx.opts.custom || []).filter(function (c) { return c && c.from && c.to != null && c.from !== c.to; });
      var out = [];
      list.forEach(function (c) {
        var f = String(c.from);
        var re = new RegExp((/^\w/.test(f) ? "(?<![\\w-])" : "") + reEsc(f).replace(/ /g, "\\s+") + (/\w$/.test(f) ? "(?![\\w-])" : ""), "gi");
        out = out.concat(scan(re, text, function (m) {
          var want = /[A-Z]/.test(c.to) ? c.to : caseLike(m[0], c.to);
          return m[0] === want ? null : { start: m.index, end: m.index + m[0].length, suggest: want };
        }));
      });
      return out;
    },
  });

  // ── length ──
  rule({
    id: "headline-length", cat: "Length", label: "Long headline or heading",
    explain: "Headlines over about 70 characters (section headings over 60) wrap to many lines on a phone. Information only.",
    safeFix: false, sev: "info", onlyRoles: { headline: 1, title: 1 },
    test: function (text, ctx) {
      var lim = ctx.role === "headline" ? 70 : 60, t = text.trim();
      if (t.length <= lim) return [];
      return [{ start: 0, end: text.length, suggest: null, note: t.length + " characters (aim for " + lim + " or fewer)." }];
    },
  });
  rule({
    id: "caption-length", cat: "Length", label: "Long caption",
    explain: "Captions over the 3D scene read best under about 45 words. Information only.",
    safeFix: false, sev: "info", onlyRoles: { caption: 1 },
    test: function (text) {
      var n = wordCount(text);
      return n > 45 ? [{ start: 0, end: text.length, suggest: null, note: n + " words (aim for 45 or fewer)." }] : [];
    },
  });

  /* ───────────────────────── document rules (across fields) ───────────────────────── */
  var NAME_STOP = {};
  ("The This That These Those A An In On At New North South East West United Great Mr Mrs Ms Dr Prime Vice President Mayor Governor Senator Judge Chief General Police City County State National Federal Supreme High Royal Saint San Santa Los Las El La Le De Of And But For With From When While After Before During Since Until If As So Our Their His Her Its My Your We They He She It I Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December")
    .split(" ").forEach(function (w) { NAME_STOP[w] = 1; });
  var NM = "([A-Z][a-z]+(?:-[A-Z][a-z]+)?)";
  var FULL = NM + "\\s+(?:[A-Z]\\.\\s+)?" + NM;
  var TITLE_CAP = "(?:President|Mayor|Gov\\.|Governor|Sen\\.|Senator|Rep\\.|Dr\\.|Judge|Chancellor|Minister|Secretary|Professor|Prof\\.|Chief|Sheriff|Officer|Coach|Director)";
  var NAME_EVIDENCE = [
    new RegExp("\\b" + FULL + "(?=,?\\s+(?:said|says|told|added|explained|wrote|asked|recalled|argued|warned|stated|claimed)\\b)", "g"),
    new RegExp("\\b(?:said|says|told|according to)\\s+" + FULL + "\\b", "g"),
    new RegExp("\\b" + TITLE_CAP + "\\s+" + FULL + "\\b", "g"),
    new RegExp("\\b" + FULL + "(?=,\\s+(?:a|an|the|who|whose)\\b)", "g"),
  ];
  function findNames(fields) {
    var names = {}, list = [];
    fields.forEach(function (f) {
      var t = f.text || "";
      var add = function (first, last) {
        if (!first || !last || NAME_STOP[first] || NAME_STOP[last]) return;
        var k = first + " " + last;
        if (!names[k]) { names[k] = 1; list.push({ first: first, last: last, full: k }); }
      };
      if (f.role === "attribution") { var mm = new RegExp("^\\s*" + FULL + "\\s*$").exec(t); if (mm) add(mm[1], mm[2]); }
      NAME_EVIDENCE.forEach(function (re) { re.lastIndex = 0; var m; while ((m = re.exec(t))) add(m[1], m[2]); });
    });
    return list;
  }
  function normQuote(s) {
    return String(s || "").toLowerCase().replace(/[“”"„«»]/g, " ").replace(/[‘’`´]/g, "'").replace(/[^a-z0-9'%$€£]+/g, " ").replace(/\s+/g, " ").trim();
  }
  function quoteFound(q, source) {
    var src = " " + normQuote(source) + " ";
    var parts = String(q).split(/\.\.\.|…|\[[^\]]*\]/).map(normQuote).filter(function (p) { return p.length > 0; });
    if (!parts.length) return true;
    return parts.every(function (p) { return src.indexOf(" " + p + " ") >= 0 || src.indexOf(p) >= 0; });
  }
  function quotedSpans(text) {
    var out = [];
    var re = /“([^“”]{2,600})”|(?<![\w])"([^"\n]{2,600})"/g, m;
    while ((m = re.exec(text))) {
      var inner = m[1] != null ? m[1] : m[2];
      if (wordCount(inner) >= 4) out.push({ start: m.index, end: m.index + m[0].length, text: inner });
    }
    return out;
  }
  var DOC_RULES = [
    rule({
      id: "second-ref-full", cat: "Names & titles", label: "Last name only on second reference", doc: true,
      explain: "After the first mention, refer to a person by last name only (Ruiz), not the full name again. Information only — names are never changed automatically.",
      presets: ["wire", "british"], safeFix: false, sev: "info",
      testDoc: function (fields, ctx) {
        var out = [], names = findNames(fields);
        names.forEach(function (n) {
          var seen = false;
          fields.forEach(function (f) {
            if (f.role === "attribution" || f.role === "headline" || f.role === "title" || f.role === "quote") { if (new RegExp("\\b" + reEsc(n.last) + "\\b").test(f.text)) seen = true; return; }
            var qr = quoteRanges(f.text);
            var re = new RegExp("\\b(?:" + reEsc(n.first) + "\\s+(?:[A-Z]\\.\\s+)?)?" + reEsc(n.last) + "\\b", "g"), m;
            while ((m = re.exec(f.text))) {
              var full = m[0] !== n.last;
              if (seen && full && !inRanges(qr, m.index, m.index + m[0].length)) out.push({ key: f.key, start: m.index, end: m.index + m[0].length, suggest: n.last });
              seen = true;
            }
          });
        });
        return out;
      },
    }),
    rule({
      id: "courtesy-second-ref", cat: "Names & titles", label: "Courtesy title on second reference", doc: true,
      explain: "Courtesy-title style: after the first mention use Mr., Ms., Mx. or a title such as Dr. with the last name (Ms. Ruiz). Pick the right one yourself — flag only.",
      presets: ["courtesy"], safeFix: false, sev: "info",
      testDoc: function (fields) {
        var out = [], names = findNames(fields);
        names.forEach(function (n) {
          var seen = false;
          fields.forEach(function (f) {
            if (f.role === "attribution" || f.role === "headline" || f.role === "title" || f.role === "quote") { if (new RegExp("\\b" + reEsc(n.last) + "\\b").test(f.text)) seen = true; return; }
            var qr = quoteRanges(f.text);
            var re = new RegExp("\\b" + reEsc(n.last) + "\\b", "g"), m;
            while ((m = re.exec(f.text))) {
              var b = f.text.slice(Math.max(0, m.index - 40), m.index);
              var titled = new RegExp("(?:" + reEsc(n.first) + "\\s+(?:[A-Z]\\.\\s+)?|(?:Mr|Mrs|Ms|Mx|Miss|Dr|Prof|Gen|Gov|Sen|Rep|Judge|Mayor|President|Officer|Sheriff|Chancellor)\\.?\\s+)$").test(b);
              if (seen && !titled && !inRanges(qr, m.index, m.index + m[0].length)) out.push({ key: f.key, start: m.index, end: m.index + m[0].length, suggest: "Mr./Ms. " + n.last });
              seen = true;
            }
          });
        });
        return out;
      },
    }),
    rule({
      id: "ai-quote", cat: "AI drafts", label: "AI quote not found in the source text", doc: true,
      explain: "In AI-written sections, every quotation must appear word for word in the text the AI was given. A quote that does not match may be invented or changed: check it with the source before publishing.",
      safeFix: false, sev: "warning",
      testDoc: function (fields, ctx) {
        var src = ctx.opts.source;
        if (!src || String(src).trim().length < 40) return [];
        var out = [];
        fields.forEach(function (f) {
          if (!f.isAI) return;
          var spans = f.role === "quote" ? (wordCount(f.text) >= 3 ? [{ start: 0, end: f.text.length, text: f.text }] : []) : quotedSpans(f.text);
          spans.forEach(function (q) { if (!quoteFound(q.text, src)) out.push({ key: f.key, start: q.start, end: q.end, suggest: null, note: "Not found word for word in the source text." }); });
        });
        return out;
      },
    }),
  ];

  /* ───────────────────────── engine ───────────────────────── */
  function resolveOpts(opts) {
    opts = opts || {};
    var p = PRESETS[opts.preset] ? opts.preset : "wire";
    var base = p === "custom" ? (PRESETS[opts.base] && opts.base !== "custom" ? opts.base : "wire") : p;
    return { preset: p, base: base, conv: PRESETS[base], opts: opts };
  }
  // D3 (journalist panel): rules that fit any language; every other rule is written for English and is
  // skipped when the article language (articleStructure.lang, opts.lang) is not English
  var ANY_LANG = { spacing: 1, "repeated-word": 1, "custom-words": 1, "headline-length": 1, "caption-length": 1, "ai-quote": 1 };
  function englishText(R) { var l = String(R.opts.lang || "en").toLowerCase(); return !l || l === "en" || l.indexOf("en-") === 0; }
  function ruleOn(r, R) {
    if (!englishText(R) && !ANY_LANG[r.id]) return false;
    var o = R.opts.rules;
    if (o && o[r.id] != null) return !!o[r.id];
    if (r.defaultOff) return false;
    return r.presets.indexOf(R.base) >= 0;
  }
  function finish(r, m, text, ctx, qr) {
    var start = m.start, end = m.end;
    if (overlapsRanges(ctx.br || bracketRanges(text), start, end)) return null;
    var found = text.slice(start, end);
    var suggest = m.suggest == null ? null : String(m.suggest);
    var inQ = ctx.role === "quote" || inRanges(qr, start, end);
    if (inQ && r.skipInQuotes) return null;
    var safe = typeof r.safeFix === "function" ? r.safeFix(ctx) : !!r.safeFix;
    safe = safe && m.safe !== false && suggest != null && suggest !== found && (!inQ || !!r.quoteOk);
    if (suggest === found && !m.note) return null;
    var sent = sentenceAt(text, start, end);
    return { rule: r.id, label: r.label, explain: r.explain, cat: r.cat, sev: r.sev, start: start, end: end, found: found, suggest: suggest, note: m.note || "", safe: safe, inQuote: inQ, sentence: sent.text, at: sent.at, len: sent.len };
  }
  function check(text, opts) {
    text = String(text == null ? "" : text);
    var R = resolveOpts(opts);
    var ctx = { conv: R.conv, opts: R.opts, role: R.opts.role || "body", preset: R.preset, br: bracketRanges(text) };
    var qr = quoteRanges(text), out = [];
    if (!text.trim()) return out;
    RULES.forEach(function (r) {
      if (r.doc || !ruleOn(r, R)) return;
      if (r.onlyRoles && !r.onlyRoles[ctx.role]) return;
      if (r.skipRoles && r.skipRoles[ctx.role]) return;
      var ms;
      try { ms = r.test(text, ctx) || []; } catch (e) { if (typeof console !== "undefined") console.warn("[IAS.style] rule " + r.id, e); ms = []; }
      ms.forEach(function (m) { var it = finish(r, m, text, ctx, qr); if (it) out.push(it); });
    });
    out.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
    return out;
  }
  // fields: [{key, text, role, isAI}] in reading order
  function checkDoc(fields, opts) {
    var R = resolveOpts(opts);
    var ctx = { conv: R.conv, opts: R.opts, preset: R.preset };
    var byKey = {};
    fields.forEach(function (f) { byKey[f.key] = f; });
    var out = [];
    DOC_RULES.forEach(function (r) {
      if (!ruleOn(r, R)) return;
      var ms;
      try { ms = r.testDoc(fields, ctx) || []; } catch (e) { if (typeof console !== "undefined") console.warn("[IAS.style] rule " + r.id, e); ms = []; }
      ms.forEach(function (m) {
        var f = byKey[m.key];
        if (!f) return;
        var it = finish(r, m, f.text, { conv: R.conv, opts: R.opts, role: r.id === "ai-quote" ? "body" : f.role }, quoteRanges(f.text));
        if (it) { it.key = m.key; out.push(it); }
      });
    });
    return out;
  }
  // non-overlapping safe matches, applied from the end; several passes (one fix can enable another)
  function pickSafe(list, accept) {
    var chosen = [], lastEnd = -1;
    list.filter(function (i) { return i.safe && (!accept || accept(i)); }).sort(function (a, b) { return a.start - b.start || b.end - a.end; }).forEach(function (i) {
      if (i.start >= lastEnd) { chosen.push(i); lastEnd = Math.max(i.end, i.start + 1); }
    });
    return chosen;
  }
  function applyAll(text, chosen) {
    for (var k = chosen.length - 1; k >= 0; k--) text = text.slice(0, chosen[k].start) + chosen[k].suggest + text.slice(chosen[k].end);
    return text;
  }
  function fix(text, opts, accept) {
    text = String(text == null ? "" : text);
    var applied = 0, log = [];
    for (var pass = 0; pass < 6; pass++) {
      var chosen = pickSafe(check(text, opts), accept);
      if (!chosen.length) break;
      chosen.forEach(function (c) { log.push({ rule: c.rule, found: c.found, suggest: c.suggest }); });
      applied += chosen.length;
      text = applyAll(text, chosen);
    }
    return { text: text, applied: applied, log: log, remaining: check(text, opts) };
  }

  /* ───────────────────────── AI prompt brief ───────────────────────── */
  function brief(preset, opts) {
    var R = resolveOpts(Object.assign({}, opts || {}, preset ? { preset: preset } : {}));
    var b = R.base, L;
    if (b === "british") {
      L = [
        "Spell out one to nine; figures for 10 and up, ages, money, per cent, times and dates.",
        "Write 5 per cent (two words).",
        "Dates: 1 March 2025 (no 1st, 2nd). Times: 10am, 3.30pm, noon.",
        "Money: £5, $3 million or £3m.",
        "Mr, Mrs, Dr without a full stop. Spaced en dash ( – ) between words.",
        "Use \"said\" for attribution.",
      ];
    } else if (b === "courtesy") {
      L = [
        "Spell out one to nine; figures for 10 and up, ages, money, percentages, times and dates.",
        "Write 5 percent (word, not %).",
        "Dates: March 5 (no 1st, 2nd). Times: 10 a.m., 3:30 p.m., noon.",
        "Money: $5, $3 million, $1.2 billion.",
        "After the first full name use Mr., Ms. or a title with the last name.",
        "Use \"said\" for attribution. No comma before the final \"and\" in a list.",
      ];
    } else {
      L = [
        "Spell out one to nine; figures for 10 and up, ages, money, percentages, times and dates.",
        "Write 5% (sign, no space).",
        "Dates: Jan. 5, Feb. 9, Aug. 1, Sept. 3, Oct. 2, Nov. 7, Dec. 25; March to July in full; no 1st, 2nd.",
        "Times: 10 a.m., 3:30 p.m., noon. Money: $5, $3 million, $1.2 billion.",
        "After the first full name use the last name only.",
        "Use \"said\" for attribution. No comma before the final \"and\" in a list.",
      ];
    }
    var custom = (R.opts.custom || []).filter(function (c) { return c && c.from && c.to; }).slice(0, 6);
    if (custom.length) L.push("Preferred words: " + custom.map(function (c) { return c.to + " (not " + c.from + ")"; }).join(", ") + ".");
    L.push("Copy quotes word for word from the text; never invent or change a quote.");
    return "House style:\n- " + L.slice(0, 8).join("\n- ");
  }

  /* ───────────────────────── AI drafts ───────────────────────── */
  var DRAFT_SKIP = { type: 1, prompt: 1, alt: 1, scene: 1, motion: 1, value: 1, prefix: 1, suffix: 1, i: 1, name: 1, src: 1, when: 1, was: 1, words: 1, count: 1, images: 1, pictures: 1, ideas: 1, byline: 1, display: 1, max: 1 };
  function processDraft(obj, source, opts) {
    var report = { fixed: 0, fixes: [], remaining: [], quotes: { checked: 0, missing: [] } };
    var quotes = [];
    function doFix(s, role, where) {
      var r = fix(s, Object.assign({}, opts, { role: role }));
      report.fixed += r.applied;
      r.log.forEach(function (l) { report.fixes.push(l); });
      r.remaining.forEach(function (i) { if (i.sev !== "info") report.remaining.push({ where: where, rule: i.rule, label: i.label, found: i.found, suggest: i.suggest, note: i.note, sentence: i.sentence }); });
      quotedSpans(r.text).forEach(function (q) { quotes.push(q.text); });
      return r.text;
    }
    (function walk(o, depth, where) {
      if (!o || typeof o !== "object" || depth > 6) return;
      var keys = Array.isArray(o) ? o.map(function (_, i) { return i; }) : Object.keys(o);
      keys.forEach(function (k) {
        var v = o[k];
        if (!Array.isArray(o) && DRAFT_SKIP[k]) return;
        if (typeof v === "string") {
          if (!v.trim()) return;
          if (k === "quote" || (k === "text" && o.type === "quote")) { quotes.push(v); return; }
          var role = Array.isArray(o) ? "body" : k === "title" && depth === 0 ? "headline" : k === "title" || k === "heading" ? "title" : k === "kicker" || k === "label" ? "label" : k === "role" ? "label" : "body";
          o[k] = doFix(v, role, where || String(k));
        } else if (v && typeof v === "object") walk(v, depth + 1, where || (o.type ? o.type : String(k)));
      });
    })(obj, 0, "");
    quotes = quotes.filter(function (q, i, a) { return a.indexOf(q) === i && wordCount(q) >= 3; });
    report.quotes.checked = source ? quotes.length : 0;
    if (source && String(source).trim().length >= 40) quotes.forEach(function (q) { if (!quoteFound(q, source)) report.quotes.missing.push(q); });
    if (!isNode) pending = { source: String(source || ""), missing: report.quotes.missing.slice(), at: Date.now() };
    return report;
  }
  var pending = null;

  var ENGINE = {
    PRESETS: PRESETS, PRESET_ORDER: PRESET_ORDER, RULES: RULES,
    check: check, fix: fix, checkDoc: checkDoc, brief: brief, processDraft: processDraft,
    quoteFound: quoteFound, quotedSpans: quotedSpans, numWords: numWords, ruleOn: function (id, opts) { var r = RULES.filter(function (x) { return x.id === id; })[0]; return !!r && ruleOn(r, resolveOpts(opts)); },
  };
  if (isNode) { module.exports = ENGINE; return; }

  /* ═════════════════════════ browser: project, panel, hooks ═════════════════════════ */
  function defaults() { return { v: 1, preset: "wire", base: "wire", rules: {}, serialSafe: false, custom: [], ignored: [], sourceText: "" }; }
  var S = defaults();
  function normalize(o) {
    var d = defaults();
    if (!o || typeof o !== "object") return d;
    if (PRESETS[o.preset]) d.preset = o.preset;
    if (PRESETS[o.base] && o.base !== "custom") d.base = o.base;
    if (o.rules && typeof o.rules === "object") Object.keys(o.rules).forEach(function (k) { if (typeof o.rules[k] === "boolean") d.rules[k] = o.rules[k]; });
    d.serialSafe = !!o.serialSafe;
    if (Array.isArray(o.custom)) d.custom = o.custom.filter(function (c) { return c && typeof c.from === "string" && typeof c.to === "string" && c.from.trim(); }).slice(0, 300).map(function (c) { return { from: c.from.trim(), to: c.to.trim() }; });
    if (Array.isArray(o.ignored)) d.ignored = o.ignored.filter(function (k) { return typeof k === "string"; }).slice(-500);
    if (typeof o.sourceText === "string") d.sourceText = o.sourceText.slice(0, 40000);
    return d;
  }
  function articleLang() { try { return (typeof articleStructure !== "undefined" && articleStructure && articleStructure.lang) || "en"; } catch (e) { return "en"; } } // eslint-disable-line no-undef
  function opts(extra) { return Object.assign({ preset: S.preset, base: S.base, rules: S.rules, custom: S.custom, serialSafe: S.serialSafe, source: S.sourceText, lang: articleLang() }, extra || {}); }

  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === "text") e.textContent = v;
      else if (k === "class") e.className = v;
      else if (k.indexOf("on") === 0 && typeof v === "function") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function toast(msg, kind) {
    try { if (IAS.toast) return IAS.toast(msg, { kind: kind || "info" }); } catch (e) {}
    try { if (typeof window.showNotification === "function") window.showNotification(msg, kind || "info"); } catch (e) {}
  }
  function sections() {
    try { return typeof articleStructure !== "undefined" && articleStructure ? articleStructure.sections || [] : []; } catch (e) { return []; } // eslint-disable-line no-undef
  }
  function scroller() {
    var e = document.querySelector("[scroll-animator]");
    return (e && e.components && e.components["scroll-animator"]) || null;
  }
  function isEditorNote(s) { return /delete before publishing|notes for the editor/i.test((s.title || "") + " " + String(s.content || "").slice(0, 200)); }
  function secLabel(s, i) {
    var t = (s && (s.title || s.name)) || "";
    if (!t && s && s.layout === "quote" && s.data && s.data.quote) t = "“" + String(s.data.quote).slice(0, 40) + "…”";
    if (!t && s && s.layout) t = s.layout.replace(/-/g, " ");
    // J1-6: numbered like the section list, Check and the toasts: the pinned title card is not counted
    var all = [];
    try { all = sections() || []; } catch (e) {}
    if (s && s.iasTitleCard) return "Title card" + (t ? " · " + String(t).replace(/<[^>]+>/g, "").slice(0, 50) : "");
    var off = all[0] && all[0].iasTitleCard ? 1 : 0;
    return "Section " + (i + 1 - off) + (t ? " · " + String(t).replace(/<[^>]+>/g, "").slice(0, 50) : "");
  }

  /* ── HTML ⇄ text with a map back to text nodes (rules never see tags; fixes never touch them) ── */
  var BLOCK = /^(P|DIV|LI|UL|OL|H[1-6]|BLOCKQUOTE|TR|TD|TH|TABLE|SECTION|ARTICLE|FIGURE|FIGCAPTION|PRE|HR)$/;
  function htmlModel(html) {
    var d = IAS.inertDiv ? IAS.inertDiv() : document.implementation.createHTMLDocument("").createElement("div"); // inert: no onerror / requests
    d.innerHTML = String(html || "");
    var text = "", segs = [];
    function nl() { if (text && !/\n$/.test(text)) text += "\n"; }
    (function walk(n) {
      for (var c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) { segs.push({ node: c, start: text.length, len: c.nodeValue.length }); text += c.nodeValue; }
        else if (c.nodeType === 1) {
          var tg = c.tagName;
          if (tg === "SCRIPT" || tg === "STYLE" || tg === "SVG") continue;
          if (tg === "BR") { nl(); continue; }
          var blk = BLOCK.test(tg);
          if (blk) nl();
          walk(c);
          if (blk) nl();
        }
      }
    })(d);
    return { div: d, text: text, segs: segs };
  }
  function applyToModel(model, chosen) {
    var n = 0;
    chosen.slice().sort(function (a, b) { return b.start - a.start; }).forEach(function (m) {
      for (var i = 0; i < model.segs.length; i++) {
        var sg = model.segs[i];
        if (m.start >= sg.start && m.end <= sg.start + sg.len) {
          var v = sg.node.nodeValue;
          sg.node.nodeValue = v.slice(0, m.start - sg.start) + m.suggest + v.slice(m.end - sg.start);
          n++;
          return;
        }
      }
    });
    return n;
  }
  function inOneNode(model, it) {
    for (var i = 0; i < model.segs.length; i++) { var sg = model.segs[i]; if (it.start >= sg.start && it.end <= sg.start + sg.len) return true; }
    return false;
  }

  /* ── every text field of the article, with a getter and a setter ── */
  var DATA_TEXT = { quote: "quote", attribution: "attribution", role: "label", label: "label", caption: "caption", kicker: "label", subtitle: "title", title: "title", dek: "body", text: "body", html: "body", heading: "title", source: "caption", note: "caption", credit: "label" }; // C4: chart source lines and notes too
  function fieldsList() {
    var out = [];
    var sc = scroller();
    try { if (sc && sc.currentRecordingIndex >= 0) sc.autoSaveCurrentSlides(); } catch (e) {}
    sections().forEach(function (sec, i) {
      if (!sec || typeof sec !== "object" || isEditorNote(sec)) return;
      var isAI = !!(sec.ai && sec.ai.text);
      var base = { section: i, secLabel: secLabel(sec, i), isAI: isAI };
      if (typeof sec.title === "string" && sec.title.trim()) {
        out.push(Object.assign({ key: "s" + i + ":title", part: "Title", role: sec.iasTitleCard ? "headline" : "title", kind: "plain", get: function () { return sec.title; }, set: function (v) { sec.title = v; } }, base));
      }
      if (sec.type === "article" && typeof sec.content === "string" && sec.content.trim()) {
        out.push(Object.assign({ key: "s" + i + ":content", part: sec.iasTitleCard ? "Kicker, dek & byline" : sec.layout ? "Intro text" : "Text", role: "body", kind: "html", get: function () { return sec.content; }, set: function (v) { sec.content = v; } }, base));
      }
      if (sec.data && typeof sec.data === "object") {
        (function walk(o, path, depth) {
          if (!o || typeof o !== "object" || depth > 4) return;
          Object.keys(o).forEach(function (k) {
            var v = o[k];
            if (typeof v === "string") {
              var role = DATA_TEXT[k];
              if (!role || !v.trim() || /^(https?:|data:|blob:|uploads\/|lib:)/.test(v)) return;
              var p = path.concat(k);
              var holder = o;
              out.push(Object.assign({ key: "s" + i + ":data." + p.join("."), part: partName(p), role: role, kind: /<[a-z][\s\S]*>/i.test(v) ? "html" : "plain", get: function () { return holder[k]; }, set: function (nv) { holder[k] = nv; } }, base));
            } else if (v && typeof v === "object") walk(v, path.concat(k), depth + 1);
          });
        })(sec.data, [], 0);
      }
      if (sec.type === "3d") {
        var rec = Number(sec.recordingIndex);
        var live = sc && sc.recordingTextSlides && sc.recordingTextSlides[rec];
        var arr = sec.hasTextSlides && Array.isArray(live) ? live : Array.isArray(sec.textSlides) ? sec.textSlides : [];
        var isLive = arr === live;
        arr.forEach(function (sl, k) {
          if (!sl || typeof sl.text !== "string" || !sl.text.trim()) return;
          out.push(Object.assign({
            key: "s" + i + ":slide" + k, part: "3D caption " + (k + 1), role: "caption", kind: "html", slide: { rec: rec, slide: k, frame: +sl.frameNumber || 1 },
            get: function () { return sl.text; },
            set: function (v) {
              sl.text = v;
              if (isLive && sc && sc.currentRecordingIndex === rec) {
                var row = document.querySelectorAll(".text-inputs-container .text-input-row")[k];
                var q = row && row.querySelector(".quill-editor-container");
                q = q && q.quillInstance;
                if (q) { q.root.innerHTML = v; try { sc.autoSaveCurrentSlides(); } catch (e) {} }
              }
            },
          }, base));
        });
      }
    });
    out.forEach(function (f) {
      var raw = f.get();
      if (f.kind === "html") { f.model = htmlModel(raw); f.text = f.model.text; } else f.text = String(raw);
      f.where = f.secLabel + " · " + f.part;
    });
    return out;
  }
  function partName(p) {
    var last = p[p.length - 1], idx = p.filter(function (x) { return /^\d+$/.test(x); }).map(function (x) { return +x + 1; });
    var n = { quote: "Quote", attribution: "Quote name", role: "Quote role", label: "Label", caption: "Caption", kicker: "Kicker", subtitle: "Subtitle", title: p.indexOf("steps") >= 0 ? "Chart title" : "Title", dek: "Dek", text: "Text", html: "Step text", heading: "Heading", source: "Source line", note: "Note", credit: "Credit" }[last] || last;
    return n + (idx.length ? " " + idx.join(".") : "");
  }

  /* ── run ── */
  var issues = [], lastRunAt = 0, lastTrustSig = "";
  function ignoreKey(it) { return it.rule + "|" + it.fkey + "|" + it.found + "|" + String(it.sentence).slice(0, 60); }
  function runCheck() {
    var F = fieldsList();
    var list = [];
    F.forEach(function (f) {
      var o = opts({ role: f.role });
      check(f.text, o).forEach(function (it) {
        it.fkey = f.key; it.field = f;
        if (f.kind === "html" && it.safe && !inOneNode(f.model, it)) { it.safe = false; it.note = (it.note ? it.note + " " : "") + "Spans formatting — fix by hand."; }
        list.push(it);
      });
    });
    checkDoc(F.map(function (f) { return { key: f.key, text: f.text, role: f.role, isAI: f.isAI }; }), opts()).forEach(function (it) {
      var f = F.filter(function (x) { return x.key === it.key; })[0];
      if (!f) return;
      it.fkey = f.key; it.field = f;
      list.push(it);
    });
    var ign = {};
    S.ignored.forEach(function (k) { ign[k] = 1; });
    list.forEach(function (it, n) { it.ikey = ignoreKey(it); it.id = "st-" + n; });
    issues = list.filter(function (it) { return !ign[it.ikey]; });
    lastRunAt = Date.now();
    lastSig = sig();
    var qChanged = syncQuoteFlags(F, list);
    render();
    // keep Publish › AI & review (ias-trust.js) in step: its review list shows the style summary + quote flags
    var ts = summary(issues) + "|" + S.preset;
    if ((qChanged || ts !== lastTrustSig) && IAS.trust && IAS.trust.render) { lastTrustSig = ts; IAS.trust.render(); }
    return issues;
  }
  // AI quotes that don't match the source → section.ai.quoteFlags (shown in Publish › AI & review)
  function syncQuoteFlags(F, list) {
    var bySec = {};
    list.filter(function (i) { return i.rule === "ai-quote"; }).forEach(function (i) { (bySec[i.field.section] = bySec[i.field.section] || []).push(i.found.replace(/^[“"]|[”"]$/g, "").slice(0, 160)); });
    var changed = false;
    sections().forEach(function (sec, i) {
      if (!sec || !sec.ai) return;
      var want = S.sourceText ? bySec[i] || [] : sec.ai.quoteFlags || [];
      var have = sec.ai.quoteFlags || [];
      if (JSON.stringify(want) === JSON.stringify(have)) return;
      if (want.length) sec.ai.quoteFlags = want; else delete sec.ai.quoteFlags;
      changed = true;
    });
    if (changed) { try { if (typeof window.updateSectionsList === "function") window.updateSectionsList(); } catch (e) {} }
    return changed;
  }

  /* ── fixes ── */
  function afterEdit(label, n) {
    if (!n) return;
    try { if (typeof window.updateSectionsList === "function") window.updateSectionsList(); } catch (e) {}
    try { IAS.history && IAS.history.capture && IAS.history.capture(label); } catch (e) {}
    try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
    try { document.dispatchEvent(new CustomEvent("ias:slides-changed")); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "style-check" } })); } catch (e) {}
  }
  function applyField(f, chosen) {
    if (!chosen.length) return 0;
    var n;
    if (f.kind === "html") {
      n = applyToModel(f.model, chosen);
      if (n) f.set(f.model.div.innerHTML);
    } else {
      f.set(applyAll(f.text, chosen));
      n = chosen.length;
    }
    return n;
  }
  function fixOne(id) {
    var it = issues.filter(function (x) { return x.id === id; })[0];
    if (!it || !it.safe) return false;
    var F = fieldsList(), f = F.filter(function (x) { return x.key === it.fkey; })[0];
    if (!f) return false;
    // find the same issue again in the field's current text
    var nth = issues.filter(function (x) { return x.fkey === it.fkey && x.rule === it.rule && x.found === it.found && x.start < it.start; }).length;
    var cur = check(f.text, opts({ role: f.role })).filter(function (x) { return x.rule === it.rule && x.found === it.found && x.safe; })[nth];
    if (!cur || (f.kind === "html" && !inOneNode(f.model, cur))) { runCheck(); return false; }
    var n = applyField(f, [cur]);
    afterEdit("Style fix: " + it.label, n);
    runCheck();
    return n > 0;
  }
  function fixAllSafe() {
    var total = 0;
    for (var pass = 0; pass < 6; pass++) {
      var F = fieldsList(), n = 0;
      F.forEach(function (f) {
        var ign = {};
        S.ignored.forEach(function (k) { ign[k] = 1; });
        var list = check(f.text, opts({ role: f.role })).filter(function (it) {
          it.fkey = f.key;
          return !ign[ignoreKey(it)] && (f.kind !== "html" || inOneNode(f.model, it));
        });
        n += applyField(f, pickSafe(list));
      });
      total += n;
      if (!n) break;
    }
    afterEdit("Style: fix all safe (" + total + ")", total);
    runCheck();
    toast(total ? total + " style fix" + (total > 1 ? "es" : "") + " applied (undo with Ctrl/⌘+Z)." : "No safe style fixes to apply.", total ? "success" : "info");
    return { fixed: total, remaining: issues.length };
  }
  function ignore(id) {
    var it = issues.filter(function (x) { return x.id === id; })[0];
    if (!it) return;
    if (S.ignored.indexOf(it.ikey) < 0) S.ignored.push(it.ikey);
    if (S.ignored.length > 500) S.ignored = S.ignored.slice(-500);
    issues = issues.filter(function (x) { return x !== it; });
    render();
  }
  function goTo(id) {
    var it = typeof id === "object" ? id : issues.filter(function (x) { return x.id === id; })[0];
    if (!it || !it.field) return;
    var f = it.field;
    var w = f.slide ? { rec: f.slide.rec, frame: f.slide.frame, slide: f.slide.slide, section: f.section } : { section: f.section };
    try {
      if (IAS.layoutCheck && IAS.layoutCheck.show) IAS.layoutCheck.show({ where: w, sl: { dur: 0 } });
      else if (IAS.nav && IAS.nav.go) IAS.nav.go("story", f.slide ? "scroll-panel" : "article-structure-panel");
    } catch (e) {}
    if (!f.slide) setTimeout(function () {
      var items = document.querySelectorAll("#sections-list > *");
      var row = items[f.section];
      if (row) { try { row.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) {} row.classList.add("st-flash"); setTimeout(function () { row.classList.remove("st-flash"); }, 1600); }
    }, 250);
  }

  /* ── settings ── */
  function changed(label, rerun) {
    try { IAS.history && IAS.history.capture && IAS.history.capture(label || "House style"); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "house-style" } })); } catch (e) {}
    if (rerun !== false) runCheck(); else render();
    syncDraftSelect();
  }
  function setPreset(p) {
    if (!PRESETS[p] || p === S.preset) return;
    if (p === "custom" && S.preset !== "custom") S.base = S.preset;
    S.preset = p;
    changed("House style: " + PRESETS[p].label);
  }

  /* ── UI ── */
  var PANEL_ID = "ias-style-panel";
  var CSS = [
    "#ias-style-panel .st-row{display:grid;grid-template-columns:96px 1fr;gap:8px;align-items:center;margin:0 0 8px}",
    "#ias-style-panel .st-row[hidden]{display:none}",
    "#ias-style-panel .st-row label{font-size:12px;color:var(--text-2,#3d3830)}#ias-style-panel select{width:100%;margin:0}",
    "#ias-style-panel .st-note{font-size:11px;line-height:1.45;color:var(--text-muted,#6b6358);margin:0 0 10px}",
    "#ias-style-panel .st-head{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 8px}",
    "#ias-style-panel .st-head button{width:auto;margin:0;padding:7px 12px;font-size:12px}",
    "#ias-style-panel .st-status{font:12px/1.4 var(--font-mono,ui-monospace);color:var(--text-muted,#6b6358);margin:0 0 10px}",
    "#ias-style-panel .st-groups{display:grid;gap:8px}",
    "#ias-style-panel details.st-group>summary{cursor:pointer;font:600 12px/1.3 var(--font-ui,system-ui);color:var(--text,#1b1a17);padding:4px 0}",
    "#ias-style-panel .st-list{list-style:none;margin:6px 0 0;padding:0;display:grid;gap:6px}",
    ".st-item{border:1px solid var(--rule,#d9d1c3);border-left-width:4px;border-radius:var(--radius,8px);padding:7px 9px;background:var(--surface,#fbf8f2)}",
    ".st-item.is-style{border-left-color:var(--ochre,#c99a2e)}.st-item.is-info{border-left-color:var(--accent-2,#2e8c99)}.st-item.is-warning{border-left-color:var(--danger,#b3261e)}",
    ".st-item b{display:block;font:600 12px/1.3 var(--font-ui,system-ui);color:var(--text,#1b1a17)}",
    ".st-item small{display:block;font-size:11px;color:var(--text-muted,#6b6358);margin:2px 0}",
    ".st-item .st-sent{font:13px/1.45 Georgia,serif;color:var(--text-2,#3d3830);margin:4px 0}",
    ".st-item mark{background:#f4e6c4;color:inherit;padding:0 1px;border-radius:2px}.st-item.is-warning mark{background:#f6d6cf}",
    ".st-item .st-sug{font-size:12px;margin:2px 0}.st-item .st-sug ins{text-decoration:none;background:#dcebdd;padding:0 3px;border-radius:2px;font-weight:600}",
    ".st-item .st-exp{font-size:11.5px;line-height:1.4;color:var(--text-muted,#6b6358);margin:3px 0 0}",
    ".st-acts{display:flex;gap:6px;margin-top:6px;flex-wrap:wrap}.st-acts button{width:auto!important;margin:0!important;padding:4px 10px!important;font-size:11px!important;border-radius:999px!important}",
    ".st-ok{font-size:13px;color:var(--ok-ink,#23472d);background:var(--ok-soft,#dcebdd);padding:8px 10px;border-radius:var(--radius,8px);list-style:none}",
    "#ias-style-panel details.st-more{margin-top:14px;border-top:1px solid var(--rule,#d9d1c3);padding-top:8px}",
    "#ias-style-panel details.st-more>summary{cursor:pointer;font:600 12px/1.3 var(--font-ui,system-ui)}",
    "#ias-style-panel .st-rules{display:grid;gap:2px;margin:8px 0;max-height:300px;overflow:auto}",
    "#ias-style-panel .st-rules h5{margin:8px 0 2px;font:600 11px/1.2 var(--font-ui,system-ui);letter-spacing:.05em;text-transform:uppercase;color:var(--text-muted,#6b6358)}",
    "#ias-style-panel .st-rules label{display:flex;gap:6px;align-items:flex-start;font-size:12px;line-height:1.35;margin:0;cursor:pointer}",
    "#ias-style-panel .st-rules input,#ias-style-panel .st-opt input{width:auto;margin:2px 0 0;flex:none}",
    "#ias-style-panel .st-opt{display:flex;gap:6px;align-items:flex-start;font-size:12px;margin:6px 0}",
    "#ias-style-panel textarea.st-custom{width:100%;min-height:90px;font:12px/1.4 var(--font-mono,ui-monospace);box-sizing:border-box;margin:4px 0}",
    ".st-badge{display:inline-block;min-width:18px;padding:1px 6px;margin-left:6px;border-radius:999px;background:var(--ochre,#c99a2e);color:#1b1a17;font:600 11px/1.4 var(--font-ui,system-ui);text-align:center}",
    ".st-flash{outline:2px solid var(--accent,#d6452f);outline-offset:2px;transition:outline-color .6s}",
    ".st-export{margin:0 0 14px;padding:10px 12px;border-radius:8px;border:1px solid var(--rule,#d9d1c3);background:var(--surface,#fbf8f2);font-size:12px;line-height:1.45;color:var(--text-2,#3d3830)}",
    ".st-export button,.it-style button{width:auto;margin:6px 6px 0 0;padding:4px 10px;font-size:11px}",
    ".it-style{margin:12px 0 0;padding:10px 12px;border-radius:8px;border:1px dashed var(--rule,#d9d1c3);font-size:12.5px;line-height:1.45}",
    ".ias-dr-style li.st-dr-sub{padding-left:28px;font-size:12.5px;color:#5b564d}",
  ].join("\n");

  function counts(list) {
    var c = { style: 0, info: 0, warning: 0, safe: 0 };
    list.forEach(function (i) { c[i.sev] = (c[i.sev] || 0) + 1; if (i.safe) c.safe++; });
    return c;
  }
  function summary(list) {
    if (!list.length) return "No style issues found.";
    var c = counts(list);
    return [c.warning && c.warning + " to verify", c.style && c.style + " style", c.info && c.info + " note" + (c.info > 1 ? "s" : "")].filter(Boolean).join(" · ") + (c.safe ? " · " + c.safe + " can be fixed safely" : "");
  }
  function sentNode(it) {
    var p = el("p", { class: "st-sent" });
    var t = it.sentence || "", a = Math.max(0, it.at || 0), l = it.len || 0;
    if (l > 160) { p.appendChild(el("mark", { text: t.slice(a, a + 160) + "…" })); return p; }
    p.appendChild(document.createTextNode(t.slice(0, a)));
    p.appendChild(el("mark", { text: t.slice(a, a + l) || "␣" }));
    p.appendChild(document.createTextNode(t.slice(a + l)));
    return p;
  }
  function itemNode(it) {
    var li = el("li", { class: "st-item is-" + it.sev, "data-id": it.id }, [
      el("b", { text: it.label }),
      sentNode(it),
    ]);
    if (it.suggest != null) {
      var sug = el("p", { class: "st-sug" }, ["Suggest: "]);
      sug.appendChild(el("ins", { text: it.suggest === "" ? "(remove)" : it.suggest === " " ? "(one space)" : it.suggest }));
      if (!it.safe) sug.appendChild(document.createTextNode(" — check by hand"));
      li.appendChild(sug);
    }
    if (it.note) li.appendChild(el("small", { text: it.note }));
    li.appendChild(el("p", { class: "st-exp", text: it.explain }));
    var acts = el("div", { class: "st-acts" });
    if (it.safe) acts.appendChild(el("button", { type: "button", text: "Fix", title: "Apply this change (undoable)", onclick: function () { fixOne(it.id); } }));
    acts.appendChild(el("button", { type: "button", class: "ias-btn-ghost", text: "Ignore", title: "Hide this issue for this article", onclick: function () { ignore(it.id); } }));
    acts.appendChild(el("button", { type: "button", class: "ias-btn-ghost", text: "Go to section", onclick: function () { goTo(it.id); } }));
    li.appendChild(acts);
    return li;
  }
  function presetSelect(id, onchange) {
    var sel = el("select", { id: id, "aria-label": "House style" });
    PRESET_ORDER.forEach(function (k) { sel.appendChild(el("option", { value: k, text: PRESETS[k].label })); });
    sel.value = S.preset;
    sel.addEventListener("change", function () { onchange(sel.value); });
    return sel;
  }
  function render() {
    var panel = $(PANEL_ID);
    updateNavLabel();
    if (!panel) return;
    var ps = panel.querySelector("#ias-style-preset");
    if (ps && ps.value !== S.preset) ps.value = S.preset;
    var br = panel.querySelector(".st-base-row");
    if (br) { br.hidden = S.preset !== "custom"; var bs = br.querySelector("select"); if (bs) bs.value = S.base; }
    var groups = panel.querySelector(".st-groups");
    groups.innerHTML = "";
    // the article changed since the last run (e.g. a template was just applied): say so
    // instead of "No style issues found" that turns into a list a moment later
    var stale = !lastRunAt || sig() !== lastSig;
    if (!issues.length) groups.appendChild(el("p", { class: "st-ok", text: stale ? "Checking…" : "No style issues found for " + PRESETS[S.preset].label + "." }));
    var bySec = {}, order = [];
    issues.forEach(function (it) {
      var k = it.field.section;
      if (!bySec[k]) { bySec[k] = []; order.push(k); }
      bySec[k].push(it);
    });
    order.sort(function (a, b) { return a - b; }).forEach(function (k) {
      var list = bySec[k];
      var d = el("details", { class: "st-group", open: order.length <= 4 || list.some(function (i) { return i.sev === "warning"; }) });
      d.appendChild(el("summary", { text: list[0].field.secLabel + " (" + list.length + ")" }));
      var ul = el("ul", { class: "st-list" });
      list.slice(0, 80).forEach(function (it) { ul.appendChild(itemNode(it)); });
      d.appendChild(ul);
      groups.appendChild(d);
    });
    var st = panel.querySelector(".st-status");
    if (st) st.textContent = stale ? "Checking…" : summary(issues) + (lastRunAt ? " · checked " + new Date(lastRunAt).toLocaleTimeString() : "");
    var fa = panel.querySelector(".st-fixall");
    if (fa) { var c = counts(issues).safe; fa.disabled = !c; fa.textContent = "Fix all safe" + (c ? " (" + c + ")" : ""); }
    var ic = panel.querySelector(".st-ign-count");
    if (ic) ic.textContent = S.ignored.length ? S.ignored.length + " ignored issue" + (S.ignored.length > 1 ? "s" : "") : "No ignored issues";
  }
  function updateNavLabel() {
    var n = issues.filter(function (i) { return i.sev !== "info"; }).length;
    var label = "House style" + (n ? " (" + n + ")" : "");
    try { // whichever step shows it (Publish today; Check in the new design)
      (IAS.nav && IAS.nav.stages || []).forEach(function (stg) { (stg.panels || []).forEach(function (x) { if (x.id === PANEL_ID) x.label = label; }); });
    } catch (e) {}
    var btn = document.querySelector('#ias-subnav [data-panel="' + PANEL_ID + '"]');
    if (btn && btn.textContent !== label) btn.textContent = label;
    var b = $(PANEL_ID) && $(PANEL_ID).querySelector(".st-run .st-badge");
    if (b) { b.textContent = String(n); b.hidden = !n; }
  }
  function rulesBox() {
    var box = el("div", { class: "st-rules", role: "group", "aria-label": "Rules" });
    var R = resolveOpts(opts()), lastCat = "";
    RULES.forEach(function (r) {
      if (r.cat !== lastCat) { box.appendChild(el("h5", { text: r.cat })); lastCat = r.cat; }
      var cb = el("input", { type: "checkbox", "data-rule": r.id });
      cb.checked = ruleOn(r, R);
      cb.addEventListener("change", function () {
        var dflt = !r.defaultOff && r.presets.indexOf(resolveOpts(opts()).base) >= 0;
        if (cb.checked === dflt) delete S.rules[r.id]; else S.rules[r.id] = cb.checked;
        changed("Style rule: " + r.label);
      });
      box.appendChild(el("label", { title: r.explain }, [cb, r.label + (r.safeFix === true ? "" : r.sev === "info" ? " (note)" : " (flag)")]));
    });
    return box;
  }
  function parseCustom(t) {
    return String(t || "").split(/\n+/).map(function (l) {
      var m = /^\s*(.+?)\s*(?:→|->|=>|=)\s*(.*?)\s*$/.exec(l);
      return m && m[1] ? { from: m[1], to: m[2] } : null;
    }).filter(Boolean);
  }
  function customText() { return S.custom.map(function (c) { return c.from + " → " + c.to; }).join("\n"); }
  function buildPanel() {
    if (!$("ias-style-css")) { var st = document.createElement("style"); st.id = "ias-style-css"; st.textContent = CSS; document.head.appendChild(st); }
    var anchor = $("ias-layout-panel") || $("ias-brand-panel") || $("save-load-panel");
    if (!anchor) return false;
    if (!$(PANEL_ID)) {
      var base = el("select", { id: "ias-style-base", "aria-label": "Conventions from" });
      ["wire", "courtesy", "british"].forEach(function (k) { base.appendChild(el("option", { value: k, text: PRESETS[k].label })); });
      base.value = S.base;
      base.addEventListener("change", function () { S.base = base.value; changed("House style: custom base"); });
      var serial = el("input", { type: "checkbox", id: "ias-style-serial" });
      serial.checked = S.serialSafe;
      serial.addEventListener("change", function () { S.serialSafe = serial.checked; changed("Style: serial comma fixes"); });
      var custom = el("textarea", { class: "st-custom", id: "ias-style-custom", spellcheck: "false", placeholder: "e-mail → email\nhealthcare → health care\nCOVID-19 → COVID" });
      custom.value = customText();
      custom.addEventListener("change", function () { S.custom = parseCustom(custom.value); changed("Style: custom words"); });
      var more = el("details", { class: "st-more" }, [
        el("summary", { text: "More options" }),
        el("p", { class: "st-note", text: "Switch single rules on or off for this article. “(flag)” and “(note)” rules never change text by themselves." }),
        el("div", { class: "st-rules-wrap" }),
        el("label", { class: "st-opt" }, [serial, "Treat serial-comma fixes as safe (only if your lists are simple)"]),
        el("label", { for: "ias-style-custom", class: "st-note", style: "display:block;margin:10px 0 0;font-weight:600;color:var(--text,#1b1a17)", text: "Custom words — one per line: wrong → right" }),
        custom,
        el("p", { class: "st-note" }, [el("span", { class: "st-ign-count" }), " ", el("button", { type: "button", class: "ias-btn-ghost", style: "width:auto;margin:0;padding:2px 8px;font-size:11px", text: "Show ignored again", onclick: function () { S.ignored = []; changed("Style: clear ignored"); } })]),
      ]);
      var p = el("div", { id: PANEL_ID, class: "panel" }, [
        el("h3", { text: "Style check" }),
        el("div", { class: "st-row" }, [el("label", { for: "ias-style-preset", text: "House style" }), presetSelect("ias-style-preset", setPreset)]),
        el("div", { class: "st-row st-base-row", hidden: S.preset !== "custom" }, [el("label", { for: "ias-style-base", text: "Based on" }), base]),
        el("p", { class: "st-note" }, ["Presets approximate common newsroom conventions; they are not the official guides. ",
          el("a", { href: "#", text: "How it works", onclick: function (e) { e.preventDefault(); try { IAS.help.open("house-style"); } catch (er) {} } })]),
        el("div", { class: "st-head" }, [
          el("button", { type: "button", class: "st-run", onclick: function () { runCheck(); } }, ["Check style", el("span", { class: "st-badge", hidden: true })]),
          el("button", { type: "button", class: "st-fixall ias-btn-ghost", text: "Fix all safe", onclick: function () { fixAllSafe(); } }),
        ]),
        el("p", { class: "st-status", "aria-live": "polite" }),
        el("div", { class: "st-groups", "aria-label": "Style issues" }),
        more,
      ]);
      anchor.parentNode.insertBefore(p, anchor.nextSibling);
      more.addEventListener("toggle", function () { if (more.open) refreshRules(); });
    }
    try {
      var stg = IAS.nav && IAS.nav.stages && IAS.nav.stages.filter(function (s) { return s.id === "publish"; })[0];
      if (stg && !stg.panels.some(function (x) { return x.id === PANEL_ID; })) {
        var at = stg.panels.findIndex(function (x) { return x.id === "ias-layout-panel"; });
        if (at < 0) at = stg.panels.findIndex(function (x) { return x.id === "ias-brand-panel"; });
        stg.panels.splice(at + 1, 0, { id: PANEL_ID, label: "House style" });
      }
    } catch (e) {}
    render();
    return true;
  }
  function refreshRules() {
    var w = $(PANEL_ID) && $(PANEL_ID).querySelector(".st-rules-wrap");
    if (!w) return;
    w.innerHTML = "";
    w.appendChild(rulesBox());
    var ser = $("ias-style-serial"); if (ser) ser.checked = S.serialSafe;
    var cu = $("ias-style-custom"); if (cu && document.activeElement !== cu) cu.value = customText();
  }

  /* ── review-before-publish (ias-trust.js calls reviewHtml) + Export dialog ── */
  function reviewHtml() {
    var list = issues;
    var c = counts(list);
    var esc = function (s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); };
    var q = list.filter(function (i) { return i.rule === "ai-quote"; }).length;
    return '<div class="it-style" role="status"><b>House style (' + esc(PRESETS[S.preset].label) + "):</b> " + esc(summary(list)) +
      (q ? " <b>" + q + " AI quote" + (q > 1 ? "s" : "") + " not found in the source text — verify before publishing.</b>" : "") +
      ' <small class="it-muted">(information only — does not block publishing)</small><br>' +
      '<button type="button" data-style-act="open">Open Style check</button>' +
      (c.safe ? '<button type="button" data-style-act="fixall">Fix all safe (' + c.safe + ")</button>" : "") + "</div>";
  }
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("[data-style-act]");
    if (!b) return;
    var act = b.getAttribute("data-style-act");
    if (act === "fixall") {
      fixAllSafe();
      var box = b.closest(".it-style");
      if (box) box.outerHTML = reviewHtml();
      exportSummary();
    } else if (act === "open") {
      var gate = b.closest(".it-modal-back, .ias-trust-modal, [role=dialog]");
      var cancel = gate && gate.querySelector('[data-x="cancel"]');
      if (cancel) cancel.click();
      try { window.closeExportArticleModal && b.closest("#export-article-modal") && window.closeExportArticleModal(); } catch (er) {}
      try { IAS.nav.go("publish", PANEL_ID); } catch (er) {}
    }
  });
  function exportSummary() {
    var m = $("export-article-modal");
    var dlg = m && m.querySelector(".modal-dialog");
    if (!dlg || !m.classList.contains("active")) return;
    runCheck();
    var box = dlg.querySelector(".st-export");
    if (!box) { box = el("div", { class: "st-export", role: "status", "aria-live": "polite" }); dlg.insertBefore(box, dlg.querySelector(".modal-buttons") || null); }
    box.innerHTML = "";
    box.appendChild(el("b", { text: "Style check: " }));
    box.appendChild(document.createTextNode(summary(issues) + " (information only)"));
    if (counts(issues).safe) box.appendChild(el("button", { type: "button", "data-style-act": "fixall", text: "Fix all safe" }));
    if (issues.length) box.appendChild(el("button", { type: "button", class: "ias-btn-ghost", "data-style-act": "open", text: "Review" }));
  }

  /* ── AI draft dialog: house style selector + report ── */
  function syncDraftSelect() { var s = $("ias-dr-style"); if (s && s.value !== S.preset) s.value = S.preset; }
  function mountDraftSelect(dlg) {
    if (!dlg || dlg.querySelector("#ias-dr-style")) return;
    var row = dlg.querySelector(".ias-dr-row");
    if (!row) return;
    var sel = presetSelect("ias-dr-style", function (v) { setPreset(v); });
    sel.title = "The AI gets a short style brief; the studio's rules then fix and check its text";
    row.appendChild(el("div", null, [el("label", { for: "ias-dr-style", text: "House style" }), sel]));
  }
  function draftReport(ul, r) {
    if (!ul || !r) return;
    var row = function (tag, txt, cls) { ul.appendChild(el("li", { class: cls || null }, [el("span", { class: "ias-dr-tag", text: tag }), el("span", { text: txt })])); };
    ul.classList.add("ias-dr-style");
    row("Style", r.fixed + " style fix" + (r.fixed === 1 ? "" : "es") + " applied, " + r.remaining.length + " to check (" + PRESETS[S.preset].label + ")");
    r.remaining.slice(0, 5).forEach(function (i) {
      ul.appendChild(el("li", { class: "st-dr-sub" }, [el("span", { text: "• " + i.label + ": “" + String(i.found).slice(0, 60) + "”" + (i.suggest != null ? " → " + i.suggest : i.note ? " — " + i.note : "") })]));
    });
    if (r.remaining.length > 5) ul.appendChild(el("li", { class: "st-dr-sub" }, [el("span", { text: "… and " + (r.remaining.length - 5) + " more in Publish › Style after you create the article" })]));
    if (r.quotes.missing.length) {
      row("Quotes", r.quotes.missing.length + " of " + r.quotes.checked + " quote" + (r.quotes.checked === 1 ? "" : "s") + " not found word for word in your text — those sections will be marked for review");
      r.quotes.missing.slice(0, 4).forEach(function (q) { ul.appendChild(el("li", { class: "st-dr-sub" }, [el("span", { text: "• “" + String(q).slice(0, 110) + (String(q).length > 110 ? "…" : "") + "”" })])); });
    } else if (r.quotes.checked) row("Quotes", "All " + r.quotes.checked + " quote" + (r.quotes.checked === 1 ? "" : "s") + " found word for word in your text");
    else row("Quotes", "No quotes to check");
  }

  /* ── project data ── */
  function patchSceneManager() {
    if (typeof SceneManager === "undefined" || !SceneManager.prototype) return false; // eslint-disable-line no-undef
    var proto = SceneManager.prototype; // eslint-disable-line no-undef
    if (proto.__iasStyle) return true;
    var cap = proto.captureSceneData, res = proto.restoreScene;
    proto.captureSceneData = function () {
      var d = cap.apply(this, arguments);
      try { if (d && typeof d === "object") d.houseStyle = JSON.parse(JSON.stringify(S)); } catch (e) {}
      return d;
    };
    proto.restoreScene = function (data) {
      var r = res.apply(this, arguments);
      try {
        if (data && Object.prototype.hasOwnProperty.call(data, "houseStyle")) S = normalize(data.houseStyle);
        else { S.sourceText = ""; S.ignored = []; } // another project: keep the newsroom's preset and rules
        lastSig = "";
        setTimeout(function () { refreshRules(); runCheck(); syncDraftSelect(); }, 0);
      } catch (e) { console.warn("[IAS.style] restore failed", e); }
      return r;
    };
    proto.__iasStyle = true;
    return true;
  }
  // an AI draft was just built: remember its source text, flag quotes (sections stay "Needs review")
  window.addEventListener("ias:change", function (e) {
    var d = e && e.detail;
    if (!d || d.source !== "template") return;
    var id = String(d.template || "");
    if (id !== "ai-draft" && id !== "ai-draft-tpl") return;
    if (pending && Date.now() - pending.at < 30 * 60 * 1000) S.sourceText = pending.source.slice(0, 40000);
    pending = null;
    setTimeout(function () { lastSig = ""; runCheck(); }, 0);
  });

  /* ── live refresh ── */
  var lastSig = "";
  function sig() {
    var s = "";
    try {
      sections().forEach(function (x) { if (x) s += (x.title || "") + "|" + String(x.content || "").length + "|" + (x.data ? JSON.stringify(x.data).length : 0) + "|" + (x.ai ? 1 : 0) + ";"; });
      var sc = scroller();
      if (sc && sc.recordingTextSlides) s += JSON.stringify(sc.recordingTextSlides).length;
    } catch (e) {}
    return s;
  }
  function building() {
    try { return !!(IAS.templates && IAS.templates.isBuilding && IAS.templates.isBuilding()); } catch (e) { return false; }
  }
  function liveTick() {
    if (document.hidden) return;
    var g = sig();
    if (g === lastSig) return;
    if (building()) { render(); return; } // shows "Checking…" until the template is done
    lastSig = g;
    try { runCheck(); } catch (e) { console.warn("[IAS.style] check failed", e); }
  }
  // While the Style panel is open, show "Checking…" as soon as the article changes
  // (the full check runs at the next tick), not an old "No style issues found".
  var shownStale = false;
  function staleTick() {
    var p = $(PANEL_ID);
    if (!p || p.offsetParent === null) return;
    var stale = sig() !== lastSig;
    if (stale && !shownStale) render();
    shownStale = stale;
  }

  function init() {
    var n = 0;
    (function again() {
      var a = patchSceneManager(), b = buildPanel();
      if (!(a && b) && ++n < 40) setTimeout(again, 250);
    })();
    setInterval(liveTick, 2500);
    setInterval(staleTick, 400);
    ["ias:slides-changed", "ias:project-loaded"].forEach(function (ev) { document.addEventListener(ev, function () { lastSig = ""; setTimeout(liveTick, 80); }); });
    // a template / project change: check soon, not at the next 2.5 s tick
    window.addEventListener("ias:change", function () { setTimeout(liveTick, 300); });
    if (typeof MutationObserver === "function") {
      new MutationObserver(function (muts) {
        muts.forEach(function (m) {
          Array.prototype.forEach.call(m.addedNodes || [], function (nd) {
            if (nd.nodeType === 1 && nd.classList && nd.classList.contains("ias-dr-back")) mountDraftSelect(nd.querySelector(".ias-dr"));
          });
        });
      }).observe(document.body, { childList: true });
      var em = $("export-article-modal");
      if (em) {
        var was = false;
        new MutationObserver(function () { var on = em.classList.contains("active"); if (on && !was) setTimeout(exportSummary, 50); was = on; }).observe(em, { attributes: true, attributeFilter: ["class"] });
      }
    }
  }

  IAS.style = Object.assign({}, ENGINE, {
    run: runCheck,
    fixAllSafe: fixAllSafe,
    fixIssue: fixOne,
    ignore: ignore,
    goTo: goTo,
    settings: function () { return JSON.parse(JSON.stringify(S)); },
    setSettings: function (o) { S = normalize(Object.assign(JSON.parse(JSON.stringify(S)), o || {})); refreshRules(); changed("House style"); },
    presetLabel: function () { return PRESETS[S.preset].label; },
    // engine calls with the project's current settings
    check: function (text, o) { return check(text, opts(o)); },
    fix: function (text, o) { return fix(text, opts(o)); },
    brief: function (preset) { return brief(preset || null, opts()); },
    processDraft: function (obj, source) { return processDraft(obj, source, opts({ source: source })); },
    draftReport: draftReport,
    reviewHtml: reviewHtml,
    summary: function () { return summary(issues); },
    _fields: fieldsList,
    _htmlModel: htmlModel,
    _engine: ENGINE,
  });
  Object.defineProperty(IAS.style, "issues", { get: function () { return issues; }, enumerable: true });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})(typeof window !== "undefined" ? window : this);
