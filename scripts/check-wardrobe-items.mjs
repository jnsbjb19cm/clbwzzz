import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { build } from 'esbuild';

const bundle = await build({entryPoints:['src/ui/wardrobe/Looks.js'], write:false,
  format:'esm', bundle:true, loader:{'.css':'empty'}});
const { legacyItem, outfit, tryPiece, worn, doll, choices, sets } =
  await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const catalog = Object.values(JSON.parse(await readFile('src/data/item.json','utf8')))
  .filter(item=>item.item_type==3 && item.item_id>=20000 && item.item_id<28000);
assert.equal(catalog.length,26);
assert.ok(choices('ring').filter(id=>id!=='base').length>=9);
assert.equal(legacyItem(10001),undefined);
for(const id of ["pirate","bunny","spark","baker","gear","maple","coral","joker","sleuth","drake","mint","briar","fox","shark","bee","lotus","raven","lemon","frost","puff","tiger","orchid","astro","chess","koi","sprout","bat","plum","corgi","dj","crane","moth","pumpkin","bamboo","orca","clock"]) {
  for(const key of Object.keys(sets.leaf).concat(['weapon','shoulder'])) {
    assert.ok(choices(key).includes(id),id+' / '+key);
    assert.ok(sets[id][key]);
  }
}
for (const model of ['male','female']) {
  for (const id of ['blaze','sail','peach','panda','lunar','dune']) {
    const suit=tryPiece(outfit({model}),'suit',id);
    assert.deepEqual([suit.hat,suit.clothes,suit.wings],[id,id,id]);
    assert.deepEqual(outfit(suit),suit);
    const bare=tryPiece(suit,'wings','base');
    assert.equal(worn(bare,'suit'),null);
    assert.deepEqual(bare,{...suit,wings:'base'});
  }
  const saved=outfit({model,clothes:'leaf',ring:'ice',hat:'__proto__',neck:'dragon'});
  assert.deepEqual([saved.clothes,saved.ring,saved.hat,saved.neck,saved.weapon],['leaf','ice','base','base','base']);
  for (const item of catalog) {
    const {slot,id}=legacyItem(item.item_id);
    if (slot!=='suit') assert.equal(sets[id][slot],item.item_name);
    const next=tryPiece(saved,slot,id);
    assert.equal(worn(next,slot),id);
    assert.deepEqual(outfit(next),next);
    if(slot!=='suit') assert.deepEqual(next,{...saved,[slot]:id});
  }
  for(const slot of ['suit','hat','hair','clothes','shoulder','weapon','neck','ring','wings','glass','eye','face']) {
    for (const id of choices(slot)) {
      const next=tryPiece(saved,slot,id);
      assert.equal(worn(next,slot),id);
      assert.deepEqual(outfit(next),next);
      const html=doll(next);
      for (const [,file] of html.matchAll(/url\('\/wardrobe\/([^']+)'\)/g)) await access('assets/wardrobe/'+file);
    }
  }
}
console.log('Wardrobe catalog PASS',catalog.length);
