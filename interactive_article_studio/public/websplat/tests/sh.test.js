const SH_C0 = 0.28209479177387814;
const dcToRgb = (dc) => Math.max(0, Math.min(255, (0.5 + SH_C0 * dc) * 255));
let p=0,f=0; const ok=(n,c,e)=>{c?(p++,console.log('  PASS '+n+(e?' — '+e:''))):(f++,console.log('  FAIL '+n+(e?' — '+e:'')));};
// anchors in the 3DGS SH-DC convention
ok('mid-gray f_dc=0 -> 127 (byte)', (dcToRgb(0)|0)===127, (dcToRgb(0)).toFixed(1));
ok('white f_dc=+0.5/C0 -> 255', Math.round(dcToRgb(0.5/SH_C0))===255, `${dcToRgb(0.5/SH_C0).toFixed(1)}`);
ok('black f_dc=-0.5/C0 -> 0', Math.round(dcToRgb(-0.5/SH_C0))===0, `${dcToRgb(-0.5/SH_C0).toFixed(1)}`);
// the old buggy path (f_dc*255) vs correct, for a typical mid value
const dc=1.4; const oldv=Math.max(0,Math.min(255,dc*255)); const neww=dcToRgb(dc);
ok('old vs new differ for typical f_dc', Math.abs(oldv-neww)>20, `old ${oldv.toFixed(0)} -> new ${neww.toFixed(0)}`);
// clamp safety on out-of-range dc
ok('clamps extreme f_dc', dcToRgb(999)===255 && dcToRgb(-999)===0);
console.log(`\n${p} passed, ${f} failed`); process.exit(f?1:0);
