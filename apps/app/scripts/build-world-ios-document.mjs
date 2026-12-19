// Write a self-contained local test document for the future iOS WKWebView preview.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {assertStandaloneWorldPackage,buildStandaloneWorldPackage} from './build-world-package.mjs';

export function createWorldIOSDocument(files){
 assertStandaloneWorldPackage(files);
 const css=Buffer.from(files.get('assets/entry.css')).toString('utf8');
 const js=Buffer.from(files.get('assets/entry.js')).toString('utf8');
 assert.ok(!/<\/style(?:[\t\n\f\r />]|$)/i.test(css),'World CSS cannot contain a closing style tag');
 assert.ok(!/<\/script(?:[\t\n\f\r />]|$)/i.test(js),'World JavaScript cannot contain a closing script tag');
 // HTML parsers normalize line endings; match the exact bytes the browser hashes.
 const script=js.replace(/\r\n?/g,'\n');
 const hash=createHash('sha256').update(script,'utf8').digest('base64');
 return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>Schoolday World iOS packaging fixture</title>
<style>${css}</style>
</head>
<body>
<main id="root"></main>
<script>${script}</script>
</body>
</html>`;
}

export async function writeWorldIOSDocument(output,files){
 await writeFile(output,createWorldIOSDocument(files),{encoding:'utf8',flag:'wx'});
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(process.argv.length!==3)throw Error('Usage: node scripts/build-world-ios-document.mjs NEW_OUTPUT_FILE.html');
 const output=resolve(process.argv[2]);
 assert.ok(output.endsWith('.html'),'Choose a .html destination for the World document');
 await writeWorldIOSDocument(output,await buildStandaloneWorldPackage({format:'iife'}));
 console.log('Built internal iOS World document at '+output);
}
