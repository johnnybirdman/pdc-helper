const fs=require("fs"),vm=require("vm"),assert=require("node:assert/strict");
const raw=fs.readFileSync(process.argv[2]);
assert.equal(raw.readUInt32LE(28),raw.length-32);assert.equal(raw.at(-1),0);
const p=JSON.parse(raw.subarray(32,-1)).patcher,B=Object.fromEntries(p.boxes.map(({box:b})=>[b.id,b]));
assert.equal(Object.keys(B).length,p.boxes.length);
for(const {patchline:{source:[a,i],destination:[b,j]}} of p.lines){
 assert(i<B[a].numoutlets,a);assert(j<B[b].numinlets,b);
}
new vm.Script(B.view.textfile.text);const VER=fs.readFileSync(require('path').join(__dirname,'../src/VERSION'),'utf8').trim();assert(B.view.textfile.text.includes('"'+VER+'"'),'device version is not '+VER);
const run=()=>{
const path="live_set tracks 0 devices 1",props={
1:{tempo:120,signature_numerator:4,signature_denominator:4,tracks:["id",2],return_tracks:[],master_track:["id",3]},
2:{name:"Kick",has_audio_output:1,output_routing_type:'{"display_name":"Main"}',devices:["id",4,"id",5]},
3:{name:"Main",devices:["id",6]},
4:{class_name:"PluginDevice",name:"Lookahead",is_active:1,latency_in_samples:2400},
5:{class_name:"PluginDevice",name:"Gate",is_active:1},
6:{class_name:"MxDeviceAudioEffect",name:"Renamed Fixer",is_active:1},
7:{name:"LFO Phase",value:30,min:0,max:360,unit:"°"},
8:{name:"Rate",value:1,min:0,max:2,unit:"division"},
9:{name:"Delay",value:0,min:0,max:20,unit:" ms"}
};
const lookup={"live_set":1,"this_device":6,[path]:5,[path+" parameters 0"]:7,[path+" parameters 1"]:8,[path+" parameters 2"]:9};
class LiveAPI{
 constructor(p){this.path=p}
 set path(p){this.id=p.startsWith("id ")?Number(p.slice(3)):lookup[p]||0}
 get(k){return props[this.id]?.[k]??0}
 getcount(){return this.id===5?3:0}
 call(k,v){if(this.get("unit")==="mode")return v?"Synced":"Hz";return this.get('unit')==="division"?"1/8":this.broken?"Off":v+this.get("unit")}
}
let commands=[];
function outlet(n,v){commands.push([n,v])}
function post(msg){throw Error(msg)}
Object.assign(globalThis,{LiveAPI,outlet,post});
L=new LiveAPI("live_set");initialized=true;selfId="6";songId="1";sampleRate=48000;
function sweepNow(){for(const x of gather()){}finishInner()}
sweepNow();assert.equal(allCands[1].upstream,2400);assert.equal(allCands[1].suggest.phaseIdx,0);
selectRow(rows.findIndex(c=>c.id==="5"));cmd("link");
assert.equal(links.length,1);const first=links[0];
assert(Math.abs(first.lastDelta+72)<.001);assert(Math.abs(slots[first.slot].val-288/360)<0.0001);
compare(1);assert.equal(first.slot,-1);compare(0);assert(first.slot>=0);
selparam(2);assert.equal(links.length,1);setmode(0);doLink("manual");assert.equal(links.length,2);
assert.match(links[1].note,/partial/);assert(Math.abs(links[1].lastDelta-20)<.001);
action(10);assert.equal(selParam,0);action(1);selparam(1);assert.equal(first.rate.idx,1);
action(5);assert.equal(preset.paramName,"LFO Phase");
const saved=lastSaved;active(0);assert(!slots.some(Boolean));active(1);assert.equal(slots.filter(Boolean).length,2);
props[7].name="Feedback";refresh();assert.equal(first.slot,-1);assert.match(first.note,/changed/);
props[7].name="LFO Phase";refresh();assert(first.slot>=0);
L.broken=true;refresh();assert.equal(first.slot,-1);assert.match(first.note,/unreadable/);L.broken=false;
props[7].state=2;refresh();assert.equal(first.slot,-1);props[7].state=0;
props[4].latency_in_samples=0;sweepNow();assert(!slots.some(Boolean));
props[4].latency_in_samples=2400;sweepNow();assert.equal(slots.filter(Boolean).length,2);
props[1].tempo=60;lastFast=0;fastUpdate();assert(Math.abs(first.lastDelta+36)<.001);
barBeats=3;assert.equal(cycleBeatsFor({cycle:4}),3);assert.equal(cycleBeatsFor({cycle:6}),12);
amount(500);action(3);assert(Math.abs(first.lastDelta+36)<.001);action(9);
doUnlink();action(6);assert.equal(links.length,2);
action(7);assert.equal(links.length,0);assert(!slots.some(Boolean));restore(saved);assert.equal(links.length,2);assert.equal(slots.filter(Boolean).length,2);
lookup[path]=45;refresh();assert(!slots.some(Boolean));
const moved=path.replace('devices 1','devices 2');
for(const k in lookup)if(k.startsWith(path))lookup[k.replace(path,moved)]=k===path?5:lookup[k];
props[45]={...props[5]};props[2].devices=["id",4,"id",45,"id",5];sweepNow();
assert(links.every(l=>l.path===moved));assert.equal(slots.filter(Boolean).length,2);
allOrder.find(c=>c.id==="45").cls="MxDeviceAudioEffect";peer(45,1);refresh();assert(!slots.some(Boolean));peer(45,0);refresh();assert.equal(slots.filter(Boolean).length,2);
const t=(name,n,outName="Main",sends=[])=>({name,id:name,outName,sends,chainLat:{n,src:[name]}});
const a=t("a",20,"b"),b=t("b",10,"Main",[true]),r=t("r",15,"Main",[false,true]),q=t("q",3),m=t("m",0);
let lat=resolveRoutes([a,b,t("external",900,"Ext. Out")],[r,q],m);
assert.equal(lat.b.n,20);assert.equal(lat.q.n,45);assert.equal(lat.m.n,48);
a.inRouteName="b";resolveRoutes([a,b],[r,q],m);assert(a.issue&&b.issue&&m.issue);
delete a.inRouteName;b.inRouteName="a";a.outName="Main";b.inRouteChannel="Pre FX";
assert.equal(resolveRoutes([a,b],[],m).b.n,0);
{const ra=t("ra",10,"Main",[false,true]),rb=t("rb",0,"Main",[true,false]),mm=t("mm",0);
 const ll=resolveRoutes([],[ra,rb],mm);assert.equal(ll.mm.n,10);assert.equal(ll.rb.n,10);assert.equal(ll.ra.n,0);assert(ra.issue&&rb.issue&&mm.issue);
 const rc=t("rc",10,"Main",[true,false]),rd=t("rd",0,"Main",[false,true]),mn=t("mn",0);
 const l2=resolveRoutes([],[rd,rc],mn);assert.equal(l2.mn.n,10);assert.equal(l2.rd.n,10);assert.equal(l2.rc.n,0);}
restoreAllLinks();const qjobs=[];
for(let k=0;k<33;k++)applyLink({...links[0],slot:-1,correctionMs:k===32?10:0},qjobs);
assert.equal(qjobs.length,1);
links=[];selected=null;props[2].devices=["id",4,"id",5];lookup[path]=5;
props[5].class_name="AutoPan";props[7].name="LFO Offset";
Object.assign(props[8],{name:"LFO Mode",is_quantized:1,unit:"mode"});
Object.assign(props[9],{name:"LFO Synced",unit:"division"});
props[1].tempo=120;profiles={};devCache={};syncInfo={};
sweepNow();assert.equal(links.length,1);assert.equal(links[0].origin,"auto");assert(Math.abs(links[0].lastDelta+72)<.001);
props[8].value=0;sweepNow();assert.equal(links[0].slot,-1);assert.equal(links[0].note,"free");
props[8].value=1;sweepNow();assert(links[0].slot>=0);
const link=links[0];
props[1].is_playing=1;readTransport(LiveSong());
function LiveSong(){return new LiveAPI("live_set")}
props[1].tempo=120;tempo=120;
assert.equal(deltaFor(link),-72);
const origCall=L.call;
L.call=function(k,v){if(this.id===9)return "1/16";return origCall.call(this,k,v)};
assert.equal(deltaFor(link),-72);
props[1].is_playing=0;readTransport(LiveSong());
assert.equal(deltaFor(link),-144);
props[1].is_playing=1;readTransport(LiveSong());
assert.equal(deltaFor(link),-144);
L.call=origCall;
console.log("PASS · Auto Pan phase continuity and next transport start");
console.log("PASS · native Auto Pan auto-link, free, resync");
console.log("PASS · container, wiring, full scan, phase wrap, compare, multiple links, partial range, rate picker, profile, bypass, parameter changes, unreadable values, macro, zero latency, tempo, meter, custom timing, persistence, replacement, move, peer, bus, returns, feedback, Pre FX, slot allocation");
};
vm.runInNewContext(B.js.code+'\n('+run.toString()+')();',{assert,console});
for(let k=0;k<32;k++){
 const incoming=(id,i)=>p.lines.map(e=>e.patchline).filter(l=>l.destination[0]===id && l.destination[1]===i).map(l=>l.source.join(".")).sort();
 assert.equal(B['signal'+k].text,'sig~ 0.');
 assert.deepEqual(incoming("signal"+k,0),['e'+k+'.0','mr'+k+'.1']);
 assert.deepEqual(incoming("amount"+k,1),['u'+k+'.0']);
 assert.deepEqual(incoming("amount"+k,0),['ppm.0']);
 assert.deepEqual(incoming("scale"+k,0),['amount'+k+'.0']);
 assert.deepEqual(incoming("apply"+k,1),['scale'+k+'.0']);
 assert.deepEqual(incoming("apply"+k,0),['signal'+k+'.0']);
 assert.deepEqual(incoming('mm'+k,0),['apply'+k+'.0']);
 assert.deepEqual(incoming('mm'+k,1),['mi'+k+'.0']);
}
assert.equal(B.ppm.text,"*~ -0.000002");
console.log("PASS · 32 signal paths, native refresh gates and independent ID inputs")
