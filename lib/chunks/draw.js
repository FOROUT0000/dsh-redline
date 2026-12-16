(function(){
"use strict";
const __mods=Object.create(null);
__mods["core/draw-snap.js"]=function(__req,exports){
const SNAP_CANDIDATE_SELECTOR=[
"button",
"a[href]",
"input:not([type=hidden])",
"select",
"textarea",
"img",
"video",
"canvas",
"article",
"section",
"header",
"nav",
"h1",
"h2",
"h3",
"h4",
"h5",
"p",
"code",
"pre",
"table",
"figure",
"[data-testid]",
"[role=button]",
"[role=dialog]",
"[id]",
].join(",");
function collectDomSnapTargets(doc,helpers={}){
if(!doc||!doc.body||typeof doc.body.querySelectorAll!=="function")return[];
const isOverlayNode=helpers.isOverlayNode||(()=>false);
const quickLabel=helpers.quickLabel||((n)=>n.tagName.toLowerCase());
const cssPath=helpers.cssPath||((n)=>n.tagName.toLowerCase());
const scrollX=Number.isFinite(helpers.scrollX)?helpers.scrollX:(typeof window!=="undefined"?window.scrollX||0:0);
const scrollY=Number.isFinite(helpers.scrollY)?helpers.scrollY:(typeof window!=="undefined"?window.scrollY||0:0);
const vpW=Number.isFinite(helpers.viewportWidth)?helpers.viewportWidth:(typeof window!=="undefined"?window.innerWidth||1440:1440);
const vpH=Number.isFinite(helpers.viewportHeight)?helpers.viewportHeight:(typeof window!=="undefined"?window.innerHeight||900:900);
const nodes=doc.body.querySelectorAll(SNAP_CANDIDATE_SELECTOR);
const targets=[];
const seen=new Set();
for(let i=0;i<nodes.length;i+=1){
const node=nodes[i];
if(!node||seen.has(node)||isOverlayNode(node))continue;
seen.add(node);
const rect=node.getBoundingClientRect();
if(rect.width<14||rect.height<14)continue;
if(rect.bottom<-40||rect.top>vpH+40||rect.right<-40||rect.left>vpW+40)continue;
if(rect.width>vpW*0.92&&rect.height>vpH*0.88)continue;
const x=Math.round(rect.left+scrollX);
const y=Math.round(rect.top+scrollY);
const w=Math.round(rect.width);
const h=Math.round(rect.height);
targets.push({
x,
y,
w,
h,
right:x+w,
bottom:y+h,
cx:Math.round(x+w/2),
cy:Math.round(y+h/2),
area:w*h,
label:quickLabel(node),
selector:cssPath(node),
});
}
targets.sort((a,b)=>a.area-b.area);
return targets;
}
function findBestDomSnap(point,targets,options={}){
if(!point||!Array.isArray(targets)||targets.length===0){
return{snapped:false,x:point?.x??0,y:point?.y??0,anchor:null,target:null,guides:[]};
}
const threshold=Number.isFinite(options.threshold)?options.threshold:14;
const px=Number(point.x);
const py=Number(point.y);
let best=null;
for(let i=0;i<targets.length;i+=1){
const t=targets[i];
if(px<t.x-threshold||px>t.right+threshold||py<t.y-threshold||py>t.bottom+threshold){
continue;
}
const anchors=[
{id:"center",x:t.cx,y:t.cy,bias:0},
{id:"top-center",x:t.cx,y:t.y,bias:0.4},
{id:"bottom-center",x:t.cx,y:t.bottom,bias:0.4},
{id:"left-center",x:t.x,y:t.cy,bias:0.4},
{id:"right-center",x:t.right,y:t.cy,bias:0.4},
{id:"top-left",x:t.x,y:t.y,bias:0.8},
{id:"top-right",x:t.right,y:t.y,bias:0.8},
{id:"bottom-left",x:t.x,y:t.bottom,bias:0.8},
{id:"bottom-right",x:t.right,y:t.bottom,bias:0.8},
];
for(let j=0;j<anchors.length;j+=1){
const a=anchors[j];
const dist=Math.hypot(px-a.x,py-a.y);
if(dist<=threshold){
const score=dist+a.bias;
if(!best||score<best.score){
best={
score,
dist,
x:a.x,
y:a.y,
anchor:a.id,
target:t,
};
}
}
}
const inY=py>=t.y&&py<=t.bottom;
const inX=px>=t.x&&px<=t.right;
if(inY){
const dLeft=Math.abs(px-t.x);
if(dLeft<=threshold){
const score=dLeft+4.5;
if(!best||score<best.score){
best={score,dist:dLeft,x:t.x,y:py,anchor:"left-edge",target:t};
}
}
const dRight=Math.abs(px-t.right);
if(dRight<=threshold){
const score=dRight+4.5;
if(!best||score<best.score){
best={score,dist:dRight,x:t.right,y:py,anchor:"right-edge",target:t};
}
}
}
if(inX){
const dTop=Math.abs(py-t.y);
if(dTop<=threshold){
const score=dTop+4.5;
if(!best||score<best.score){
best={score,dist:dTop,x:px,y:t.y,anchor:"top-edge",target:t};
}
}
const dBottom=Math.abs(py-t.bottom);
if(dBottom<=threshold){
const score=dBottom+4.5;
if(!best||score<best.score){
best={score,dist:dBottom,x:px,y:t.bottom,anchor:"bottom-edge",target:t};
}
}
}
}
if(!best){
return{snapped:false,x:px,y:py,anchor:null,target:null,guides:[]};
}
const guides=[];
if(best.anchor==="center"||best.anchor==="top-center"||best.anchor==="bottom-center"){
guides.push({axis:"x",pos:best.target.cx,from:best.target.y-10,to:best.target.bottom+10});
}
if(best.anchor==="center"||best.anchor==="left-center"||best.anchor==="right-center"){
guides.push({axis:"y",pos:best.target.cy,from:best.target.x-10,to:best.target.right+10});
}
return{
snapped:true,
x:best.x,
y:best.y,
anchor:best.anchor,
target:best.target,
guides,
};
}
function findTargetContainingPoint(point,targets){
if(!point||!Array.isArray(targets))return null;
for(let i=0;i<targets.length;i+=1){
const t=targets[i];
if(point.x>=t.x&&point.x<=t.right&&point.y>=t.y&&point.y<=t.bottom){
return t;
}
}
return null;
}
function renderSnapOverlay(ctx,snap){
if(!ctx||!snap||!snap.snapped||!snap.target)return;
const t=snap.target;
ctx.save();
ctx.strokeStyle="rgba(56, 189, 248, 0.85)";
ctx.lineWidth=1.25;
ctx.setLineDash([4,3]);
ctx.strokeRect(t.x-0.5,t.y-0.5,t.w+1,t.h+1);
ctx.setLineDash([]);
if(Array.isArray(snap.guides)&&snap.guides.length>0){
ctx.strokeStyle="rgba(56, 189, 248, 0.55)";
ctx.lineWidth=1;
for(const g of snap.guides){
ctx.beginPath();
if(g.axis==="x"){
ctx.moveTo(g.pos,g.from);
ctx.lineTo(g.pos,g.to);
}else{
ctx.moveTo(g.from,g.pos);
ctx.lineTo(g.to,g.pos);
}
ctx.stroke();
}
}
ctx.save();
ctx.translate(snap.x,snap.y);
ctx.rotate(Math.PI/4);
ctx.fillStyle="#38bdf8";
ctx.strokeStyle="#0b0d12";
ctx.lineWidth=1.6;
ctx.fillRect(-4,-4,8,8);
ctx.strokeRect(-4,-4,8,8);
ctx.restore();
const shortLabel=String(t.label||t.selector||"").slice(0,26);
const anchorText=String(snap.anchor||"").replace("-center","").replace("-edge","");
const badge=shortLabel?`${shortLabel} · ${anchorText}`:anchorText;
if(badge){
ctx.font='600 10.5px "JetBrains Mono", ui-monospace, monospace';
const tw=ctx.measureText(badge).width;
const bx=snap.x+10;
const by=snap.y-24;
ctx.fillStyle="rgba(11, 13, 18, 0.92)";
ctx.strokeStyle="rgba(56, 189, 248, 0.55)";
ctx.lineWidth=1;
ctx.beginPath();
ctx.rect(bx-5,by-3,tw+10,18);
ctx.fill();
ctx.stroke();
ctx.fillStyle="#e0f2fe";
ctx.textAlign="start";
ctx.textBaseline="top";
ctx.fillText(badge,bx,by);
}
ctx.restore();
}
function normalizeRedactionRegions(items,viewport={}){
if(!Array.isArray(items)||!items.length)return[];
const scrollX=Number.isFinite(viewport.scrollX)?viewport.scrollX:0;
const scrollY=Number.isFinite(viewport.scrollY)?viewport.scrollY:0;
const vpW=Number.isFinite(viewport.width)?viewport.width:Infinity;
const vpH=Number.isFinite(viewport.height)?viewport.height:Infinity;
const regions=[];
for(const it of items){
if(!it||it.type!=="redact")continue;
const rawX=it.w>=0?it.x:it.x+it.w;
const rawY=it.h>=0?it.y:it.y+it.h;
const rawW=Math.abs(it.w||0);
const rawH=Math.abs(it.h||0);
if(rawW<4||rawH<4)continue;
const vx=Math.max(0,Math.floor(rawX-scrollX));
const vy=Math.max(0,Math.floor(rawY-scrollY));
const vr=Math.min(vpW,Math.ceil(rawX+rawW-scrollX));
const vb=Math.min(vpH,Math.ceil(rawY+rawH-scrollY));
const vw=Math.round(vr-vx);
const vh=Math.round(vb-vy);
if(vw<4||vh<4)continue;
regions.push({
x:vx,
y:vy,
w:vw,
h:vh,
mode:it.redactMode==="solid"?"solid":"mosaic",
});
}
return regions;
}
function computePixelCellSize(w,h,scale=1){
const s=Number.isFinite(scale)&&scale>0?scale:1;
const minCssDim=Math.min(Math.abs(w||0),Math.abs(h||0))/s;
const cssCell=Math.max(6,Math.min(11,Math.round(minCssDim/3.2)));
return Math.max(5,Math.round(cssCell*s));
}
function renderPixelatedMosaicFromSource(ctx,sourceCanvas,srcRect,dstRect,cellPx){
if(!ctx||!sourceCanvas||!srcRect||!dstRect)return false;
const dw=Math.max(1,Math.round(dstRect.w));
const dh=Math.max(1,Math.round(dstRect.h));
const sw=Math.max(1,srcRect.w);
const sh=Math.max(1,srcRect.h);
const cell=Math.max(4,Math.round(cellPx||8));
const cols=Math.max(2,Math.round(dw/cell));
const rows=Math.max(2,Math.round(dh/cell));
const off=typeof document!=="undefined"?document.createElement("canvas"):null;
if(!off)return false;
off.width=cols;
off.height=rows;
const octx=off.getContext("2d");
if(!octx)return false;
octx.imageSmoothingEnabled=true;
if("imageSmoothingQuality"in octx)octx.imageSmoothingQuality="medium";
octx.drawImage(sourceCanvas,srcRect.x,srcRect.y,sw,sh,0,0,cols,rows);
ctx.save();
ctx.imageSmoothingEnabled=false;
ctx.drawImage(off,0,0,cols,rows,dstRect.x,dstRect.y,dw,dh);
const stepX=dw/cols;
const stepY=dh/rows;
if(stepX>=5&&stepY>=5){
ctx.strokeStyle="rgba(15, 23, 42, 0.08)";
ctx.lineWidth=Math.max(0.75,Math.min(1.5,cell*0.1));
ctx.beginPath();
for(let c=1;c<cols;c+=1){
const gx=dstRect.x+Math.round(c*stepX)+0.5;
ctx.moveTo(gx,dstRect.y);
ctx.lineTo(gx,dstRect.y+dh);
}
for(let r=1;r<rows;r+=1){
const gy=dstRect.y+Math.round(r*stepY)+0.5;
ctx.moveTo(dstRect.x,gy);
ctx.lineTo(dstRect.x+dw,gy);
}
ctx.stroke();
}
ctx.restore();
return true;
}
function parseRgbCss(str,fallback){
if(typeof str!=="string")return fallback;
const m=str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
if(!m)return fallback;
const a=m[4]!==undefined?Number(m[4]):1;
if(!Number.isFinite(a)||a<0.05)return fallback;
return[Math.round(Number(m[1])),Math.round(Number(m[2])),Math.round(Number(m[3]))];
}
function mixRgb(a,b,t){
const k=Math.max(0,Math.min(1,t));
return`rgb(${Math.round(a[0]+(b[0]-a[0])*k)}, ${Math.round(a[1]+(b[1]-a[1])*k)}, ${Math.round(a[2]+(b[2]-a[2])*k)})`;
}
function renderPixelatedFallback(ctx,x,y,w,h,palette=null){
if(!ctx||w<2||h<2)return;
const bg=parseRgbCss(palette?.bg,[242,240,234]);
const ink=parseRgbCss(palette?.ink,[42,46,58]);
const cell=computePixelCellSize(w,h,1);
const cols=Math.max(2,Math.ceil(w/cell));
const rows=Math.max(2,Math.ceil(h/cell));
const tones=[
mixRgb(bg,ink,0.06),
mixRgb(bg,ink,0.16),
mixRgb(bg,ink,0.30),
mixRgb(bg,ink,0.48),
mixRgb(bg,ink,0.22),
];
ctx.save();
for(let r=0;r<rows;r+=1){
const centerRowBoost=rows>=3&&r>0&&r<rows-1?1:0;
for(let c=0;c<cols;c+=1){
const hVal=Math.abs(((r*53+c*29+centerRowBoost*11)^(r*7+c*13)))%tones.length;
const toneIdx=centerRowBoost&&hVal===0?3:hVal;
ctx.fillStyle=tones[toneIdx];
ctx.fillRect(x+c*cell,y+r*cell,cell,cell);
}
}
ctx.strokeStyle="rgba(15, 23, 42, 0.08)";
ctx.lineWidth=0.75;
ctx.beginPath();
for(let c=1;c<cols;c+=1){
const gx=x+c*cell+0.5;
ctx.moveTo(gx,y);
ctx.lineTo(gx,y+h);
}
for(let r=1;r<rows;r+=1){
const gy=y+r*cell+0.5;
ctx.moveTo(x,gy);
ctx.lineTo(x+w,gy);
}
ctx.stroke();
ctx.restore();
}
function applyRedactionsToCanvas(canvas,regions,scale=1){
if(!canvas||!Array.isArray(regions)||!regions.length)return 0;
const ctx=canvas.getContext("2d");
if(!ctx)return 0;
const s=Number.isFinite(scale)&&scale>0?scale:1;
let applied=0;
for(const reg of regions){
const rx=Math.max(0,Math.floor(reg.x*s));
const ry=Math.max(0,Math.floor(reg.y*s));
const rw=Math.min(canvas.width-rx,Math.ceil(reg.w*s));
const rh=Math.min(canvas.height-ry,Math.ceil(reg.h*s));
if(rw<4||rh<4)continue;
ctx.save();
if(reg.mode==="solid"){
ctx.fillStyle="#0e1016";
ctx.fillRect(rx,ry,rw,rh);
ctx.strokeStyle="rgba(255, 255, 255, 0.16)";
ctx.lineWidth=Math.max(1,Math.round(s));
ctx.strokeRect(rx+0.5,ry+0.5,rw-1,rh-1);
if(rw>=54*s&&rh>=18*s){
ctx.fillStyle="rgba(243, 242, 238, 0.55)";
ctx.font=`700 ${Math.max(9,Math.round(10*s))}px "JetBrains Mono", ui-monospace, monospace`;
ctx.textAlign="center";
ctx.textBaseline="middle";
ctx.fillText("REDACTED",rx+rw/2,ry+rh/2);
}
}else{
const cellPx=computePixelCellSize(rw,rh,s);
const rendered=renderPixelatedMosaicFromSource(
ctx,
canvas,
{x:rx,y:ry,w:rw,h:rh},
{x:rx,y:ry,w:rw,h:rh},
cellPx
);
if(!rendered){
renderPixelatedFallback(ctx,rx,ry,rw,rh);
}
ctx.strokeStyle="rgba(15, 23, 42, 0.22)";
ctx.lineWidth=Math.max(1,Math.round(s*0.8));
ctx.strokeRect(rx+0.5,ry+0.5,rw-1,rh-1);
}
ctx.restore();
applied+=1;
}
return applied;
}
function buildSketchPayloadSummary(items=[]){
const list=Array.isArray(items)?items:[];
const stepNotes=[];
let redactionCount=0;
for(const it of list){
if(!it)continue;
if(it.type==="redact"){
redactionCount+=1;
continue;
}
if(it.type==="step"||it.type==="stepArrow"){
const step=Number.isFinite(Number(it.step))?Math.max(1,Math.round(Number(it.step))):stepNotes.length+1;
const note=String(it.note||"").trim();
const selector=String(it.targetSelector||"").trim();
const label=String(it.targetLabel||"").trim();
const anchor=String(it.targetAnchor||"").trim();
stepNotes.push({
id:it.id||"",
type:it.type,
step,
note,
selector,
label,
anchor,
});
}
}
stepNotes.sort((a,b)=>a.step-b.step);
const lines=[];
for(const entry of stepNotes){
const targetPrefix=entry.label||entry.selector?`[${entry.label||entry.selector}] `:"";
const text=entry.note||"(annotated step)";
lines.push(`${entry.step}. ${targetPrefix}${text}`);
}
if(redactionCount>0){
lines.push(
redactionCount===1
?"[Privacy] 1 sensitive region redacted before capture."
:`[Privacy] ${redactionCount} sensitive regions redacted before capture.`
);
}
return{
stepNotes,
redactionCount,
comment:lines.join("\n"),
};
}
exports.collectDomSnapTargets=collectDomSnapTargets;
exports.findBestDomSnap=findBestDomSnap;
exports.findTargetContainingPoint=findTargetContainingPoint;
exports.renderSnapOverlay=renderSnapOverlay;
exports.normalizeRedactionRegions=normalizeRedactionRegions;
exports.computePixelCellSize=computePixelCellSize;
exports.renderPixelatedMosaicFromSource=renderPixelatedMosaicFromSource;
exports.renderPixelatedFallback=renderPixelatedFallback;
exports.applyRedactionsToCanvas=applyRedactionsToCanvas;
exports.buildSketchPayloadSummary=buildSketchPayloadSummary;
};
__mods["core/draw-engine.js"]=function(__req,exports){
const{snapAngle}=__req("core/geometry.js");
const{computePixelCellSize,renderPixelatedMosaicFromSource,renderPixelatedFallback}=__req("core/draw-snap.js");
const SHAPE_DEFS=Object.freeze([
{id:"line",icon:"line",labelKey:"drawLine",fallback:"Line"},
{id:"arrow",icon:"arrow",labelKey:"drawArrow",fallback:"Arrow"},
{id:"stepArrow",icon:"stepArrow",labelKey:"drawStepArrow",fallback:"Numbered arrow"},
{id:"rect",icon:"rect",labelKey:"drawRect",fallback:"Rectangle"},
{id:"ellipse",icon:"ellipse",labelKey:"drawCircle",fallback:"Ellipse"},
{id:"step",icon:"step",labelKey:"drawStep",fallback:"Step badge"},
]);
const DRAW_COLORS=Object.freeze([
{value:"#e11d2e",labelKey:"drawColorRed",name:"Redline"},
{value:"#f59e0b",labelKey:"drawColorAmber",name:"Amber"},
{value:"#10b981",labelKey:"drawColorGreen",name:"Emerald"},
{value:"#3b82f6",labelKey:"drawColorBlue",name:"Cobalt"},
{value:"#a855f7",labelKey:"drawColorPurple",name:"Violet"},
{value:"#f5f4f0",labelKey:"drawColorWhite",name:"Chalk"},
]);
const DRAW_WIDTHS=Object.freeze([
{value:2,labelKey:"drawWidthThin",fallback:"Thin",dot:5},
{value:4,labelKey:"drawWidthMed",fallback:"Medium",dot:8},
{value:7,labelKey:"drawWidthBold",fallback:"Bold",dot:12},
]);
function distToSegment(px,py,x1,y1,x2,y2){
const dx=x2-x1;
const dy=y2-y1;
const lenSq=dx*dx+dy*dy;
if(lenSq===0)return Math.hypot(px-x1,py-y1);
const t=Math.max(0,Math.min(1,((px-x1)*dx+(py-y1)*dy)/lenSq));
return Math.hypot(px-(x1+t*dx),py-(y1+t*dy));
}
function quadPoint(x1,y1,cx,cy,x2,y2,t){
const mt=1-t;
return{
x:mt*mt*x1+2*mt*t*cx+t*t*x2,
y:mt*mt*y1+2*mt*t*cy+t*t*y2,
};
}
function resizeHandleCursor(id){
if(!id)return"default";
if(id==="p1"||id==="p2"||id==="mid"||id==="start"||id==="end"||id==="move"){
return"move";
}
if(id==="n"||id==="s")return"ns-resize";
if(id==="e"||id==="w")return"ew-resize";
if(id==="nw"||id==="se")return"nwse-resize";
if(id==="ne"||id==="sw")return"nesw-resize";
return"pointer";
}
function itemBBox(item){
if(!item)return{x:0,y:0,w:0,h:0};
if(item.type==="stroke"){
const pts=item.points||[];
if(!pts.length)return{x:0,y:0,w:0,h:0};
let minX=Infinity;
let minY=Infinity;
let maxX=-Infinity;
let maxY=-Infinity;
for(const p of pts){
if(p.x<minX)minX=p.x;
if(p.y<minY)minY=p.y;
if(p.x>maxX)maxX=p.x;
if(p.y>maxY)maxY=p.y;
}
return{x:minX,y:minY,w:Math.max(4,maxX-minX),h:Math.max(4,maxY-minY)};
}
if(item.type==="line"||item.type==="arrow"||item.type==="stepArrow"){
const pad=item.type==="stepArrow"?(item.radius||14):0;
let minX=Math.min(item.x1-pad,item.x2);
let minY=Math.min(item.y1-pad,item.y2);
let maxX=Math.max(item.x1+pad,item.x2);
let maxY=Math.max(item.y1+pad,item.y2);
if(item.curved&&Number.isFinite(item.cx)&&Number.isFinite(item.cy)){
const mid=quadPoint(item.x1,item.y1,item.cx,item.cy,item.x2,item.y2,0.5);
minX=Math.min(minX,mid.x);
minY=Math.min(minY,mid.y);
maxX=Math.max(maxX,mid.x);
maxY=Math.max(maxY,mid.y);
}
return{x:minX,y:minY,w:Math.max(4,maxX-minX),h:Math.max(4,maxY-minY)};
}
if(item.type==="rect"||item.type==="ellipse"||item.type==="redact"){
const x=item.w>=0?item.x:item.x+item.w;
const y=item.h>=0?item.y:item.y+item.h;
return{x,y,w:Math.abs(item.w),h:Math.abs(item.h)};
}
if(item.type==="step"){
const r=item.radius||14;
return{x:item.x-r,y:item.y-r,w:r*2,h:r*2};
}
if(item.type==="text"){
const text=String(item.text||"");
const fontSize=item.fontSize||15;
const w=Math.max(24,text.length*(fontSize*0.58));
const h=Math.round(fontSize*1.35);
return{x:item.x,y:item.y,w,h};
}
return{x:0,y:0,w:0,h:0};
}
function itemHandles(item){
if(!item)return[];
if(item.type==="line"||item.type==="arrow"||item.type==="stepArrow"){
let mx=(item.x1+item.x2)/2;
let my=(item.y1+item.y2)/2;
if(item.curved&&Number.isFinite(item.cx)&&Number.isFinite(item.cy)){
mx=(item.x1+2*item.cx+item.x2)/4;
my=(item.y1+2*item.cy+item.y2)/4;
}
return[
{id:"p1",x:item.x1,y:item.y1},
{id:"mid",x:mx,y:my},
{id:"p2",x:item.x2,y:item.y2},
];
}
if(item.type==="rect"||item.type==="ellipse"||item.type==="redact"){
const b=itemBBox(item);
return[
{id:"nw",x:b.x,y:b.y},
{id:"ne",x:b.x+b.w,y:b.y},
{id:"se",x:b.x+b.w,y:b.y+b.h},
{id:"sw",x:b.x,y:b.y+b.h},
{id:"n",x:b.x+b.w/2,y:b.y},
{id:"s",x:b.x+b.w/2,y:b.y+b.h},
{id:"w",x:b.x,y:b.y+b.h/2},
{id:"e",x:b.x+b.w,y:b.y+b.h/2},
];
}
if(item.type==="step"||item.type==="text"){
const b=itemBBox(item);
return[{id:"move",x:b.x+b.w/2,y:b.y+b.h/2}];
}
return[];
}
function hitTestHandle(item,px,py,tol=11){
for(const h of itemHandles(item)){
if(Math.hypot(px-h.x,py-h.y)<=tol){
return h.id;
}
}
return null;
}
function drawHit(item,px,py,tol=10){
if(!item)return false;
const pad=Math.max(tol,(item.width||3)+5);
if(item.type==="stroke"){
const pts=item.points||[];
if(pts.length===1)return Math.hypot(px-pts[0].x,py-pts[0].y)<=pad;
for(let i=1;i<pts.length;i++){
if(distToSegment(px,py,pts[i-1].x,pts[i-1].y,pts[i].x,pts[i].y)<=pad){
return true;
}
}
return false;
}
if(item.type==="line"||item.type==="arrow"||item.type==="stepArrow"){
if(item.type==="stepArrow"){
const r=(item.radius||14)+5;
if(Math.hypot(px-item.x1,py-item.y1)<=r)return true;
}
if(item.curved&&Number.isFinite(item.cx)&&Number.isFinite(item.cy)){
let prev={x:item.x1,y:item.y1};
for(let i=1;i<=20;i++){
const cur=quadPoint(item.x1,item.y1,item.cx,item.cy,item.x2,item.y2,i/20);
if(distToSegment(px,py,prev.x,prev.y,cur.x,cur.y)<=pad)return true;
prev=cur;
}
return false;
}
return distToSegment(px,py,item.x1,item.y1,item.x2,item.y2)<=pad;
}
if(item.type==="redact"){
const b=itemBBox(item);
return px>=b.x-4&&px<=b.x+b.w+4&&py>=b.y-4&&py<=b.y+b.h+4;
}
if(item.type==="rect"){
const b=itemBBox(item);
const inOuter=px>=b.x-pad&&px<=b.x+b.w+pad&&py>=b.y-pad&&py<=b.y+b.h+pad;
if(!inOuter)return false;
if(b.w<pad*3||b.h<pad*3)return true;
const inInner=px>=b.x+pad&&px<=b.x+b.w-pad&&py>=b.y+pad&&py<=b.y+b.h-pad;
return!inInner;
}
if(item.type==="ellipse"){
const b=itemBBox(item);
const cx=b.x+b.w/2;
const cy=b.y+b.h/2;
const rx=Math.max(4,b.w/2);
const ry=Math.max(4,b.h/2);
const norm=Math.hypot((px-cx)/rx,(py-cy)/ry);
const tolNorm=pad/Math.min(rx,ry);
return Math.abs(norm-1)<=Math.max(0.24,tolNorm);
}
if(item.type==="step"){
const r=(item.radius||14)+4;
return Math.hypot(px-item.x,py-item.y)<=r;
}
if(item.type==="text"){
const b=itemBBox(item);
return px>=b.x-4&&px<=b.x+b.w+4&&py>=b.y-4&&py<=b.y+b.h+4;
}
return false;
}
function hitTestDraw(items,px,py,tol=10){
if(!Array.isArray(items))return-1;
for(let i=items.length-1;i>=0;i--){
if(drawHit(items[i],px,py,tol))return i;
}
return-1;
}
function moveDrawItem(item,dx,dy){
const copy=JSON.parse(JSON.stringify(item));
if(copy.type==="stroke"){
copy.points=(copy.points||[]).map((p)=>({x:p.x+dx,y:p.y+dy}));
}else if(copy.type==="line"||copy.type==="arrow"||copy.type==="stepArrow"){
copy.x1+=dx;
copy.y1+=dy;
copy.x2+=dx;
copy.y2+=dy;
if(copy.curved&&Number.isFinite(copy.cx)&&Number.isFinite(copy.cy)){
copy.cx+=dx;
copy.cy+=dy;
}
}else{
copy.x+=dx;
copy.y+=dy;
}
return copy;
}
function applyResize(item,handleId,px,py,shiftKey=false){
const copy=JSON.parse(JSON.stringify(item));
if(copy.type==="line"||copy.type==="arrow"||copy.type==="stepArrow"){
if(handleId==="p1"||handleId==="start"){
const snapped=shiftKey?snapAngle({x:copy.x2,y:copy.y2},{x:px,y:py}):{x:px,y:py};
copy.x1=snapped.x;
copy.y1=snapped.y;
}else if(handleId==="p2"||handleId==="end"){
const snapped=shiftKey?snapAngle({x:copy.x1,y:copy.y1},{x:px,y:py}):{x:px,y:py};
copy.x2=snapped.x;
copy.y2=snapped.y;
}else if(handleId==="mid"){
copy.cx=2*px-(copy.x1+copy.x2)/2;
copy.cy=2*py-(copy.y1+copy.y2)/2;
copy.curved=true;
}
return copy;
}
if(copy.type==="rect"||copy.type==="ellipse"||copy.type==="redact"){
const b=itemBBox(copy);
let x1=b.x;
let y1=b.y;
let x2=b.x+b.w;
let y2=b.y+b.h;
if(handleId.includes("w"))x1=px;
if(handleId.includes("e"))x2=px;
if(handleId.includes("n"))y1=py;
if(handleId.includes("s"))y2=py;
copy.x=Math.min(x1,x2);
copy.y=Math.min(y1,y2);
copy.w=Math.max(8,Math.abs(x2-x1));
copy.h=Math.max(8,Math.abs(y2-y1));
return copy;
}
if((copy.type==="step"||copy.type==="text")&&handleId==="move"){
const b=itemBBox(copy);
const dx=px-(b.x+b.w/2);
const dy=py-(b.y+b.h/2);
copy.x+=dx;
copy.y+=dy;
}
return copy;
}
function drawRoundedRectPath(ctx,x,y,w,h,r){
const radius=Math.max(0,Math.min(r,w/2,h/2));
ctx.beginPath();
ctx.moveTo(x+radius,y);
ctx.lineTo(x+w-radius,y);
ctx.quadraticCurveTo(x+w,y,x+w,y+radius);
ctx.lineTo(x+w,y+h-radius);
ctx.quadraticCurveTo(x+w,y+h,x+w-radius,y+h);
ctx.lineTo(x+radius,y+h);
ctx.quadraticCurveTo(x,y+h,x,y+h-radius);
ctx.lineTo(x,y+radius);
ctx.quadraticCurveTo(x,y,x+radius,y);
ctx.closePath();
}
function renderStepBadgeAndNote(ctx,cx,cy,stepNum,color,radius,noteText,sideDir=1){
const r=radius||14;
ctx.save();
ctx.beginPath();
ctx.arc(cx,cy,r+2,0,Math.PI*2);
ctx.fillStyle="rgba(13, 14, 18, 0.9)";
ctx.fill();
ctx.beginPath();
ctx.arc(cx,cy,r,0,Math.PI*2);
ctx.fillStyle=color;
ctx.fill();
ctx.fillStyle=color==="#f5f4f0"||color==="#f59e0b"?"#111216":"#ffffff";
ctx.font='700 13px "JetBrains Mono", ui-monospace, monospace';
ctx.textAlign="center";
ctx.textBaseline="middle";
ctx.fillText(String(stepNum),cx,cy+0.5);
const cleanNote=String(noteText||"").trim();
if(cleanNote){
const label=cleanNote.length>34?`${cleanNote.slice(0,33)}…`:cleanNote;
ctx.font='600 11.5px "DM Sans", "Segoe UI", system-ui, sans-serif';
const tw=ctx.measureText(label).width;
const padX=8;
const boxW=tw+padX*2;
const boxH=22;
const gap=r+6;
const bx=sideDir<0?cx-gap-boxW:cx+gap;
const by=cy-boxH/2;
drawRoundedRectPath(ctx,bx,by,boxW,boxH,6);
ctx.fillStyle="rgba(13, 15, 20, 0.92)";
ctx.fill();
ctx.strokeStyle=color;
ctx.lineWidth=1.25;
ctx.stroke();
ctx.fillStyle="#f5f4f0";
ctx.textAlign="start";
ctx.textBaseline="middle";
ctx.fillText(label,bx+padX,cy+0.5);
}
ctx.restore();
}
function renderDrawItem(ctx,item,opts={}){
if(!ctx||!item)return;
const color=item.color||"#e11d2e";
const width=item.width||3;
ctx.save();
ctx.strokeStyle=color;
ctx.fillStyle=color;
ctx.lineWidth=width;
ctx.lineCap="round";
ctx.lineJoin="round";
if(item.type==="stroke"){
const pts=item.points||[];
if(pts.length===1){
ctx.beginPath();
ctx.arc(pts[0].x,pts[0].y,width/2,0,Math.PI*2);
ctx.fill();
}else if(pts.length>1){
ctx.beginPath();
ctx.moveTo(pts[0].x,pts[0].y);
for(let i=1;i<pts.length-1;i++){
const mx=(pts[i].x+pts[i+1].x)/2;
const my=(pts[i].y+pts[i+1].y)/2;
ctx.quadraticCurveTo(pts[i].x,pts[i].y,mx,my);
}
const last=pts[pts.length-1];
ctx.lineTo(last.x,last.y);
ctx.stroke();
}
}else if(item.type==="line"||item.type==="arrow"||item.type==="stepArrow"){
const isCurved=Boolean(item.curved&&Number.isFinite(item.cx)&&Number.isFinite(item.cy));
ctx.beginPath();
ctx.moveTo(item.x1,item.y1);
if(isCurved){
ctx.quadraticCurveTo(item.cx,item.cy,item.x2,item.y2);
}else{
ctx.lineTo(item.x2,item.y2);
}
ctx.stroke();
if(item.type==="arrow"||item.type==="stepArrow"){
const angle=isCurved
?Math.atan2(item.y2-item.cy,item.x2-item.cx)
:Math.atan2(item.y2-item.y1,item.x2-item.x1);
const headLen=Math.max(12,width*3.6);
ctx.beginPath();
ctx.moveTo(item.x2,item.y2);
ctx.lineTo(item.x2-headLen*Math.cos(angle-Math.PI/6.5),item.y2-headLen*Math.sin(angle-Math.PI/6.5));
ctx.lineTo(item.x2-headLen*Math.cos(angle+Math.PI/6.5),item.y2-headLen*Math.sin(angle+Math.PI/6.5));
ctx.closePath();
ctx.fill();
}
if(item.type==="stepArrow"){
renderStepBadgeAndNote(ctx,item.x1,item.y1,item.step??1,color,item.radius||14,item.note,item.x2>=item.x1?-1:1);
}
}else if(item.type==="redact"){
const b=itemBBox(item);
if(opts.forComposite){
ctx.save();
drawRoundedRectPath(ctx,b.x,b.y,b.w,b.h,5);
ctx.strokeStyle="rgba(15, 23, 42, 0.22)";
ctx.lineWidth=1;
ctx.stroke();
ctx.restore();
}else{
ctx.save();
drawRoundedRectPath(ctx,b.x,b.y,b.w,b.h,6);
ctx.clip();
if(item.redactMode==="solid"){
ctx.fillStyle="#0e1016";
ctx.fillRect(b.x,b.y,b.w,b.h);
if(b.w>=52&&b.h>=18){
ctx.fillStyle="rgba(243, 242, 238, 0.72)";
ctx.font='700 9.5px "JetBrains Mono", ui-monospace, monospace';
ctx.textAlign="center";
ctx.textBaseline="middle";
ctx.fillText("REDACTED",b.x+b.w/2,b.y+b.h/2);
}
}else{
const backdrop=opts.pixelBackdrop;
let renderedReal=false;
if(backdrop&&backdrop.canvas&&backdrop.scale>0){
const sx=(b.x-backdrop.scrollX)*backdrop.scale;
const sy=(b.y-backdrop.scrollY)*backdrop.scale;
const sw=b.w*backdrop.scale;
const sh=b.h*backdrop.scale;
const clampedX=Math.max(0,Math.min(backdrop.canvas.width-1,sx));
const clampedY=Math.max(0,Math.min(backdrop.canvas.height-1,sy));
const clampedW=Math.min(backdrop.canvas.width-clampedX,sw-Math.max(0,clampedX-sx));
const clampedH=Math.min(backdrop.canvas.height-clampedY,sh-Math.max(0,clampedY-sy));
if(clampedW>=1&&clampedH>=1){
const cellPx=computePixelCellSize(b.w,b.h,1);
renderedReal=renderPixelatedMosaicFromSource(
ctx,
backdrop.canvas,
{x:clampedX,y:clampedY,w:clampedW,h:clampedH},
{x:b.x,y:b.y,w:b.w,h:b.h},
cellPx
);
}
}
if(!renderedReal){
renderPixelatedFallback(ctx,b.x,b.y,b.w,b.h,item.samplePalette||null);
}
}
ctx.restore();
ctx.save();
drawRoundedRectPath(ctx,b.x,b.y,b.w,b.h,6);
ctx.strokeStyle=opts.selected?"rgba(56, 189, 248, 0.85)":"rgba(15, 23, 42, 0.28)";
ctx.lineWidth=opts.selected?1.5:1;
if(item.redactMode==="solid"||opts.selected)ctx.setLineDash([4,3]);
ctx.stroke();
ctx.setLineDash([]);
ctx.restore();
}
}else if(item.type==="rect"){
const b=itemBBox(item);
drawRoundedRectPath(ctx,b.x,b.y,b.w,b.h,Math.min(10,Math.min(b.w,b.h)*0.2));
ctx.save();
ctx.globalAlpha=0.08;
ctx.fill();
ctx.restore();
ctx.stroke();
}else if(item.type==="ellipse"){
const b=itemBBox(item);
ctx.beginPath();
ctx.ellipse(b.x+b.w/2,b.y+b.h/2,Math.max(2,b.w/2),Math.max(2,b.h/2),0,0,Math.PI*2);
ctx.save();
ctx.globalAlpha=0.08;
ctx.fill();
ctx.restore();
ctx.stroke();
}else if(item.type==="step"){
renderStepBadgeAndNote(ctx,item.x,item.y,item.step??1,color,item.radius||14,item.note,1);
}else if(item.type==="text"){
const text=String(item.text||"");
if(text){
const fontSize=item.fontSize||15;
ctx.font=`600 ${fontSize}px "DM Sans", "Segoe UI", system-ui, sans-serif`;
ctx.textAlign="start";
ctx.textBaseline="top";
ctx.fillStyle=color;
ctx.fillText(text,item.x,item.y);
}
}
if(opts.selected){
ctx.save();
if(item.type!=="line"&&item.type!=="arrow"&&item.type!=="stepArrow"){
const b=itemBBox(item);
ctx.strokeStyle="#38bdf8";
ctx.lineWidth=1.25;
ctx.setLineDash([4,3]);
ctx.strokeRect(b.x-5,b.y-5,b.w+10,b.h+10);
ctx.setLineDash([]);
}
for(const h of itemHandles(item)){
if(h.id==="mid"){
ctx.save();
ctx.translate(h.x,h.y);
ctx.rotate(Math.PI/4);
ctx.fillStyle="#e11d2e";
ctx.strokeStyle="#ffffff";
ctx.lineWidth=1.8;
ctx.fillRect(-4.5,-4.5,9,9);
ctx.strokeRect(-4.5,-4.5,9,9);
ctx.restore();
}else if(item.type==="stepArrow"&&h.id==="p1"){
ctx.beginPath();
ctx.arc(h.x,h.y,(item.radius||14)+3.5,0,Math.PI*2);
ctx.lineWidth=2;
ctx.strokeStyle="#38bdf8";
ctx.stroke();
}else if(h.id==="p1"||h.id==="p2"){
ctx.beginPath();
ctx.arc(h.x,h.y,5.5,0,Math.PI*2);
ctx.fillStyle="#ffffff";
ctx.fill();
ctx.lineWidth=2;
ctx.strokeStyle="#38bdf8";
ctx.stroke();
}else{
ctx.fillStyle="#ffffff";
ctx.strokeStyle="#38bdf8";
ctx.lineWidth=1.6;
ctx.fillRect(h.x-4,h.y-4,8,8);
ctx.strokeRect(h.x-4,h.y-4,8,8);
}
}
ctx.restore();
}
ctx.restore();
}
function renderTypingDraft(ctx,typing,caretVisible=true){
if(!ctx||!typing)return;
const fontSize=typing.fontSize||15;
ctx.save();
ctx.font=`600 ${fontSize}px "DM Sans", "Segoe UI", system-ui, sans-serif`;
ctx.textAlign="start";
ctx.textBaseline="top";
ctx.fillStyle=typing.color||"#e11d2e";
if(typing.text){
ctx.fillText(typing.text,typing.x,typing.y);
}
if(caretVisible){
const tw=ctx.measureText(typing.text||"").width;
ctx.fillRect(typing.x+tw+1.5,typing.y,1.8,Math.round(fontSize*1.15));
}
ctx.restore();
}
function createDrawDocument(){
let items=[];
let selectedId=null;
let seq=1;
let version=1;
const undoStack=[];
const redoStack=[];
function snapshot(){
return JSON.parse(JSON.stringify(items));
}
function pushUndo(){
undoStack.push(snapshot());
if(undoStack.length>50)undoStack.shift();
redoStack.length=0;
}
return{
getItems:()=>items,
getSelectedId:()=>selectedId,
getVersion:()=>version,
select(id){
const next=id??null;
if(selectedId!==next){
selectedId=next;
version++;
}
},
nextStepNumber(){
let max=0;
for(const it of items){
if((it.type==="step"||it.type==="stepArrow")&&Number.isFinite(it.step)){
max=Math.max(max,it.step);
}
}
return max+1;
},
add(item){
pushUndo();
const created={...JSON.parse(JSON.stringify(item)),id:item.id||`d_${seq++}`};
items.push(created);
version++;
return created;
},
replaceAll(nextItems,recordHistory=true){
if(recordHistory)pushUndo();
items=JSON.parse(JSON.stringify(nextItems||[]));
version++;
},
update(id,nextItem,recordHistory=true){
const idx=items.findIndex((x)=>x.id===id);
if(idx===-1)return false;
if(recordHistory)pushUndo();
items[idx]={...JSON.parse(JSON.stringify(nextItem)),id};
version++;
return true;
},
remove(id){
const idx=items.findIndex((x)=>x.id===id);
if(idx===-1)return false;
pushUndo();
const removed=items[idx];
items.splice(idx,1);
if(removed&&(removed.type==="step"||removed.type==="stepArrow")){
let num=1;
for(const it of items){
if(it.type==="step"||it.type==="stepArrow"){
it.step=num++;
}
}
}
if(selectedId===id)selectedId=null;
version++;
return true;
},
clear(){
if(!items.length)return false;
pushUndo();
items=[];
selectedId=null;
version++;
return true;
},
undo(){
if(!undoStack.length)return false;
redoStack.push(snapshot());
items=undoStack.pop();
if(selectedId&&!items.some((x)=>x.id===selectedId))selectedId=null;
version++;
return true;
},
redo(){
if(!redoStack.length)return false;
undoStack.push(snapshot());
items=redoStack.pop();
version++;
return true;
},
canUndo:()=>undoStack.length>0,
canRedo:()=>redoStack.length>0,
serialize:()=>snapshot(),
};
}
function shouldShowDrawCanvas({active=false,itemCount=0,pinsHidden=false,minimized=false}={}){
if(minimized)return false;
if(active)return true;
return!pinsHidden&&itemCount>0;
}
function clientToPagePoint(clientX,clientY,scrollX=0,scrollY=0){
return{
x:(Number.isFinite(clientX)?clientX:0)+(Number.isFinite(scrollX)?scrollX:0),
y:(Number.isFinite(clientY)?clientY:0)+(Number.isFinite(scrollY)?scrollY:0),
};
}
exports.resizeHandleCursor=resizeHandleCursor;
exports.itemBBox=itemBBox;
exports.itemHandles=itemHandles;
exports.hitTestHandle=hitTestHandle;
exports.drawHit=drawHit;
exports.hitTestDraw=hitTestDraw;
exports.moveDrawItem=moveDrawItem;
exports.applyResize=applyResize;
exports.renderDrawItem=renderDrawItem;
exports.renderTypingDraft=renderTypingDraft;
exports.createDrawDocument=createDrawDocument;
exports.shouldShowDrawCanvas=shouldShowDrawCanvas;
exports.clientToPagePoint=clientToPagePoint;
exports.SHAPE_DEFS=SHAPE_DEFS;
exports.DRAW_COLORS=DRAW_COLORS;
exports.DRAW_WIDTHS=DRAW_WIDTHS;
};
__mods["core/draw-surface.js"]=function(__req,exports){
const{itemBBox,clientToPagePoint}=__req("core/draw-engine.js");
function unionRects(a,b){
if(!a)return b?{x:b.x,y:b.y,w:b.w,h:b.h}:null;
if(!b)return{x:a.x,y:a.y,w:a.w,h:a.h};
const x1=Math.min(a.x,b.x);
const y1=Math.min(a.y,b.y);
const x2=Math.max(a.x+a.w,b.x+b.w);
const y2=Math.max(a.y+a.h,b.y+b.h);
return{x:x1,y:y1,w:Math.max(0,x2-x1),h:Math.max(0,y2-y1)};
}
function clampRectToViewport(rect,viewportW,viewportH){
if(!rect||viewportW<=0||viewportH<=0)return null;
const x1=Math.max(0,Math.floor(rect.x));
const y1=Math.max(0,Math.floor(rect.y));
const x2=Math.min(Math.ceil(viewportW),Math.ceil(rect.x+rect.w));
const y2=Math.min(Math.ceil(viewportH),Math.ceil(rect.y+rect.h));
const w=x2-x1;
const h=y2-y1;
if(w<=0||h<=0)return null;
return{x:x1,y:y1,w,h};
}
function pageRectToViewportDirtyRect(pageRect,scrollX,scrollY,viewportW,viewportH,pad=6){
if(!pageRect)return null;
const p=Math.max(0,pad);
return clampRectToViewport(
{
x:pageRect.x-scrollX-p,
y:pageRect.y-scrollY-p,
w:pageRect.w+p*2,
h:pageRect.h+p*2,
},
viewportW,
viewportH
);
}
function rectIntersectsViewport(pageRect,scrollX,scrollY,viewportW,viewportH,margin=24){
if(!pageRect||viewportW<=0||viewportH<=0)return false;
const vx1=scrollX-margin;
const vy1=scrollY-margin;
const vx2=scrollX+viewportW+margin;
const vy2=scrollY+viewportH+margin;
return(
pageRect.x+pageRect.w>=vx1&&
pageRect.x<=vx2&&
pageRect.y+pageRect.h>=vy1&&
pageRect.y<=vy2
);
}
function computeItemRenderBounds(item,opts={}){
if(!item)return null;
const width=Number.isFinite(item.width)?item.width:3;
const selPad=opts.selected?14:0;
if(item.type==="stroke"){
const pts=item.points||[];
if(!pts.length)return null;
const b=itemBBox(item);
const pad=Math.ceil(width/2)+5+selPad;
return{x:b.x-pad,y:b.y-pad,w:b.w+pad*2,h:b.h+pad*2};
}
if(item.type==="line"||item.type==="arrow"||item.type==="stepArrow"){
let minX=Math.min(item.x1,item.x2);
let minY=Math.min(item.y1,item.y2);
let maxX=Math.max(item.x1,item.x2);
let maxY=Math.max(item.y1,item.y2);
if(item.curved&&Number.isFinite(item.cx)&&Number.isFinite(item.cy)){
minX=Math.min(minX,item.cx);
minY=Math.min(minY,item.cy);
maxX=Math.max(maxX,item.cx);
maxY=Math.max(maxY,item.cy);
}
const headPad=item.type==="line"?Math.ceil(width/2)+4:Math.max(14,Math.ceil(width*3.8))+4;
const badgePad=item.type==="stepArrow"?(item.radius||14)+6:0;
const pad=Math.max(headPad,badgePad)+selPad;
minX-=pad;
minY-=pad;
maxX+=pad;
maxY+=pad;
if(item.type==="stepArrow"){
const cleanNote=String(item.note||"").trim();
if(cleanNote){
const noteLen=Math.min(34,cleanNote.length);
const noteW=noteLen*8.5+36;
const r=item.radius||14;
const sideDir=item.x2>=item.x1?-1:1;
if(sideDir<0){
minX=Math.min(minX,item.x1-r-10-noteW);
}else{
maxX=Math.max(maxX,item.x1+r+10+noteW);
}
minY=Math.min(minY,item.y1-18);
maxY=Math.max(maxY,item.y1+18);
}
}
return{x:minX,y:minY,w:Math.max(4,maxX-minX),h:Math.max(4,maxY-minY)};
}
if(item.type==="rect"||item.type==="ellipse"||item.type==="redact"){
const b=itemBBox(item);
const pad=Math.ceil(width/2)+5+selPad;
return{x:b.x-pad,y:b.y-pad,w:b.w+pad*2,h:b.h+pad*2};
}
if(item.type==="step"){
const r=item.radius||14;
const pad=5+selPad;
let minX=item.x-r-pad;
let minY=item.y-r-pad;
let maxX=item.x+r+pad;
let maxY=item.y+r+pad;
const cleanNote=String(item.note||"").trim();
if(cleanNote){
const noteLen=Math.min(34,cleanNote.length);
const noteW=noteLen*8.5+36;
maxX=Math.max(maxX,item.x+r+10+noteW);
minY=Math.min(minY,item.y-18);
maxY=Math.max(maxY,item.y+18);
}
return{x:minX,y:minY,w:Math.max(4,maxX-minX),h:Math.max(4,maxY-minY)};
}
if(item.type==="text"){
const text=String(item.text||"");
const fontSize=item.fontSize||15;
const w=Math.max(40,text.length*fontSize*0.78+20);
const h=Math.ceil(fontSize*1.6);
const pad=4+selPad;
return{x:item.x-pad,y:item.y-pad,w:w+pad*2,h:h+pad*2};
}
return null;
}
function computeAngleBadgeBounds(item){
if(!item)return null;
if(item.type!=="line"&&item.type!=="arrow"&&item.type!=="stepArrow")return null;
return{
x:item.x2+4,
y:item.y2-34,
w:72,
h:32,
};
}
function computeSnapBounds(snap){
if(!snap||!snap.snapped)return null;
let rect={
x:(Number.isFinite(snap.x)?snap.x:0)-22,
y:(Number.isFinite(snap.y)?snap.y:0)-22,
w:44,
h:44,
};
if(snap.target){
const t=snap.target;
const labelW=Math.max(t.w||0,240);
rect=unionRects(rect,{
x:(t.x||0)-10,
y:(t.y||0)-34,
w:labelW+20,
h:(t.h||0)+46,
});
}
if(snap.edgeLine){
const e=snap.edgeLine;
const x1=Math.min(e.x1,e.x2)-6;
const y1=Math.min(e.y1,e.y2)-6;
const x2=Math.max(e.x1,e.x2)+6;
const y2=Math.max(e.y1,e.y2)+6;
rect=unionRects(rect,{x:x1,y:y1,w:x2-x1,h:y2-y1});
}
return rect;
}
function computeTypingBounds(typing){
if(!typing)return null;
const text=String(typing.text||"");
const fontSize=typing.fontSize||15;
const w=Math.max(48,text.length*fontSize*0.8+28);
const h=Math.ceil(fontSize*1.65);
return{x:typing.x-4,y:typing.y-4,w:w+8,h:h+8};
}
function extractCoalescedPagePoints(ev,scrollX=0,scrollY=0,lastPt=null,opts={}){
if(!ev)return{points:[],rawCount:0,coalescedUsed:false};
const minDistPx=Number.isFinite(opts.minDistPx)?opts.minDistPx:1.25;
const finalMinDistPx=Number.isFinite(opts.finalMinDistPx)?opts.finalMinDistPx:0.5;
const minDistSq=minDistPx*minDistPx;
const finalMinDistSq=finalMinDistPx*finalMinDistPx;
let rawEvents=null;
let coalescedUsed=false;
if(typeof ev.getCoalescedEvents==="function"){
try{
const list=ev.getCoalescedEvents();
if(list&&list.length>0){
rawEvents=list;
coalescedUsed=true;
}
}catch{
rawEvents=null;
}
}
if(!rawEvents){
rawEvents=[ev];
}
const out=[];
let prev=lastPt&&Number.isFinite(lastPt.x)&&Number.isFinite(lastPt.y)?lastPt:null;
const count=rawEvents.length;
for(let i=0;i<count;i++){
const sample=rawEvents[i];
if(!sample||!Number.isFinite(sample.clientX)||!Number.isFinite(sample.clientY))continue;
const pt=clientToPagePoint(sample.clientX,sample.clientY,scrollX,scrollY);
if(!prev){
out.push(pt);
prev=pt;
continue;
}
const dx=pt.x-prev.x;
const dy=pt.y-prev.y;
const distSq=dx*dx+dy*dy;
const isLast=i===count-1;
const thresholdSq=isLast?finalMinDistSq:minDistSq;
if(distSq>=thresholdSq){
out.push(pt);
prev=pt;
}
}
return{
points:out,
rawCount:count,
coalescedUsed,
};
}
function defaultCreateOffscreen(pxW,pxH){
if(typeof OffscreenCanvas==="function"){
try{
const oc=new OffscreenCanvas(pxW,pxH);
const ctx=oc.getContext("2d");
if(ctx)return{surface:oc,ctx,isOffscreen:true};
}catch{
}
}
if(typeof document!=="undefined"&&typeof document.createElement==="function"){
const c=document.createElement("canvas");
c.width=pxW;
c.height=pxH;
const ctx=c.getContext("2d");
if(ctx)return{surface:c,ctx,isOffscreen:false};
}
return null;
}
function createDrawSurfaceEngine(deps={}){
const createOffscreen=deps.createOffscreen||defaultCreateOffscreen;
const renderItem=deps.renderItem||(()=>{});
const renderTyping=deps.renderTyping||(()=>{});
const renderSnap=deps.renderSnap||(()=>{});
const renderAngleBadge=deps.renderAngleBadge||(()=>{});
let cacheSurface=null;
let cacheCtx=null;
let cachePxW=0;
let cachePxH=0;
let usingOffscreenCanvas=false;
let lastStaticKey="";
let lastStaticMeta=null;
let prevActiveDirtyRect=null;
let lastActiveViewportKey="";
const stats={
staticRebuilds:0,
staticIncrementalAppends:0,
staticBlits:0,
staticItemsDrawn:0,
staticItemsCulled:0,
activeFrames:0,
activeSkippedFrames:0,
activeDirtyRectCount:0,
activeFullClears:0,
lastDirtyRectAreaRatio:0,
coalescedEventsRead:0,
coalescedPointsAccepted:0,
usingOffscreenCanvas:false,
};
function ensureCacheSurface(pxW,pxH){
if(cacheSurface&&cacheCtx){
if(cachePxW!==pxW||cachePxH!==pxH){
cacheSurface.width=pxW;
cacheSurface.height=pxH;
cachePxW=pxW;
cachePxH=pxH;
}
return true;
}
const created=createOffscreen(pxW,pxH);
if(!created||!created.surface||!created.ctx){
return false;
}
cacheSurface=created.surface;
cacheCtx=created.ctx;
cachePxW=pxW;
cachePxH=pxH;
usingOffscreenCanvas=Boolean(created.isOffscreen);
stats.usingOffscreenCanvas=usingOffscreenCanvas;
return true;
}
function blitCacheToVisible(staticCtx,pxW,pxH){
if(!staticCtx||!cacheSurface)return;
staticCtx.save();
staticCtx.setTransform(1,0,0,1,0,0);
staticCtx.clearRect(0,0,pxW,pxH);
staticCtx.drawImage(cacheSurface,0,0);
staticCtx.restore();
stats.staticBlits++;
}
function syncStaticLayer(staticCtx,state){
if(!staticCtx||!state)return false;
const{
items=[],
docVersion=0,
selectedId=null,
excludedId=null,
isEditing=false,
forComposite=false,
pixelBackdrop=null,
backdropToken=0,
width=0,
height=0,
dpr=1,
scrollX=0,
scrollY=0,
}=state;
if(width<=0||height<=0)return false;
const effectiveSelId=isEditing&&!forComposite?selectedId:null;
const effectiveExcludedId=isEditing&&!forComposite?excludedId:null;
const key=[
width,
height,
dpr,
scrollX,
scrollY,
docVersion,
effectiveSelId||"",
effectiveExcludedId||"",
isEditing?1:0,
forComposite?1:0,
backdropToken,
].join("|");
if(key===lastStaticKey){
return false;
}
const pxW=Math.max(1,Math.round(width*dpr));
const pxH=Math.max(1,Math.round(height*dpr));
const hasCache=ensureCacheSurface(pxW,pxH);
const canIncrementalAppend=
hasCache&&
lastStaticMeta!==null&&
lastStaticMeta.w===width&&
lastStaticMeta.h===height&&
lastStaticMeta.dpr===dpr&&
lastStaticMeta.sx===scrollX&&
lastStaticMeta.sy===scrollY&&
lastStaticMeta.isEditing===isEditing&&
lastStaticMeta.forComposite===forComposite&&
lastStaticMeta.backdropToken===backdropToken&&
lastStaticMeta.selectedId===null&&
effectiveSelId===null&&
lastStaticMeta.excludedId===null&&
effectiveExcludedId===null&&
items.length===lastStaticMeta.count+1&&
(lastStaticMeta.count===0||items[lastStaticMeta.count-1]?.id===lastStaticMeta.lastId);
if(canIncrementalAppend){
const addedItem=items[items.length-1];
const bounds=computeItemRenderBounds(addedItem,{selected:false});
if(!bounds||rectIntersectsViewport(bounds,scrollX,scrollY,width,height)){
cacheCtx.save();
cacheCtx.setTransform(dpr,0,0,dpr,0,0);
cacheCtx.translate(-scrollX,-scrollY);
renderItem(cacheCtx,addedItem,{
selected:false,
forComposite,
pixelBackdrop,
});
cacheCtx.restore();
stats.staticItemsDrawn++;
blitCacheToVisible(staticCtx,pxW,pxH);
}else{
stats.staticItemsCulled++;
}
stats.staticIncrementalAppends++;
lastStaticKey=key;
lastStaticMeta={
w:width,
h:height,
dpr,
sx:scrollX,
sy:scrollY,
isEditing,
forComposite,
backdropToken,
selectedId:effectiveSelId,
excludedId:effectiveExcludedId,
count:items.length,
lastId:addedItem?.id||null,
};
return true;
}
const targetCtx=hasCache?cacheCtx:staticCtx;
targetCtx.save();
targetCtx.setTransform(dpr,0,0,dpr,0,0);
targetCtx.clearRect(0,0,width,height);
targetCtx.translate(-scrollX,-scrollY);
for(let i=0;i<items.length;i++){
const item=items[i];
if(!item||(effectiveExcludedId&&item.id===effectiveExcludedId))continue;
const isSelected=Boolean(effectiveSelId&&item.id===effectiveSelId);
const bounds=computeItemRenderBounds(item,{selected:isSelected});
if(bounds&&!rectIntersectsViewport(bounds,scrollX,scrollY,width,height)){
stats.staticItemsCulled++;
continue;
}
renderItem(targetCtx,item,{
selected:isSelected,
forComposite,
pixelBackdrop,
});
stats.staticItemsDrawn++;
}
targetCtx.restore();
if(hasCache){
blitCacheToVisible(staticCtx,pxW,pxH);
}
stats.staticRebuilds++;
lastStaticKey=key;
lastStaticMeta={
w:width,
h:height,
dpr,
sx:scrollX,
sy:scrollY,
isEditing,
forComposite,
backdropToken,
selectedId:effectiveSelId,
excludedId:effectiveExcludedId,
count:items.length,
lastId:items.length>0?items[items.length-1]?.id||null:null,
};
return true;
}
function paintActiveLayer(activeCtx,state){
if(!activeCtx||!state)return{dirtyRect:null,painted:false};
const{
isEditing=false,
forComposite=false,
draftItem=null,
draftAngleDeg=null,
activeEditItem=null,
activeSnap=null,
typing=null,
caretVisible=true,
pixelBackdrop=null,
width=0,
height=0,
dpr=1,
scrollX=0,
scrollY=0,
}=state;
if(width<=0||height<=0)return{dirtyRect:null,painted:false};
const viewportKey=`${width}|${height}|${dpr}|${scrollX}|${scrollY}`;
let viewportReset=false;
if(viewportKey!==lastActiveViewportKey){
if(prevActiveDirtyRect){
activeCtx.save();
activeCtx.setTransform(dpr,0,0,dpr,0,0);
activeCtx.clearRect(0,0,width,height);
activeCtx.restore();
stats.activeFullClears++;
prevActiveDirtyRect=null;
viewportReset=true;
}
lastActiveViewportKey=viewportKey;
}
const showDynamic=Boolean(isEditing&&!forComposite);
const hasDraft=Boolean(showDynamic&&draftItem);
const hasEdit=Boolean(showDynamic&&activeEditItem);
const hasAngle=Boolean(
hasDraft&&
typeof draftAngleDeg==="number"&&
(draftItem.type==="line"||draftItem.type==="arrow"||draftItem.type==="stepArrow")
);
const hasSnap=Boolean(showDynamic&&activeSnap&&activeSnap.snapped);
const hasTyping=Boolean(showDynamic&&typing);
let nextPageBounds=null;
if(hasEdit){
nextPageBounds=unionRects(nextPageBounds,computeItemRenderBounds(activeEditItem,{selected:true}));
}
if(hasDraft){
nextPageBounds=unionRects(nextPageBounds,computeItemRenderBounds(draftItem,{selected:false}));
}
if(hasAngle){
nextPageBounds=unionRects(nextPageBounds,computeAngleBadgeBounds(draftItem));
}
if(hasSnap){
nextPageBounds=unionRects(nextPageBounds,computeSnapBounds(activeSnap));
}
if(hasTyping){
nextPageBounds=unionRects(nextPageBounds,computeTypingBounds(typing));
}
const nextDirtyRect=pageRectToViewportDirtyRect(nextPageBounds,scrollX,scrollY,width,height,8);
if(!nextDirtyRect&&!prevActiveDirtyRect){
stats.activeSkippedFrames++;
return{dirtyRect:null,painted:false,viewportReset};
}
const damageRect=unionRects(prevActiveDirtyRect,nextDirtyRect);
if(!damageRect){
prevActiveDirtyRect=null;
return{dirtyRect:null,painted:false,viewportReset};
}
activeCtx.save();
activeCtx.setTransform(dpr,0,0,dpr,0,0);
activeCtx.clearRect(damageRect.x,damageRect.y,damageRect.w,damageRect.h);
stats.activeFrames++;
stats.activeDirtyRectCount++;
stats.lastDirtyRectAreaRatio=(damageRect.w*damageRect.h)/Math.max(1,width*height);
if(nextDirtyRect){
activeCtx.beginPath();
activeCtx.rect(damageRect.x,damageRect.y,damageRect.w,damageRect.h);
activeCtx.clip();
activeCtx.translate(-scrollX,-scrollY);
if(hasEdit){
renderItem(activeCtx,activeEditItem,{
selected:true,
forComposite:false,
pixelBackdrop,
});
}
if(hasDraft){
renderItem(activeCtx,draftItem,{
selected:false,
forComposite:false,
pixelBackdrop,
});
if(hasAngle){
renderAngleBadge(activeCtx,draftItem,draftAngleDeg);
}
}
if(hasSnap){
renderSnap(activeCtx,activeSnap);
}
if(hasTyping){
renderTyping(activeCtx,typing,caretVisible);
}
}
activeCtx.restore();
prevActiveDirtyRect=nextDirtyRect;
return{dirtyRect:damageRect,painted:Boolean(nextDirtyRect),viewportReset};
}
function paintFrame(params){
const staticUpdated=syncStaticLayer(params.staticCtx,params);
const activeResult=paintActiveLayer(params.activeCtx,params);
return{staticUpdated,activeResult};
}
function invalidateStatic(){
lastStaticKey="";
lastStaticMeta=null;
}
function resetActive(activeCtx,width=0,height=0,dpr=1){
if(activeCtx&&prevActiveDirtyRect){
activeCtx.save();
activeCtx.setTransform(dpr,0,0,dpr,0,0);
activeCtx.clearRect(
prevActiveDirtyRect.x,
prevActiveDirtyRect.y,
prevActiveDirtyRect.w,
prevActiveDirtyRect.h
);
activeCtx.restore();
stats.activeDirtyRectCount++;
}else if(activeCtx&&width>0&&height>0&&lastActiveViewportKey!==""){
activeCtx.save();
activeCtx.setTransform(dpr,0,0,dpr,0,0);
activeCtx.clearRect(0,0,width,height);
activeCtx.restore();
}
prevActiveDirtyRect=null;
}
function recordCoalescedSample(rawCount,acceptedCount){
stats.coalescedEventsRead+=Number.isFinite(rawCount)?rawCount:0;
stats.coalescedPointsAccepted+=Number.isFinite(acceptedCount)?acceptedCount:0;
}
function dispose(){
cacheSurface=null;
cacheCtx=null;
cachePxW=0;
cachePxH=0;
lastStaticKey="";
lastStaticMeta=null;
prevActiveDirtyRect=null;
lastActiveViewportKey="";
}
return{
syncStaticLayer,
paintActiveLayer,
paintFrame,
invalidateStatic,
resetActive,
recordCoalescedSample,
getStats:()=>({...stats}),
dispose,
};
}
exports.unionRects=unionRects;
exports.clampRectToViewport=clampRectToViewport;
exports.pageRectToViewportDirtyRect=pageRectToViewportDirtyRect;
exports.rectIntersectsViewport=rectIntersectsViewport;
exports.computeItemRenderBounds=computeItemRenderBounds;
exports.computeAngleBadgeBounds=computeAngleBadgeBounds;
exports.computeSnapBounds=computeSnapBounds;
exports.computeTypingBounds=computeTypingBounds;
exports.extractCoalescedPagePoints=extractCoalescedPagePoints;
exports.createDrawSurfaceEngine=createDrawSurfaceEngine;
};
__mods["ui/draw-studio.js"]=function(__req,exports){
const{el,clear,svgIcon}=__req("ui/dom-builder.js");
const{createFrameScheduler}=__req("core/raf.js");
const{snapAngle}=__req("core/geometry.js");
const{isOverlayNode,quickLabel,cssPath}=__req("core/dom.js");
const{createMagneticDockController}=__req("ui/magnetic-dock.js");
const{SHAPE_DEFS,DRAW_COLORS,DRAW_WIDTHS,hitTestHandle,hitTestDraw,resizeHandleCursor,moveDrawItem,applyResize,renderDrawItem,renderTypingDraft,createDrawDocument,shouldShowDrawCanvas,clientToPagePoint}=__req("core/draw-engine.js");
const{collectDomSnapTargets,findBestDomSnap,findTargetContainingPoint,renderSnapOverlay,normalizeRedactionRegions,buildSketchPayloadSummary}=__req("core/draw-snap.js");
const{createDrawSurfaceEngine,extractCoalescedPagePoints}=__req("core/draw-surface.js");
const{captureViewportBackdrop,pickPointAt}=__req("core/capture.js");
const SHAPE_IDS=new Set(SHAPE_DEFS.map((s)=>s.id));
const SNAP_TOOLS=new Set(["line","arrow","stepArrow","rect","ellipse","redact","step"]);
function renderAngleBadge(ctx,item,deg){
if(!ctx||!item||typeof deg!=="number")return;
ctx.save();
const label=`${deg}°`;
ctx.font='600 11px "JetBrains Mono", ui-monospace, monospace';
const tw=ctx.measureText(label).width;
const bx=item.x2+12;
const by=item.y2-26;
ctx.fillStyle="rgba(14, 15, 19, 0.9)";
ctx.fillRect(bx-5,by-4,tw+10,20);
ctx.fillStyle="#f3f2ee";
ctx.textBaseline="top";
ctx.fillText(label,bx,by);
ctx.restore();
}
function createDrawStudio(root,{store,t,actions,apiBase="",onSend,onClose}){
const doc=createDrawDocument();
let canvas=null;
let ctx=null;
let activeCanvas=null;
let activeCtx=null;
let canvasDpr=1;
let isEditing=false;
let sending=false;
let barWrap=null;
let barInner=null;
let bar=null;
let stepsPanel=null;
let magnetic=null;
let menu=null;
let openMenuKind=null;
let typing=null;
let caretVisible=true;
let caretTimer=null;
let editingStepInput=false;
const redrawScheduler=createFrameScheduler(redraw,0);
const surface=createDrawSurfaceEngine({
renderItem:renderDrawItem,
renderTyping:renderTypingDraft,
renderSnap:renderSnapOverlay,
renderAngleBadge,
});
let activeTool="stroke";
let lastShape="arrow";
let redactMode="mosaic";
let snapEnabled=true;
let activeColor=DRAW_COLORS[0].value;
let activeWidth=DRAW_WIDTHS[1].value;
let snapTargets=[];
let snapCacheScrollX=-1;
let snapCacheScrollY=-1;
let activeSnap=null;
let pixelBackdrop=null;
let pixelBackdropToken=0;
let pixelBackdropRevision=0;
let backdropScrollTimer=null;
let draftItem=null;
let draftAngleDeg=null;
let dragMode=null;
let resizeHandle=null;
let dragStart=null;
let dragOrigItem=null;
let dragPreviewItem=null;
let dragMoved=false;
let openMenuAnchor=null;
function ensurePixelBackdrop(force=false){
const sx=window.scrollX||0;
const sy=window.scrollY||0;
const w=window.innerWidth;
const h=window.innerHeight;
if(
!force&&
pixelBackdrop&&
pixelBackdrop.scrollX===sx&&
pixelBackdrop.scrollY===sy&&
pixelBackdrop.width===w&&
pixelBackdrop.height===h
){
return;
}
const token=++pixelBackdropToken;
void captureViewportBackdrop({apiBase,scale:0.35}).then((snap)=>{
if(token!==pixelBackdropToken||!snap)return;
pixelBackdrop=snap;
pixelBackdropRevision++;
scheduleRedraw();
});
}
function samplePaletteAtClient(clientX,clientY){
try{
const node=pickPointAt(clientX,clientY,document);
if(!node)return null;
const cs=window.getComputedStyle(node);
let bg=cs?.backgroundColor||"";
let cur=node.parentElement;
while(cur&&(!bg||bg==="transparent"||bg==="rgba(0, 0, 0, 0)")){
bg=window.getComputedStyle(cur)?.backgroundColor||"";
cur=cur.parentElement;
}
return{bg,ink:cs?.color||""};
}catch{
return null;
}
}
function refreshSnapTargets(force=false){
const sx=window.scrollX||0;
const sy=window.scrollY||0;
if(!force&&snapTargets.length>0&&sx===snapCacheScrollX&&sy===snapCacheScrollY){
return snapTargets;
}
snapCacheScrollX=sx;
snapCacheScrollY=sy;
snapTargets=collectDomSnapTargets(document,{
isOverlayNode,
quickLabel,
cssPath,
scrollX:sx,
scrollY:sy,
viewportWidth:window.innerWidth,
viewportHeight:window.innerHeight,
});
return snapTargets;
}
function closeMenu(){
if(menu){
menu.remove();
menu=null;
}
if(openMenuAnchor){
openMenuAnchor.setAttribute("aria-expanded","false");
openMenuAnchor=null;
}
openMenuKind=null;
}
function syncDrawDockAttrs(){
if(!barWrap)return;
const settings=store.getState().settings;
const drawDock=settings.drawDock||"top-center";
const mainDock=settings.dock||"bottom-center";
const sameEdge=drawDock.startsWith("top-")===mainDock.startsWith("top-");
barWrap.dataset.dock=drawDock;
barWrap.dataset.sameSlot=sameEdge?"true":"false";
}
function resizeCanvas(){
if(!canvas)return;
const dpr=Math.min(2,window.devicePixelRatio||1);
const w=window.innerWidth;
const h=window.innerHeight;
const pxW=Math.round(w*dpr);
const pxH=Math.round(h*dpr);
canvasDpr=dpr;
canvas.width=pxW;
canvas.height=pxH;
canvas.style.width=`${w}px`;
canvas.style.height=`${h}px`;
ctx=canvas.getContext("2d");
if(ctx)ctx.setTransform(dpr,0,0,dpr,0,0);
if(activeCanvas){
activeCanvas.width=pxW;
activeCanvas.height=pxH;
activeCanvas.style.width=`${w}px`;
activeCanvas.style.height=`${h}px`;
activeCtx=activeCanvas.getContext("2d");
if(activeCtx)activeCtx.setTransform(dpr,0,0,dpr,0,0);
}
surface.invalidateStatic();
if(isEditing)refreshSnapTargets(true);
redraw();
}
function toPagePoint(ev){
return clientToPagePoint(ev.clientX,ev.clientY,window.scrollX||0,window.scrollY||0);
}
function scheduleRedraw(){
if(!canvas||(!isEditing&&doc.getItems().length===0))return;
redrawScheduler.schedule();
}
function renderCanvasLayer(forComposite=false){
if(!ctx||!canvas)return;
const w=window.innerWidth;
const h=window.innerHeight;
const sx=window.scrollX||0;
const sy=window.scrollY||0;
const excludedId=!forComposite&&dragPreviewItem&&dragOrigItem?dragOrigItem.id:null;
surface.paintFrame({
staticCtx:ctx,
activeCtx:forComposite?null:activeCtx,
items:doc.getItems(),
docVersion:typeof doc.getVersion==="function"?doc.getVersion():doc.getItems().length,
selectedId:doc.getSelectedId(),
excludedId,
isEditing,
forComposite,
draftItem:forComposite?null:draftItem,
draftAngleDeg:forComposite?null:draftAngleDeg,
activeEditItem:forComposite?null:dragPreviewItem,
activeSnap:forComposite?null:activeSnap,
typing:forComposite?null:typing,
caretVisible,
pixelBackdrop,
backdropToken:pixelBackdropRevision,
width:w,
height:h,
dpr:canvasDpr,
scrollX:sx,
scrollY:sy,
});
}
function redraw(){
renderCanvasLayer(false);
}
function stopCaretBlink(){
if(caretTimer!==null){
clearInterval(caretTimer);
caretTimer=null;
}
caretVisible=true;
}
function startCaretBlink(){
stopCaretBlink();
caretVisible=true;
caretTimer=setInterval(()=>{
if(!typing){
stopCaretBlink();
return;
}
caretVisible=!caretVisible;
redraw();
},530);
}
function commitTyping(){
if(!typing)return;
const draft=typing;
typing=null;
stopCaretBlink();
if(draft.text!==""){
doc.add({
type:"text",
x:draft.x,
y:draft.y,
text:draft.text,
color:draft.color,
width:draft.width,
});
renderBar();
}
redraw();
}
function cancelTyping(){
if(!typing)return;
typing=null;
stopCaretBlink();
redraw();
}
function renderStepsPanel(focusStepId=null){
if(!isEditing){
if(stepsPanel){
stepsPanel.remove();
stepsPanel=null;
}
editingStepInput=false;
return;
}
const items=doc.getItems();
const steps=items
.filter((it)=>it.type==="step"||it.type==="stepArrow")
.sort((a,b)=>(a.step||0)-(b.step||0));
const redactCount=items.filter((it)=>it.type==="redact").length;
if(steps.length===0&&redactCount===0){
if(stepsPanel){
stepsPanel.remove();
stepsPanel=null;
}
editingStepInput=false;
return;
}
if(!stepsPanel){
stepsPanel=el("aside",{
class:"rl-draw-steps",
role:"region",
"aria-label":t("drawStepsPanelAria","Linked Step Notes"),
});
root.appendChild(stepsPanel);
}
const activeEl=root.activeElement;
const prevFocusedId=focusStepId||(activeEl&&activeEl.dataset?activeEl.dataset.stepId:null);
clear(stepsPanel);
const head=el("div",{class:"rl-draw-steps-head"},[
el("span",{
class:"rl-draw-steps-title",
text:steps.length>0
?t("drawStepNotesTitle","Step Notes ({n})",{n:steps.length})
:t("drawRedactTitle","Redacted Regions"),
}),
redactCount>0
?el("span",{
class:"rl-draw-redact-pill",
text:t("drawRedactCount","{n} blurred",{n:redactCount}),
})
:null,
]);
stepsPanel.appendChild(head);
if(steps.length>0){
const list=el("div",{class:"rl-draw-steps-list"});
for(const st of steps){
const isSel=doc.getSelectedId()===st.id;
const inputEl=el("input",{
class:"rl-draw-step-input",
type:"text",
"data-step-id":st.id,
value:st.note||"",
placeholder:t("drawStepNotePlaceholder","Describe step #{n} for agent…",{n:st.step||1}),
onFocus:()=>{
editingStepInput=true;
doc.select(st.id);
redraw();
},
onBlur:()=>{
editingStepInput=false;
},
onInput:(ev)=>{
const val=ev.target.value;
const current=doc.getItems().find((x)=>x.id===st.id);
if(current){
doc.update(st.id,{...current,note:val},false);
scheduleRedraw();
}
},
onKeydown:(ev)=>{
ev.stopPropagation();
if(ev.key==="Enter"||ev.key==="Escape"){
ev.preventDefault();
inputEl.blur();
}
},
});
const row=el(
"div",
{
class:`rl-draw-step-row${isSel?" is-selected":""}`,
onClick:(ev)=>{
if(ev.target.tagName==="BUTTON")return;
doc.select(st.id);
redraw();
},
},
[
el("span",{
class:"rl-draw-step-num",
style:{
background:st.color||"#e11d2e",
color:st.color==="#f5f4f0"||st.color==="#f59e0b"?"#111216":"#ffffff",
},
text:String(st.step||1),
}),
el("div",{class:"rl-draw-step-main"},[
st.targetLabel||st.targetSelector
?el("div",{
class:"rl-draw-step-target",
title:st.targetSelector||st.targetLabel,
text:st.targetLabel||st.targetSelector,
})
:null,
inputEl,
]),
el(
"button",
{
class:"rl-icon-btn",
type:"button",
title:t("delete","Delete"),
"aria-label":t("delete","Delete"),
onClick:()=>{
doc.remove(st.id);
redraw();
renderBar();
renderStepsPanel();
},
},
[svgIcon("close",12)]
),
]
);
list.appendChild(row);
}
stepsPanel.appendChild(list);
if(prevFocusedId){
const targetInput=stepsPanel.querySelector(`input[data-step-id="${prevFocusedId}"]`);
if(targetInput&&typeof targetInput.focus==="function"){
targetInput.focus({preventScroll:true});
}
}
}else{
stepsPanel.appendChild(
el("div",{
class:"rl-draw-steps-hint",
text:t("drawRedactHint","Sensitive regions will be irreversibly pixelated before sending the screenshot."),
})
);
}
}
function eraseAt(x,y,deferRender=false){
const idx=hitTestDraw(doc.getItems(),x,y,12);
if(idx===-1)return false;
doc.remove(doc.getItems()[idx].id);
if(!deferRender){
redraw();
renderBar();
renderStepsPanel();
}
return true;
}
function updateCursorAt(x,y){
if(!canvas)return;
if(activeTool!==null){
canvas.style.cursor=activeTool==="text"?"text":"crosshair";
return;
}
const items=doc.getItems();
const selItem=items.find((it)=>it.id===doc.getSelectedId());
if(selItem){
const h=hitTestHandle(selItem,x,y);
if(h){
canvas.style.cursor=resizeHandleCursor(h);
return;
}
}
canvas.style.cursor=hitTestDraw(items,x,y)!==-1?"move":"default";
}
function resolveSnapPoint(pt,ev){
if(!snapEnabled||ev?.altKey){
activeSnap=null;
return{x:pt.x,y:pt.y,snap:null};
}
const targets=refreshSnapTargets(false);
const snap=findBestDomSnap(pt,targets,{threshold:14});
activeSnap=snap.snapped?snap:null;
return{x:snap.x,y:snap.y,snap:snap.snapped?snap:null};
}
function onPointerDown(ev){
if(!isEditing||ev.button!==0||(magnetic&&magnetic.isDragging()))return;
if(menu){
closeMenu();
return;
}
const rawPt=toPagePoint(ev);
if(activeTool!=="text"&&typing!==null){
commitTyping();
}
if(activeTool==="eraser"){
eraseAt(rawPt.x,rawPt.y);
return;
}
if(activeTool==="step"){
const{x,y,snap}=resolveSnapPoint(rawPt,ev);
const hitTarget=snap?.target||findTargetContainingPoint({x,y},refreshSnapTargets(false));
const created=doc.add({
type:"step",
x,
y,
step:doc.nextStepNumber(),
note:"",
targetSelector:hitTarget?.selector||"",
targetLabel:hitTarget?.label||"",
targetAnchor:snap?.anchor||"",
color:activeColor,
width:activeWidth,
});
doc.select(created.id);
activeSnap=null;
redraw();
renderBar();
renderStepsPanel(created.id);
return;
}
if(activeTool==="text"){
ev.preventDefault();
if(typing!==null)commitTyping();
doc.select(null);
typing={x:rawPt.x,y:rawPt.y,color:activeColor,width:activeWidth,text:""};
if(canvas)canvas.focus({preventScroll:true});
startCaretBlink();
redraw();
return;
}
if(activeTool===null){
const items=doc.getItems();
const selItem=items.find((it)=>it.id===doc.getSelectedId());
if(selItem){
const handle=hitTestHandle(selItem,rawPt.x,rawPt.y,12);
if(handle){
dragMode="resize";
resizeHandle=handle;
dragStart={x:rawPt.x,y:rawPt.y};
dragOrigItem=JSON.parse(JSON.stringify(selItem));
dragPreviewItem=JSON.parse(JSON.stringify(selItem));
dragMoved=false;
redraw();
return;
}
}
const hitIdx=hitTestDraw(items,rawPt.x,rawPt.y);
if(hitIdx!==-1){
const hit=items[hitIdx];
doc.select(hit.id);
dragMode="move";
dragStart={x:rawPt.x,y:rawPt.y};
dragOrigItem=JSON.parse(JSON.stringify(hit));
dragPreviewItem=JSON.parse(JSON.stringify(hit));
dragMoved=false;
redraw();
renderStepsPanel();
return;
}
doc.select(null);
redraw();
renderStepsPanel();
return;
}
const useSnap=SNAP_TOOLS.has(activeTool);
const startRes=useSnap?resolveSnapPoint(rawPt,ev):{x:rawPt.x,y:rawPt.y,snap:null};
const sx=startRes.x;
const sy=startRes.y;
dragMode="draw";
dragStart={x:sx,y:sy,rawX:rawPt.x,rawY:rawPt.y};
draftAngleDeg=null;
if(activeTool==="stroke"){
draftItem={type:"stroke",points:[{x:rawPt.x,y:rawPt.y}],color:activeColor,width:activeWidth};
}else if(activeTool==="line"||activeTool==="arrow"){
draftItem={type:activeTool,x1:sx,y1:sy,x2:sx,y2:sy,color:activeColor,width:activeWidth};
}else if(activeTool==="stepArrow"){
draftItem={
type:"stepArrow",
x1:sx,
y1:sy,
x2:sx,
y2:sy,
step:doc.nextStepNumber(),
note:"",
targetSelector:"",
targetLabel:"",
targetAnchor:"",
color:activeColor,
width:activeWidth,
};
}else if(activeTool==="redact"){
ensurePixelBackdrop(false);
draftItem={
type:"redact",
x:sx,
y:sy,
w:0,
h:0,
redactMode,
samplePalette:samplePaletteAtClient(ev.clientX,ev.clientY),
color:activeColor,
width:activeWidth,
};
}else if(activeTool==="rect"||activeTool==="ellipse"){
draftItem={type:activeTool,x:sx,y:sy,w:0,h:0,color:activeColor,width:activeWidth};
}
redraw();
}
function onPointerMove(ev){
if(!isEditing||(magnetic&&magnetic.isDragging()))return;
const scrollX=window.scrollX||0;
const scrollY=window.scrollY||0;
const rawPt=clientToPagePoint(ev.clientX,ev.clientY,scrollX,scrollY);
if(activeTool==="eraser"&&ev.buttons===1){
const sample=extractCoalescedPagePoints(ev,scrollX,scrollY,null,{minDistPx:2});
surface.recordCoalescedSample(sample.rawCount,sample.points.length);
let erasedAny=false;
for(let i=0;i<sample.points.length;i++){
if(eraseAt(sample.points[i].x,sample.points[i].y,true)){
erasedAny=true;
}
}
if(erasedAny){
scheduleRedraw();
renderBar();
renderStepsPanel();
}
return;
}
if(!dragMode){
updateCursorAt(rawPt.x,rawPt.y);
if(activeTool&&SNAP_TOOLS.has(activeTool)&&snapEnabled&&!ev.altKey){
const prevSnapped=activeSnap;
const{snap}=resolveSnapPoint(rawPt,ev);
if(Boolean(prevSnapped)!==Boolean(snap)||(snap&&prevSnapped&&(snap.x!==prevSnapped.x||snap.y!==prevSnapped.y))){
scheduleRedraw();
}
}else if(activeSnap){
activeSnap=null;
scheduleRedraw();
}
return;
}
if(dragMode==="draw"&&draftItem){
if(draftItem.type==="stroke"){
const pts=draftItem.points;
const lastPt=pts.length>0?pts[pts.length-1]:null;
const sample=extractCoalescedPagePoints(ev,scrollX,scrollY,lastPt,{
minDistPx:1.25,
finalMinDistPx:0.5,
});
surface.recordCoalescedSample(sample.rawCount,sample.points.length);
if(sample.points.length===0)return;
for(let i=0;i<sample.points.length;i++){
pts.push(sample.points[i]);
}
}else if(draftItem.type==="line"||draftItem.type==="arrow"||draftItem.type==="stepArrow"){
if(ev.shiftKey){
activeSnap=null;
const snapped=snapAngle({x:draftItem.x1,y:draftItem.y1},{x:rawPt.x,y:rawPt.y});
draftItem.x2=snapped.x;
draftItem.y2=snapped.y;
draftAngleDeg=Math.round(
((Math.atan2(snapped.y-draftItem.y1,snapped.x-draftItem.x1)*180)/Math.PI+360)%360
);
}else{
const{x,y,snap}=resolveSnapPoint(rawPt,ev);
draftItem.x2=x;
draftItem.y2=y;
if(draftItem.type==="stepArrow"){
draftItem.targetSelector=snap?.target?.selector||"";
draftItem.targetLabel=snap?.target?.label||"";
draftItem.targetAnchor=snap?.anchor||"";
}
draftAngleDeg=null;
}
}else if(draftItem.type==="rect"||draftItem.type==="ellipse"||draftItem.type==="redact"){
const{x,y}=resolveSnapPoint(rawPt,ev);
draftItem.w=x-draftItem.x;
draftItem.h=y-draftItem.y;
}
scheduleRedraw();
}else if(dragMode==="move"&&dragOrigItem&&dragStart){
dragPreviewItem=moveDrawItem(dragOrigItem,rawPt.x-dragStart.x,rawPt.y-dragStart.y);
dragMoved=true;
scheduleRedraw();
}else if(dragMode==="resize"&&dragOrigItem&&resizeHandle){
let targetX=rawPt.x;
let targetY=rawPt.y;
let snapRes=null;
if(!ev.shiftKey&&resizeHandle!=="mid"){
const res=resolveSnapPoint(rawPt,ev);
targetX=res.x;
targetY=res.y;
snapRes=res.snap;
}else{
activeSnap=null;
}
const resized=applyResize(dragOrigItem,resizeHandle,targetX,targetY,ev.shiftKey);
if(resized.type==="stepArrow"&&resizeHandle==="p2"&&snapRes?.target){
resized.targetSelector=snapRes.target.selector||"";
resized.targetLabel=snapRes.target.label||"";
resized.targetAnchor=snapRes.anchor||"";
}
dragPreviewItem=resized;
dragMoved=true;
scheduleRedraw();
}
}
function onPointerUp(ev){
if(!dragMode)return;
let focusNewStepId=null;
if(dragMode==="draw"&&draftItem){
let tooSmall=
(draftItem.type==="stroke"&&(draftItem.points||[]).length<2)||
((draftItem.type==="line"||draftItem.type==="arrow"||draftItem.type==="stepArrow")&&
Math.hypot(draftItem.x2-draftItem.x1,draftItem.y2-draftItem.y1)<5)||
((draftItem.type==="rect"||draftItem.type==="ellipse"||draftItem.type==="redact")&&
Math.abs(draftItem.w)<5&&
Math.abs(draftItem.h)<5);
if(tooSmall&&(draftItem.type==="redact"||draftItem.type==="rect")&&snapEnabled&&!ev?.altKey&&dragStart){
const hitEl=findTargetContainingPoint({x:dragStart.rawX,y:dragStart.rawY},refreshSnapTargets(false));
if(hitEl&&hitEl.w>=14&&hitEl.h>=14){
draftItem.x=hitEl.x-2;
draftItem.y=hitEl.y-2;
draftItem.w=hitEl.w+4;
draftItem.h=hitEl.h+4;
tooSmall=false;
}
}
if(!tooSmall){
if(draftItem.type==="stepArrow"&&!draftItem.targetSelector){
const hitEl=findTargetContainingPoint({x:draftItem.x2,y:draftItem.y2},refreshSnapTargets(false));
if(hitEl){
draftItem.targetSelector=hitEl.selector||"";
draftItem.targetLabel=hitEl.label||"";
}
}
const created=doc.add(draftItem);
doc.select(created.id);
if(created.type==="stepArrow"){
focusNewStepId=created.id;
}else if(created.type!=="redact"){
activeTool=null;
}
}
draftItem=null;
draftAngleDeg=null;
activeSnap=null;
renderBar();
renderStepsPanel(focusNewStepId);
}else if((dragMode==="move"||dragMode==="resize")&&dragOrigItem){
if(dragMoved&&dragPreviewItem){
doc.update(dragOrigItem.id,dragPreviewItem,true);
renderBar();
renderStepsPanel();
}
activeSnap=null;
}
dragMode=null;
resizeHandle=null;
dragStart=null;
dragOrigItem=null;
dragPreviewItem=null;
dragMoved=false;
redrawScheduler.cancel();
redraw();
}
function onKeyDown(ev){
if(!isEditing||!canvas)return;
if(editingStepInput)return;
if(typing!==null){
if(!ev.ctrlKey&&!ev.metaKey&&!ev.altKey){
ev.preventDefault();
ev.stopPropagation();
if(ev.key==="Enter"){
commitTyping();
}else if(ev.key==="Escape"){
cancelTyping();
}else if(ev.key==="Backspace"){
typing.text=Array.from(typing.text).slice(0,-1).join("");
startCaretBlink();
redraw();
}else if(ev.key.length===1){
typing.text+=ev.key;
startCaretBlink();
redraw();
}
}
return;
}
if((ev.key==="Delete"||ev.key==="Backspace")&&doc.getSelectedId()){
ev.preventDefault();
doc.remove(doc.getSelectedId());
redraw();
renderBar();
renderStepsPanel();
}else if((ev.metaKey||ev.ctrlKey)&&ev.key.toLowerCase()==="z"){
ev.preventDefault();
if(ev.shiftKey)doc.redo();
else doc.undo();
redraw();
renderBar();
renderStepsPanel();
}
}
function openFlyout(kind,anchor,rows,onPick,activeValue){
if(openMenuKind===kind){
closeMenu();
return;
}
closeMenu();
openMenuKind=kind;
openMenuAnchor=anchor;
if(anchor)anchor.setAttribute("aria-expanded","true");
menu=el("div",{class:"rl-dmenu",role:"menu"});
for(const row of rows){
const isActive=row.value===activeValue;
menu.appendChild(
el(
"button",
{
class:`rl-dmenu-item${isActive?" is-active":""}`,
type:"button",
role:"menuitem",
onClick:()=>{
closeMenu();
onPick(row.value);
},
},
[
row.icon?svgIcon(row.icon,15):null,
row.color?el("span",{class:"rl-dcolor-dot",style:{background:row.color}}):null,
row.width?el("span",{class:"rl-dwidth-line",style:{height:`${row.width}px`}}):null,
el("span",{text:row.label}),
]
)
);
}
root.appendChild(menu);
const ar=anchor.getBoundingClientRect();
const mw=menu.offsetWidth||168;
const mh=menu.offsetHeight||190;
const left=Math.max(10,Math.min(window.innerWidth-mw-10,ar.left+ar.width/2-mw/2));
const drawDock=store.getState().settings.drawDock||"top-center";
const preferUp=drawDock.startsWith("bottom");
const top=preferUp
?ar.top-mh-8>=10
?ar.top-mh-8
:Math.min(window.innerHeight-mh-10,ar.bottom+8)
:ar.bottom+8+mh<window.innerHeight
?ar.bottom+8
:Math.max(10,ar.top-mh-8);
menu.style.left=`${Math.round(left)}px`;
menu.style.top=`${Math.round(top)}px`;
}
function renderBar(){
if(!bar||(magnetic&&magnetic.isDragging()))return;
syncDrawDockAttrs();
bar.setAttribute("aria-label",t("drawStudioAria","Vector Drawing Studio"));
clear(bar);
const activeShapeDef=SHAPE_DEFS.find((s)=>s.id===activeTool&&s.id!=="stepArrow");
const displayShapeDef=activeShapeDef||SHAPE_DEFS.find((s)=>s.id===lastShape&&s.id!=="stepArrow")||SHAPE_DEFS[1];
const isShapeActive=Boolean(activeShapeDef);
const toggleSimpleTool=(toolId)=>{
closeMenu();
commitTyping();
activeTool=activeTool===toolId?null:toolId;
activeSnap=null;
doc.select(null);
redraw();
renderBar();
};
const grip=el(
"button",
{
class:"rl-grip",
type:"button",
title:t("dragDrawDock","Drag to move draw bar · Double-click to recenter"),
"aria-label":t("drawDockMoveAria","Move drawing toolbar"),
},
[svgIcon("grip",14)]
);
grip.addEventListener("pointerdown",(ev)=>{
ev.preventDefault();
if(magnetic)magnetic.startDrag(ev,{immediate:true});
});
grip.addEventListener("dblclick",(ev)=>{
ev.preventDefault();
if(magnetic)magnetic.animateDockTo("top-center");
});
const toolGroup=el("div",{class:"rl-seg-track"});
toolGroup.appendChild(
el(
"button",
{
class:`rl-tool-btn is-icon${activeTool==="stroke"?" is-active":""}`,
type:"button",
title:t("drawBrush","Brush"),
"aria-label":t("drawBrush","Brush"),
onClick:()=>toggleSimpleTool("stroke"),
},
[svgIcon("draw",15)]
)
);
const shapesBtn=el(
"button",
{
class:`rl-tool-btn rl-tool-grouped${isShapeActive?" is-active":""}`,
type:"button",
title:t("drawShapes","Shapes"),
"aria-label":t("drawShapes","Shapes"),
"aria-haspopup":"menu",
"aria-expanded":String(openMenuKind==="shapes"),
onClick:()=>{
commitTyping();
openFlyout(
"shapes",
shapesBtn,
SHAPE_DEFS.map((def)=>({
value:def.id,
icon:def.icon,
label:t(def.labelKey,def.fallback),
})),
(picked)=>{
if(picked!=="stepArrow")lastShape=picked;
activeTool=picked;
activeSnap=null;
doc.select(null);
redraw();
renderBar();
},
isShapeActive?activeTool:activeTool==="stepArrow"?"stepArrow":null
);
},
},
[svgIcon(displayShapeDef.icon,15),el("span",{class:"rl-dchev"},[svgIcon("chevronDown",11)])]
);
toolGroup.appendChild(shapesBtn);
toolGroup.appendChild(
el(
"button",
{
class:`rl-tool-btn is-icon${activeTool==="stepArrow"?" is-active":""}`,
type:"button",
"data-draw-tool":"stepArrow",
title:t("drawStepArrowHint","Numbered arrow linked to agent notes (1, 2, 3)"),
"aria-label":t("drawStepArrow","Numbered arrow"),
onClick:()=>toggleSimpleTool("stepArrow"),
},
[svgIcon("stepArrow",15)]
)
);
const redactBtn=el(
"button",
{
class:`rl-tool-btn rl-tool-grouped${activeTool==="redact"?" is-active":""}`,
type:"button",
"data-draw-tool":"redact",
title:t("drawRedactToolHint","Blur / Redact sensitive data (click element or drag box)"),
"aria-label":t("drawRedactTool","Blur / Redact"),
"aria-haspopup":"menu",
"aria-expanded":String(openMenuKind==="redact"),
onClick:()=>{
commitTyping();
if(activeTool!=="redact"){
closeMenu();
activeTool="redact";
activeSnap=null;
doc.select(null);
redraw();
renderBar();
}else{
openFlyout(
"redact",
redactBtn,
[
{value:"mosaic",icon:"redact",label:t("drawRedactMosaic","Blur / Mosaic")},
{value:"solid",icon:"rect",label:t("drawRedactSolid","Solid Blackout")},
],
(picked)=>{
redactMode=picked;
activeTool="redact";
renderBar();
},
redactMode
);
}
},
},
[svgIcon("redact",15),el("span",{class:"rl-dchev"},[svgIcon("chevronDown",11)])]
);
toolGroup.appendChild(redactBtn);
toolGroup.appendChild(
el(
"button",
{
class:`rl-tool-btn is-icon${activeTool==="text"?" is-active":""}`,
type:"button",
title:t("drawText","Text"),
"aria-label":t("drawText","Text"),
onClick:()=>toggleSimpleTool("text"),
},
[svgIcon("text",15)]
)
);
toolGroup.appendChild(
el(
"button",
{
class:`rl-tool-btn is-icon${activeTool==="eraser"?" is-active":""}`,
type:"button",
title:t("drawErase","Erase"),
"aria-label":t("drawErase","Erase"),
onClick:()=>toggleSimpleTool("eraser"),
},
[svgIcon("eraser",15)]
)
);
toolGroup.appendChild(
el(
"button",
{
class:`rl-tool-btn is-icon${activeTool===null?" is-active":""}`,
type:"button",
title:t("drawSelect","Select & adjust points"),
"aria-label":t("drawSelect","Select & adjust points"),
onClick:()=>{
closeMenu();
commitTyping();
activeTool=null;
activeSnap=null;
redraw();
renderBar();
},
},
[svgIcon("pointer",15)]
)
);
const snapBtn=el(
"button",
{
class:`rl-icon-btn${snapEnabled?" is-snap-on":""}`,
type:"button",
"data-draw-snap":snapEnabled?"on":"off",
"aria-pressed":snapEnabled?"true":"false",
title:snapEnabled
?t("drawSnapOnHint","Smart DOM Snap ON (hold Alt to bypass)")
:t("drawSnapOffHint","Smart DOM Snap OFF (click to enable)"),
"aria-label":t("drawSnapLabel","Smart DOM Snap"),
onClick:()=>{
snapEnabled=!snapEnabled;
if(!snapEnabled)activeSnap=null;
else refreshSnapTargets(true);
redraw();
renderBar();
},
},
[svgIcon("magnet",15)]
);
const colorBtn=el(
"button",
{
class:"rl-tool-btn rl-tool-grouped",
type:"button",
title:t("drawColor","Color"),
"aria-label":t("drawColor","Color"),
"aria-haspopup":"menu",
onClick:()=>{
openFlyout(
"color",
colorBtn,
DRAW_COLORS.map((c)=>({value:c.value,color:c.value,label:t(c.labelKey,c.name)})),
(val)=>{
activeColor=val;
if(typing){
typing.color=val;
redraw();
}
renderBar();
},
activeColor
);
},
},
[
el("span",{class:"rl-dcolor-dot",style:{background:activeColor}}),
el("span",{class:"rl-dchev"},[svgIcon("chevronDown",11)]),
]
);
const widthBtn=el(
"button",
{
class:"rl-tool-btn rl-tool-grouped",
type:"button",
title:t("drawWidth","Thickness"),
"aria-label":t("drawWidth","Thickness"),
"aria-haspopup":"menu",
onClick:()=>{
openFlyout(
"width",
widthBtn,
DRAW_WIDTHS.map((w)=>({value:w.value,width:w.value,label:t(w.labelKey,w.fallback)})),
(val)=>{
activeWidth=val;
renderBar();
},
activeWidth
);
},
},
[
el("span",{class:"rl-dwidth-line",style:{width:"16px",height:`${activeWidth}px`}}),
el("span",{class:"rl-dchev"},[svgIcon("chevronDown",11)]),
]
);
const undoBtn=el(
"button",
{
class:"rl-icon-btn",
type:"button",
disabled:!doc.canUndo(),
title:t("drawUndo","Undo"),
"aria-label":t("drawUndo","Undo"),
onClick:()=>{
closeMenu();
commitTyping();
doc.undo();
redraw();
renderBar();
renderStepsPanel();
},
},
[svgIcon("undo",15)]
);
const redoBtn=el(
"button",
{
class:"rl-icon-btn",
type:"button",
disabled:!doc.canRedo(),
title:t("drawRedo","Redo"),
"aria-label":t("drawRedo","Redo"),
onClick:()=>{
closeMenu();
commitTyping();
doc.redo();
redraw();
renderBar();
renderStepsPanel();
},
},
[svgIcon("redo",15)]
);
const clearBtn=el(
"button",
{
class:"rl-icon-btn is-danger",
type:"button",
disabled:doc.getItems().length===0,
title:t("drawClear","Clear drawings"),
"aria-label":t("drawClear","Clear drawings"),
onClick:()=>{
closeMenu();
cancelTyping();
doc.clear();
redraw();
renderBar();
renderStepsPanel();
},
},
[svgIcon("trash",15)]
);
const sendBtn=el(
"button",
{
class:"rl-btn is-primary is-sm",
type:"button",
disabled:sending||(doc.getItems().length===0&&!typing?.text),
onClick:()=>{
if(sending)return;
closeMenu();
commitTyping();
const items=doc.serialize();
doc.select(null);
activeSnap=null;
const redactions=normalizeRedactionRegions(items,{
scrollX:window.scrollX||0,
scrollY:window.scrollY||0,
width:window.innerWidth,
height:window.innerHeight,
});
const summary=buildSketchPayloadSummary(items);
renderCanvasLayer(false);
const fallbackDataUrl=canvas?canvas.toDataURL("image/png"):"";
if(redactions.length>0){
renderCanvasLayer(true);
}
const dataUrl=canvas?canvas.toDataURL("image/png"):"";
renderCanvasLayer(false);
sending=true;
renderBar();
Promise.resolve(
onSend
?onSend({
items,
dataUrl,
fallbackDataUrl,
redactions,
stepNotes:summary.stepNotes,
redactionCount:summary.redactionCount,
comment:summary.comment,
width:window.innerWidth,
height:window.innerHeight,
})
:undefined
)
.catch(()=>{})
.finally(()=>{
sending=false;
renderBar();
renderStepsPanel();
});
},
},
[svgIcon("send",13),el("span",{text:t("sendSketch","Send Sketch")})]
);
const closeBtn=el(
"button",
{
class:"rl-icon-btn",
type:"button",
title:t("drawExit","Exit canvas"),
"aria-label":t("drawExit","Exit canvas"),
onClick:()=>{
closeMenu();
commitTyping();
if(onClose)onClose();
},
},
[svgIcon("close",15)]
);
bar.appendChild(grip);
bar.appendChild(toolGroup);
bar.appendChild(el("span",{class:"rl-divider"}));
bar.appendChild(snapBtn);
bar.appendChild(colorBtn);
bar.appendChild(widthBtn);
bar.appendChild(el("span",{class:"rl-divider"}));
bar.appendChild(undoBtn);
bar.appendChild(redoBtn);
bar.appendChild(clearBtn);
bar.appendChild(sendBtn);
bar.appendChild(closeBtn);
if(canvas){
canvas.style.cursor=activeTool===null?"default":activeTool==="text"?"text":"crosshair";
}
}
function ensureCanvas(){
if(canvas)return;
canvas=el("canvas",{class:"rl-draw-canvas",tabindex:"-1"});
activeCanvas=el("canvas",{class:"rl-draw-canvas-active","aria-hidden":"true"});
root.appendChild(canvas);
root.appendChild(activeCanvas);
window.addEventListener("resize",resizeCanvas);
window.addEventListener("scroll",scheduleRedraw,{passive:true,capture:true});
resizeCanvas();
}
function removeCanvas(){
redrawScheduler.cancel();
surface.dispose();
if(!canvas&&!activeCanvas)return;
if(canvas){
canvas.removeEventListener("pointerdown",onPointerDown);
canvas.remove();
canvas=null;
ctx=null;
}
if(activeCanvas){
activeCanvas.remove();
activeCanvas=null;
activeCtx=null;
}
window.removeEventListener("resize",resizeCanvas);
window.removeEventListener("scroll",scheduleRedraw,{capture:true});
}
function syncCanvasVisibility(){
const st=store.getState();
const visible=shouldShowDrawCanvas({
active:isEditing,
itemCount:doc.getItems().length,
pinsHidden:Boolean(st.pinsHidden),
minimized:Boolean(st.minimized),
});
if(!visible){
removeCanvas();
return;
}
ensureCanvas();
canvas.classList.toggle("is-passive",!isEditing);
if(activeCanvas){
activeCanvas.style.display=isEditing?"":"none";
}
if(!isEditing){
canvas.style.cursor="default";
}else{
canvas.style.cursor=activeTool===null?"default":activeTool==="text"?"text":"crosshair";
}
redraw();
}
function onViewportScrollForBackdrop(){
if(!isEditing)return;
if(backdropScrollTimer!==null)clearTimeout(backdropScrollTimer);
backdropScrollTimer=setTimeout(()=>{
backdropScrollTimer=null;
if(isEditing&&(activeTool==="redact"||doc.getItems().some((it)=>it.type==="redact"))){
ensurePixelBackdrop(true);
}
},140);
}
function open(){
if(isEditing)return;
isEditing=true;
ensureCanvas();
refreshSnapTargets(true);
if(activeTool==="redact"||doc.getItems().some((it)=>it.type==="redact")){
ensurePixelBackdrop(false);
}
canvas.classList.remove("is-passive");
canvas.addEventListener("pointerdown",onPointerDown);
window.addEventListener("pointermove",onPointerMove,{capture:true,passive:true});
window.addEventListener("pointerup",onPointerUp,true);
window.addEventListener("keydown",onKeyDown,true);
window.addEventListener("scroll",onViewportScrollForBackdrop,{passive:true});
barWrap=el("div",{class:"rl-draw-wrap"});
barInner=el("div",{class:"rl-draw-inner"});
bar=el("div",{
class:"rl-draw-bar",
role:"toolbar",
"aria-label":t("drawStudioAria","Vector Drawing Studio"),
});
barInner.appendChild(bar);
barWrap.appendChild(barInner);
magnetic=createMagneticDockController(root,{
wrap:barWrap,
inner:barInner,
barEl:bar,
getDock:()=>store.getState().settings.drawDock||"top-center",
setDock:(nextDock)=>{
if(actions&&typeof actions.setDrawDock==="function"){
actions.setDrawDock(nextDock);
}else{
store.updateSettings({drawDock:nextDock});
}
},
defaultDock:"top-center",
t,
getAvoidDock:()=>store.getState().settings.dock,
onDragStart:()=>{
closeMenu();
commitTyping();
},
onDragEnd:()=>{
syncDrawDockAttrs();
},
});
bar.addEventListener("pointerdown",(ev)=>{
if(ev.target===bar){
magnetic.startDrag(ev,{immediate:false});
}
});
root.appendChild(barWrap);
renderBar();
renderStepsPanel();
redraw();
}
function close(){
closeMenu();
commitTyping();
draftItem=null;
draftAngleDeg=null;
activeSnap=null;
dragMode=null;
resizeHandle=null;
dragStart=null;
dragOrigItem=null;
dragPreviewItem=null;
dragMoved=false;
editingStepInput=false;
doc.select(null);
isEditing=false;
if(magnetic){
magnetic.destroy();
magnetic=null;
}
if(canvas){
canvas.removeEventListener("pointerdown",onPointerDown);
}
if(activeCtx){
surface.resetActive(activeCtx,window.innerWidth,window.innerHeight,canvasDpr);
}
if(barWrap){
barWrap.remove();
barWrap=null;
barInner=null;
bar=null;
}
if(stepsPanel){
stepsPanel.remove();
stepsPanel=null;
}
window.removeEventListener("pointermove",onPointerMove,true);
window.removeEventListener("pointerup",onPointerUp,true);
window.removeEventListener("keydown",onKeyDown,true);
window.removeEventListener("scroll",onViewportScrollForBackdrop);
if(backdropScrollTimer!==null){
clearTimeout(backdropScrollTimer);
backdropScrollTimer=null;
}
redrawScheduler.cancel();
syncCanvasVisibility();
}
const unsub=store.subscribe((st,changed)=>{
if(changed.includes("mode")||changed.includes("minimized")){
if(st.mode==="draw"&&!st.minimized)open();
else close();
return;
}
if(changed.includes("pinsHidden")){
syncCanvasVisibility();
return;
}
if(changed.includes("settings")&&barWrap){
syncDrawDockAttrs();
renderBar();
}
});
return{
open,
close,
isTyping:()=>typing!==null||editingStepInput,
getDocument:()=>doc,
getRenderStats:()=>surface.getStats(),
animateDrawDockTo:(target)=>magnetic&&magnetic.animateDockTo(target),
setTool:(tool)=>{
commitTyping();
if(SHAPE_IDS.has(tool)&&tool!=="stepArrow")lastShape=tool;
activeTool=tool;
activeSnap=null;
renderBar();
redraw();
},
destroy(){
unsub();
close();
removeCanvas();
},
};
}
exports.createDrawStudio=createDrawStudio;
};
const __rt=globalThis.__LR_RUNTIME__;
if(__rt&&typeof __rt.register==="function"){
__rt.register("draw",__mods,{css:".rl-draw-canvas{position:fixed;inset:0;z-index:50;pointer-events:auto;cursor:crosshair;outline:none}.rl-draw-canvas.is-passive{z-index:30;pointer-events:none;cursor:default}.rl-draw-canvas-active{position:fixed;inset:0;z-index:51;pointer-events:none;outline:none}.rl-draw-wrap{position:fixed;z-index:68;display:flex;flex-direction:column;align-items:center;pointer-events:none}.rl-draw-inner{display:flex;flex-direction:inherit;align-items:inherit;pointer-events:none;contain:layout style;will-change:transform}.rl-draw-wrap[data-dock=\"top-center\"]{top:16px;left:50%;transform:translateX(-50%)}.rl-draw-wrap[data-dock=\"top-left\"]{top:16px;left:16px;align-items:flex-start}.rl-draw-wrap[data-dock=\"top-right\"]{top:16px;right:16px;align-items:flex-end}.rl-draw-wrap[data-dock=\"bottom-center\"]{bottom:16px;left:50%;transform:translateX(-50%)}.rl-draw-wrap[data-dock=\"bottom-left\"]{bottom:16px;left:16px;align-items:flex-start}.rl-draw-wrap[data-dock=\"bottom-right\"]{bottom:16px;right:16px;align-items:flex-end}.rl-draw-wrap[data-same-slot=\"true\"][data-dock^=\"top-\"]{top:108px}.rl-draw-wrap[data-same-slot=\"true\"][data-dock^=\"bottom-\"]{bottom:108px}.rl-draw-wrap.is-dragging-dock{z-index:75}.rl-draw-bar{pointer-events:auto;display:flex;align-items:center;gap:6px;padding:6px 9px;border-radius:14px;background:var(--rl-bg);backdrop-filter:blur(22px) saturate(165%);border:1px solid var(--rl-border);box-shadow:var(--rl-shadow-island),var(--rl-specular);max-width:calc(100vw - 24px);overflow-x:auto;user-select:none;animation:rl-enter-up 180ms var(--rl-ease);transition:box-shadow 200ms var(--rl-ease),border-color 200ms var(--rl-ease),opacity 180ms var(--rl-ease)}.rl-draw-wrap.is-dragging-dock .rl-draw-bar{cursor:grabbing;background:var(--rl-bg-solid);backdrop-filter:none;-webkit-backdrop-filter:none;border-color:color-mix(in srgb,var(--rl-ink) 55%,var(--rl-border-strong));box-shadow:0 8px 20px rgba(0,0,0,0.18);animation:none;transition:none}#rl-root[data-theme=\"light\"] .rl-draw-wrap.is-dragging-dock .rl-draw-bar{box-shadow:0 8px 20px rgba(0,0,0,0.18)}.rl-draw-wrap.is-dragging-dock .rl-grip{cursor:grabbing;color:var(--rl-ink);background:var(--rl-ink-soft);transition:none}.rl-draw-bar.is-landed{animation:rl-dock-land 300ms var(--rl-ease)}.rl-draw-bar .rl-btn{white-space:nowrap;flex-shrink:0}.rl-icon-btn.is-snap-on{color:#38bdf8;background:rgba(56,189,248,0.14);box-shadow:inset 0 0 0 1px rgba(56,189,248,0.36)}#rl-root[data-theme=\"light\"] .rl-icon-btn.is-snap-on{color:#0284c7;background:rgba(2,132,199,0.12);box-shadow:inset 0 0 0 1px rgba(2,132,199,0.34)}.rl-draw-steps{position:fixed;top:76px;right:16px;z-index:74;pointer-events:auto;width:min(328px,calc(100vw - 32px));max-height:min(380px,calc(100vh - 156px));display:flex;flex-direction:column;gap:8px;padding:11px 12px;border-radius:14px;background:var(--rl-bg);backdrop-filter:blur(22px) saturate(165%);border:1px solid var(--rl-border-strong);box-shadow:var(--rl-shadow-card),var(--rl-specular);animation:rl-enter-up 160ms var(--rl-ease)}.rl-draw-steps-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.rl-draw-steps-title{font-size:11.5px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:var(--rl-text-dim)}.rl-draw-redact-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:6px;font-family:var(--rl-mono);font-size:10.5px;font-weight:600;color:#fbbf24;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.34)}#rl-root[data-theme=\"light\"] .rl-draw-redact-pill{color:#b45309;background:rgba(180,83,9,0.1);border-color:rgba(180,83,9,0.28)}.rl-draw-steps-list{display:flex;flex-direction:column;gap:6px;overflow-y:auto;padding-right:2px}.rl-draw-step-row{display:flex;align-items:flex-start;gap:8px;padding:7px 8px;border-radius:10px;background:var(--rl-surface);border:1px solid var(--rl-border);transition:border-color 140ms var(--rl-ease),background 140ms var(--rl-ease)}.rl-draw-step-row.is-selected{border-color:color-mix(in srgb,var(--rl-ink) 60%,var(--rl-border-strong));background:var(--rl-surface-hover)}.rl-draw-step-num{flex-shrink:0;width:22px;height:22px;border-radius:99px;color:#ffffff;font-family:var(--rl-mono);font-size:11.5px;font-weight:700;display:grid;place-items:center;margin-top:1px;cursor:pointer}.rl-draw-step-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}.rl-draw-step-target{font-family:var(--rl-mono);font-size:10.5px;color:#38bdf8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#rl-root[data-theme=\"light\"] .rl-draw-step-target{color:#0369a1}.rl-draw-step-input{width:100%;height:28px;padding:0 8px;border-radius:7px;border:1px solid var(--rl-border);background:var(--rl-bg-solid);color:var(--rl-text);font-family:var(--rl-font);font-size:12px;outline:none;transition:border-color 140ms var(--rl-ease)}.rl-draw-step-input:focus{border-color:var(--rl-ink)}.rl-draw-step-input::placeholder{color:var(--rl-text-muted)}.rl-draw-steps-hint{font-size:11.5px;line-height:1.45;color:var(--rl-text-dim);padding:6px 8px;border-radius:8px;background:var(--rl-surface);border:1px dashed var(--rl-border-strong)}.rl-swatch-btn{width:22px;height:22px;border-radius:6px;border:2px solid transparent;display:grid;place-items:center;transition:transform 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-swatch-btn:hover{transform:scale(1.12)}.rl-swatch-btn.is-active{border-color:#ffffff;box-shadow:0 0 0 1.5px var(--rl-ink)}.rl-width-btn{width:26px;height:26px;border-radius:7px;display:grid;place-items:center;color:var(--rl-text-dim)}.rl-width-btn:hover{background:var(--rl-surface-hover)}.rl-width-btn.is-active{background:var(--rl-surface-hover);box-shadow:inset 0 0 0 1px var(--rl-border-strong)}.rl-width-dot{border-radius:50%;background:var(--rl-text)}.rl-tool-grouped{padding:0 7px 0 8px;gap:4px}.rl-dchev{display:inline-flex;align-items:center;opacity:0.7}.rl-dchev svg{width:11px !important;height:11px !important}.rl-dcolor-dot{width:14px;height:14px;border-radius:4px;border:1.5px solid rgba(255,255,255,0.28);flex-shrink:0;display:inline-block}.rl-dwidth-line{width:18px;border-radius:99px;background:var(--rl-text);flex-shrink:0;display:inline-block}.rl-dmenu{position:fixed;z-index:76;pointer-events:auto;min-width:158px;padding:5px;border-radius:12px;background:var(--rl-bg);backdrop-filter:blur(22px) saturate(160%);border:1px solid var(--rl-border-strong);box-shadow:var(--rl-shadow-card),var(--rl-specular);display:flex;flex-direction:column;gap:2px;animation:rl-enter-up 140ms var(--rl-ease)}.rl-dmenu-item{width:100%;height:32px;padding:0 10px;border-radius:8px;display:flex;align-items:center;gap:9px;font-size:12.5px;font-weight:500;color:var(--rl-text-dim);text-align:left;transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease)}.rl-dmenu-item:hover{background:var(--rl-surface-hover);color:var(--rl-text)}.rl-dmenu-item.is-active{background:var(--rl-ink-soft);color:var(--rl-ink);font-weight:600}"});
}else{
(globalThis.__LR_PENDING_CHUNKS__=globalThis.__LR_PENDING_CHUNKS__||[]).push(["draw",__mods,{css:".rl-draw-canvas{position:fixed;inset:0;z-index:50;pointer-events:auto;cursor:crosshair;outline:none}.rl-draw-canvas.is-passive{z-index:30;pointer-events:none;cursor:default}.rl-draw-canvas-active{position:fixed;inset:0;z-index:51;pointer-events:none;outline:none}.rl-draw-wrap{position:fixed;z-index:68;display:flex;flex-direction:column;align-items:center;pointer-events:none}.rl-draw-inner{display:flex;flex-direction:inherit;align-items:inherit;pointer-events:none;contain:layout style;will-change:transform}.rl-draw-wrap[data-dock=\"top-center\"]{top:16px;left:50%;transform:translateX(-50%)}.rl-draw-wrap[data-dock=\"top-left\"]{top:16px;left:16px;align-items:flex-start}.rl-draw-wrap[data-dock=\"top-right\"]{top:16px;right:16px;align-items:flex-end}.rl-draw-wrap[data-dock=\"bottom-center\"]{bottom:16px;left:50%;transform:translateX(-50%)}.rl-draw-wrap[data-dock=\"bottom-left\"]{bottom:16px;left:16px;align-items:flex-start}.rl-draw-wrap[data-dock=\"bottom-right\"]{bottom:16px;right:16px;align-items:flex-end}.rl-draw-wrap[data-same-slot=\"true\"][data-dock^=\"top-\"]{top:108px}.rl-draw-wrap[data-same-slot=\"true\"][data-dock^=\"bottom-\"]{bottom:108px}.rl-draw-wrap.is-dragging-dock{z-index:75}.rl-draw-bar{pointer-events:auto;display:flex;align-items:center;gap:6px;padding:6px 9px;border-radius:14px;background:var(--rl-bg);backdrop-filter:blur(22px) saturate(165%);border:1px solid var(--rl-border);box-shadow:var(--rl-shadow-island),var(--rl-specular);max-width:calc(100vw - 24px);overflow-x:auto;user-select:none;animation:rl-enter-up 180ms var(--rl-ease);transition:box-shadow 200ms var(--rl-ease),border-color 200ms var(--rl-ease),opacity 180ms var(--rl-ease)}.rl-draw-wrap.is-dragging-dock .rl-draw-bar{cursor:grabbing;background:var(--rl-bg-solid);backdrop-filter:none;-webkit-backdrop-filter:none;border-color:color-mix(in srgb,var(--rl-ink) 55%,var(--rl-border-strong));box-shadow:0 8px 20px rgba(0,0,0,0.18);animation:none;transition:none}#rl-root[data-theme=\"light\"] .rl-draw-wrap.is-dragging-dock .rl-draw-bar{box-shadow:0 8px 20px rgba(0,0,0,0.18)}.rl-draw-wrap.is-dragging-dock .rl-grip{cursor:grabbing;color:var(--rl-ink);background:var(--rl-ink-soft);transition:none}.rl-draw-bar.is-landed{animation:rl-dock-land 300ms var(--rl-ease)}.rl-draw-bar .rl-btn{white-space:nowrap;flex-shrink:0}.rl-icon-btn.is-snap-on{color:#38bdf8;background:rgba(56,189,248,0.14);box-shadow:inset 0 0 0 1px rgba(56,189,248,0.36)}#rl-root[data-theme=\"light\"] .rl-icon-btn.is-snap-on{color:#0284c7;background:rgba(2,132,199,0.12);box-shadow:inset 0 0 0 1px rgba(2,132,199,0.34)}.rl-draw-steps{position:fixed;top:76px;right:16px;z-index:74;pointer-events:auto;width:min(328px,calc(100vw - 32px));max-height:min(380px,calc(100vh - 156px));display:flex;flex-direction:column;gap:8px;padding:11px 12px;border-radius:14px;background:var(--rl-bg);backdrop-filter:blur(22px) saturate(165%);border:1px solid var(--rl-border-strong);box-shadow:var(--rl-shadow-card),var(--rl-specular);animation:rl-enter-up 160ms var(--rl-ease)}.rl-draw-steps-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.rl-draw-steps-title{font-size:11.5px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:var(--rl-text-dim)}.rl-draw-redact-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:6px;font-family:var(--rl-mono);font-size:10.5px;font-weight:600;color:#fbbf24;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.34)}#rl-root[data-theme=\"light\"] .rl-draw-redact-pill{color:#b45309;background:rgba(180,83,9,0.1);border-color:rgba(180,83,9,0.28)}.rl-draw-steps-list{display:flex;flex-direction:column;gap:6px;overflow-y:auto;padding-right:2px}.rl-draw-step-row{display:flex;align-items:flex-start;gap:8px;padding:7px 8px;border-radius:10px;background:var(--rl-surface);border:1px solid var(--rl-border);transition:border-color 140ms var(--rl-ease),background 140ms var(--rl-ease)}.rl-draw-step-row.is-selected{border-color:color-mix(in srgb,var(--rl-ink) 60%,var(--rl-border-strong));background:var(--rl-surface-hover)}.rl-draw-step-num{flex-shrink:0;width:22px;height:22px;border-radius:99px;color:#ffffff;font-family:var(--rl-mono);font-size:11.5px;font-weight:700;display:grid;place-items:center;margin-top:1px;cursor:pointer}.rl-draw-step-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}.rl-draw-step-target{font-family:var(--rl-mono);font-size:10.5px;color:#38bdf8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#rl-root[data-theme=\"light\"] .rl-draw-step-target{color:#0369a1}.rl-draw-step-input{width:100%;height:28px;padding:0 8px;border-radius:7px;border:1px solid var(--rl-border);background:var(--rl-bg-solid);color:var(--rl-text);font-family:var(--rl-font);font-size:12px;outline:none;transition:border-color 140ms var(--rl-ease)}.rl-draw-step-input:focus{border-color:var(--rl-ink)}.rl-draw-step-input::placeholder{color:var(--rl-text-muted)}.rl-draw-steps-hint{font-size:11.5px;line-height:1.45;color:var(--rl-text-dim);padding:6px 8px;border-radius:8px;background:var(--rl-surface);border:1px dashed var(--rl-border-strong)}.rl-swatch-btn{width:22px;height:22px;border-radius:6px;border:2px solid transparent;display:grid;place-items:center;transition:transform 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-swatch-btn:hover{transform:scale(1.12)}.rl-swatch-btn.is-active{border-color:#ffffff;box-shadow:0 0 0 1.5px var(--rl-ink)}.rl-width-btn{width:26px;height:26px;border-radius:7px;display:grid;place-items:center;color:var(--rl-text-dim)}.rl-width-btn:hover{background:var(--rl-surface-hover)}.rl-width-btn.is-active{background:var(--rl-surface-hover);box-shadow:inset 0 0 0 1px var(--rl-border-strong)}.rl-width-dot{border-radius:50%;background:var(--rl-text)}.rl-tool-grouped{padding:0 7px 0 8px;gap:4px}.rl-dchev{display:inline-flex;align-items:center;opacity:0.7}.rl-dchev svg{width:11px !important;height:11px !important}.rl-dcolor-dot{width:14px;height:14px;border-radius:4px;border:1.5px solid rgba(255,255,255,0.28);flex-shrink:0;display:inline-block}.rl-dwidth-line{width:18px;border-radius:99px;background:var(--rl-text);flex-shrink:0;display:inline-block}.rl-dmenu{position:fixed;z-index:76;pointer-events:auto;min-width:158px;padding:5px;border-radius:12px;background:var(--rl-bg);backdrop-filter:blur(22px) saturate(160%);border:1px solid var(--rl-border-strong);box-shadow:var(--rl-shadow-card),var(--rl-specular);display:flex;flex-direction:column;gap:2px;animation:rl-enter-up 140ms var(--rl-ease)}.rl-dmenu-item{width:100%;height:32px;padding:0 10px;border-radius:8px;display:flex;align-items:center;gap:9px;font-size:12.5px;font-weight:500;color:var(--rl-text-dim);text-align:left;transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease)}.rl-dmenu-item:hover{background:var(--rl-surface-hover);color:var(--rl-text)}.rl-dmenu-item.is-active{background:var(--rl-ink-soft);color:var(--rl-ink);font-weight:600}"}]);
}
})();
