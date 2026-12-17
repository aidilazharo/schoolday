// Run after a Vite production-mode build with --manifest.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const manifest = JSON.parse(await readFile(process.argv[2] ?? 'dist/.vite/manifest.json', 'utf8'));
const entry = Object.entries(manifest).find(([, chunk]) => chunk.isEntry && chunk.src === 'index.html');
assert.ok(entry, 'Missing chat application entry');
const eager = new Set();
const deferred = new Set();
function visit(key) {
 if (eager.has(key)) return;
 const chunk = manifest[key];
 assert.ok(chunk, 'Missing manifest chunk: ' + key);
 eager.add(key);
 for (const candidate of chunk.dynamicImports ?? []) deferred.add(candidate);
 for (const dependency of chunk.imports ?? []) visit(dependency);
}
visit(entry[0]);
const game = Object.keys(manifest).find(key => /\/LiveTicTacToe\.tsx$/.test(key));
assert.ok(game, 'Game must remain available as a separate chunk');
assert.ok(deferred.has(game), 'Chat entry must defer the game chunk');
assert.ok(!eager.has(game), 'Game must not load with the chat entry');
const gameEngine = [...eager].find(key => /babylon|LiveTicTacToe|chess\.js/i.test(key));
assert.equal(gameEngine, undefined, 'Chat entry statically imports a game chunk');
console.log('Chat entry defers the game module; '+eager.size+' static chunk(s).');
