import sharp from 'sharp';

// UI framing of the existing Anna artwork, not a regenerated character.
// Keep the horns, face, shoulder armour and blue hair; omit hands and full robe.
export async function frostMageHeadPortrait() {
 const source=await sharp('assets/adventure-reset/anna.png').trim().png().toBuffer();
 const head=await sharp(source).extract({left:180,top:0,width:540,height:600})
  .resize(216,230,{fit:'inside'}).png().toBuffer();
 const {width,height}=await sharp(head).metadata();
 return sharp({create:{width:224,height:242,channels:4,background:'#00000000'}})
  .composite([{input:head,left:Math.round((224-width)/2),top:8}]).png().toBuffer();
}
