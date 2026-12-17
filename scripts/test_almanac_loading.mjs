import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const readText = rel => readFile(new URL(`../${rel}`, import.meta.url), 'utf8');

test('homepage entry and local ESM imports share one consistent version query string', async () => {
    const [html, almanacJs, exportJs] = await Promise.all([
        readText('index.html'),
        readText('almanac.js'),
        readText('almanac-export.js'),
    ]);

    const entryMatch = html.match(/<script\s+type="module"\s+src="almanac\.js\?v=([^"]+)"/);
    assert.ok(entryMatch, 'index.html should load almanac.js with a ?v= version query');
    const version = entryMatch[1];

    assert.match(
        html,
        new RegExp(`<link\\s+rel="stylesheet"\\s+href="almanac\\.css\\?v=${version}"`),
        'almanac.css should use the same version query as almanac.js',
    );

    const staticImports = [...almanacJs.matchAll(/^\s*import[\s\S]*?from\s+['"](\.[^'"]+)['"];/gm)].map(m => m[1]);
    assert.ok(staticImports.length >= 3, 'almanac.js should have static local module imports');
    for (const specifier of staticImports) {
        assert.ok(
            specifier.endsWith(`?v=${version}`),
            `almanac.js static import "${specifier}" should end with ?v=${version}`,
        );
        assert.ok(
            !specifier.includes('almanac-export.js'),
            'almanac-export.js must be dynamically imported on export, not statically on first paint',
        );
    }

    const dynamicImports = [...almanacJs.matchAll(/import\(\s*['"](\.[^'"]+)['"]\s*\)/g)].map(m => m[1]);
    assert.ok(
        dynamicImports.includes(`./almanac-export.js?v=${version}`),
        `almanac.js should dynamically import ./almanac-export.js?v=${version}`,
    );
    for (const specifier of dynamicImports) {
        assert.ok(
            specifier.endsWith(`?v=${version}`),
            `almanac.js dynamic import "${specifier}" should end with ?v=${version}`,
        );
    }

    const exportImports = [...exportJs.matchAll(/^\s*import[\s\S]*?from\s+['"](\.[^'"]+)['"];/gm)].map(m => m[1]);
    assert.deepEqual(
        exportImports,
        [`./almanac-data.js?v=${version}`],
        'almanac-export.js must use the exact same ./almanac-data.js?v=... specifier as almanac.js',
    );
});

test('index.html preloads movies.json and core ESM modules without blocking first paint', async () => {
    const html = await readText('index.html');
    const version = html.match(/src="almanac\.js\?v=([^"]+)"/)?.[1];
    assert.ok(version);

    assert.match(
        html,
        /<link\s+rel="preload"\s+href="data\/movies\.json"\s+as="fetch"\s+crossorigin/,
        'index.html should preload data/movies.json with as="fetch" and crossorigin',
    );

    for (const mod of ['almanac.js', 'gallery-data.js', 'almanac-data.js', 'watch-dates.js']) {
        assert.match(
            html,
            new RegExp(`<link\\s+rel="modulepreload"\\s+href="${mod.replace('.', '\\.')}\\?v=${version}"`),
            `index.html should modulepreload ${mod}?v=${version}`,
        );
    }
    assert.doesNotMatch(
        html,
        /modulepreload[^>]+almanac-export\.js/,
        'index.html must not modulepreload lazy export module',
    );
    assert.match(
        html,
        /<script\s+defer\s+src="recommendation-engine\.js\?v=[^"]+">/,
        'recommendation-engine.js should be deferred so it does not block HTML parsing',
    );
    assert.doesNotMatch(
        html,
        /<img[^>]+src="images\/projector\.webp"[^>]+fetchpriority="high"/,
        'hidden projector.webp should not use fetchpriority="high"',
    );
});

test('almanac boot includes fetch timeout, boot flag, watchdog fallback, and safe _headers', async () => {
    const [html, almanacJs, headers] = await Promise.all([
        readText('index.html'),
        readText('almanac.js'),
        readText('_headers'),
    ]);

    assert.match(almanacJs, /window\.__bergAlmanacBooted\s*=\s*true/);
    assert.match(html, /id="boot-fallback"/);
    assert.match(html, /window\.__bergAlmanacBooted/);

    const loadDataBlock = almanacJs.match(/async function loadData\(\)\s*\{[\s\S]*?\n\}/)?.[0] ?? '';
    assert.ok(loadDataBlock.includes('new AbortController()'), 'loadData should guard fetch with AbortController');
    assert.ok(loadDataBlock.includes("credentials: 'same-origin'"), 'loadData fetch should match preload credentials');
    assert.ok(loadDataBlock.includes('signal: controller.signal'), 'loadData fetch should pass abort signal');
    assert.ok(loadDataBlock.includes("error?.name === 'AbortError'"), 'loadData should distinguish timeout errors');

    assert.match(headers, /^\/\r?\n\s+Cache-Control:\s*no-cache, must-revalidate/m);
    assert.match(headers, /^\/index\.html\r?\n\s+Cache-Control:\s*no-cache, must-revalidate/m);
    assert.match(headers, /^\/data\/movies\.json\r?\n\s+Cache-Control:\s*no-cache, must-revalidate/m);
});
