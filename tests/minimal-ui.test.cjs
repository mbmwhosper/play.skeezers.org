const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/style.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'js/index.js'), 'utf8');
const catalogSource = fs.readFileSync(path.join(root, 'js/catalog-v2.js'), 'utf8');
const catalog = JSON.parse(catalogSource.replace(/^window\.catalogV2\s*=\s*/, '').replace(/;\s*$/, ''));
const hostingPlan = JSON.parse(fs.readFileSync(path.join(root, 'data/external-hosting-plan.json'), 'utf8'));
const adventureRoot = path.join(root, 'games/adventure-capitalist');
const adventureHtml = fs.readFileSync(path.join(adventureRoot, 'index.html'), 'utf8');

// Match the already-built minimal Skeezers shell.
assert.match(html, /class="site-header"/);
assert.match(html, /class="brand"/);
assert.match(html, /class="hero"/);
assert.match(html, /<h1>Pick a game\.<\/h1>/);
assert.match(html, /id="summary"/);
assert.match(html, /id="search"/);
assert.match(html, /id="gameList"/);
assert.match(html, /id="player"/);

// The dashboard/card/filter redesign is explicitly unwanted.
for (const unwanted of [
  'class="sidebar"',
  'class="topbar"',
  'id="category"',
  'id="sort"',
  'id="modeFilter"',
  'id="vibeFilter"',
  'id="iframeSafeOnly"',
  'id="favoritesOnly"',
  'id="spotlights"',
  'id="shelves"',
  'id="gamesGrid"',
  'class="hero-panels"',
]) assert.equal(html.includes(unwanted), false, `unexpected dashboard UI: ${unwanted}`);

assert.match(css, /\.game-list\s*\{/);
assert.match(css, /\.game-row\s*\{/);
assert.equal(/\.card\s*\{/.test(css), false, 'card component must be removed');
assert.equal(/\.filter-summary\s*\{/.test(css), false, 'filter component must be removed');

assert.match(js, /gameList/);
assert.match(js, /function renderList/);
assert.equal(js.includes('function renderGrid'), false);
assert.equal(js.includes('function renderFilterSummary'), false);
assert.equal(js.includes('function renderShelves'), false);
assert.equal(js.includes('function renderSpotlights'), false);

// Adventure Capitalist is a complete local GitHub Pages build and must launch.
assert.equal(
  hostingPlan.oversizedGames.some((game) => game.slug === 'adventure-capitalist'),
  false,
  'Adventure Capitalist must not be downgraded to Details',
);
const adventureCapitalist = catalog.games.find((game) => game.slug === 'adventure-capitalist');
assert.ok(adventureCapitalist, 'Adventure Capitalist must remain in the catalog');
assert.equal(adventureCapitalist.url, 'games/adventure-capitalist');
assert.equal(adventureCapitalist.externalHostingStatus, '');
assert.match(adventureHtml, /Release\/webgl\.js/);
assert.doesNotMatch(adventureHtml, /Redirecting to Skeezers Arcade/);
const bison = catalog.games.find((game) => game.slug === 'burrito-bison-launcha-libre');
assert.ok(bison, 'Burrito Bison must be in the catalog');
assert.equal(bison.url, 'games/burrito-bison-launcha-libre/');
assert.equal(bison.sourceType, 'local');
assert.equal(bison.iframeSafe, true);
assert.ok(bison.aliases.includes('Burito Bison'));
const bisonRoot = path.join(root, bison.url);
const bisonHtml = fs.readFileSync(path.join(bisonRoot, 'index.html'), 'utf8');
assert.match(bisonHtml, /burrito-bison-ll\.json/);
const bisonManifest = JSON.parse(fs.readFileSync(path.join(bisonRoot, 'burrito-bison-ll.json'), 'utf8'));
for (const key of ['dataUrl', 'asmCodeUrl', 'asmMemoryUrl', 'asmFrameworkUrl']) {
  assert.ok(fs.statSync(path.join(bisonRoot, bisonManifest[key])).size > 0, `${key} must be served locally`);
}

const adventureAssets = {
  'Release/webgl.data': 94_384_055,
  'Release/webgl.js': 32_338_106, // Includes the Moon funding compatibility patch.
  'Release/webgl.html.mem': 2_801_656,
  'Release/UnityConfig.js': 5_285,
  'Release/fileloader.js': 6_086,
  'TemplateData/UnityProgress.js': 736,
  'TemplateData/style.css': 2_406,
  '97c35fd0-ea33-4844-a283-b7a4c6942643': 491_715,
};
for (const [asset, expectedBytes] of Object.entries(adventureAssets)) {
  assert.equal(fs.statSync(path.join(adventureRoot, asset)).size, expectedBytes, `${asset} must be complete`);
}

console.log('minimal-ui contract: PASS');
