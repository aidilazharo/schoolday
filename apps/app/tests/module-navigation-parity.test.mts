import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {navLabels,workspaceTools} from '../src/moduleNavigation.ts';

const nativeSources=[
 {name:'Android',path:'../../android/app/src/main/java/com/schoolday/app/ModuleNavigation.kt',
  labels:/val labels\s*=\s*mapOf\(([\s\S]*?)\)\s*val paths/,
  item:/"([^"]+)"\s+to\s+mapOf\(([^\n]+?)\)(?=,?\s*(?:\n|$))/g,
  pair:/"([^"]+)"\s+to\s+("(?:[^"\\]|\\.)*")/g,
  tools:/val workspaceTools\s*=\s*setOf\(([^)]*)\)/},
 {name:'iOS',path:'../../ios/Schoolday/ModuleNavigation.swift',
  labels:/static let labels\s*:\s*\[String:\[String:String\]\]\s*=\s*\[([\s\S]*?)\]\s*static let symbols/,
  item:/"([^"]+)"\s*:\s*\[([^\n]+?)\](?=,?\s*(?:\n|$))/g,
  pair:/"([^"]+)"\s*:\s*("(?:[^"\\]|\\.)*")/g,
  tools:/static let workspaceTools\s*:\s*Set<String>\s*=\s*\[([^\]]*)\]/},
] as const;
const locales=['en','ms','ta','zh'];

function readNativePresentation(source:string,format:typeof nativeSources[number]){
 const labels=format.labels.exec(source)?.[1];
 const tools=format.tools.exec(source)?.[1];
 assert.ok(labels&&tools,format.name+' navigation declarations must remain readable');
 const actual:Record<string,Record<string,string>>={};
 for(const [,id,translations] of labels.matchAll(format.item)){
  assert.ok(!Object.hasOwn(actual,id),format.name+' duplicate module '+id);
  const entry:Record<string,string>={};
  for(const [,locale,label] of translations.matchAll(format.pair)){
   assert.ok(!Object.hasOwn(entry,locale),format.name+' duplicate locale '+id+'/'+locale);
   entry[locale]=JSON.parse(label);
  }
  actual[id]=entry;
 }
 return {labels:actual,tools:[...tools.matchAll(/"([^"]+)"/g)].map(match=>match[1]).sort()};
}

function verifyNativePresentation(source:string,format:typeof nativeSources[number]){
 const actual=readNativePresentation(source,format);
 assert.deepEqual(Object.keys(actual.labels).sort(),Object.keys(navLabels).sort(),format.name+' module IDs');
 for(const [id,expected] of Object.entries(navLabels)){
  assert.deepEqual(Object.keys(expected).sort(),locales,'Web module locales: '+id);
  assert.ok(Object.values(expected).every(label=>label.trim()),'Web labels must not be blank: '+id);
  assert.deepEqual(actual.labels[id],expected,format.name+' module labels: '+id);
 }
 assert.deepEqual(actual.tools,[...workspaceTools].sort(),format.name+' workspace module IDs');
}

for(const format of nativeSources){
 const source=readFileSync(new URL(format.path,import.meta.url),'utf8');
 test(format.name+' module presentation matches web IDs, labels and workspace grouping',()=>{
  verifyNativePresentation(source,format);
 });
 test(format.name+' parity guard catches a renamed navigation label without changing routes',()=>{
  assert.ok(source.includes('"Sembang"'));
  const changed=source.replace('"Sembang"','"Synthetic renamed label"');
  assert.throws(()=>verifyNativePresentation(changed,format),new RegExp(format.name+' module labels: Chats'));
 });
}
