import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { parse } from 'css-tree';
import { JSDOM } from 'jsdom';
import { root, output, publicFiles, siteFiles } from './build.mjs';

const built = process.argv.includes('--dist');
const directory = built ? output : root;
for (const [file, source] of Object.entries(publicFiles)) {
    const original = path.join(root, source);
    if (!fs.statSync(original).isFile()) throw new Error(`Expected a single file: ${source}`);
    if (built && !fs.readFileSync(path.join(output, file)).equals(fs.readFileSync(original))) {
        throw new Error(`Build does not match source: ${file}`);
    }
}
if (built) {
    const expected = new Set([...Object.keys(publicFiles), 'vendor/versions.json']);
    for (const entry of fs.readdirSync(output, { recursive: true, withFileTypes: true })) {
        if (entry.isDirectory()) continue;
        const file = path.relative(output, path.join(entry.parentPath, entry.name)).split(path.sep).join('/');
        if (!entry.isFile() || !expected.delete(file)) throw new Error(`Unexpected public file: ${file}`);
    }
    if (expected.size) throw new Error(`Missing build files: ${[...expected].join(', ')}`);
    const versions = JSON.parse(fs.readFileSync(path.join(output, 'vendor/versions.json'), 'utf8'));
    assert.deepEqual(versions, JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies);
}

for (const name of siteFiles.filter(file => file.endsWith('.js'))) {
    new vm.Script(fs.readFileSync(path.join(directory, name), 'utf8'), { filename: name });
}
for (const name of ['index.html', 'admin.html']) {
    const dom = new JSDOM(fs.readFileSync(path.join(directory, name), 'utf8'));
    const ids = new Set();
    for (const element of dom.window.document.querySelectorAll('[id]')) {
        if (ids.has(element.id)) throw new Error(`${name}: duplicate id ${element.id}`);
        ids.add(element.id);
    }
    for (const script of dom.window.document.querySelectorAll('script:not([src])')) {
        if (!script.type || ['text/javascript', 'application/javascript'].includes(script.type)) {
            new vm.Script(script.textContent, { filename: name });
        }
    }
    for (const element of dom.window.document.querySelectorAll('[src],link[href],a[href]')) {
        const value = element.getAttribute('src') || element.getAttribute('href');
        if (!value || value.startsWith('#')) continue;
        const url = new URL(value, 'http://localhost/' + name);
        if (url.origin !== 'http://localhost') continue;
        const file = decodeURIComponent(url.pathname.slice(1)) || 'index.html';
        if (!Object.hasOwn(publicFiles, file) && !Object.hasOwn(publicFiles, file + '.html')) {
            throw new Error(`${name}: unpublished local reference ${value}`);
        }
    }
    for (const style of dom.window.document.querySelectorAll('style')) parse(style.textContent, { onParseError(error) { throw error; } });
    dom.window.close();
}
parse(fs.readFileSync(path.join(directory, 'style.css'), 'utf8'), { onParseError(error) { throw error; } });
console.log(`Checked ${built ? 'dist/' : 'source'} JavaScript, CSS, HTML IDs and public assets.`);
