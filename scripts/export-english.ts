#!/usr/bin/env bun
// Writes the dataset's English view (src/layout/english.ts) to a directory: every file in the
// shape docs/SCHEMA.md documents, with its English text inline, for a reader who wants English
// only and no text layer to join. The release workflow ships it as its own archive beside
// compiled/. It is a view, not a second source: the same englishView the apps read.
//
// Run: bun scripts/export-english.ts <out dir> [compiled dir, default ./compiled]
import fs from 'node:fs';
import path from 'node:path';
import { englishView } from '../src/layout/english';

const [outDir, compiledDir = './compiled'] = process.argv.slice(2);
if (!outDir) {
    console.error('Usage: bun scripts/export-english.ts <out dir> [compiled dir]');
    process.exit(1);
}
if (fs.existsSync(outDir) && fs.readdirSync(outDir).length > 0) {
    console.error(`${outDir} is not empty: give an empty or new directory.`);
    process.exit(1);
}

const view = englishView(compiledDir);
const files = view.files();
let written = 0;
for (const relative of files) {
    const target = path.join(outDir, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (relative.endsWith('.json')) {
        fs.writeFileSync(target, JSON.stringify(view.json(relative)));
    } else {
        fs.copyFileSync(path.join(compiledDir, relative), target);
    }
    written++;
    if (written % 20000 === 0) console.log(`${written} / ${files.length}`);
}
console.log(`Wrote the English view: ${written} files in ${outDir}`);
