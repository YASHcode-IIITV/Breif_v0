/**
 * Server-side port of BriefReady's rule-based analyzer.
 * Keep this in sync with the analyze() logic in public/index.html so that
 * API results match what users see in the browser.
 */
const vague = ["modern","modern-looking","professional","beautiful","attractive","simple","user-friendly","easy to use","fast","quick","quickly","asap","soon","cheap","affordable","high quality","best","intuitive","responsive","secure","scalable","nice","clean","engaging","minimal","premium","advanced"];
const conditional = ["maybe","perhaps","possibly","if possible","might","could","would like","would be nice","optional","consider","ideally","preferably","not sure","thinking about"];
const exclusion = ["no ","not ","don't need","do not need","doesn't need","does not need","won't need","will not need","exclude","without ","not required","isn't required","is not required"];

const catalog = [
  { name: "Home page", re: /\b(home ?page|homepage|landing page)\b/i, q: "Do you have any examples or content for the home page?" },
  { name: "About page", re: /\b(about ?page|about us)\b/i, q: "What information should the About page include?" },
  { name: "Contact page", re: /\b(contact ?page|contact form|contact us)\b/i, q: "What contact details or form fields should be included?" },
  { name: "Blog", re: /\b(blog|articles|news section)\b/i, q: "Should the blog be included in the first release, or treated as a later addition?" },
  { name: "Online store", re: /\b(online store|e-?commerce|shopping cart|checkout)\b/i, q: "Do you need product listings, payments or checkout?" },
  { name: "Login / accounts", re: /\b(login|log in|sign ?up|user accounts|authentication)\b/i, q: "Who needs accounts, and what should they be able to access?" },
  { name: "Dashboard", re: /\b(dashboard|admin panel|control panel)\b/i, q: "What information and actions should the dashboard contain?" },
  { name: "Payment integration", re: /\b(payment|payments|payment gateway|stripe|razorpay)\b/i, q: "Which payment methods or payment provider should be supported?" },
  { name: "Booking / scheduling", re: /\b(booking|appointment|scheduling|reservation)\b/i, q: "What should users be able to book, and how should availability work?" },
  { name: "Search", re: /\b(search|filtering|filters)\b/i, q: "What should users be able to search or filter?" },
  { name: "Mobile support", re: /\b(mobile|responsive|phone|tablet)\b/i, q: "Which devices and screen sizes should be prioritized?" },
  { name: "SEO", re: /\b(seo|search engine optimization|metadata)\b/i, q: "Are there target keywords, locations or SEO requirements?" },
  { name: "Hosting / deployment", re: /\b(hosting|deploy|deployment|domain|go live|launch)\b/i, q: "Do you already have a domain and hosting, or should those be arranged?" },
  { name: "Logo / branding", re: /\b(logo|branding|brand identity|brand guidelines)\b/i, q: "Will you provide the logo and brand guidelines?" },
  { name: "Content", re: /\b(content|copy|text|images|photos|videos)\b/i, q: "Who will provide the written content and images?" },
  { name: "Website", re: /\b(website|web site|web application|web app|site)\b/i, q: "What is the main purpose of the website and who is its target audience?" },
];

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const splitSentences = text => (text.match(/[^.!?\n]+[.!?]?/g) || []).map(s => s.trim()).filter(Boolean);
const hasAny = (text, words) => { const t = text.toLowerCase(); return words.some(w => t.includes(w)); };

function classifyFeature(feature, sentences) {
  const hits = sentences.filter(s => feature.re.test(s));
  if (!hits.length) return null;
  const excluded = hits.filter(s => hasAny(s, exclusion));
  const maybe = hits.filter(s => hasAny(s, conditional));
  const clean = hits.filter(s => !excluded.includes(s) && !maybe.includes(s));
  if (clean.length) return { status: "confirmed", evidence: clean[0], name: feature.name, question: feature.q };
  if (maybe.length) return { status: "unclear", evidence: maybe[0], name: feature.name, question: feature.q };
  return { status: "excluded", evidence: excluded[0], name: feature.name, question: feature.q };
}

