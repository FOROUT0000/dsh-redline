(function(){
"use strict";
const __mods=Object.create(null);
__mods["core/baseline-diff.js"]=function(__req,exports){
const{BASELINE_DB_NAME,BASELINE_STORE_NAME,BASELINE_DB_VERSION,BASELINE_LS_KEY,BASELINE_MAX_PER_PAGE,BASELINE_MAX_AGE_MS,pageKeyOf,dataUrlToBlob,serializeBaselineForIdb,createBaselineRecord,partitionPageBaselines,pruneBaselines,findBaselineForPin,createBaselineStore}=__req("core/baseline-diff-meta.js");
function clampSplitRatio(ratio){
const num=Number(ratio);
if(!Number.isFinite(num))return 0.5;
return Math.max(0,Math.min(1,num));
}
function clampOnionOpacity(opacity){
const num=Number(opacity);
if(!Number.isFinite(num))return 0.55;
return Math.max(0,Math.min(1,num));
}
function computeDiffStageRect(liveRect,baseline,viewport={width:1280,height:800}){
const vw=Math.max(320,Number(viewport?.width)||1280);
const vh=Math.max(240,Number(viewport?.height)||800);
const lr=liveRect||{left:40,top:80,width:200,height:80};
const baseW=Number(baseline?.width)>0?Number(baseline.width):Math.max(24,Math.ceil(lr.width));
const baseH=Number(baseline?.height)>0?Number(baseline.height):Math.max(24,Math.ceil(lr.height));
const offsetX=Number.isFinite(baseline?.offsetX)?Number(baseline.offsetX):Math.max(0,Math.round((baseW-lr.width)/2));
const offsetY=Number.isFinite(baseline?.offsetY)?Number(baseline.offsetY):Math.max(0,Math.round((baseH-lr.height)/2));
const left=Math.round(lr.left-offsetX);
const top=Math.round(lr.top-offsetY);
const width=Math.max(24,Math.round(baseW));
const height=Math.max(24,Math.round(baseH));
const prevElW=Number(baseline?.elWidth)>0?Number(baseline.elWidth):Math.round(lr.width);
const prevElH=Number(baseline?.elHeight)>0?Number(baseline.elHeight):Math.round(lr.height);
const dw=Math.round(lr.width-prevElW);
const dh=Math.round(lr.height-prevElH);
const hudHeight=46;
const dockClearance=82;
const roomAbove=top-12;
const roomBelow=vh-dockClearance-(top+height)-12;
let hudPlacement="top";
if(roomAbove>=hudHeight){
hudPlacement="top";
}else if(roomBelow>=hudHeight){
hudPlacement="bottom";
}else{
hudPlacement=roomAbove>=roomBelow?"top":"bottom";
}
return{
left,
top,
width,
height,
offsetX,
offsetY,
elWidth:Math.round(lr.width),
elHeight:Math.round(lr.height),
sizeDelta:{dw,dh},
hudPlacement,
hudTop:
hudPlacement==="top"
?Math.max(10,top-hudHeight-10)
:Math.min(vh-dockClearance-hudHeight,top+height+10),
hudCenterX:Math.max(16,Math.min(vw-16,left+width/2)),
};
}
function computePixelDelta(rgbaBefore,rgbaAfter,options={}){
const threshold=Number.isFinite(options.threshold)?Math.max(1,Number(options.threshold)):22;
const len=Math.min(rgbaBefore?.length||0,rgbaAfter?.length||0);
const totalPixels=Math.floor(len/4);
if(totalPixels<=0){
return{
changedPixels:0,
totalPixels:0,
changedRatio:0,
changedPercent:0,
maxDelta:0,
diffRgba:new Uint8ClampedArray(0),
};
}
const diffRgba=new Uint8ClampedArray(totalPixels*4);
const thresholdSq=threshold*threshold;
let changedPixels=0;
let maxDelta=0;
for(let p=0;p<totalPixels;p+=1){
const i=p*4;
const dr=rgbaAfter[i]-rgbaBefore[i];
const dg=rgbaAfter[i+1]-rgbaBefore[i+1];
const db=rgbaAfter[i+2]-rgbaBefore[i+2];
const da=rgbaAfter[i+3]-rgbaBefore[i+3];
const distSq=0.299*dr*dr+0.587*dg*dg+0.114*db*db+0.25*da*da;
if(distSq>thresholdSq){
changedPixels+=1;
const dist=Math.sqrt(distSq);
if(dist>maxDelta)maxDelta=dist;
const intensity=Math.min(1,(dist-threshold)/140);
diffRgba[i]=Math.round(225+26*intensity);
diffRgba[i+1]=Math.round(29+162*intensity);
diffRgba[i+2]=Math.round(46-10*intensity);
diffRgba[i+3]=Math.round(215+40*intensity);
}else{
const luma=Math.round(0.299*rgbaAfter[i]+0.587*rgbaAfter[i+1]+0.114*rgbaAfter[i+2]);
const muted=Math.round(14+luma*0.22);
diffRgba[i]=muted;
diffRgba[i+1]=muted+3;
diffRgba[i+2]=muted+8;
diffRgba[i+3]=228;
}
}
const changedRatio=changedPixels/totalPixels;
return{
changedPixels,
totalPixels,
changedRatio,
changedPercent:Math.round(changedRatio*1000)/10,
maxDelta:Math.round(maxDelta*10)/10,
diffRgba,
};
}
exports.BASELINE_DB_NAME=BASELINE_DB_NAME;
exports.BASELINE_STORE_NAME=BASELINE_STORE_NAME;
exports.BASELINE_DB_VERSION=BASELINE_DB_VERSION;
exports.BASELINE_LS_KEY=BASELINE_LS_KEY;
exports.BASELINE_MAX_PER_PAGE=BASELINE_MAX_PER_PAGE;
exports.BASELINE_MAX_AGE_MS=BASELINE_MAX_AGE_MS;
exports.pageKeyOf=pageKeyOf;
exports.dataUrlToBlob=dataUrlToBlob;
exports.serializeBaselineForIdb=serializeBaselineForIdb;
exports.createBaselineRecord=createBaselineRecord;
exports.partitionPageBaselines=partitionPageBaselines;
exports.pruneBaselines=pruneBaselines;
exports.findBaselineForPin=findBaselineForPin;
exports.createBaselineStore=createBaselineStore;
exports.clampSplitRatio=clampSplitRatio;
exports.clampOnionOpacity=clampOnionOpacity;
exports.computeDiffStageRect=computeDiffStageRect;
exports.computePixelDelta=computePixelDelta;
};
__mods["ui/visual-diff.js"]=function(__req,exports){
const{el,clear,svgIcon}=__req("ui/dom-builder.js");
const{locate}=__req("core/dom.js");
const{captureElementCrop,loadImageElement}=__req("core/capture.js");
const{createFrameScheduler}=__req("core/raf.js");
const{clampSplitRatio,clampOnionOpacity,computeDiffStageRect,computePixelDelta}=__req("core/baseline-diff.js");
const DIFF_SAMPLE_MAX_EDGE=420;
function createVisualDiff(root,{store,t,actions,apiBase=""}){
let layer=null;
let stageEl=null;
let beforeImg=null;
let elBox=null;
let diffCanvas=null;
let dividerEl=null;
let beforeCorner=null;
let afterCorner=null;
let hudEl=null;
let readoutEl=null;
let deltaBadgeEl=null;
let onionRangeEl=null;
let blinkBtnEl=null;
let modeBtns={};
let activeBaseline=null;
let activeTarget=null;
let compareMode="split";
let splitRatio=0.5;
let onionOpacity=0.55;
let blinkActive=false;
let lastStageRect=null;
let dragPointerId=null;
let pendingClientX=0;
let dragRafId=0;
let pixelDeltaInfo=null;
let computingDelta=false;
let computeToken=0;
let resizeObserver=null;
const positionScheduler=createFrameScheduler(syncStageGeometry,60);
function isOpen(){
return Boolean(layer&&activeBaseline);
}
function applyVisualState(){
if(!stageEl||!beforeImg||!dividerEl)return;
const width=lastStageRect?.width||stageEl.offsetWidth||200;
stageEl.dataset.diffMode=compareMode;
if(compareMode==="split"){
const ratio=blinkActive?1:splitRatio;
const rightInsetPct=(1-ratio)*100;
const dividerX=Math.round(ratio*width);
beforeImg.style.display="block";
beforeImg.style.opacity="1";
beforeImg.style.clipPath=`inset(0 ${rightInsetPct.toFixed(3)}% 0 0)`;
dividerEl.style.display="block";
dividerEl.style.transform=`translate3d(${dividerX}px, 0, 0)`;
if(diffCanvas)diffCanvas.style.display="none";
if(beforeCorner)beforeCorner.style.opacity=ratio<0.14?"0":"1";
if(afterCorner)afterCorner.style.opacity=ratio>0.86?"0":"1";
if(readoutEl)readoutEl.textContent=`${Math.round(ratio*100)}%`;
}else if(compareMode==="onion"){
const alpha=blinkActive?1:onionOpacity;
beforeImg.style.display="block";
beforeImg.style.clipPath="none";
beforeImg.style.opacity=alpha.toFixed(3);
dividerEl.style.display="none";
if(diffCanvas)diffCanvas.style.display="none";
if(beforeCorner)beforeCorner.style.opacity=alpha>0.08?"1":"0.35";
if(afterCorner)afterCorner.style.opacity=alpha<0.92?"1":"0.35";
if(readoutEl)readoutEl.textContent=`${Math.round(alpha*100)}%`;
if(onionRangeEl)onionRangeEl.value=String(Math.round(onionOpacity*100));
}else{
beforeImg.style.display=pixelDeltaInfo?"none":"block";
beforeImg.style.clipPath="none";
beforeImg.style.opacity=pixelDeltaInfo?"0":"0.45";
dividerEl.style.display="none";
if(diffCanvas)diffCanvas.style.display=pixelDeltaInfo?"block":"none";
if(beforeCorner)beforeCorner.style.opacity="0";
if(afterCorner)afterCorner.style.opacity="0";
if(readoutEl){
readoutEl.textContent=computingDelta
?t("diffComputing","Analyzing…")
:pixelDeltaInfo
?`Δ ${pixelDeltaInfo.changedPercent.toFixed(1)}%`
:"—";
}
}
if(blinkBtnEl){
blinkBtnEl.classList.toggle("is-active",blinkActive);
blinkBtnEl.setAttribute("aria-pressed",String(blinkActive));
}
if(deltaBadgeEl){
if(computingDelta){
deltaBadgeEl.textContent="Δ …";
deltaBadgeEl.dataset.state="loading";
}else if(pixelDeltaInfo){
const pct=pixelDeltaInfo.changedPercent;
deltaBadgeEl.textContent=pct===0?t("diffExactMatch","0.0% match"):`Δ ${pct.toFixed(1)}%`;
deltaBadgeEl.dataset.state=pct===0?"match":"changed";
}else{
deltaBadgeEl.textContent="";
deltaBadgeEl.dataset.state="idle";
}
}
}
function syncStageGeometry(){
if(!isOpen()||!stageEl||!hudEl)return;
const liveEl=activeTarget&&activeTarget.isConnected?activeTarget:locate(activeBaseline.selector);
if(!liveEl)return;
activeTarget=liveEl;
const liveRect=liveEl.getBoundingClientRect();
const stageRect=computeDiffStageRect(liveRect,activeBaseline,{
width:window.innerWidth,
height:window.innerHeight,
});
lastStageRect=stageRect;
stageEl.style.transform=`translate3d(${stageRect.left}px, ${stageRect.top}px, 0)`;
stageEl.style.width=`${stageRect.width}px`;
stageEl.style.height=`${stageRect.height}px`;
if(elBox){
elBox.style.transform=`translate3d(${stageRect.offsetX}px, ${stageRect.offsetY}px, 0)`;
elBox.style.width=`${stageRect.elWidth}px`;
elBox.style.height=`${stageRect.elHeight}px`;
}
const hudW=hudEl.offsetWidth||440;
const preferredLeft=stageRect.width>=hudW?Math.round(stageRect.hudCenterX-hudW/2):stageRect.left;
const hudLeft=Math.max(12,Math.min(window.innerWidth-hudW-12,preferredLeft));
hudEl.style.transform=`translate3d(${hudLeft}px, ${Math.round(stageRect.hudTop)}px, 0)`;
applyVisualState();
}
async function computeLivePixelDelta(){
if(!isOpen()||!activeBaseline?.dataUrl)return null;
const liveEl=activeTarget&&activeTarget.isConnected?activeTarget:locate(activeBaseline.selector);
if(!liveEl)return null;
const token=++computeToken;
computingDelta=true;
applyVisualState();
try{
const afterShot=await captureElementCrop(liveEl,{
apiBase,
preset:store.getState().settings.capturePreset,
matchBaseline:activeBaseline,
timeoutMs:4500,
});
if(token!==computeToken||!isOpen()||!afterShot?.dataUrl){
return null;
}
const[imgBefore,imgAfter]=await Promise.all([
loadImageElement(activeBaseline.dataUrl),
loadImageElement(afterShot.dataUrl),
]);
if(token!==computeToken||!isOpen())return null;
const natW=Math.max(1,imgBefore.naturalWidth||activeBaseline.width||120);
const natH=Math.max(1,imgBefore.naturalHeight||activeBaseline.height||60);
const longest=Math.max(natW,natH);
const scale=longest>DIFF_SAMPLE_MAX_EDGE?DIFF_SAMPLE_MAX_EDGE/longest:1;
const w=Math.max(8,Math.round(natW*scale));
const h=Math.max(8,Math.round(natH*scale));
const cBefore=document.createElement("canvas");
cBefore.width=w;
cBefore.height=h;
const ctxB=cBefore.getContext("2d",{willReadFrequently:true});
ctxB.drawImage(imgBefore,0,0,w,h);
const dataB=ctxB.getImageData(0,0,w,h).data;
const cAfter=document.createElement("canvas");
cAfter.width=w;
cAfter.height=h;
const ctxA=cAfter.getContext("2d",{willReadFrequently:true});
ctxA.drawImage(imgAfter,0,0,w,h);
const dataA=ctxA.getImageData(0,0,w,h).data;
const result=computePixelDelta(dataB,dataA,{threshold:22});
if(token!==computeToken||!isOpen())return null;
pixelDeltaInfo={...result,width:w,height:h};
if(diffCanvas){
diffCanvas.width=w;
diffCanvas.height=h;
const dctx=diffCanvas.getContext("2d");
if(dctx&&result.diffRgba.length===w*h*4){
const imgData=new ImageData(result.diffRgba,w,h);
dctx.putImageData(imgData,0,0);
}
}
return pixelDeltaInfo;
}catch{
return null;
}finally{
if(token===computeToken){
computingDelta=false;
applyVisualState();
}
}
}
function setMode(nextMode){
if(nextMode!=="split"&&nextMode!=="onion"&&nextMode!=="diff")return;
compareMode=nextMode;
blinkActive=false;
rebuildHudControls();
applyVisualState();
if(nextMode==="diff"&&!pixelDeltaInfo&&!computingDelta){
void computeLivePixelDelta();
}
}
function updateSplitFromClientX(clientX){
if(!lastStageRect||lastStageRect.width<=0)return;
const raw=(clientX-lastStageRect.left)/lastStageRect.width;
splitRatio=clampSplitRatio(raw);
blinkActive=false;
applyVisualState();
}
function onStagePointerDown(ev){
if(compareMode!=="split"||ev.button!==0)return;
ev.preventDefault();
ev.stopPropagation();
dragPointerId=ev.pointerId;
pendingClientX=ev.clientX;
if(stageEl&&typeof stageEl.setPointerCapture==="function"){
try{
stageEl.setPointerCapture(ev.pointerId);
}catch{
}
}
stageEl.classList.add("is-scrubbing");
updateSplitFromClientX(ev.clientX);
}
function onStagePointerMove(ev){
if(dragPointerId===null||ev.pointerId!==dragPointerId)return;
pendingClientX=ev.clientX;
if(!dragRafId){
dragRafId=window.requestAnimationFrame(()=>{
dragRafId=0;
if(dragPointerId!==null){
updateSplitFromClientX(pendingClientX);
}
});
}
}
function onStagePointerUp(ev){
if(dragPointerId===null||ev.pointerId!==dragPointerId)return;
if(dragRafId){
window.cancelAnimationFrame(dragRafId);
dragRafId=0;
}
updateSplitFromClientX(ev.clientX);
dragPointerId=null;
if(stageEl){
stageEl.classList.remove("is-scrubbing");
if(typeof stageEl.releasePointerCapture==="function"){
try{
stageEl.releasePointerCapture(ev.pointerId);
}catch{
}
}
}
}
function onKeyDown(ev){
if(!isOpen())return;
const tag=ev.target?.tagName;
if(tag==="TEXTAREA"||(tag==="INPUT"&&ev.target?.type!=="range"))return;
if(ev.key==="Escape"){
ev.preventDefault();
ev.stopPropagation();
actions.closeVisualDiff();
return;
}
if(ev.key==="1"){
ev.preventDefault();
setMode("split");
}else if(ev.key==="2"){
ev.preventDefault();
setMode("onion");
}else if(ev.key==="3"){
ev.preventDefault();
setMode("diff");
}else if(ev.key===" "){
ev.preventDefault();
blinkActive=!blinkActive;
applyVisualState();
}else if(ev.key==="ArrowLeft"||ev.key==="ArrowRight"){
ev.preventDefault();
const step=ev.shiftKey?0.1:0.02;
const dir=ev.key==="ArrowRight"?1:-1;
blinkActive=false;
if(compareMode==="split"){
splitRatio=clampSplitRatio(splitRatio+dir*step);
}else if(compareMode==="onion"){
onionOpacity=clampOnionOpacity(onionOpacity+dir*step);
}
applyVisualState();
}
}
const onViewportChange=()=>positionScheduler.schedule();
function rebuildHudControls(){
if(!hudEl||!activeBaseline)return;
clear(hudEl);
modeBtns={};
onionRangeEl=null;
blinkBtnEl=null;
const titleText=activeBaseline.label||activeBaseline.selector||t("diffTitle","Visual Diff");
const sizeDelta=lastStageRect?.sizeDelta;
const hasSizeDelta=sizeDelta&&(sizeDelta.dw!==0||sizeDelta.dh!==0);
const sizeText=hasSizeDelta
?`${sizeDelta.dw>=0?"+":""}${sizeDelta.dw}×${sizeDelta.dh>=0?"+":""}${sizeDelta.dh}px`
:"";
const seg=el("div",{class:"rl-seg-sm",role:"tablist","aria-label":t("diffModesAria","Comparison modes")});
const modes=[
{id:"split",label:t("diffModeSplit","Split")},
{id:"onion",label:t("diffModeOnion","Onion")},
{id:"diff",label:t("diffModePixel","Diff")},
];
for(const m of modes){
const btn=el("button",{
class:`rl-seg-btn${compareMode===m.id?" is-active":""}`,
type:"button",
role:"tab",
"aria-selected":String(compareMode===m.id),
text:m.label,
onClick:()=>setMode(m.id),
});
modeBtns[m.id]=btn;
seg.appendChild(btn);
}
readoutEl=el("span",{class:"rl-diff-readout",text:""});
deltaBadgeEl=el("span",{class:"rl-diff-delta",text:""});
const controlCluster=el("div",{class:"rl-diff-controls"});
if(compareMode==="onion"){
onionRangeEl=el("input",{
class:"rl-diff-range",
type:"range",
min:"0",
max:"100",
step:"1",
value:String(Math.round(onionOpacity*100)),
"aria-label":t("diffOpacityAria","Baseline opacity"),
onInput:(ev)=>{
onionOpacity=clampOnionOpacity(Number(ev.target.value)/100);
blinkActive=false;
applyVisualState();
},
});
controlCluster.appendChild(onionRangeEl);
controlCluster.appendChild(readoutEl);
}else if(compareMode==="split"){
controlCluster.appendChild(readoutEl);
}else{
controlCluster.appendChild(readoutEl);
controlCluster.appendChild(
el("button",{
class:"rl-icon-btn",
type:"button",
title:t("diffRescan","Recalculate pixel diff"),
onClick:()=>{
pixelDeltaInfo=null;
void computeLivePixelDelta();
},
},[svgIcon("refresh",13)])
);
}
if(compareMode!=="diff"){
blinkBtnEl=el("button",{
class:`rl-btn is-sm${blinkActive?" is-active":""}`,
type:"button",
title:t("diffBlinkHint","Toggle full Before snapshot (Space)"),
text:t("diffBlink","Before"),
onClick:()=>{
blinkActive=!blinkActive;
applyVisualState();
},
});
controlCluster.appendChild(blinkBtnEl);
}
const metaWrap=el("div",{class:"rl-diff-meta"},[
el("span",{class:"rl-diff-title",title:titleText,text:titleText}),
sizeText?el("span",{class:"rl-diff-size-delta",text:sizeText}):null,
compareMode!=="diff"?deltaBadgeEl:null,
]);
const actionsWrap=el("div",{class:"rl-diff-actions"},[
el("button",{
class:"rl-btn is-sm rl-diff-accept",
type:"button",
title:t("diffAcceptTitle","Mark fix verified and clear baseline"),
onClick:()=>actions.acceptBaseline(activeBaseline.id),
},[svgIcon("check",13),el("span",{text:t("diffAccept","Accept")})]),
el("button",{
class:"rl-btn is-sm",
type:"button",
title:t("diffFollowUpTitle","Add follow-up note on this element"),
onClick:()=>{
const targetEl=activeTarget&&activeTarget.isConnected?activeTarget:locate(activeBaseline.selector);
actions.closeVisualDiff();
if(targetEl)actions.openComposerForTarget(targetEl);
},
},[svgIcon("comment",13),el("span",{text:t("diffFollowUp","Note")})]),
el("button",{
class:"rl-icon-btn",
type:"button",
title:`${t("close","Close")} (Esc)`,
onClick:()=>actions.closeVisualDiff(),
},[svgIcon("close",14)]),
]);
hudEl.appendChild(metaWrap);
hudEl.appendChild(seg);
hudEl.appendChild(controlCluster);
hudEl.appendChild(actionsWrap);
if(lastStageRect){
const hudW=hudEl.offsetWidth||440;
const preferredLeft=lastStageRect.width>=hudW?Math.round(lastStageRect.hudCenterX-hudW/2):lastStageRect.left;
const hudLeft=Math.max(12,Math.min(window.innerWidth-hudW-12,preferredLeft));
hudEl.style.transform=`translate3d(${hudLeft}px, ${Math.round(lastStageRect.hudTop)}px, 0)`;
}
}
function close(){
computeToken+=1;
computingDelta=false;
pixelDeltaInfo=null;
dragPointerId=null;
if(dragRafId){
window.cancelAnimationFrame(dragRafId);
dragRafId=0;
}
positionScheduler.cancel();
window.removeEventListener("scroll",onViewportChange,true);
window.removeEventListener("resize",onViewportChange);
window.removeEventListener("keydown",onKeyDown,true);
if(resizeObserver){
try{
resizeObserver.disconnect();
}catch{
}
resizeObserver=null;
}
if(layer){
layer.remove();
layer=null;
}
stageEl=null;
beforeImg=null;
elBox=null;
diffCanvas=null;
dividerEl=null;
beforeCorner=null;
afterCorner=null;
hudEl=null;
readoutEl=null;
deltaBadgeEl=null;
onionRangeEl=null;
blinkBtnEl=null;
modeBtns={};
activeBaseline=null;
activeTarget=null;
lastStageRect=null;
blinkActive=false;
}
function open(baseline,options={}){
close();
if(!baseline||!baseline.dataUrl)return false;
const targetEl=baseline.selector?locate(baseline.selector):null;
if(!targetEl){
actions.toast(t("diffTargetMissing","Element not found on this page"));
return false;
}
activeBaseline=baseline;
activeTarget=targetEl;
compareMode=options.mode==="onion"||options.mode==="diff"?options.mode:"split";
splitRatio=clampSplitRatio(options.splitRatio??0.5);
onionOpacity=clampOnionOpacity(options.onionOpacity??0.55);
blinkActive=false;
if(typeof targetEl.scrollIntoView==="function"){
const r=targetEl.getBoundingClientRect();
if(r.top<72||r.bottom>window.innerHeight-96){
targetEl.scrollIntoView({behavior:"instant",block:"center"});
}
}
layer=el("div",{
class:"rl-diff-layer",
role:"dialog",
"aria-label":t("diffTitle","Before / After Visual Diff"),
});
stageEl=el("div",{
class:"rl-diff-stage",
"data-diff-mode":compareMode,
});
stageEl.addEventListener("pointerdown",onStagePointerDown);
stageEl.addEventListener("pointermove",onStagePointerMove);
stageEl.addEventListener("pointerup",onStagePointerUp);
stageEl.addEventListener("pointercancel",onStagePointerUp);
beforeImg=el("img",{
class:"rl-diff-before-img",
src:baseline.dataUrl,
alt:t("diffBeforeAlt","Before baseline snapshot"),
draggable:"false",
});
diffCanvas=el("canvas",{
class:"rl-diff-canvas",
style:{display:"none"},
});
elBox=el("div",{class:"rl-diff-el-box"});
beforeCorner=el("span",{
class:"rl-diff-corner is-before",
text:t("diffBeforeLabel","Before"),
});
afterCorner=el("span",{
class:"rl-diff-corner is-after",
text:t("diffAfterLabel","After · Live"),
});
dividerEl=el("div",{class:"rl-diff-divider"},[
el("div",{class:"rl-diff-handle","aria-hidden":"true"},[svgIcon("compare",14)]),
]);
stageEl.appendChild(beforeImg);
stageEl.appendChild(diffCanvas);
stageEl.appendChild(elBox);
stageEl.appendChild(beforeCorner);
stageEl.appendChild(afterCorner);
stageEl.appendChild(dividerEl);
hudEl=el("div",{class:"rl-diff-hud"});
layer.appendChild(stageEl);
layer.appendChild(hudEl);
root.appendChild(layer);
rebuildHudControls();
syncStageGeometry();
rebuildHudControls();
syncStageGeometry();
window.addEventListener("scroll",onViewportChange,{passive:true,capture:true});
window.addEventListener("resize",onViewportChange,{passive:true});
window.addEventListener("keydown",onKeyDown,true);
if(typeof ResizeObserver==="function"){
try{
resizeObserver=new ResizeObserver(()=>positionScheduler.schedule());
resizeObserver.observe(targetEl);
}catch{
}
}
void computeLivePixelDelta();
return true;
}
return{
open,
close,
isOpen,
setMode,
setSplitRatio(val){
splitRatio=clampSplitRatio(val);
blinkActive=false;
applyVisualState();
},
setOnionOpacity(val){
onionOpacity=clampOnionOpacity(val);
blinkActive=false;
applyVisualState();
},
getState:()=>({
open:isOpen(),
mode:compareMode,
splitRatio,
onionOpacity,
blinkActive,
baselineId:activeBaseline?.id||null,
pixelDelta:pixelDeltaInfo
?{
changedPercent:pixelDeltaInfo.changedPercent,
changedPixels:pixelDeltaInfo.changedPixels,
totalPixels:pixelDeltaInfo.totalPixels,
}
:null,
}),
refresh(){
if(isOpen()){
rebuildHudControls();
syncStageGeometry();
}
},
destroy(){
close();
},
};
}
exports.createVisualDiff=createVisualDiff;
};
const __rt=globalThis.__LR_RUNTIME__;
if(__rt&&typeof __rt.register==="function"){
__rt.register("diff",__mods,{css:".rl-diff-layer{position:fixed;inset:0;pointer-events:none;z-index:60}.rl-diff-stage{position:fixed;top:0;left:0;pointer-events:auto;border-radius:10px;overflow:hidden;border:1.5px solid var(--rl-ink);box-shadow:0 0 0 3px var(--rl-ink-soft),0 18px 46px rgba(0,0,0,0.38);user-select:none;touch-action:none;will-change:transform;contain:layout style}.rl-diff-stage[data-diff-mode=\"split\"]{cursor:ew-resize}.rl-diff-stage.is-scrubbing{box-shadow:0 0 0 4px var(--rl-ink-soft),0 22px 52px rgba(0,0,0,0.45)}.rl-diff-before-img,.rl-diff-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;object-fit:fill;pointer-events:none;user-select:none;will-change:clip-path,opacity}.rl-diff-el-box{position:absolute;top:0;left:0;pointer-events:none;border:1px dashed rgba(225,29,46,0.52);border-radius:4px}.rl-diff-divider{position:absolute;top:0;bottom:0;left:0;width:2px;margin-left:-1px;background:var(--rl-ink);box-shadow:0 0 0 1px rgba(255,255,255,0.65),0 0 14px rgba(225,29,46,0.65);pointer-events:none;will-change:transform}.rl-diff-handle{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:30px;height:30px;border-radius:999px;background:var(--rl-ink);color:var(--rl-ink-fg);border:2px solid #ffffff;box-shadow:0 6px 18px rgba(0,0,0,0.4);display:grid;place-items:center}.rl-diff-corner{position:absolute;top:5px;padding:1.5px 6px;border-radius:5px;font-family:var(--rl-font-mono);font-size:9px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;pointer-events:none;transition:opacity 110ms var(--rl-ease)}.rl-diff-corner.is-before{left:6px;background:rgba(16,18,24,0.86);color:#ffffff;border:1px solid rgba(255,255,255,0.16)}.rl-diff-corner.is-after{right:6px;background:rgba(225,29,46,0.9);color:#ffffff;border:1px solid rgba(255,255,255,0.2)}.rl-diff-hud{position:fixed;top:0;left:0;pointer-events:auto;display:flex;align-items:center;gap:8px;max-width:calc(100vw - 24px);padding:5px 8px 5px 11px;border-radius:12px;background:var(--rl-bg-solid);border:1px solid var(--rl-border-strong);box-shadow:var(--rl-shadow-island);color:var(--rl-text);will-change:transform}.rl-diff-meta{display:flex;align-items:center;gap:6px;min-width:0}.rl-diff-title{max-width:165px;font-family:var(--rl-font-mono);font-size:11.5px;font-weight:600;color:var(--rl-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-diff-size-delta{flex-shrink:0;padding:1px 5px;border-radius:5px;font-family:var(--rl-font-mono);font-size:10px;font-variant-numeric:tabular-nums;background:rgba(245,158,11,0.14);color:var(--rl-amber);border:1px solid rgba(245,158,11,0.32)}.rl-diff-delta{flex-shrink:0;font-family:var(--rl-font-mono);font-size:10.5px;font-weight:600;font-variant-numeric:tabular-nums;padding:1px 6px;border-radius:5px;display:none}.rl-diff-delta[data-state=\"loading\"]{display:inline-block;color:var(--rl-text-dim);background:var(--rl-recessed)}.rl-diff-delta[data-state=\"match\"]{display:inline-block;color:var(--rl-emerald);background:rgba(16,185,129,0.14)}.rl-diff-delta[data-state=\"changed\"]{display:inline-block;color:var(--rl-amber);background:rgba(245,158,11,0.14)}.rl-diff-controls{display:flex;align-items:center;gap:6px;flex-shrink:0}.rl-diff-readout{min-width:38px;text-align:right;font-family:var(--rl-font-mono);font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--rl-text)}.rl-diff-range{width:82px;height:4px;accent-color:var(--rl-ink);cursor:pointer}.rl-diff-actions{display:flex;align-items:center;gap:5px;padding-left:6px;border-left:1px solid var(--rl-border);flex-shrink:0}.rl-diff-accept{background:rgba(16,185,129,0.16);border-color:rgba(16,185,129,0.38);color:var(--rl-emerald)}.rl-diff-accept:hover{background:rgba(16,185,129,0.25);border-color:var(--rl-emerald)}.rl-diff-hud .rl-btn.is-active{background:var(--rl-ink-soft);border-color:var(--rl-ink);color:var(--rl-ink)}"});
}else{
(globalThis.__LR_PENDING_CHUNKS__=globalThis.__LR_PENDING_CHUNKS__||[]).push(["diff",__mods,{css:".rl-diff-layer{position:fixed;inset:0;pointer-events:none;z-index:60}.rl-diff-stage{position:fixed;top:0;left:0;pointer-events:auto;border-radius:10px;overflow:hidden;border:1.5px solid var(--rl-ink);box-shadow:0 0 0 3px var(--rl-ink-soft),0 18px 46px rgba(0,0,0,0.38);user-select:none;touch-action:none;will-change:transform;contain:layout style}.rl-diff-stage[data-diff-mode=\"split\"]{cursor:ew-resize}.rl-diff-stage.is-scrubbing{box-shadow:0 0 0 4px var(--rl-ink-soft),0 22px 52px rgba(0,0,0,0.45)}.rl-diff-before-img,.rl-diff-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;object-fit:fill;pointer-events:none;user-select:none;will-change:clip-path,opacity}.rl-diff-el-box{position:absolute;top:0;left:0;pointer-events:none;border:1px dashed rgba(225,29,46,0.52);border-radius:4px}.rl-diff-divider{position:absolute;top:0;bottom:0;left:0;width:2px;margin-left:-1px;background:var(--rl-ink);box-shadow:0 0 0 1px rgba(255,255,255,0.65),0 0 14px rgba(225,29,46,0.65);pointer-events:none;will-change:transform}.rl-diff-handle{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:30px;height:30px;border-radius:999px;background:var(--rl-ink);color:var(--rl-ink-fg);border:2px solid #ffffff;box-shadow:0 6px 18px rgba(0,0,0,0.4);display:grid;place-items:center}.rl-diff-corner{position:absolute;top:5px;padding:1.5px 6px;border-radius:5px;font-family:var(--rl-font-mono);font-size:9px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;pointer-events:none;transition:opacity 110ms var(--rl-ease)}.rl-diff-corner.is-before{left:6px;background:rgba(16,18,24,0.86);color:#ffffff;border:1px solid rgba(255,255,255,0.16)}.rl-diff-corner.is-after{right:6px;background:rgba(225,29,46,0.9);color:#ffffff;border:1px solid rgba(255,255,255,0.2)}.rl-diff-hud{position:fixed;top:0;left:0;pointer-events:auto;display:flex;align-items:center;gap:8px;max-width:calc(100vw - 24px);padding:5px 8px 5px 11px;border-radius:12px;background:var(--rl-bg-solid);border:1px solid var(--rl-border-strong);box-shadow:var(--rl-shadow-island);color:var(--rl-text);will-change:transform}.rl-diff-meta{display:flex;align-items:center;gap:6px;min-width:0}.rl-diff-title{max-width:165px;font-family:var(--rl-font-mono);font-size:11.5px;font-weight:600;color:var(--rl-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-diff-size-delta{flex-shrink:0;padding:1px 5px;border-radius:5px;font-family:var(--rl-font-mono);font-size:10px;font-variant-numeric:tabular-nums;background:rgba(245,158,11,0.14);color:var(--rl-amber);border:1px solid rgba(245,158,11,0.32)}.rl-diff-delta{flex-shrink:0;font-family:var(--rl-font-mono);font-size:10.5px;font-weight:600;font-variant-numeric:tabular-nums;padding:1px 6px;border-radius:5px;display:none}.rl-diff-delta[data-state=\"loading\"]{display:inline-block;color:var(--rl-text-dim);background:var(--rl-recessed)}.rl-diff-delta[data-state=\"match\"]{display:inline-block;color:var(--rl-emerald);background:rgba(16,185,129,0.14)}.rl-diff-delta[data-state=\"changed\"]{display:inline-block;color:var(--rl-amber);background:rgba(245,158,11,0.14)}.rl-diff-controls{display:flex;align-items:center;gap:6px;flex-shrink:0}.rl-diff-readout{min-width:38px;text-align:right;font-family:var(--rl-font-mono);font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--rl-text)}.rl-diff-range{width:82px;height:4px;accent-color:var(--rl-ink);cursor:pointer}.rl-diff-actions{display:flex;align-items:center;gap:5px;padding-left:6px;border-left:1px solid var(--rl-border);flex-shrink:0}.rl-diff-accept{background:rgba(16,185,129,0.16);border-color:rgba(16,185,129,0.38);color:var(--rl-emerald)}.rl-diff-accept:hover{background:rgba(16,185,129,0.25);border-color:var(--rl-emerald)}.rl-diff-hud .rl-btn.is-active{background:var(--rl-ink-soft);border-color:var(--rl-ink);color:var(--rl-ink)}"}]);
}
})();
