const fs=require('fs'),path=require('path')
const root=path.join(__dirname,'../..')
const test=fs.readFileSync(root+'/tests/run_tests.js','utf8').split("console.log('auto-link")[0].replace('globalThis.api={','globalThis.api={showTest(t){test=t&&{...t,cid:selected.id};lastView="";render()},')
const draw=`
let cmds=[],size=10;
const graphics=new Proxy({size:[704,169]},{get(o,k){
 if(k in o)return o[k];
 if(k==="text_measure")return s=>[Array.from(s).reduce((a,c)=>a+size*("il, .:".includes(c)?.27:"wmMW".includes(c)?.85:.55),0),size];
 return (...a)=>{if(k==="set_font_size")size=a[0];cmds.push([k,...a])}
}});
const panel=new Function("mgraphics","outlet",viewSrc+";return {row,model,paint,menu(v){menuOpen=v}}")(graphics,()=>{});
function draw(name,menu=false){
 const m=lastModel();m.notice="";m.rows.forEach((r,i)=>panel.row(i,encodeURIComponent(JSON.stringify(r))));
 m.trackName="Pad";panel.model(encodeURIComponent(JSON.stringify(m)));panel.menu(menu);cmds=[];panel.paint();
 fs.writeFileSync(out+"/"+name+".json",JSON.stringify(cmds))
}
A.uifilter(1);draw("overview");
A.uiselect(rowOf("Auto Pan-Tremolo"));draw("selected");
const early=lastModel().rows.find(r=>r.d==="Auto Pan-Tremolo").ms.toFixed(1);
A.showTest({step:"done",linked:true,good:true,text:"The correction works. Without it: "+early+" ms early. With it: in time (0.0 ms off)."});draw("test");A.showTest(null);
A.uiselect(rowOf("Shaper Plug"));draw("suggest");
A.uiselect(-1);draw("menu",true)
`
new Function('require','__dirname','out',test+draw)(require,root+'/tests',__dirname)
