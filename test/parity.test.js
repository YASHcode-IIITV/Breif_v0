// Guards against drift: runs the analyze() code embedded in public/index.html and
// compares it with src/analyzer.js on a range of inputs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { analyze } = require('../src/analyzer');

const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const start = html.indexOf('const vague = [');
const end = html.indexOf('function escapeHtml');
assert.ok(start > 0 && end > start, 'could not locate analyzer in index.html');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(html.slice(start, end).replace(/let state = null;|let tasks = \[\];|let activeTab = "review";/g, '') + '\nthis.analyze = analyze;', sandbox);

const inputs = [
  "We need a modern website for our coaching business. It should have a home page, about page and contact page. Maybe add a blog if possible. We need it ASAP, ideally before the end of next month. Our budget is around ₹40,000. We will provide the logo and written content. We don't need an online store.",
  "Build a mobile app with login and a dashboard. Payments via Stripe. Launch by 15/03/2027. Budget is $5000.",
  "Hello, can you help me?",
  "We want an e-commerce site, fast and secure, with search and filters. Not sure about SEO.\nSimple and clean design please!",
  "",
];

const plain = o => JSON.parse(JSON.stringify(o));
const withoutSentences = ({ sentences, ...rest }) => rest; // browser version also returns raw sentences

for (const [i, input] of inputs.entries()) {
  test(`server analyzer matches browser analyzer (input ${i + 1})`, () => {
    assert.deepEqual(plain(analyze(input)), plain(withoutSentences(sandbox.analyze(input))));
  });
}
