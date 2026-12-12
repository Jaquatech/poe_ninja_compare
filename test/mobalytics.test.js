// Run: node --test test/mobalytics.test.js
// Synthetic fixture shaped like a Mobalytics character page's embedded state (no real player data).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const ctx = vm.createContext({ console });
for (const f of ["tree-0_5.js", "core.js"]) vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx, { filename: f });
const PoeMoba = require(path.join(root, "mobalytics.js"));
ctx.PoeMoba = PoeMoba;
const PoeCore = vm.runInContext("PoeCore", ctx);

const trade = (filters) => ({ query: JSON.stringify({ query: { stats: [{ type: "and", filters: filters.map(([id, min]) => ({ id, value: { min } })) }] } }) });
const state = {
  poe2State: { apollo: { graphqlV2: { queries: [
    { queryKey: ["poe-2-live-seasonal-characters", "tester"], state: { data: {} } },
    { queryKey: ["poe-2-live-build-character", "tester", "TestChar", null], state: { data: [
      { poe2: { documents: {} } },
      { poe2: { profiles: { userProfile: { profile: { data: {
        character: {
          level: 84, league: "Conquerors of Wraeclast", class: { name: "Shadow", ascendancy: "Infiltrator" },
          build: {
            equipment: {
              amulet: { commonItem: { name: "Stellar Amulet", iconURL: "a.webp", isUnique: false, itemClassSlug: "amulet",
                prefixes: [{ slug: "IncreasedEnergyShieldPercent3" }, { slug: "SpellDamage1" }], suffixes: [{ slug: "Dexterity3" }],
                stats: [{ name: "Item Level", value: "52" }],
                poe2TradeRequest: trade([["explicit.stat_1", 13], ["explicit.stat_2", 21], ["explicit.stat_3", 9]]) } },
              leftRing: { commonItem: { name: "Ruby Ring", iconURL: "r.webp", isUnique: false, itemClassSlug: "ring",
                prefixes: [{ slug: "IncreasedLife5" }], suffixes: [{ slug: "Dexterity6" }, { slug: "LightningResist2" }],
                poe2TradeRequest: trade([["explicit.stat_4", 60]]) } },
              charm2: { commonItem: { name: "The Fall of the Axe", iconURL: "c.webp", isUnique: true, itemClassSlug: "utilityflask", prefixes: null, suffixes: null,
                poe2TradeRequest: trade([]) } },
              body: { commonItem: { name: "Falconer's Jacket", iconURL: "b.webp", isUnique: false, itemClassSlug: "body-armour",
                prefixes: [{ slug: "LocalIncreasedEvasionAndEnergyShield8" }], suffixes: [{ slug: "Dexterity5" }], poe2TradeRequest: trade([]) },
                runes: [{ slug: "lesser-iron-rune" }] },
              mainHand: { set1: null, set2: null }, offHand: { set1: null }
            },
            skillGems: { gems: [
              { activeSkill: { name: "Shrapnel Trap", gemSlug: "shrapnel-trap", level: null }, subSkills: [
                { gemSlug: "brutality-ii", gemType: "SUPPORT" }, { gemSlug: "magnified-area-ii", gemType: "SUPPORT" }, { gemSlug: "heft", gemType: "SUPPORT" }] },
              { activeSkill: { name: "Shroud", gemSlug: "shroud", level: null }, subSkills: null }
            ] },
            passiveTree: {
              mainTree: { selectedSlugs: ["node-1599", "node-3418", "node-4664"] },
              set1Tree: { selectedSlugs: ["node-1420"] }, set2Tree: { selectedSlugs: [] },
              ascendancyTree: { selectedSlugs: ["node-4991", "node-29322"] }
            }
          }
        },
        history: [{ date: "2026-12-12T09:31:51.071982Z", characterLevel: 84 }]
      } } } } } }
    ] } }
  ] } } }
};
const tips = {
  amulet: { base: "Amulets", rune: [], implicit: [{ text: "+(5-7) to all Attributes", tier: null }], explicit: [
    { text: "(21-26)% increased maximum Energy Shield", tier: "P5" },
    { text: "(9-14)% increased Spell Damage", tier: "P6" },
    { text: "+(13-16) to Dexterity", tier: "S7" },
    { text: "Adds (1-8) to (111-152) Lightning Damage", tier: "P3" }] },
  charm2: { base: "Silver Charm", rune: [], implicit: [{ text: "Used when you are affected by a Slow", tier: null }],
    explicit: [{ text: "Used when you are affected by a Slow", tier: null }, { text: "Grants Onslaught during effect", tier: null }] },
  body: { base: "Body Armours", rune: [{ text: "14% increased Armour, Evasion and Energy Shield", tier: null }], implicit: [],
    explicit: [{ text: "+(21-24) to Dexterity", tier: "S5" }] }
};

