const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const context = { window: {} };
for (const file of ["data/demo-data.js", "data/p-idols.js", "data/support-cards.js", "data/ideal-decks.js"]) {
  vm.runInNewContext(fs.readFileSync(file, "utf8"), context, { filename: file });
}
const data = context.window.GAKUMAS_DATA;
assert.ok(Array.isArray(data.idols) && data.idols.length >= 1, "P-idol data must be an array");
assert.ok(Array.isArray(data.supportCards) && data.supportCards.length >= 1, "Support card data must be an array");
const unique = (items, field, label) => {
  const values = items.map(x => x[field]);
  assert.ok(values.every(Boolean), label + " must all have " + field);
  assert.equal(new Set(values).size, values.length, label + " IDs/names must be unique");
};
unique(data.idols, "id", "P-idols");
unique(data.supportCards, "id", "Support cards");
unique(data.supportCards, "name", "Support card names");
const cardIds = new Set(data.supportCards.map(x => x.id));
const idolIds = new Set(data.idols.map(x => x.id));
for (const deck of data.idealDecks?.decks || []) {
  assert.ok(idolIds.has(deck.idolId), "Ideal deck references unknown P-idol: " + deck.id);
  assert.equal(deck.cards.length, 6, "Ideal deck must contain six cards: " + deck.id);
  assert.ok(deck.cards.every(id => cardIds.has(id)), "Ideal deck references unknown support card: " + deck.id);
  assert.ok(data.idealDecks.sourceUrl && data.idealDecks.checkedAt, "Ideal deck database must include source and check date: " + deck.id);
}
for (const card of data.supportCards) {
  if (card.abilities?.length) {
    assert.ok(card.detailUrl && card.verifiedAt, "Verified support card must include detailUrl and verifiedAt: " + card.name);
  }
}
const readme = fs.readFileSync("README.md", "utf8");
const verifiedSupportCount = data.supportCards.filter(card => card.abilities?.length).length;
assert.ok(readme.includes("性能・アビリティ確認済み" + verifiedSupportCount + "枚"), "README verified support card count must match data");
assert.ok(readme.includes("性能確認" + verifiedSupportCount + "/220枚"), "README support card progress must match data");
for (const deck of data.idealDecks?.decks || []) {
  assert.ok(deck.sourceUrl, "Ideal deck must include a source URL: " + deck.id);
  if (deck.cardNames) {
    assert.equal(deck.cardNames.length, 6, "Ideal deck must include six card names: " + deck.id);
    deck.cards.forEach((id, index) => {
      const card = data.supportCards.find(item => item.id === id);
      assert.equal(card?.name, deck.cardNames[index], "Ideal deck card name must match catalog: " + deck.id);
    });
  }
}
new Function(fs.readFileSync("app.js", "utf8"));
const html = fs.readFileSync("index.html", "utf8");
const appIndex = html.indexOf('src="./app.js"');
assert.ok(appIndex > -1, "app.js must be loaded");
for (const file of ["data/p-idols.js", "data/support-cards.js", "data/ideal-decks.js"]) {
  const index = html.indexOf('src="./' + file + '"');
  assert.ok(index > -1 && index < appIndex, file + " must load before app.js");
  assert.ok(fs.readFileSync("sw.js", "utf8").includes("./" + file), file + " must be precached");
}
console.log("Validation passed:", data.idols.length, "P-idols,", data.supportCards.length, "support cards,", (data.idealDecks?.decks || []).length, "ideal decks.");