function analyze(text) {
  const sentences = splitSentences(text);
  const found = catalog.map(f => classifyFeature(f, sentences)).filter(Boolean);

  const vagueHits = [];
  sentences.forEach(s => vague.forEach(word => {
    const re = new RegExp("\\b" + escapeRe(word) + "\\b", "i");
    if (re.test(s) && !vagueHits.some(x => x.word === word && x.evidence === s)) {
      vagueHits.push({
        status: "unclear", name: `“${word}”`, word, evidence: s,
        question: `What specifically do you mean by “${word}”? Can you share an example or measurable expectation?`,
      });
    }
  }));

  const dateSentences = sentences.filter(s => /\b(today|tomorrow|this week|next week|next month|january|february|march|april|may|june|july|august|september|october|november|december|by \w+|before \w+|\d{1,2}[/-]\d{1,2}|\d{4})\b/i.test(s));
  const budgetSentences = sentences.filter(s => /(₹|rs\.?|inr|\$|usd|budget|cost|price|under \d|around \d)/i.test(s));
  const vagueDate = dateSentences.filter(s => hasAny(s, ["asap","soon","quickly","next month","next week","this week"]));
  const confirmedDates = dateSentences.filter(s => !vagueDate.includes(s));
  const vagueBudget = budgetSentences.filter(s => hasAny(s, ["around","approximately","about","roughly","flexible","maybe"]));
  const confirmedBudget = budgetSentences.filter(s => !vagueBudget.includes(s));

  const excluded = found.filter(x => x.status === "excluded");
  const confirmed = found.filter(x => x.status === "confirmed");
  const unclear = [...found.filter(x => x.status === "unclear"), ...vagueHits];

  confirmedDates.forEach(s => confirmed.push({ status: "confirmed", name: "Deadline / date", evidence: s, question: "Please confirm the final delivery date and any milestone dates." }));
  vagueDate.forEach(s => unclear.push({ status: "unclear", name: "Vague timeline", evidence: s, question: "What exact date should the project be completed by?" }));
  confirmedBudget.forEach(s => confirmed.push({ status: "confirmed", name: "Budget", evidence: s, question: "Is this the approved total project budget?" }));
  vagueBudget.forEach(s => unclear.push({ status: "unclear", name: "Approximate budget", evidence: s, question: "Is this a fixed budget or an estimate, and what flexibility is available?" }));

  const missing = [];
  const isDigital = /\b(website|web site|web app|web application|app|application|software|platform)\b/i.test(text);
  if (isDigital) {
    const contentMentioned = /\b(content|copy|text|images|photos|assets|logo|provide)\b/i.test(text);
    const rules = [
      ["Target audience", "Who is the target audience for this website or application?"],
      ["Project purpose", "What is the primary goal users should accomplish?"],
      ["Content and assets", "Who will provide the final text, images, logo and other assets?"],
      ["Delivery deadline", "What is the exact target launch or delivery date?"],
      ["Budget", "What is the approved budget or expected budget range?"],
    ];
    rules.forEach(([name, q]) => {
      if (name === "Delivery deadline" && dateSentences.length) return;
      if (name === "Budget" && budgetSentences.length) return;
      if (name === "Content and assets" && contentMentioned) return;
      if (name === "Target audience" && /\b(audience|customers|users|coaching business|students|clients)\b/i.test(text)) return;
      if (name === "Project purpose" && /\b(for|to help|purpose|goal|business)\b/i.test(text)) return;
      missing.push({ status: "missing", name, evidence: "Not mentioned in the message.", question: q });
    });
  }
  return { confirmed, unclear, missing, excluded };
}

/** Builds the draft brief, checklist and client questions from an analysis (mirrors the Brief & Questions tabs). */
function buildBrief(text, a) {
  const original = text.trim();
  const tasks = [...new Set([
    ...[...a.missing, ...a.unclear].map(x => x.question),
    ...a.confirmed.map(x => `Verify: ${x.name} — ${x.evidence}`),
  ])].map(t => ({ text: t, done: false }));

  return {
    overview: `Create a project based on the following client request:\n${original}`,
    requirements: a.confirmed.length ? a.confirmed.map(x => `• ${x.name}: ${x.evidence}`).join("\n") : "To be confirmed with the client.",
    openPoints: [...a.unclear, ...a.missing].map(x => `• ${x.name}: ${x.question}`).join("\n") || "No open points detected. Review the request for completeness.",
    exclusions: a.excluded.map(x => `• ${x.name}: ${x.evidence}`).join("\n") || "No explicit exclusions detected.",
    tasks,
    questions: [...a.unclear, ...a.missing].map(x => ({ question: x.question, relatedTo: x.name })),
  };
}

function analyzeMessage(text) {
  const analysis = analyze(text);
  return {
    analysis,
    counts: { confirmed: analysis.confirmed.length, unclear: analysis.unclear.length, missing: analysis.missing.length, excluded: analysis.excluded.length },
    brief: buildBrief(text, analysis),
  };
}

module.exports = { analyze, buildBrief, analyzeMessage };
