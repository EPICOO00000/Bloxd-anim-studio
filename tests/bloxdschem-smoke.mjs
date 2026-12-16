// Round-trip smoke test for the binary .bloxdschem decoder.
// Encoder here mirrors Bloxd_Map_Editor's encodeSchem (zigzag header, group count, wab-length-prefixed RLE).
import { parseBloxdschem, isBloxdschem } from '../lib/bloxdschem.js';
import { loadAssets } from '../lib/assets.js';
import { mapBloxdschem } from '../lib/schematics.js';

function wuv(a,n){while(n>127){a.push((n&127)|128);n>>>=7;}a.push(n);}
function wai(a,n){wuv(a,n<0?(-n*2-1):(n*2));}
function was(a,s){const b=new TextEncoder().encode(s);wai(a,b.length);a.push(...b);}
function wab(a,b){wai(a,b.length);a.push(...b);}
function encodeRLE(arr){ // Int32Array(32768)
  const out=[];let i=0;
  while(i<arr.length){const id=arr[i];let c=1;while(i+c<arr.length&&arr[i+c]===id&&c<2147483647)c++;wuv(out,c);wuv(out,id);i+=c;}
  return new Uint8Array(out);
}
function encodeSchem(name,chunks,{neg=false,version=0}={}){
  const a=[version,0,0,0];   // byte 0 carries the schema version, bytes 1..3 are always zero
  was(a,name);
  wai(a,0);wai(a,0);wai(a,0);          // origin
  wai(a,64);wai(a,32);wai(a,32);       // size
  if(neg){wai(a,-chunks.length);wai(a,0);}else wai(a,chunks.length);
  for(const ch of chunks){wai(a,ch.cx);wai(a,ch.cy);wai(a,ch.cz);wab(a,ch.rle);}
  wai(a,0);                            // terminator
  return new Uint8Array(a);
}
function chunk(cx,cy,cz,fill){const arr=new Int32Array(32768);fill(arr);return {cx,cy,cz,rle:encodeRLE(arr)};}
const idx=(x,y,z)=>x*1024+y*32+z;

// Scene: chunk0 = 5×5 dirt floor (id 2) + water (126) at (2,1,2) + stone (28) pillar; chunk1 = grass (4) at world x=32.
const c0=chunk(0,0,0,arr=>{
  for(let x=0;x<5;x++)for(let z=0;z<5;z++)arr[idx(x,0,z)]=2;
  arr[idx(2,1,2)]=126; arr[idx(4,1,4)]=28; arr[idx(4,2,4)]=28;
});
const c1=chunk(1,0,0,arr=>{arr[idx(0,0,0)]=4;});
const bytes=encodeSchem('house',[c0,c1]);
if(!isBloxdschem(bytes))throw new Error('isBloxdschem rejected own encoder output');
const parsed=parseBloxdschem(bytes,'house.bloxdschem');
console.log('name:',parsed.name,'total:',parsed.total,'size:',parsed.size);
const expect={'0,0,0':2,'2,1,2':126,'4,2,4':28,'32,0,0':4};
for(const [k,v] of Object.entries(expect))if(parsed.cells.get(k)!==v)throw new Error('cell '+k+' = '+parsed.cells.get(k)+', want '+v);
if(parsed.total!==25+1+2+1)throw new Error('total '+parsed.total+' != 29');

// Negative-count group variant
const neg=parseBloxdschem(encodeSchem('house',[c0,c1],{neg:true}),'house.bloxdschem');
if(neg.total!==parsed.total)throw new Error('negative-count variant total mismatch');

// Multi-part filename offsets shift X/Z
const part=parseBloxdschem(bytes,'house_x-32_z64.bloxdschem');
if(part.cells.get('-32,0,64')!==2||part.cells.get('0,0,64')!==4)throw new Error('filename offset not applied');

// Versioned 4-byte header — real game exports start with a schema version byte
// (04 00 00 00) instead of four zeros. Every version shares the same core layout, and
// the reader must consume exactly the 4 header bytes rather than only leading zeros.
for(const version of [0,1,2,4]){
  const vBytes=encodeSchem('house',[c0,c1],{version});
  if(!isBloxdschem(vBytes))throw new Error('isBloxdschem rejected schema version '+version);
  const v=parseBloxdschem(vBytes,'house.bloxdschem');
  if(v.name!=='house'||v.total!==parsed.total)throw new Error('schema version '+version+' parsed wrong: '+v.name+' / '+v.total);
  if(v.cells.get('0,0,0')!==2||v.cells.get('32,0,0')!==4)throw new Error('schema version '+version+' lost cells');
  if(v.size.join('x')!==parsed.size.join('x'))throw new Error('schema version '+version+' size mismatch');
}
// Version-specific trailing fields sit after the chunks terminator and must be ignored.
const trailing=Uint8Array.from([...encodeSchem('house',[c0,c1],{version:4}),1,2,3,4,5,6,7,8,9,0x7f,0xff]);
const tr=parseBloxdschem(trailing,'house.bloxdschem');
if(tr.total!==parsed.total||tr.cells.get('4,2,4')!==28)throw new Error('trailing schema-4 fields broke parsing');
// A headerless (stripped) file still decodes via the extension path.
const stripped=parseBloxdschem(bytes.subarray(4),'house.bloxdschem');
if(stripped.total!==parsed.total)throw new Error('headerless file total mismatch');
// Garbage must still fail with a real message, not silently produce an empty build.
let garbage='';
try{parseBloxdschem(new Uint8Array([4,1,2,3,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9]),'x.bloxdschem');}catch(e){garbage=e.message;}
if(!/bad header|too many chunks|truncated chunk|no blocks/i.test(garbage))throw new Error('garbage error message looks wrong: '+garbage);

// Map through real catalog (needs assets loaded)
await loadAssets().catch(e=>console.warn('asset load warn:',e.message));
const mapped=mapBloxdschem(parsed);
console.log('mapped total:',mapped.cells.size,'unmapped:',mapped.unmapped);
for(const [k,v] of Object.entries({'0,0,0':'dirt','2,1,2':'water','32,0,0':'grass'})){
  if(mapped.cells.get(k)!==v)throw new Error('mapped '+k+' = '+mapped.cells.get(k)+', want '+v);
}
console.log('ALL BLOXDSCHEM TESTS PASSED');
