(function(){
"use strict";
const __mods=Object.create(null);
__mods["core/reference-overlay.js"]=function(__req,exports){
const{pageKeyOf}=__req("core/baseline-diff-meta.js");
const{REF_BLEND_MODES,MIN_REF_SCALE,MAX_REF_SCALE,DEFAULT_REF_OPACITY,DEFAULT_REF_SCALE,clampRefOpacity,clampRefScale,normalizeBlendMode,serializeReferenceForTransport,formatReferenceDeltaSummary}=__req("core/reference-overlay-meta.js");
const REF_LAYER_ID="dsh-redline-ref-layer";
const REF_SCALE_PRESETS=Object.freeze([
{id:"0.5",label:"@2x",scale:0.5},
{id:"1",label:"1×",scale:1},
{id:"1.5",label:"1.5×",scale:1.5},
]);
const MAX_REF_IMAGE_DIM=2400;
const DB_NAME="dsh-redline-references";
const DB_VERSION=1;
const STORE_NAME="references";
function clampSplitPos(value){
const num=Number(value);
if(!Number.isFinite(num))return 50;
return Math.max(2,Math.min(98,Math.round(num*10)/10));
}
function createReferenceState(input={}){
const naturalWidth=Math.max(1,Math.round(Number(input.naturalWidth)||1));
const naturalHeight=Math.max(1,Math.round(Number(input.naturalHeight)||1));
return{
id:typeof input.id==="string"&&input.id?input.id:`ref_${Date.now()}_${Math.random().toString(36).slice(2,6)}`,
pageKey:typeof input.pageKey==="string"?input.pageKey:"",
name:String(input.name||"reference-mockup.png").slice(0,120),
dataUrl:typeof input.dataUrl==="string"?input.dataUrl:"",
thumbUrl:typeof input.thumbUrl==="string"?input.thumbUrl:"",
naturalWidth,
naturalHeight,
x:Number.isFinite(Number(input.x))?Math.round(Number(input.x)):0,
y:Number.isFinite(Number(input.y))?Math.round(Number(input.y)):0,
scale:clampRefScale(input.scale??DEFAULT_REF_SCALE),
opacity:clampRefOpacity(input.opacity??DEFAULT_REF_OPACITY),
locked:Boolean(input.locked),
visible:input.visible!==false,
scrollAnchored:input.scrollAnchored!==false,
blendMode:normalizeBlendMode(input.blendMode),
splitEnabled:Boolean(input.splitEnabled),
splitPos:clampSplitPos(input.splitPos??50),
invert:Boolean(input.invert),
targetSelector:typeof input.targetSelector==="string"?input.targetSelector.slice(0,320):"",
createdAt:typeof input.createdAt==="string"?input.createdAt:new Date().toISOString(),
};
}
function referenceDisplaySize(ref){
if(!ref)return{width:0,height:0};
const s=clampRefScale(ref.scale);
return{
width:Math.max(1,Math.round((Number(ref.naturalWidth)||1)*s)),
height:Math.max(1,Math.round((Number(ref.naturalHeight)||1)*s)),
};
}
function referenceViewportRect(ref,scroll={x:0,y:0}){
if(!ref)return{left:0,top:0,width:0,height:0,right:0,bottom:0};
const{width,height}=referenceDisplaySize(ref);
const sx=Number(scroll?.x)||0;
const sy=Number(scroll?.y)||0;
const left=ref.scrollAnchored!==false?Math.round(ref.x-sx):Math.round(ref.x);
const top=ref.scrollAnchored!==false?Math.round(ref.y-sy):Math.round(ref.y);
return{
left,
top,
width,
height,
right:left+width,
bottom:top+height,
};
}
function convertAnchorMode(ref,nextScrollAnchored,scroll={x:0,y:0}){
if(!ref)return ref;
const cur=ref.scrollAnchored!==false;
const next=Boolean(nextScrollAnchored);
if(cur===next)return ref;
const sx=Number(scroll?.x)||0;
const sy=Number(scroll?.y)||0;
return{
...ref,
scrollAnchored:next,
x:next?Math.round(ref.x+sx):Math.round(ref.x-sx),
y:next?Math.round(ref.y+sy):Math.round(ref.y-sy),
};
}
function nudgeReference(ref,dx,dy){
if(!ref)return ref;
return{
...ref,
x:Math.round((Number(ref.x)||0)+(Number(dx)||0)),
y:Math.round((Number(ref.y)||0)+(Number(dy)||0)),
};
}
function alignReferenceToRect(ref,rect,{mode="match-width",scroll={x:0,y:0},selector=""}={}){
if(!ref||!rect)return ref;
const sx=ref.scrollAnchored!==false?Number(scroll?.x)||0:0;
const sy=ref.scrollAnchored!==false?Number(scroll?.y)||0:0;
const targetLeft=Math.round((Number(rect.left)||0)+sx);
const targetTop=Math.round((Number(rect.top)||0)+sy);
const targetW=Math.max(1,Number(rect.width)||1);
const targetH=Math.max(1,Number(rect.height)||1);
const natW=Math.max(1,Number(ref.naturalWidth)||1);
const natH=Math.max(1,Number(ref.naturalHeight)||1);
let nextScale=clampRefScale(ref.scale);
let nextX=targetLeft;
let nextY=targetTop;
if(mode==="match-width"||mode==="fit-width"){
nextScale=clampRefScale(targetW/natW);
nextX=targetLeft;
nextY=targetTop;
}else if(mode==="center"){
const dispW=natW*nextScale;
const dispH=natH*nextScale;
nextX=Math.round(targetLeft+(targetW-dispW)/2);
nextY=Math.round(targetTop+(targetH-dispH)/2);
}else if(mode==="contain"){
nextScale=clampRefScale(Math.min(targetW/natW,targetH/natH));
const dispW=natW*nextScale;
const dispH=natH*nextScale;
nextX=Math.round(targetLeft+(targetW-dispW)/2);
nextY=Math.round(targetTop+(targetH-dispH)/2);
}
return{
...ref,
x:nextX,
y:nextY,
scale:nextScale,
targetSelector:selector||ref.targetSelector||"",
};
}
function computeAlignmentDelta(ref,elementRect,scroll={x:0,y:0}){
if(!ref||!elementRect)return null;
const refRect=referenceViewportRect(ref,scroll);
const elLeft=Math.round(Number(elementRect.left)||0);
const elTop=Math.round(Number(elementRect.top)||0);
const elWidth=Math.round(Number(elementRect.width)||0);
const elHeight=Math.round(Number(elementRect.height)||0);
return{
dx:Math.round(elLeft-refRect.left),
dy:Math.round(elTop-refRect.top),
dw:Math.round(elWidth-refRect.width),
dh:Math.round(elHeight-refRect.height),
refRect,
elementRect:{left:elLeft,top:elTop,width:elWidth,height:elHeight},
};
}
function buildReferenceAnnotationMeta(ref,elementRect,scroll={x:0,y:0}){
if(!ref)return null;
const disp=referenceDisplaySize(ref);
const delta=elementRect?computeAlignmentDelta(ref,elementRect,scroll):null;
return{
name:String(ref.name||"reference-mockup.png").slice(0,120),
naturalWidth:ref.naturalWidth,
naturalHeight:ref.naturalHeight,
displayWidth:disp.width,
displayHeight:disp.height,
x:Math.round(ref.x||0),
y:Math.round(ref.y||0),
scale:clampRefScale(ref.scale),
opacity:clampRefOpacity(ref.opacity),
blendMode:normalizeBlendMode(ref.blendMode),
scrollAnchored:ref.scrollAnchored!==false,
delta:delta
?{
dx:delta.dx,
dy:delta.dy,
dw:delta.dw,
dh:delta.dh,
}
:null,
};
}
function decodeReferenceImageBlob(fileOrBlob,fallbackName="pasted-mockup.png"){
return new Promise((resolve)=>{
if(!fileOrBlob||typeof FileReader==="undefined"){
resolve(null);
return;
}
const name=
typeof fileOrBlob.name==="string"&&fileOrBlob.name.trim()
?fileOrBlob.name.trim().slice(0,120)
:fallbackName;
const reader=new FileReader();
reader.onload=()=>{
const rawUrl=typeof reader.result==="string"?reader.result:"";
if(!rawUrl.startsWith("data:image/")){
resolve(null);
return;
}
const img=new Image();
img.onload=()=>{
const naturalWidth=Math.max(1,img.naturalWidth||img.width||800);
const naturalHeight=Math.max(1,img.naturalHeight||img.height||600);
let dataUrl=rawUrl;
let thumbUrl=rawUrl;
try{
const isSvg=rawUrl.startsWith("data:image/svg+xml");
const maxDim=Math.max(naturalWidth,naturalHeight);
if(!isSvg&&maxDim>MAX_REF_IMAGE_DIM){
const ratio=MAX_REF_IMAGE_DIM/maxDim;
const cw=Math.max(1,Math.round(naturalWidth*ratio));
const ch=Math.max(1,Math.round(naturalHeight*ratio));
const canvas=document.createElement("canvas");
canvas.width=cw;
canvas.height=ch;
const ctx=canvas.getContext("2d");
if(ctx){
ctx.drawImage(img,0,0,cw,ch);
dataUrl=canvas.toDataURL("image/png");
}
}
const tRatio=Math.min(1,240/maxDim);
const tw=Math.max(1,Math.round(naturalWidth*tRatio));
const th=Math.max(1,Math.round(naturalHeight*tRatio));
const tCanvas=document.createElement("canvas");
tCanvas.width=tw;
tCanvas.height=th;
const tCtx=tCanvas.getContext("2d");
if(tCtx){
tCtx.drawImage(img,0,0,tw,th);
thumbUrl=tCanvas.toDataURL("image/jpeg",0.72);
}
}catch{
}
resolve({
name,
dataUrl,
thumbUrl,
naturalWidth,
naturalHeight,
});
};
img.onerror=()=>resolve(null);
img.src=rawUrl;
};
reader.onerror=()=>resolve(null);
reader.readAsDataURL(fileOrBlob);
});
}
function decodeReferenceDataUrl(dataUrl,name="figma-spec.svg"){
return new Promise((resolve)=>{
if(typeof dataUrl!=="string"||!dataUrl.startsWith("data:image/")){
resolve(null);
return;
}
const img=new Image();
img.onload=()=>{
const naturalWidth=Math.max(1,img.naturalWidth||img.width||600);
const naturalHeight=Math.max(1,img.naturalHeight||img.height||360);
resolve({
name:String(name||"figma-spec.png").slice(0,120),
dataUrl,
thumbUrl:dataUrl,
naturalWidth,
naturalHeight,
});
};
img.onerror=()=>resolve(null);
img.src=dataUrl;
});
}
function createReferenceStore({memoryOnly=false}={}){
const mem=new Map();
let dbPromise=null;
function openDb(){
if(memoryOnly||typeof indexedDB==="undefined")return Promise.resolve(null);
if(dbPromise)return dbPromise;
dbPromise=new Promise((resolve)=>{
try{
const req=indexedDB.open(DB_NAME,DB_VERSION);
req.onupgradeneeded=()=>{
const db=req.result;
if(!db.objectStoreNames.contains(STORE_NAME)){
db.createObjectStore(STORE_NAME,{keyPath:"pageKey"});
}
};
req.onsuccess=()=>resolve(req.result);
req.onerror=()=>resolve(null);
}catch{
resolve(null);
}
});
return dbPromise;
}
async function save(pageUrl,refState){
const key=pageKeyOf(pageUrl||"");
if(!refState||!refState.dataUrl)return null;
const record=createReferenceState({...refState,pageKey:key});
mem.set(key,record);
const db=await openDb();
if(!db)return record;
return await new Promise((resolve)=>{
try{
const tx=db.transaction(STORE_NAME,"readwrite");
tx.objectStore(STORE_NAME).put(record);
tx.oncomplete=()=>resolve(record);
tx.onerror=()=>resolve(record);
}catch{
resolve(record);
}
});
}
async function load(pageUrl){
const key=pageKeyOf(pageUrl||"");
const db=await openDb();
if(!db)return mem.get(key)||null;
return await new Promise((resolve)=>{
try{
const tx=db.transaction(STORE_NAME,"readonly");
const req=tx.objectStore(STORE_NAME).get(key);
req.onsuccess=()=>{
const val=req.result?createReferenceState(req.result):mem.get(key)||null;
if(val)mem.set(key,val);
resolve(val);
};
req.onerror=()=>resolve(mem.get(key)||null);
}catch{
resolve(mem.get(key)||null);
}
});
}
async function remove(pageUrl){
const key=pageKeyOf(pageUrl||"");
mem.delete(key);
const db=await openDb();
if(!db)return true;
return await new Promise((resolve)=>{
try{
const tx=db.transaction(STORE_NAME,"readwrite");
tx.objectStore(STORE_NAME).delete(key);
tx.oncomplete=()=>resolve(true);
tx.onerror=()=>resolve(false);
}catch{
resolve(false);
}
});
}
return{save,load,remove};
}
exports.REF_BLEND_MODES=REF_BLEND_MODES;
exports.MIN_REF_SCALE=MIN_REF_SCALE;
exports.MAX_REF_SCALE=MAX_REF_SCALE;
exports.DEFAULT_REF_OPACITY=DEFAULT_REF_OPACITY;
exports.DEFAULT_REF_SCALE=DEFAULT_REF_SCALE;
exports.clampRefOpacity=clampRefOpacity;
exports.clampRefScale=clampRefScale;
exports.normalizeBlendMode=normalizeBlendMode;
exports.serializeReferenceForTransport=serializeReferenceForTransport;
exports.formatReferenceDeltaSummary=formatReferenceDeltaSummary;
exports.clampSplitPos=clampSplitPos;
exports.createReferenceState=createReferenceState;
exports.referenceDisplaySize=referenceDisplaySize;
exports.referenceViewportRect=referenceViewportRect;
exports.convertAnchorMode=convertAnchorMode;
exports.nudgeReference=nudgeReference;
exports.alignReferenceToRect=alignReferenceToRect;
exports.computeAlignmentDelta=computeAlignmentDelta;
exports.buildReferenceAnnotationMeta=buildReferenceAnnotationMeta;
exports.decodeReferenceImageBlob=decodeReferenceImageBlob;
exports.decodeReferenceDataUrl=decodeReferenceDataUrl;
exports.createReferenceStore=createReferenceStore;
exports.REF_LAYER_ID=REF_LAYER_ID;
exports.REF_SCALE_PRESETS=REF_SCALE_PRESETS;
exports.MAX_REF_IMAGE_DIM=MAX_REF_IMAGE_DIM;
};
__mods["ui/reference-overlay.js"]=function(__req,exports){
const{el,clear,svgIcon,makeDraggable}=__req("ui/dom-builder.js");
const{REF_LAYER_ID,REF_SCALE_PRESETS,clampRefOpacity,clampRefScale,clampSplitPos,normalizeBlendMode,createReferenceState,referenceDisplaySize,referenceViewportRect,convertAnchorMode,nudgeReference,alignReferenceToRect,buildReferenceAnnotationMeta,decodeReferenceImageBlob,decodeReferenceDataUrl,createReferenceStore}=__req("core/reference-overlay.js");
const{isEditableEventTarget}=__req("core/hotkeys.js");
const REF_CHROME_ID=`${REF_LAYER_ID}-chrome`;
const LIGHT_LAYER_CSS=`
#${REF_LAYER_ID} {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 2147483638;
  transform-origin: 0 0;
  will-change: transform;
  pointer-events: none;
  overflow: hidden;
  user-select: none;
  box-sizing: border-box;
}
#${REF_LAYER_ID} .dsh-ref-img {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: fill;
  pointer-events: none;
  user-select: none;
  -webkit-user-drag: none;
  will-change: opacity, clip-path;
}
#${REF_CHROME_ID} {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 2147483639;
  transform-origin: 0 0;
  will-change: transform;
  box-sizing: border-box;
  pointer-events: none;
  overflow: visible;
  user-select: none;
}
#${REF_CHROME_ID}.is-unlocked {
  pointer-events: auto;
  cursor: grab;
  outline: 1.5px dashed rgba(225, 29, 46, 0.9);
  outline-offset: 1px;
  box-shadow: 0 0 0 1px rgba(15, 17, 23, 0.45);
}
#${REF_CHROME_ID}.is-unlocked.is-dragging {
  cursor: grabbing;
}
#${REF_CHROME_ID} .dsh-ref-coord {
  position: absolute;
  top: -26px;
  left: 0;
  padding: 2px 8px;
  border-radius: 6px;
  background: rgba(15, 17, 23, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.16);
  color: #f4f6fb;
  font: 600 11px/1.4 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  pointer-events: none;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.28);
}
#${REF_CHROME_ID} .dsh-ref-handle {
  position: absolute;
  width: 12px;
  height: 12px;
  border-radius: 3px;
  background: #ffffff;
  border: 2px solid #e11d2e;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
  pointer-events: auto;
  touch-action: none;
}
#${REF_CHROME_ID} .dsh-ref-handle[data-corner="nw"] { top: -6px; left: -6px; cursor: nwse-resize; }
#${REF_CHROME_ID} .dsh-ref-handle[data-corner="ne"] { top: -6px; right: -6px; cursor: nesw-resize; }
#${REF_CHROME_ID} .dsh-ref-handle[data-corner="sw"] { bottom: -6px; left: -6px; cursor: nesw-resize; }
#${REF_CHROME_ID} .dsh-ref-handle[data-corner="se"] { bottom: -6px; right: -6px; cursor: nwse-resize; }
#${REF_CHROME_ID} .dsh-ref-split-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  margin-left: -1px;
  background: #e11d2e;
  box-shadow: 0 0 0 1px rgba(15, 17, 23, 0.45);
  pointer-events: auto;
  cursor: ew-resize;
  touch-action: none;
}
#${REF_CHROME_ID} .dsh-ref-split-knob {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 24px;
  height: 36px;
  border-radius: 8px;
  background: #13151b;
  border: 1.5px solid #e11d2e;
  color: #ffffff;
  display: grid;
  place-items: center;
  font: 700 10px/1 ui-monospace, monospace;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.38);
}
`;
function currentScroll(){
return{
x:window.scrollX||window.pageXOffset||0,
y:window.scrollY||window.pageYOffset||0,
};
}
function createReferenceOverlay(root,{store,t,actions,toasts,pageUrl}){
const persistence=createReferenceStore();
let ref=null;
let panel=null;
let dropBanner=null;
let cleanupDrag=null;
let fileInput=null;
let panelRefs=null;
let persistTimer=null;
let rafScrollId=0;
let layerStyleEl=null;
let layerEl=null;
let frameEl=null;
let imgEl=null;
let coordEl=null;
let splitLineEl=null;
let handleEls=[];
let activeDrag=null;
function ensureLightLayer(){
if(!layerStyleEl&&typeof document!=="undefined"){
layerStyleEl=document.createElement("style");
layerStyleEl.id=`${REF_LAYER_ID}-style`;
layerStyleEl.dataset.dshRedlineIgnore="1";
layerStyleEl.textContent=LIGHT_LAYER_CSS;
(document.head||document.documentElement).appendChild(layerStyleEl);
}
if(!layerEl&&typeof document!=="undefined"){
layerEl=document.createElement("div");
layerEl.id=REF_LAYER_ID;
layerEl.dataset.dshRedlineIgnore="1";
layerEl.setAttribute("aria-hidden","true");
document.documentElement.appendChild(layerEl);
}
if(!frameEl&&typeof document!=="undefined"){
frameEl=document.createElement("div");
frameEl.id=REF_CHROME_ID;
frameEl.dataset.dshRedlineIgnore="1";
frameEl.setAttribute("aria-hidden","true");
frameEl.addEventListener("pointerdown",startMoveDrag);
document.documentElement.appendChild(frameEl);
}
}
function removeLightLayer(){
if(layerEl){
layerEl.remove();
layerEl=null;
}
if(frameEl){
frameEl.remove();
frameEl=null;
}
if(layerStyleEl){
layerStyleEl.remove();
layerStyleEl=null;
}
imgEl=null;
coordEl=null;
splitLineEl=null;
handleEls=[];
}
function syncStoreMeta(){
store.setState({
referenceActive:Boolean(ref),
referenceLocked:Boolean(ref&&ref.locked),
referenceVisible:Boolean(ref?ref.visible:true),
referenceMeta:ref
?{
name:ref.name,
naturalWidth:ref.naturalWidth,
naturalHeight:ref.naturalHeight,
scale:ref.scale,
opacity:ref.opacity,
blendMode:ref.blendMode,
locked:ref.locked,
visible:ref.visible,
}
:null,
});
}
function schedulePersist(){
if(persistTimer)clearTimeout(persistTimer);
if(!ref)return;
const snapshot={...ref};
persistTimer=setTimeout(()=>{
persistTimer=null;
void persistence.save(pageUrl(),snapshot);
},180);
}
function updateStageTransform(){
if(!ref||!layerEl||!frameEl||!imgEl)return;
const scroll=currentScroll();
const rect=referenceViewportRect(ref,scroll);
const display=ref.visible?"block":"none";
const xform=`translate3d(${rect.left}px, ${rect.top}px, 0)`;
const blend=normalizeBlendMode(ref.blendMode);
layerEl.style.display=display;
layerEl.style.transform=xform;
layerEl.style.width=`${rect.width}px`;
layerEl.style.height=`${rect.height}px`;
layerEl.style.mixBlendMode=blend;
frameEl.style.display=display;
frameEl.style.transform=xform;
frameEl.style.width=`${rect.width}px`;
frameEl.style.height=`${rect.height}px`;
frameEl.classList.toggle("is-unlocked",!ref.locked&&ref.visible);
imgEl.style.opacity=String(clampRefOpacity(ref.opacity));
imgEl.style.filter=ref.invert?"invert(1)":"";
imgEl.style.clipPath=ref.splitEnabled
?`inset(0 ${Math.max(0,100-clampSplitPos(ref.splitPos))}% 0 0)`
:"";
if(coordEl){
coordEl.style.display=!ref.locked&&ref.visible?"block":"none";
coordEl.textContent=`X ${Math.round(ref.x)} · Y ${Math.round(ref.y)} · ${Math.round(ref.scale*100)}%`;
}
for(const h of handleEls){
h.style.display=!ref.locked&&ref.visible?"block":"none";
}
if(splitLineEl){
splitLineEl.style.display=ref.splitEnabled&&ref.visible?"block":"none";
splitLineEl.style.left=`${clampSplitPos(ref.splitPos)}%`;
}
}
function mountStage(){
if(!ref){
if(layerEl){
layerEl.innerHTML="";
layerEl.style.display="none";
}
if(frameEl){
frameEl.innerHTML="";
frameEl.style.display="none";
frameEl.classList.remove("is-unlocked","is-dragging");
}
imgEl=null;
coordEl=null;
splitLineEl=null;
handleEls=[];
return;
}
ensureLightLayer();
if(!imgEl||imgEl.src!==ref.dataUrl){
layerEl.innerHTML="";
frameEl.innerHTML="";
imgEl=document.createElement("img");
imgEl.className="dsh-ref-img";
imgEl.alt=ref.name||"Reference mockup";
imgEl.draggable=false;
imgEl.src=ref.dataUrl;
layerEl.appendChild(imgEl);
coordEl=document.createElement("div");
coordEl.className="dsh-ref-coord";
frameEl.appendChild(coordEl);
handleEls=["nw","ne","sw","se"].map((corner)=>{
const h=document.createElement("div");
h.className="dsh-ref-handle";
h.dataset.corner=corner;
h.addEventListener("pointerdown",(ev)=>startCornerResize(ev,corner));
frameEl.appendChild(h);
return h;
});
splitLineEl=document.createElement("div");
splitLineEl.className="dsh-ref-split-line";
const knob=document.createElement("div");
knob.className="dsh-ref-split-knob";
knob.textContent="⇄";
splitLineEl.appendChild(knob);
splitLineEl.addEventListener("pointerdown",startSplitDrag);
frameEl.appendChild(splitLineEl);
}
updateStageTransform();
}
function startMoveDrag(ev){
if(!ref||ref.locked||!ref.visible)return;
if(ev.button!==0)return;
if(ev.target.classList.contains("dsh-ref-handle")||ev.target.closest(".dsh-ref-split-line"))return;
ev.preventDefault();
ev.stopPropagation();
activeDrag={
type:"move",
startX:ev.clientX,
startY:ev.clientY,
origX:ref.x,
origY:ref.y,
};
frameEl?.classList.add("is-dragging");
window.addEventListener("pointermove",onStagePointerMove,true);
window.addEventListener("pointerup",onStagePointerUp,true);
}
function startCornerResize(ev,corner){
if(!ref||ref.locked||!ref.visible)return;
if(ev.button!==0)return;
ev.preventDefault();
ev.stopPropagation();
const disp=referenceDisplaySize(ref);
activeDrag={
type:"resize",
corner,
startX:ev.clientX,
startY:ev.clientY,
origX:ref.x,
origY:ref.y,
origW:disp.width,
origH:disp.height,
natW:ref.naturalWidth,
natH:ref.naturalHeight,
};
window.addEventListener("pointermove",onStagePointerMove,true);
window.addEventListener("pointerup",onStagePointerUp,true);
}
function startSplitDrag(ev){
if(!ref||!ref.splitEnabled||!ref.visible)return;
if(ev.button!==0)return;
ev.preventDefault();
ev.stopPropagation();
activeDrag={type:"split"};
window.addEventListener("pointermove",onStagePointerMove,true);
window.addEventListener("pointerup",onStagePointerUp,true);
}
function onStagePointerMove(ev){
if(!activeDrag||!ref)return;
if(activeDrag.type==="move"){
const dx=ev.clientX-activeDrag.startX;
const dy=ev.clientY-activeDrag.startY;
ref={
...ref,
x:Math.round(activeDrag.origX+dx),
y:Math.round(activeDrag.origY+dy),
};
updateStageTransform();
syncPanelInPlace();
}else if(activeDrag.type==="resize"){
const dx=ev.clientX-activeDrag.startX;
const isLeft=activeDrag.corner==="nw"||activeDrag.corner==="sw";
const isTop=activeDrag.corner==="nw"||activeDrag.corner==="ne";
const nextW=Math.max(40,activeDrag.origW+(isLeft?-dx:dx));
const nextScale=clampRefScale(nextW/activeDrag.natW);
const actualW=Math.round(activeDrag.natW*nextScale);
const actualH=Math.round(activeDrag.natH*nextScale);
ref={
...ref,
scale:nextScale,
x:isLeft?Math.round(activeDrag.origX+(activeDrag.origW-actualW)):activeDrag.origX,
y:isTop?Math.round(activeDrag.origY+(activeDrag.origH-actualH)):activeDrag.origY,
};
updateStageTransform();
syncPanelInPlace();
}else if(activeDrag.type==="split"){
const vp=referenceViewportRect(ref,currentScroll());
if(vp.width>0){
const pct=((ev.clientX-vp.left)/vp.width)*100;
ref={...ref,splitPos:clampSplitPos(pct)};
updateStageTransform();
syncPanelInPlace();
}
}
}
function onStagePointerUp(){
if(!activeDrag)return;
activeDrag=null;
frameEl?.classList.remove("is-dragging");
window.removeEventListener("pointermove",onStagePointerMove,true);
window.removeEventListener("pointerup",onStagePointerUp,true);
syncStoreMeta();
schedulePersist();
}
function applyPatch(patch,{rebuildPanel=false}={}){
if(!ref)return;
ref=createReferenceState({...ref,...patch});
mountStage();
syncStoreMeta();
schedulePersist();
if(rebuildPanel){
renderPanel();
}else{
syncPanelInPlace();
}
}
async function loadImageObject(decoded,{alignTarget=null,alignMode="match-width",selector=""}={}){
if(!decoded||!decoded.dataUrl){
toasts?.show(t("refInvalidImage","Could not read image — paste or drop a PNG, JPEG, WebP, or SVG"));
return null;
}
const scroll=currentScroll();
let initialScale=1;
if(!alignTarget&&decoded.naturalWidth>window.innerWidth*0.92){
initialScale=clampRefScale((window.innerWidth*0.85)/decoded.naturalWidth);
}
const dispW=Math.round(decoded.naturalWidth*initialScale);
const defaultX=Math.max(0,Math.round((window.innerWidth-dispW)/2)+scroll.x);
const defaultY=Math.round(scroll.y+72);
let nextRef=createReferenceState({
name:decoded.name,
dataUrl:decoded.dataUrl,
thumbUrl:decoded.thumbUrl||decoded.dataUrl,
naturalWidth:decoded.naturalWidth,
naturalHeight:decoded.naturalHeight,
x:defaultX,
y:defaultY,
scale:initialScale,
opacity:0.52,
locked:false,
visible:true,
scrollAnchored:true,
blendMode:"normal",
splitEnabled:false,
splitPos:50,
});
if(alignTarget&&typeof alignTarget.getBoundingClientRect==="function"){
const rect=alignTarget.getBoundingClientRect();
nextRef=alignReferenceToRect(nextRef,rect,{
mode:alignMode,
scroll,
selector,
});
}
ref=nextRef;
mountStage();
syncStoreMeta();
void persistence.save(pageUrl(),ref);
store.setState({referenceOpen:true});
renderPanel();
toasts?.show(
t("refLoaded","Reference loaded ({w}×{h}) · Drag or nudge with arrows",{
w:ref.naturalWidth,
h:ref.naturalHeight,
})
);
return ref;
}
async function loadFromFile(file,opts={}){
if(!file)return null;
const decoded=await decodeReferenceImageBlob(file,file.name||"reference-mockup.png");
return loadImageObject(decoded,opts);
}
async function loadFromDataUrl(dataUrl,{name="figma-spec.svg",targetSelector="",alignMode="match-width"}={}){
const decoded=await decodeReferenceDataUrl(dataUrl,name);
let alignTarget=null;
if(targetSelector&&typeof document!=="undefined"){
try{
alignTarget=document.querySelector(targetSelector);
}catch{
}
}
if(alignTarget&&typeof alignTarget.scrollIntoView==="function"){
const r=alignTarget.getBoundingClientRect();
if(r.top<60||r.bottom>window.innerHeight-80){
alignTarget.scrollIntoView({behavior:"instant",block:"center"});
}
}
return loadImageObject(decoded,{alignTarget,alignMode,selector:targetSelector});
}
function alignToElement(targetEl,selector="",mode="match-width"){
if(!ref||!targetEl||typeof targetEl.getBoundingClientRect!=="function")return;
const rect=targetEl.getBoundingClientRect();
ref=alignReferenceToRect(ref,rect,{
mode,
scroll:currentScroll(),
selector,
});
mountStage();
syncStoreMeta();
schedulePersist();
syncPanelInPlace();
toasts?.show(t("refAligned","Mockup aligned to element"));
}
function clearReference(){
ref=null;
mountStage();
syncStoreMeta();
void persistence.remove(pageUrl());
renderPanel();
toasts?.show(t("refRemoved","Reference overlay cleared"));
}
function syncPanelInPlace(){
if(!panelRefs||!ref)return;
const pctOpacity=Math.round(clampRefOpacity(ref.opacity)*100);
const pctScale=Math.round(clampRefScale(ref.scale)*100);
const disp=referenceDisplaySize(ref);
panelRefs.opacityVal.textContent=`${pctOpacity}%`;
panelRefs.opacityRange.value=String(pctOpacity);
panelRefs.scaleVal.textContent=`${pctScale}%`;
panelRefs.scaleRange.value=String(pctScale);
panelRefs.sizeReadout.textContent=`${disp.width}×${disp.height}`;
if(document.activeElement!==panelRefs.xInput){
panelRefs.xInput.value=String(Math.round(ref.x));
}
if(document.activeElement!==panelRefs.yInput){
panelRefs.yInput.value=String(Math.round(ref.y));
}
panelRefs.lockBtn.classList.toggle("is-locked",ref.locked);
panelRefs.lockBtn.setAttribute("aria-pressed",String(Boolean(ref.locked)));
clear(panelRefs.lockIconSlot);
panelRefs.lockIconSlot.appendChild(svgIcon(ref.locked?"lock":"unlock",13));
panelRefs.lockText.textContent=ref.locked
?t("refLocked","Locked (Click-Through)")
:t("refUnlocked","Unlocked (Move / Scale)");
panelRefs.visBtn.setAttribute("aria-pressed",String(Boolean(ref.visible)));
clear(panelRefs.visBtn);
panelRefs.visBtn.appendChild(svgIcon(ref.visible?"eye":"eyeOff",14));
for(const item of panelRefs.blendBtns){
const active=ref.blendMode===item.mode;
item.btn.classList.toggle("is-active",active);
item.btn.setAttribute("aria-pressed",String(active));
}
panelRefs.splitToggle.classList.toggle("is-active",ref.splitEnabled);
panelRefs.splitToggle.setAttribute("aria-pressed",String(Boolean(ref.splitEnabled)));
panelRefs.splitRow.style.display=ref.splitEnabled?"flex":"none";
panelRefs.splitVal.textContent=`${Math.round(ref.splitPos)}%`;
panelRefs.splitRange.value=String(Math.round(ref.splitPos));
panelRefs.anchorBtn.classList.toggle("is-active",!ref.scrollAnchored);
panelRefs.anchorBtn.textContent=ref.scrollAnchored
?t("refAnchorScroll","Scroll-Anchored")
:t("refAnchorFixed","Viewport-Fixed");
}
function closePanel(){
if(cleanupDrag){
cleanupDrag();
cleanupDrag=null;
}
if(panel){
panel.remove();
panel=null;
}
panelRefs=null;
}
function ensureFileInput(){
if(!fileInput){
fileInput=el("input",{
type:"file",
accept:"image/png,image/jpeg,image/webp,image/svg+xml,image/gif",
style:{display:"none"},
});
fileInput.addEventListener("change",()=>{
const file=fileInput.files?.[0];
fileInput.value="";
if(file)void loadFromFile(file);
});
root.appendChild(fileInput);
}
return fileInput;
}
function renderPanel(){
const state=store.getState();
if(!state.referenceOpen||state.minimized){
closePanel();
return;
}
const prevLeft=panel?panel.style.left:"";
const prevTop=panel?panel.style.top:"";
closePanel();
panel=el("section",{
class:"rl-card rl-ref-panel",
role:"dialog",
"aria-label":t("refTitle","Reference Overlay"),
});
const head=el("div",{class:"rl-pop-head"},[
el("div",{class:"rl-pop-title-wrap"},[
el("div",{class:"rl-pop-title",text:t("refTitle","Reference Overlay")}),
el("div",{
class:"rl-pop-sub",
text:ref
?`${ref.name} · ${ref.naturalWidth}×${ref.naturalHeight}`
:t("refSubtitle","Onion-Skin · Figma / Design Mockup"),
}),
]),
el("div",{class:"rl-pop-actions"},[
el(
"button",
{
class:"rl-icon-btn",
type:"button",
title:t("close","Close"),
"aria-label":t("close","Close"),
onClick:()=>store.setState({referenceOpen:false}),
},
[svgIcon("close",15)]
),
]),
]);
const body=el("div",{class:"rl-pop-body rl-ref-body"});
if(!ref){
const dropZone=el(
"button",
{
class:"rl-ref-dropzone",
type:"button",
onClick:()=>ensureFileInput().click(),
},
[
el("span",{class:"rl-ref-drop-icon"},[svgIcon("upload",20)]),
el("strong",{text:t("refDropTitle","Paste (Ctrl+V), drop, or choose mockup")}),
el("span",{
class:"rl-ref-drop-hint",
text:t("refDropHint","PNG, WebP, JPEG or SVG · Align pixel-by-pixel over the live page"),
}),
]
);
body.appendChild(dropZone);
const hostSamples=Array.isArray(window.__LR_REFERENCE_SAMPLES__)?window.__LR_REFERENCE_SAMPLES__:[];
if(hostSamples.length>0){
const samplesWrap=el("div",{class:"rl-ref-samples"},[
el("div",{class:"rl-ref-samples-label",text:t("refSamplesLabel","Quick demo Figma specs")}),
el(
"div",
{class:"rl-ref-samples-list"},
hostSamples.slice(0,3).map((sample)=>
el(
"button",
{
class:"rl-btn is-sm rl-ref-sample-btn",
type:"button",
onClick:()=>
void loadFromDataUrl(sample.dataUrl,{
name:sample.name||"figma-spec.svg",
targetSelector:sample.targetSelector||"",
alignMode:sample.alignMode||"match-width",
}),
},
[svgIcon("layers",13),el("span",{text:sample.label||sample.name})]
)
)
),
]);
body.appendChild(samplesWrap);
}
}else{
const visBtn=el(
"button",
{
class:"rl-icon-btn",
type:"button",
title:t("refToggleVis","Show / hide mockup"),
"aria-label":t("refToggleVis","Show / hide mockup"),
onClick:()=>applyPatch({visible:!ref.visible}),
},
[svgIcon(ref.visible?"eye":"eyeOff",14)]
);
const replaceBtn=el(
"button",
{
class:"rl-icon-btn",
type:"button",
title:t("refReplace","Replace image"),
"aria-label":t("refReplace","Replace image"),
onClick:()=>ensureFileInput().click(),
},
[svgIcon("upload",14)]
);
const removeBtn=el(
"button",
{
class:"rl-icon-btn",
type:"button",
title:t("refRemove","Remove mockup"),
"aria-label":t("refRemove","Remove mockup"),
style:{color:"var(--rl-danger)"},
onClick:clearReference,
},
[svgIcon("trash",14)]
);
const sizeReadout=el("span",{class:"rl-mono rl-ref-size-readout"});
const assetBar=el("div",{class:"rl-ref-asset-bar"},[
el("img",{
class:"rl-ref-thumb",
src:ref.thumbUrl||ref.dataUrl,
alt:ref.name,
}),
el("div",{class:"rl-ref-asset-info"},[
el("div",{class:"rl-ref-asset-name",title:ref.name,text:ref.name}),
sizeReadout,
]),
el("div",{class:"rl-ref-asset-actions"},[visBtn,replaceBtn,removeBtn]),
]);
const lockIconSlot=el("span",{class:"rl-ref-btn-icon"});
const lockText=el("span");
const lockBtn=el(
"button",
{
class:"rl-btn is-sm rl-ref-lock-btn",
type:"button",
onClick:()=>applyPatch({locked:!ref.locked}),
},
[lockIconSlot,lockText]
);
const annotateBtn=el(
"button",
{
class:"rl-btn is-primary is-sm rl-ref-annotate-btn",
type:"button",
onClick:()=>{
if(!ref.locked)applyPatch({locked:true});
actions.startReferenceDivergencePin();
},
},
[svgIcon("comment",13),el("span",{text:t("refAnnotate","Annotate Divergence")})]
);
const primaryActions=el("div",{class:"rl-ref-primary-row"},[lockBtn,annotateBtn]);
const opacityVal=el("span",{class:"rl-mono rl-ref-val"});
const opacityRange=el("input",{
class:"rl-range rl-ref-range",
type:"range",
min:"0",
max:"100",
step:"1",
"aria-label":t("refOpacity","Opacity"),
});
opacityRange.addEventListener("input",()=>{
applyPatch({opacity:Number(opacityRange.value)/100});
});
const opacityBlock=el("div",{class:"rl-ref-ctrl"},[
el("div",{class:"rl-ref-ctrl-head"},[
el("span",{text:t("refOpacity","Opacity")}),
el("div",{class:"rl-ref-quick-chips"},[
...[25,50,75,100].map((v)=>
el("button",{
class:"rl-ref-mini-btn",
type:"button",
text:`${v}%`,
onClick:()=>applyPatch({opacity:v/100}),
})
),
opacityVal,
]),
]),
opacityRange,
]);
const scaleVal=el("span",{class:"rl-mono rl-ref-val"});
const scaleRange=el("input",{
class:"rl-range rl-ref-range",
type:"range",
min:"10",
max:"250",
step:"1",
"aria-label":t("refScale","Scale"),
});
scaleRange.addEventListener("input",()=>{
applyPatch({scale:Number(scaleRange.value)/100});
});
const scaleBlock=el("div",{class:"rl-ref-ctrl"},[
el("div",{class:"rl-ref-ctrl-head"},[
el("span",{text:t("refScale","Scale")}),
el("div",{class:"rl-ref-quick-chips"},[
...REF_SCALE_PRESETS.map((preset)=>
el("button",{
class:"rl-ref-mini-btn",
type:"button",
text:preset.label,
onClick:()=>applyPatch({scale:preset.scale}),
})
),
el("button",{
class:"rl-ref-mini-btn",
type:"button",
text:t("refFitWidth","Fit"),
onClick:()=>{
const s=clampRefScale(window.innerWidth/Math.max(1,ref.naturalWidth));
const scroll=currentScroll();
applyPatch({scale:s,x:ref.scrollAnchored?scroll.x:0});
},
}),
scaleVal,
]),
]),
scaleRange,
]);
const blendDefs=[
{mode:"normal",label:t("refModeOnion","Onion")},
{mode:"difference",label:t("refModeDiff","Diff")},
{mode:"multiply",label:t("refModeMultiply","Multiply")},
];
const blendBtns=blendDefs.map((def)=>{
const btn=el("button",{
class:"rl-seg-btn",
type:"button",
text:def.label,
onClick:()=>applyPatch({blendMode:def.mode}),
});
return{mode:def.mode,btn};
});
const splitToggle=el(
"button",
{
class:"rl-btn is-sm rl-ref-split-btn",
type:"button",
onClick:()=>applyPatch({splitEnabled:!ref.splitEnabled}),
},
[svgIcon("compare",12),el("span",{text:t("refSplit","Split")})]
);
const splitVal=el("span",{class:"rl-mono rl-ref-val"});
const splitRange=el("input",{
class:"rl-range rl-ref-range",
type:"range",
min:"2",
max:"98",
step:"1",
"aria-label":t("refSplitPos","Split position"),
});
splitRange.addEventListener("input",()=>{
applyPatch({splitPos:Number(splitRange.value)});
});
const splitRow=el("div",{class:"rl-ref-split-row"},[
el("span",{class:"rl-ref-split-label",text:t("refSplitCurtain","Curtain")}),
splitRange,
splitVal,
]);
const compareBlock=el("div",{class:"rl-ref-ctrl"},[
el("div",{class:"rl-ref-compare-row"},[
el(
"div",
{class:"rl-seg-sm",role:"group","aria-label":t("refBlendAria","Comparison blend mode")},
blendBtns.map((b)=>b.btn)
),
splitToggle,
]),
splitRow,
]);
const xInput=el("input",{
class:"rl-ref-num-input",
type:"number",
step:"1",
"aria-label":"X",
});
const yInput=el("input",{
class:"rl-ref-num-input",
type:"number",
step:"1",
"aria-label":"Y",
});
xInput.addEventListener("change",()=>{
const val=Number(xInput.value);
if(Number.isFinite(val))applyPatch({x:Math.round(val)});
});
yInput.addEventListener("change",()=>{
const val=Number(yInput.value);
if(Number.isFinite(val))applyPatch({y:Math.round(val)});
});
const anchorBtn=el("button",{
class:"rl-btn is-sm rl-ref-anchor-btn",
type:"button",
onClick:()=>{
ref=convertAnchorMode(ref,!ref.scrollAnchored,currentScroll());
mountStage();
syncStoreMeta();
schedulePersist();
syncPanelInPlace();
},
});
const snapBtn=el(
"button",
{
class:"rl-btn is-sm",
type:"button",
title:t("refSnapTitle","Click any page element to align the mockup over it"),
onClick:()=>actions.startReferenceSnapPick(),
},
[svgIcon("focus",13),el("span",{text:t("refSnapElement","Snap to Element")})]
);
const resetBtn=el("button",{
class:"rl-btn is-ghost is-sm",
type:"button",
text:t("reset","Reset"),
onClick:()=>{
const scroll=currentScroll();
applyPatch({
x:scroll.x,
y:scroll.y+72,
scale:1,
opacity:0.52,
blendMode:"normal",
splitEnabled:false,
splitPos:50,
locked:false,
visible:true,
});
},
});
const posBlock=el("div",{class:"rl-ref-pos-block"},[
el("div",{class:"rl-ref-xy-row"},[
el("label",{class:"rl-ref-xy-field"},[el("span",{text:"X"}),xInput]),
el("label",{class:"rl-ref-xy-field"},[el("span",{text:"Y"}),yInput]),
anchorBtn,
]),
el("div",{class:"rl-ref-util-row"},[snapBtn,resetBtn]),
el("div",{
class:"rl-ref-nudge-hint",
text:t("refNudgeHint","Arrows nudge 1px · Shift+Arrows 10px when unlocked"),
}),
]);
body.appendChild(assetBar);
body.appendChild(primaryActions);
body.appendChild(opacityBlock);
body.appendChild(scaleBlock);
body.appendChild(compareBlock);
body.appendChild(posBlock);
panelRefs={
sizeReadout,
opacityVal,
opacityRange,
scaleVal,
scaleRange,
xInput,
yInput,
lockBtn,
lockIconSlot,
lockText,
visBtn,
blendBtns,
splitToggle,
splitRow,
splitVal,
splitRange,
anchorBtn,
};
}
panel.appendChild(head);
panel.appendChild(body);
root.appendChild(panel);
const panelW=Math.min(340,Math.max(280,window.innerWidth-24));
const defaultTop=window.innerWidth<=520?14:72;
const maxH=Math.min(580,Math.max(280,window.innerHeight-defaultTop-92));
panel.style.maxHeight=`${Math.round(maxH)}px`;
if(prevLeft&&prevTop){
panel.style.left=prevLeft;
panel.style.top=prevTop;
}else{
panel.style.left=`${Math.max(12,window.innerWidth-panelW-16)}px`;
panel.style.top=`${defaultTop}px`;
}
cleanupDrag=makeDraggable(panel,head);
if(ref)syncPanelInPlace();
}
function showDropBanner(show){
if(show){
if(!dropBanner){
dropBanner=el("div",{class:"rl-ref-drop-overlay"},[
el("div",{class:"rl-ref-drop-callout"},[
svgIcon("upload",22),
el("span",{text:t("refDropActive","Drop design mockup to mount Onion-Skin overlay")}),
]),
]);
root.appendChild(dropBanner);
}
}else if(dropBanner){
dropBanner.remove();
dropBanner=null;
}
}
function onScrollOrResize(){
if(!ref||!ref.visible)return;
if(rafScrollId)return;
rafScrollId=requestAnimationFrame(()=>{
rafScrollId=0;
updateStageTransform();
});
}
function onPaste(ev){
const state=store.getState();
if(!state.referenceOpen||state.minimized)return;
if(isEditableEventTarget(ev))return;
const items=ev.clipboardData?.items;
if(!items)return;
for(const item of Array.from(items)){
if(item.type&&item.type.startsWith("image/")){
const blob=item.getAsFile();
if(!blob)continue;
ev.preventDefault();
void loadFromFile(blob);
return;
}
}
}
let dragDepth=0;
function hasImageFileDrag(ev){
const types=ev.dataTransfer?.types;
return Boolean(types&&Array.from(types).includes("Files"));
}
function onDragEnter(ev){
const state=store.getState();
if(!state.referenceOpen||state.minimized||!hasImageFileDrag(ev))return;
dragDepth+=1;
showDropBanner(true);
}
function onDragOver(ev){
const state=store.getState();
if(!state.referenceOpen||state.minimized||!hasImageFileDrag(ev))return;
ev.preventDefault();
}
function onDragLeave(ev){
const state=store.getState();
if(!state.referenceOpen||!hasImageFileDrag(ev))return;
dragDepth=Math.max(0,dragDepth-1);
if(dragDepth===0)showDropBanner(false);
}
function onDrop(ev){
const state=store.getState();
dragDepth=0;
showDropBanner(false);
if(!state.referenceOpen||state.minimized)return;
const files=ev.dataTransfer?.files;
if(!files||!files.length)return;
const imageFile=Array.from(files).find((f)=>f.type&&f.type.startsWith("image/"));
if(!imageFile)return;
ev.preventDefault();
void loadFromFile(imageFile);
}
function onKeyDown(ev){
const state=store.getState();
if(!ref||!ref.visible||ref.locked||state.minimized)return;
if(isEditableEventTarget(ev))return;
if(ev.metaKey||ev.ctrlKey||ev.altKey)return;
const step=ev.shiftKey?10:1;
let dx=0;
let dy=0;
if(ev.key==="ArrowLeft")dx=-step;
else if(ev.key==="ArrowRight")dx=step;
else if(ev.key==="ArrowUp")dy=-step;
else if(ev.key==="ArrowDown")dy=step;
else return;
ev.preventDefault();
ref=nudgeReference(ref,dx,dy);
updateStageTransform();
syncPanelInPlace();
schedulePersist();
}
async function hydrate(){
const saved=await persistence.load(pageUrl());
if(saved&&saved.dataUrl){
ref=saved;
mountStage();
syncStoreMeta();
if(store.getState().referenceOpen)renderPanel();
}
}
const unsub=store.subscribe((state,changed)=>{
if(changed.includes("referenceOpen")||changed.includes("minimized")){
if(state.minimized&&layerEl){
layerEl.style.display="none";
}else if(layerEl){
layerEl.style.display="";
}
renderPanel();
}
});
window.addEventListener("scroll",onScrollOrResize,{passive:true});
window.addEventListener("resize",onScrollOrResize,{passive:true});
window.addEventListener("paste",onPaste);
window.addEventListener("dragenter",onDragEnter);
window.addEventListener("dragover",onDragOver);
window.addEventListener("dragleave",onDragLeave);
window.addEventListener("drop",onDrop);
window.addEventListener("keydown",onKeyDown,true);
if(store.getState().referenceOpen&&!store.getState().minimized){
renderPanel();
}
return{
hydrate,
open:()=>{
if(store.getState().referenceOpen){
if(!panel&&!store.getState().minimized)renderPanel();
}else{
store.setState({referenceOpen:true});
}
},
close:()=>store.setState({referenceOpen:false}),
toggle:()=>store.setState({referenceOpen:!store.getState().referenceOpen}),
isOpen:()=>Boolean(panel),
hasReference:()=>Boolean(ref),
getReference:()=>ref,
getAnnotationMetaForElement:(targetEl)=>{
if(!ref||!ref.visible)return null;
const rect=targetEl&&typeof targetEl.getBoundingClientRect==="function"
?targetEl.getBoundingClientRect()
:null;
return buildReferenceAnnotationMeta(ref,rect,currentScroll());
},
loadFromFile,
loadFromDataUrl,
alignToElement,
setLocked:(locked)=>applyPatch({locked:Boolean(locked)}),
setOpacity:(opacity)=>applyPatch({opacity}),
setScale:(scale)=>applyPatch({scale}),
setBlendMode:(blendMode)=>applyPatch({blendMode}),
setSplit:(enabled,splitPos)=>
applyPatch({
splitEnabled:Boolean(enabled),
...(splitPos!==undefined?{splitPos}:{}),
}),
clear:clearReference,
refresh:()=>{
mountStage();
if(panel)renderPanel();
},
destroy(){
unsub();
if(persistTimer)clearTimeout(persistTimer);
if(rafScrollId)cancelAnimationFrame(rafScrollId);
onStagePointerUp();
closePanel();
showDropBanner(false);
if(fileInput){
fileInput.remove();
fileInput=null;
}
removeLightLayer();
window.removeEventListener("scroll",onScrollOrResize);
window.removeEventListener("resize",onScrollOrResize);
window.removeEventListener("paste",onPaste);
window.removeEventListener("dragenter",onDragEnter);
window.removeEventListener("dragover",onDragOver);
window.removeEventListener("dragleave",onDragLeave);
window.removeEventListener("drop",onDrop);
window.removeEventListener("keydown",onKeyDown,true);
},
};
}
exports.createReferenceOverlay=createReferenceOverlay;
};
const __rt=globalThis.__LR_RUNTIME__;
if(__rt&&typeof __rt.register==="function"){
__rt.register("reference",__mods,{css:".rl-ref-panel{width:min(340px,calc(100vw - 24px));z-index:66}.rl-ref-body{display:flex;flex-direction:column;gap:10px}.rl-ref-dropzone{width:100%;padding:20px 14px;border-radius:10px;border:1.5px dashed var(--rl-border-strong);background:var(--rl-recessed);color:var(--rl-text);display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px;cursor:pointer;transition:border-color 140ms var(--rl-ease),background 140ms var(--rl-ease)}.rl-ref-dropzone:hover{border-color:var(--rl-ink);background:var(--rl-surface)}.rl-ref-drop-icon{width:36px;height:36px;border-radius:10px;background:var(--rl-ink-soft);color:var(--rl-ink);display:grid;place-items:center}.rl-ref-dropzone strong{font-size:12.5px;font-weight:600;color:var(--rl-text)}.rl-ref-drop-hint{font-size:11px;color:var(--rl-text-muted);line-height:1.4}.rl-ref-samples{display:flex;flex-direction:column;gap:6px;padding-top:4px;border-top:1px solid var(--rl-border)}.rl-ref-samples-label{font-size:11px;font-weight:600;color:var(--rl-text-dim)}.rl-ref-samples-list{display:flex;flex-direction:column;gap:5px}.rl-ref-sample-btn{justify-content:flex-start;width:100%}.rl-ref-asset-bar{display:flex;align-items:center;gap:9px;padding:7px 8px;border-radius:9px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-ref-thumb{width:44px;height:32px;border-radius:6px;object-fit:cover;border:1px solid var(--rl-border);background:#0a0c10;flex-shrink:0}.rl-ref-asset-info{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}.rl-ref-asset-name{font-size:12px;font-weight:600;color:var(--rl-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-ref-size-readout{font-size:10.5px;color:var(--rl-text-muted);font-variant-numeric:tabular-nums}.rl-ref-asset-actions{display:inline-flex;align-items:center;gap:2px;flex-shrink:0}.rl-ref-primary-row{display:grid;grid-template-columns:1fr;gap:6px}.rl-ref-lock-btn,.rl-ref-annotate-btn{width:100%;justify-content:center;padding:0 11px;font-size:12px;white-space:nowrap}.rl-ref-btn-icon{display:inline-flex;align-items:center;flex-shrink:0}.rl-ref-lock-btn.is-locked{background:rgba(16,185,129,0.16);border-color:rgba(16,185,129,0.42);color:var(--rl-emerald)}.rl-ref-ctrl{display:flex;flex-direction:column;gap:5px}.rl-ref-ctrl-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11.5px;font-weight:600;color:var(--rl-text-dim)}.rl-ref-quick-chips{display:inline-flex;align-items:center;gap:3px}.rl-ref-mini-btn{height:20px;padding:0 5px;border-radius:5px;background:var(--rl-surface);border:1px solid var(--rl-border);font-family:var(--rl-font-mono);font-size:10px;font-weight:600;color:var(--rl-text-dim);transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-ref-mini-btn:hover{background:var(--rl-surface-hover);border-color:var(--rl-border-strong);color:var(--rl-text)}.rl-ref-val{min-width:34px;text-align:right;font-size:11px;font-weight:600;color:var(--rl-text);font-variant-numeric:tabular-nums}.rl-ref-range{width:100%;accent-color:var(--rl-ink);cursor:pointer}.rl-ref-compare-row{display:flex;align-items:center;justify-content:space-between;gap:6px}.rl-ref-split-btn.is-active,.rl-ref-anchor-btn.is-active{background:var(--rl-surface-hover);border-color:var(--rl-ink);color:var(--rl-text)}.rl-ref-split-row{display:flex;align-items:center;gap:8px;padding-top:2px}.rl-ref-split-label{font-size:11px;color:var(--rl-text-muted);white-space:nowrap}.rl-ref-pos-block{display:flex;flex-direction:column;gap:6px;padding-top:6px;border-top:1px solid var(--rl-border)}.rl-ref-xy-row{display:grid;grid-template-columns:1fr 1fr auto;gap:6px;align-items:center}.rl-ref-xy-field{display:flex;align-items:center;gap:5px;height:28px;padding:0 7px;border-radius:7px;background:var(--rl-recessed);border:1px solid var(--rl-border);font-family:var(--rl-font-mono);font-size:11px;color:var(--rl-text-muted)}.rl-ref-num-input{width:100%;min-width:0;background:transparent;border:0;outline:none;color:var(--rl-text);font-family:var(--rl-font-mono);font-size:11.5px;font-variant-numeric:tabular-nums}.rl-ref-util-row{display:flex;align-items:center;justify-content:space-between;gap:6px}.rl-ref-nudge-hint{font-size:10.5px;color:var(--rl-text-muted)}.rl-ref-drop-overlay{position:fixed;inset:14px;z-index:95;border-radius:16px;border:2px dashed var(--rl-ink);background:rgba(15,17,23,0.72);backdrop-filter:blur(8px);display:grid;place-items:center;pointer-events:none}.rl-ref-drop-callout{display:inline-flex;align-items:center;gap:10px;padding:12px 18px;border-radius:12px;background:var(--rl-bg-solid);border:1px solid var(--rl-border-strong);color:var(--rl-text);font-size:13.5px;font-weight:600;box-shadow:var(--rl-shadow-card)}"});
}else{
(globalThis.__LR_PENDING_CHUNKS__=globalThis.__LR_PENDING_CHUNKS__||[]).push(["reference",__mods,{css:".rl-ref-panel{width:min(340px,calc(100vw - 24px));z-index:66}.rl-ref-body{display:flex;flex-direction:column;gap:10px}.rl-ref-dropzone{width:100%;padding:20px 14px;border-radius:10px;border:1.5px dashed var(--rl-border-strong);background:var(--rl-recessed);color:var(--rl-text);display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px;cursor:pointer;transition:border-color 140ms var(--rl-ease),background 140ms var(--rl-ease)}.rl-ref-dropzone:hover{border-color:var(--rl-ink);background:var(--rl-surface)}.rl-ref-drop-icon{width:36px;height:36px;border-radius:10px;background:var(--rl-ink-soft);color:var(--rl-ink);display:grid;place-items:center}.rl-ref-dropzone strong{font-size:12.5px;font-weight:600;color:var(--rl-text)}.rl-ref-drop-hint{font-size:11px;color:var(--rl-text-muted);line-height:1.4}.rl-ref-samples{display:flex;flex-direction:column;gap:6px;padding-top:4px;border-top:1px solid var(--rl-border)}.rl-ref-samples-label{font-size:11px;font-weight:600;color:var(--rl-text-dim)}.rl-ref-samples-list{display:flex;flex-direction:column;gap:5px}.rl-ref-sample-btn{justify-content:flex-start;width:100%}.rl-ref-asset-bar{display:flex;align-items:center;gap:9px;padding:7px 8px;border-radius:9px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-ref-thumb{width:44px;height:32px;border-radius:6px;object-fit:cover;border:1px solid var(--rl-border);background:#0a0c10;flex-shrink:0}.rl-ref-asset-info{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}.rl-ref-asset-name{font-size:12px;font-weight:600;color:var(--rl-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-ref-size-readout{font-size:10.5px;color:var(--rl-text-muted);font-variant-numeric:tabular-nums}.rl-ref-asset-actions{display:inline-flex;align-items:center;gap:2px;flex-shrink:0}.rl-ref-primary-row{display:grid;grid-template-columns:1fr;gap:6px}.rl-ref-lock-btn,.rl-ref-annotate-btn{width:100%;justify-content:center;padding:0 11px;font-size:12px;white-space:nowrap}.rl-ref-btn-icon{display:inline-flex;align-items:center;flex-shrink:0}.rl-ref-lock-btn.is-locked{background:rgba(16,185,129,0.16);border-color:rgba(16,185,129,0.42);color:var(--rl-emerald)}.rl-ref-ctrl{display:flex;flex-direction:column;gap:5px}.rl-ref-ctrl-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11.5px;font-weight:600;color:var(--rl-text-dim)}.rl-ref-quick-chips{display:inline-flex;align-items:center;gap:3px}.rl-ref-mini-btn{height:20px;padding:0 5px;border-radius:5px;background:var(--rl-surface);border:1px solid var(--rl-border);font-family:var(--rl-font-mono);font-size:10px;font-weight:600;color:var(--rl-text-dim);transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-ref-mini-btn:hover{background:var(--rl-surface-hover);border-color:var(--rl-border-strong);color:var(--rl-text)}.rl-ref-val{min-width:34px;text-align:right;font-size:11px;font-weight:600;color:var(--rl-text);font-variant-numeric:tabular-nums}.rl-ref-range{width:100%;accent-color:var(--rl-ink);cursor:pointer}.rl-ref-compare-row{display:flex;align-items:center;justify-content:space-between;gap:6px}.rl-ref-split-btn.is-active,.rl-ref-anchor-btn.is-active{background:var(--rl-surface-hover);border-color:var(--rl-ink);color:var(--rl-text)}.rl-ref-split-row{display:flex;align-items:center;gap:8px;padding-top:2px}.rl-ref-split-label{font-size:11px;color:var(--rl-text-muted);white-space:nowrap}.rl-ref-pos-block{display:flex;flex-direction:column;gap:6px;padding-top:6px;border-top:1px solid var(--rl-border)}.rl-ref-xy-row{display:grid;grid-template-columns:1fr 1fr auto;gap:6px;align-items:center}.rl-ref-xy-field{display:flex;align-items:center;gap:5px;height:28px;padding:0 7px;border-radius:7px;background:var(--rl-recessed);border:1px solid var(--rl-border);font-family:var(--rl-font-mono);font-size:11px;color:var(--rl-text-muted)}.rl-ref-num-input{width:100%;min-width:0;background:transparent;border:0;outline:none;color:var(--rl-text);font-family:var(--rl-font-mono);font-size:11.5px;font-variant-numeric:tabular-nums}.rl-ref-util-row{display:flex;align-items:center;justify-content:space-between;gap:6px}.rl-ref-nudge-hint{font-size:10.5px;color:var(--rl-text-muted)}.rl-ref-drop-overlay{position:fixed;inset:14px;z-index:95;border-radius:16px;border:2px dashed var(--rl-ink);background:rgba(15,17,23,0.72);backdrop-filter:blur(8px);display:grid;place-items:center;pointer-events:none}.rl-ref-drop-callout{display:inline-flex;align-items:center;gap:10px;padding:12px 18px;border-radius:12px;background:var(--rl-bg-solid);border:1px solid var(--rl-border-strong);color:var(--rl-text);font-size:13.5px;font-weight:600;box-shadow:var(--rl-shadow-card)}"}]);
}
})();