test("finds the character for the page URL only", () => {
  const want = PoeMoba.pageCharacter("/poe-2/profile/tester/characters/TestChar");
  assert.deepStrictEqual(want, { account: "tester", name: "TestChar" });
  assert.ok(PoeMoba.findCharacter(state, want));
  assert.strictEqual(PoeMoba.findCharacter(state, { account: "tester", name: "Other" }), null);
  assert.strictEqual(PoeMoba.pageCharacter("/poe-2/profile/tester/builds"), null);
});

test("parses the inline state script", () => {
  const text = "window.__PRELOADED_STATE__=" + JSON.stringify({ a: "x/y" }) + ";";
  assert.deepStrictEqual(PoeMoba.parseStateText(text), { a: "x/y" });
  assert.strictEqual(PoeMoba.parseStateText("window.other={}"), null);
});

test("slug names and roll filling", () => {
  assert.strictEqual(PoeMoba.titleFromSlug("magnified-area-ii"), "Magnified Area II");
  assert.strictEqual(PoeMoba.titleFromSlug("the-fall-of-the-axe"), "The Fall of the Axe");
  const f = (lines, values) => PoeMoba.fillRolls(lines, values);
  // 13 fits only Dexterity, which leaves 9 for Spell Damage
  assert.deepStrictEqual(f(["(9-14)% increased Spell Damage", "+(13-16) to Dexterity"], [13, 9]), ["9% increased Spell Damage", "+13 to Dexterity"]);
  // two rolls fit one range and nothing settles it: left as the range
  assert.deepStrictEqual(f(["+(10-20) to Strength"], [12, 15]), ["+(10-20) to Strength"]);
  // two ranges on one line: left as is
  assert.deepStrictEqual(f(["Adds (1-8) to (111-152) Lightning Damage"], [5]), ["Adds (1-8) to (111-152) Lightning Damage"]);
});

test("markdown matches the poe.ninja export format", () => {
  const want = { account: "tester", name: "TestChar" };
  const c = PoeMoba.toCharacter(PoeMoba.findCharacter(state, want), want, tips, "https://mobalytics.gg/x");
  const md = PoeCore.characterMarkdown(c);
  const lines = md.split("\n");
  assert.strictEqual(lines[0], "# TestChar — Infiltrator L84");
  assert.match(lines[1], /^League: Conquerors of Wraeclast \| Account: tester \| Mobalytics data: 2026-12-12 09:31 UTC$/);
  assert.ok(md.includes("- **Shrapnel Trap** — Brutality II, Magnified Area II, Heft"));
  assert.ok(md.includes("- **Shroud**"));
  assert.ok(md.includes("- **Amulet**: Stellar Amulet (Rare)"));
  assert.ok(md.includes("  - [implicit] +(5-7) to all Attributes"));
  assert.ok(md.includes("  - 21% increased maximum Energy Shield (P5)"));
  assert.ok(md.includes("  - 9% increased Spell Damage (P6)"));
  assert.ok(md.includes("  - +13 to Dexterity (S7)"));
  assert.ok(md.includes("- **Charm2**: The Fall of the Axe, Silver Charm (Unique)"));
  assert.strictEqual(md.split("Used when you are affected by a Slow").length - 1, 1);
  assert.ok(md.includes("  - [rune] 14% increased Armour, Evasion and Energy Shield"));
  assert.ok(md.includes("Mod ids (text not shown on the page): IncreasedLife5, Dexterity6, LightningResist2"));
  assert.ok(md.includes("| Passives (points/asc) | 4 / 2 |"));
  assert.ok(md.includes("## Passives (tree 0.5"));
  fs.mkdirSync(path.join(__dirname, "out"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, "out", "mobalytics.md"), md);
});
