(function(){
"use strict";
const __mods=Object.create(null);
__mods["core/hyperframes.js"]=function(__req,exports){
const HYPERFRAMES_FPS=30;
function clampVal(value,min,max){
return Math.max(min,Math.min(max,value));
}
const EASING={
linear:(t)=>t,
easeOutCubic:(t)=>1-Math.pow(1-clampVal(t,0,1),3),
easeOutQuart:(t)=>1-Math.pow(1-clampVal(t,0,1),4),
easeOutExpo:(t)=>{
const x=clampVal(t,0,1);
return x>=1?1:1-Math.pow(2,-10*x);
},
easeInOutCubic:(t)=>{
const x=clampVal(t,0,1);
return x<0.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2;
},
};
function hfInterpolate(frame,inputRange,outputRange,options={}){
if(!Array.isArray(inputRange)||!Array.isArray(outputRange)||inputRange.length<2){
return Number(outputRange?.[0])||0;
}
const extrapolateLeft=options.extrapolateLeft||"clamp";
const extrapolateRight=options.extrapolateRight||"clamp";
const easing=typeof options.easing==="function"?options.easing:EASING.linear;
const n=Math.min(inputRange.length,outputRange.length);
const f=Number(frame)||0;
if(f<=inputRange[0]){
if(extrapolateLeft==="clamp")return outputRange[0];
const span=inputRange[1]-inputRange[0]||1;
const rawT=(f-inputRange[0])/span;
return outputRange[0]+rawT*(outputRange[1]-outputRange[0]);
}
if(f>=inputRange[n-1]){
if(extrapolateRight==="clamp")return outputRange[n-1];
const span=inputRange[n-1]-inputRange[n-2]||1;
const rawT=(f-inputRange[n-2])/span;
return outputRange[n-2]+rawT*(outputRange[n-1]-outputRange[n-2]);
}
for(let i=0;i<n-1;i+=1){
const inStart=inputRange[i];
const inEnd=inputRange[i+1];
if(f>=inStart&&f<=inEnd){
const span=inEnd-inStart;
const rawT=span===0?1:(f-inStart)/span;
const eased=easing(clampVal(rawT,0,1));
return outputRange[i]+eased*(outputRange[i+1]-outputRange[i]);
}
}
return outputRange[n-1];
}
function hfSpring({frame,fps=HYPERFRAMES_FPS,delay=0,config={}}){
const localFrame=(Number(frame)||0)-(Number(delay)||0);
if(localFrame<=0)return 0;
const damping=Number(config.damping)>0?Number(config.damping):16;
const stiffness=Number(config.stiffness)>0?Number(config.stiffness):170;
const mass=Number(config.mass)>0?Number(config.mass):1;
const t=localFrame/Math.max(1,Number(fps)||HYPERFRAMES_FPS);
const omega0=Math.sqrt(stiffness/mass);
const zeta=damping/(2*Math.sqrt(stiffness*mass));
let value;
if(zeta<1){
const omegaD=omega0*Math.sqrt(1-zeta*zeta);
const envelope=Math.exp(-zeta*omega0*t);
value=1-envelope*(Math.cos(omegaD*t)+((zeta*omega0)/omegaD)*Math.sin(omegaD*t));
}else if(Math.abs(zeta-1)<1e-4){
value=1-Math.exp(-omega0*t)*(1+omega0*t);
}else{
const s1=-omega0*(zeta-Math.sqrt(zeta*zeta-1));
const s2=-omega0*(zeta+Math.sqrt(zeta*zeta-1));
const c2=s1/(s1-s2);
const c1=1-c2;
value=1-(c1*Math.exp(s1*t)+c2*Math.exp(s2*t));
}
if(Math.abs(1-value)<0.001&&t>0.35)return 1;
return Number(value.toFixed(4));
}
const PROMO_SCENES=[
{id:"hero",label:"01 Intro",from:0,duration:110},
{id:"pin",label:"02 Pin & Context",from:110,duration:155},
{id:"style",label:"03 Style Workbench",from:265,duration:160},
{id:"audit-draw",label:"04 A11y & Draw",from:425,duration:160},
{id:"handoff",label:"05 Dock & Handoff",from:585,duration:135},
];
const PROMO_DURATION_FRAMES=PROMO_SCENES.reduce((acc,s)=>Math.max(acc,s.from+s.duration),0);
const TOUR_CHAPTERS=[
{id:"pin",index:0,key:"C",mode:"comment",duration:150},
{id:"style",index:1,key:"V",mode:"adjust",duration:150},
{id:"audit-draw",index:2,key:"A",mode:"audit",duration:165},
{id:"handoff",index:3,key:"L",mode:"ledger",duration:145},
];
function resolveScene(frame,scenes=PROMO_SCENES){
const list=Array.isArray(scenes)&&scenes.length?scenes:PROMO_SCENES;
const total=list.reduce((acc,s)=>Math.max(acc,s.from+s.duration),1);
const f=clampVal(Number(frame)||0,0,total-1);
let idx=list.length-1;
for(let i=0;i<list.length;i+=1){
if(f>=list[i].from&&f<list[i].from+list[i].duration){
idx=i;
break;
}
}
const scene=list[idx];
const localFrame=clampVal(f-scene.from,0,Math.max(0,scene.duration-1));
const progress=scene.duration>1?localFrame/(scene.duration-1):1;
const enter=hfInterpolate(localFrame,[0,14],[0,1],{easing:EASING.easeOutCubic});
const exit=hfInterpolate(localFrame,[Math.max(1,scene.duration-12),scene.duration-1],[1,0],{
easing:EASING.easeInOutCubic,
});
return{
index:idx,
scene,
frame:f,
localFrame,
progress,
enter,
exit:idx===list.length-1?1:exit,
};
}
function formatTimecode(frame,fps=HYPERFRAMES_FPS){
const safeFps=Math.max(1,Number(fps)||HYPERFRAMES_FPS);
const secs=Math.max(0,(Number(frame)||0)/safeFps);
const mins=Math.floor(secs/60);
const rem=secs-mins*60;
return`${String(mins).padStart(2,"0")}:${rem.toFixed(1).padStart(4,"0")}`;
}
exports.clampVal=clampVal;
exports.hfInterpolate=hfInterpolate;
exports.hfSpring=hfSpring;
exports.resolveScene=resolveScene;
exports.formatTimecode=formatTimecode;
exports.HYPERFRAMES_FPS=HYPERFRAMES_FPS;
exports.EASING=EASING;
exports.PROMO_SCENES=PROMO_SCENES;
exports.PROMO_DURATION_FRAMES=PROMO_DURATION_FRAMES;
exports.TOUR_CHAPTERS=TOUR_CHAPTERS;
};
__mods["ui/tour.js"]=function(__req,exports){
const{el,clear,svgIcon}=__req("ui/dom-builder.js");
const{HYPERFRAMES_FPS,EASING,TOUR_CHAPTERS,hfInterpolate,hfSpring,formatTimecode}=__req("core/hyperframes.js");
const{createFrameScheduler}=__req("core/raf.js");
function buildPinStage(t){
const card=el("div",{class:"rl-hf-mock-card"},[
el("div",{class:"rl-hf-mock-head"},[
el("div",{},[
el("div",{class:"rl-hf-mock-title",text:"Atelier Studio Team"}),
el("div",{class:"rl-hf-mock-sub",text:t("tourMockSub","Unlimited browser redlines & diffs")}),
]),
el("div",{class:"rl-hf-mock-price",text:"$28/mo"}),
]),
el("div",{class:"rl-hf-mock-lines"},[
el("div",{class:"rl-hf-skel",style:{width:"86%"}}),
el("div",{class:"rl-hf-skel",style:{width:"64%"}}),
]),
el("div",{class:"rl-hf-mock-cta-wrap"},[
el("div",{class:"rl-hf-mock-btn",text:t("tourMockCta","Upgrade Workspace")}),
el("div",{class:"rl-hf-reticle"},[
el("span",{class:"rl-hf-reticle-tag",text:"#hero-cta-btn · 154×34"}),
]),
el("div",{class:"rl-hf-pin-dot",text:"1"}),
]),
]);
const typedText=el("span",{class:"rl-hf-typed"});
const sentBadge=el("span",{class:"rl-hf-sent-badge",text:t("tourSentBadge","Sent to Agent")});
const popover=el("div",{class:"rl-hf-popover"},[
el("div",{class:"rl-hf-pop-top"},[
el("span",{class:"rl-hf-pop-kicker",text:"PIN #01 · BUTTON"}),
sentBadge,
]),
el("div",{class:"rl-hf-pop-input"},[typedText,el("span",{class:"rl-hf-caret"})]),
el("div",{class:"rl-hf-pop-meta"},[
el("span",{text:t("tourDomMeta","DOM + 2x Screenshot")}),
el("span",{class:"rl-hf-pop-send",text:`${t("sendBtn","Send")} ↵`}),
]),
]);
const cursor=el("div",{class:"rl-hf-cursor","aria-hidden":"true"},[svgIcon("pointer",18)]);
const wrap=el("div",{class:"rl-hf-scene rl-hf-scene-pin"},[card,popover,cursor]);
const note=t("tourSampleNote","Raise button contrast & radius to 12px");
return{
node:wrap,
update(f){
const cx=hfInterpolate(f,[0,32,72,118],[26,128,128,354],{easing:EASING.easeInOutCubic});
const cy=hfInterpolate(f,[0,32,72,118],[32,166,166,164],{easing:EASING.easeInOutCubic});
cursor.style.transform=`translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
const reticleOp=hfInterpolate(f,[24,34],[0,1],{easing:EASING.easeOutCubic});
const reticle=card.querySelector(".rl-hf-reticle");
reticle.style.opacity=reticleOp.toFixed(3);
const pinScale=hfSpring({frame:f,fps:HYPERFRAMES_FPS,delay:36,config:{damping:12,stiffness:220}});
const pin=card.querySelector(".rl-hf-pin-dot");
pin.style.opacity=Math.min(1,pinScale*1.4).toFixed(3);
pin.style.transform=`scale(${Math.max(0.01,pinScale).toFixed(3)})`;
const popSpring=hfSpring({frame:f,fps:HYPERFRAMES_FPS,delay:44,config:{damping:16,stiffness:185}});
popover.style.opacity=Math.min(1,popSpring).toFixed(3);
popover.style.transform=`translate3d(0, ${((1-popSpring)*14).toFixed(1)}px, 0) scale(${(0.95+popSpring*0.05).toFixed(3)})`;
const chars=Math.floor(hfInterpolate(f,[52,108],[0,note.length]));
typedText.textContent=note.slice(0,chars);
const sentOp=hfSpring({frame:f,fps:HYPERFRAMES_FPS,delay:118,config:{damping:14,stiffness:200}});
sentBadge.style.opacity=Math.min(1,sentOp).toFixed(3);
sentBadge.style.transform=`scale(${(0.86+sentOp*0.14).toFixed(3)})`;
},
};
}
function buildStyleStage(t){
const previewBtn=el("div",{class:"rl-hf-live-btn",text:t("tourMockCta","Upgrade Workspace")});
const diffLine1=el("div",{class:"rl-hf-diff-row"});
const diffLine2=el("div",{class:"rl-hf-diff-row"});
const leftPane=el("div",{class:"rl-hf-style-left"},[
el("div",{class:"rl-hf-mini-label",text:t("tourLiveElement","LIVE ELEMENT")}),
el("div",{class:"rl-hf-live-box"},[previewBtn]),
el("div",{class:"rl-hf-diff-card"},[
el("div",{class:"rl-hf-diff-head",text:t("tourCssBeforeAfter","CSS BEFORE → AFTER")}),
diffLine1,
diffLine2,
]),
]);
const padTop=el("span",{class:"rl-hf-bm-val",text:"10"});
const padRight=el("span",{class:"rl-hf-bm-val is-scrub",text:"18"});
const padBottom=el("span",{class:"rl-hf-bm-val",text:"10"});
const padLeft=el("span",{class:"rl-hf-bm-val is-scrub",text:"18"});
const padCore=el("span",{class:"rl-hf-bm-core",text:"164×38"});
const scrubBadge=el("div",{class:"rl-hf-scrub-pill",text:`↔ ${t("tourDragScrub","Drag to scrub")}`});
const rightPane=el("div",{class:"rl-hf-style-right"},[
el("div",{class:"rl-hf-wb-head"},[
el("span",{text:t("tourBoxModelStudio","BOX-MODEL STUDIO")}),
scrubBadge,
]),
el("div",{class:"rl-hf-bm-margin"},[
el("span",{class:"rl-hf-bm-cap is-amber",text:`${t("marginQ","MARGIN").toUpperCase()} (PX)`}),
el("div",{class:"rl-hf-bm-pad"},[
el("span",{class:"rl-hf-bm-cap is-emerald",text:`${t("paddingQ","PADDING").toUpperCase()} (PX)`}),
el("div",{class:"rl-hf-bm-grid"},[
el("span"),padTop,el("span"),
padLeft,padCore,padRight,
el("span"),padBottom,el("span"),
]),
]),
]),
]);
const wrap=el("div",{class:"rl-hf-scene rl-hf-scene-style"},[leftPane,rightPane]);
return{
node:wrap,
update(f){
const pxX=Math.round(hfInterpolate(f,[18,86,126],[14,30,26],{easing:EASING.easeInOutCubic}));
const pxY=Math.round(hfInterpolate(f,[18,86,126],[9,14,12],{easing:EASING.easeInOutCubic}));
const rad=Math.round(hfInterpolate(f,[40,110],[8,16],{easing:EASING.easeOutCubic}));
previewBtn.style.padding=`${pxY}px ${pxX}px`;
previewBtn.style.borderRadius=`${rad}px`;
padTop.textContent=String(pxY);
padBottom.textContent=String(pxY);
padLeft.textContent=String(pxX);
padRight.textContent=String(pxX);
padCore.textContent=`${136+pxX*2}×${20+pxY*2}`;
const scrubbing=f>=18&&f<=94;
padRight.classList.toggle("is-active",scrubbing);
padLeft.classList.toggle("is-active",scrubbing);
scrubBadge.style.opacity=scrubbing?"1":"0.55";
diffLine1.textContent=`padding: 9px 14px → ${pxY}px ${pxX}px`;
diffLine2.textContent=`border-radius: 8px → ${rad}px`;
},
};
}
function buildAuditDrawStage(t){
const sampleText=el("div",{class:"rl-hf-a11y-sample",text:t("tourSampleBilling","Quarterly billing summary")});
const ratioPill=el("span",{class:"rl-hf-ratio-pill is-fail",text:"2.1:1 FAIL"});
const fixBtn=el("span",{class:"rl-hf-fix-btn",text:t("fixAndPin","Fix & Pin")});
const leftPane=el("div",{class:"rl-hf-audit-pane"},[
el("div",{class:"rl-hf-wb-head"},[
el("span",{text:t("tourLiveAudit","LIVE A11Y AUDIT")}),
ratioPill,
]),
el("div",{class:"rl-hf-a11y-card"},[
sampleText,
el("div",{class:"rl-hf-a11y-row"},[
el("span",{class:"rl-hf-a11y-meta",text:"WCAG AA · #b8bcc4"}),
fixBtn,
]),
]),
]);
const ns="http://www.w3.org/2000/svg";
const svg=document.createElementNS(ns,"svg");
svg.setAttribute("viewBox","0 0 240 165");
svg.setAttribute("class","rl-hf-draw-svg");
const guide=document.createElementNS(ns,"path");
guide.setAttribute("class","rl-hf-draw-guide");
const curve=document.createElementNS(ns,"path");
curve.setAttribute("class","rl-hf-draw-curve");
const head=document.createElementNS(ns,"polygon");
head.setAttribute("class","rl-hf-draw-head");
const hStart=document.createElementNS(ns,"circle");
const hMid=document.createElementNS(ns,"circle");
const hEnd=document.createElementNS(ns,"circle");
[hStart,hMid,hEnd].forEach((c)=>{
c.setAttribute("r","4.5");
c.setAttribute("class","rl-hf-handle");
});
hMid.classList.add("is-mid");
svg.append(guide,curve,head,hStart,hMid,hEnd);
const canvasText=el("div",{class:"rl-hf-canvas-text"});
const rightPane=el("div",{class:"rl-hf-draw-pane"},[
el("div",{class:"rl-hf-wb-head"},[
el("span",{text:t("tourVectorText","3-POINT VECTOR & TEXT")}),
el("span",{class:"rl-hf-mini-tag",text:t("drawTool","Draw")}),
]),
el("div",{class:"rl-hf-draw-stage"},[svg,canvasText]),
]);
const wrap=el("div",{class:"rl-hf-scene rl-hf-scene-audit"},[leftPane,rightPane]);
const labelStr=t("tourSampleCanvasLabel","Raise contrast AA+");
return{
node:wrap,
update(f){
const fixed=f>=62;
const fixT=hfInterpolate(f,[58,74],[0,1],{easing:EASING.easeOutCubic});
const lum=Math.round(hfInterpolate(fixT,[0,1],[184,24]));
sampleText.style.color=`rgb(${lum}, ${lum+2}, ${lum+6})`;
ratioPill.textContent=fixed?"12.4:1 AAA":"2.1:1 FAIL";
ratioPill.classList.toggle("is-pass",fixed);
ratioPill.classList.toggle("is-fail",!fixed);
fixBtn.textContent=fixed?t("tourAppliedBadge","Applied ✓"):t("fixAndPin","Fix & Pin");
fixBtn.classList.toggle("is-done",fixed);
const drawP=hfInterpolate(f,[12,54],[0,1],{easing:EASING.easeOutCubic});
const bendY=hfInterpolate(f,[54,108],[88,34],{easing:EASING.easeInOutCubic});
const x1=36;
const y1=124;
const x2=36+(196-36)*drawP;
const y2=124+(62-124)*drawP;
const cx=114;
const cy=bendY;
curve.setAttribute("d",`M ${x1} ${y1} Q ${cx} ${cy} ${x2.toFixed(1)} ${y2.toFixed(1)}`);
guide.setAttribute("d",`M ${x1} ${y1} L ${cx} ${cy} L ${x2.toFixed(1)} ${y2.toFixed(1)}`);
guide.style.opacity=f>=46?"0.45":"0";
const angle=Math.atan2(y2-cy,x2-cx);
const sz=10*Math.min(1,drawP*2);
const p1x=x2-sz*Math.cos(angle-0.5);
const p1y=y2-sz*Math.sin(angle-0.5);
const p2x=x2-sz*Math.cos(angle+0.5);
const p2y=y2-sz*Math.sin(angle+0.5);
head.setAttribute("points",`${x2.toFixed(1)},${y2.toFixed(1)} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}`);
hStart.setAttribute("cx",String(x1));
hStart.setAttribute("cy",String(y1));
hMid.setAttribute("cx",String(cx));
hMid.setAttribute("cy",String(cy.toFixed(1)));
hEnd.setAttribute("cx",x2.toFixed(1));
hEnd.setAttribute("cy",y2.toFixed(1));
const hOp=hfInterpolate(f,[44,56],[0,1]);
hStart.style.opacity=hOp.toFixed(2);
hMid.style.opacity=hOp.toFixed(2);
hEnd.style.opacity=hOp.toFixed(2);
const tChars=Math.floor(hfInterpolate(f,[92,142],[0,labelStr.length]));
canvasText.style.opacity=f>=88?"1":"0";
canvasText.textContent=labelStr.slice(0,tChars)+(f>=88&&f<145?"|":"");
},
};
}
function buildHandoffStage(t){
const ghost=el("div",{class:"rl-hf-dock-ghost"},[
el("span",{class:"rl-hf-ghost-label",text:t("mainToolbarDockTopRight","Top right").toUpperCase()}),
]);
const dock=el("div",{class:"rl-hf-mini-dock"},[
el("span",{class:"rl-hf-dock-brand"}),
el("span",{class:"rl-hf-dock-pill is-on"}),
el("span",{class:"rl-hf-dock-pill"}),
el("span",{class:"rl-hf-dock-pill"}),
el("span",{class:"rl-hf-dock-pill"}),
]);
const tether=el("div",{class:"rl-hf-tether"});
const leftPane=el("div",{class:"rl-hf-dock-stage"},[
el("div",{class:"rl-hf-mini-label",text:t("tourMagneticSnap","MAGNETIC ISLAND SNAP")}),
ghost,
tether,
dock,
]);
const jsonLines=[
'{ "tool": "dsh-redline",',
'  "selector": "#hero-cta-btn",',
'  "cssDiff": { "padding": "12px 26px" },',
'  "a11yFix": "AA 12.4:1 applied",',
'  "screenshot": "1440x900@2x" }',
];
const payloadBox=el("pre",{class:"rl-hf-json-body"});
const rightPane=el("div",{class:"rl-hf-json-pane"},[
el("div",{class:"rl-hf-wb-head"},[
el("span",{text:t("tourAgentHandoff","AGENT HANDOFF")}),
el("span",{class:"rl-hf-ratio-pill is-pass",text:t("tourSyncedBadge","SYNCED")}),
]),
payloadBox,
]);
const wrap=el("div",{class:"rl-hf-scene rl-hf-scene-handoff"},[leftPane,rightPane]);
return{
node:wrap,
update(f){
const dragging=f>=18&&f<78;
const settled=f>=78;
const dragT=hfInterpolate(f,[18,74],[0,1],{easing:EASING.easeInOutCubic});
const snapS=hfSpring({frame:f,fps:HYPERFRAMES_FPS,delay:76,config:{damping:14,stiffness:210}});
let dx=52;
let dy=148;
if(dragging){
dx=hfInterpolate(dragT,[0,1],[52,92]);
dy=hfInterpolate(dragT,[0,1],[148,56]);
}else if(settled){
dx=92+(108-92)*snapS;
dy=56+(34-56)*snapS;
}
const scale=dragging?1.05:1;
dock.style.transform=`translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${scale})`;
dock.classList.toggle("is-dragging",dragging);
const ghostOp=dragging?hfInterpolate(f,[24,34],[0,1]):hfInterpolate(f,[76,86],[1,0]);
ghost.style.opacity=Math.max(0,ghostOp).toFixed(3);
tether.style.opacity=(ghostOp*0.8).toFixed(3);
const visibleLines=Math.max(1,Math.min(jsonLines.length,Math.floor(hfInterpolate(f,[20,108],[1,jsonLines.length+0.6]))));
payloadBox.textContent=jsonLines.slice(0,visibleLines).join("\n");
},
};
}
function createTour(root,{t,actions,onFinish}){
function getChapters(){
return[
{
...TOUR_CHAPTERS[0],
tab:t("tourTab1","01 Pin"),
kicker:t("tourKicker1","01 / POINT & ANNOTATE"),
title:t("tourStep1Title","Point at any element, drop a numbered redline pin"),
desc:t(
"tourStep1Desc",
"Press C to lock onto live DOM nodes, dictate or type feedback, and stream selector + 2× screenshot context straight to your coding agent."
),
tryLabel:t("tourTryPin","Try Pin Mode (C)"),
runTry:()=>actions?.toggleMode?.("comment"),
buildStage:()=>buildPinStage(t),
},
{
...TOUR_CHAPTERS[1],
tab:t("tourTab2","02 Style"),
kicker:t("tourKicker2","02 / BOX-MODEL STUDIO"),
title:t("tourStep2Title","Drag-to-scrub spacing & edit live CSS diffs"),
desc:t(
"tourStep2Desc",
"Press V to open the Style Workbench—drag directly on Margin/Padding fields to scrub pixels in real time and emit exact before/after CSS diffs."
),
tryLabel:t("tourTryStyle","Try Style Workbench (V)"),
runTry:()=>actions?.toggleMode?.("adjust"),
buildStage:()=>buildStyleStage(t),
},
{
...TOUR_CHAPTERS[2],
tab:t("tourTab3","03 Audit & Draw"),
kicker:t("tourKicker3","03 / LIVE A11Y & 3-POINT VECTOR"),
title:t("tourStep3Title","Apply live A11y fixes & sketch directly on canvas"),
desc:t(
"tourStep3Desc",
"Click Fix & Pin in the Audit Drawer (A) to preview contrast fixes live on the page, or press D for 3-point curved arrows and direct canvas text."
),
tryLabel:t("tourTryAudit","Run A11y Audit (A)"),
runTry:()=>actions?.toggleMode?.("audit"),
buildStage:()=>buildAuditDrawStage(t),
},
{
...TOUR_CHAPTERS[3],
tab:t("tourTab4","04 Dock & Agent"),
kicker:t("tourKicker4","04 / MAGNETIC ISLAND & HANDOFF"),
title:t("tourStep4Title","Snap the drafting island anywhere, ship clean JSON"),
desc:t(
"tourStep4Desc",
"Drag the floating dock with frosted landing previews to any screen edge, and manage every pin, fix, and vector sketch in the Pin Ledger (L)."
),
tryLabel:t("tourTryLedger","Open Pin Ledger (L)"),
runTry:()=>actions?.toggleLedger?.(),
buildStage:()=>buildHandoffStage(t),
},
];
}
let backdrop=null;
let chapterIdx=0;
let localFrame=0;
let playing=true;
let stageCtrl=null;
let progressFill=null;
let timecodeEl=null;
let playBtn=null;
const prefersReducedMotion=()=>
typeof window!=="undefined"&&
typeof window.matchMedia==="function"&&
window.matchMedia("(prefers-reduced-motion: reduce)").matches;
function stopLoop(){
loop.cancel();
}
function syncFrameUI(){
const ch=getChapters()[chapterIdx];
const dur=Math.max(1,ch.duration);
if(stageCtrl)stageCtrl.update(localFrame);
if(progressFill){
progressFill.style.width=`${Math.min(100,(localFrame/(dur-1))*100).toFixed(2)}%`;
}
if(timecodeEl){
timecodeEl.textContent=`${formatTimecode(localFrame,HYPERFRAMES_FPS)} / ${formatTimecode(dur,HYPERFRAMES_FPS)}`;
}
}
function tick(_ts,dt){
if(!backdrop||!playing||document.hidden)return;
const chapters=getChapters();
const ch=chapters[chapterIdx];
localFrame+=(Math.min(100,dt)/1000)*HYPERFRAMES_FPS;
if(localFrame>=ch.duration){
if(chapterIdx<chapters.length-1){
chapterIdx+=1;
localFrame=0;
render();
return;
}
localFrame=0;
}
syncFrameUI();
loop.schedule();
}
const loop=createFrameScheduler(tick,HYPERFRAMES_FPS);
function startLoop(){
stopLoop();
if(!playing||!backdrop||document.hidden)return;
loop.schedule();
}
function onTourVisibilityChange(){
if(document.hidden)stopLoop();
else if(playing&&backdrop)startLoop();
}
function setPlaying(next){
playing=Boolean(next);
if(playBtn){
playBtn.textContent=playing?t("pause","Pause"):t("play","Play");
playBtn.setAttribute("aria-pressed",playing?"true":"false");
}
if(playing)startLoop();
else stopLoop();
}
function selectChapter(idx,opts={}){
const chapters=getChapters();
chapterIdx=Math.max(0,Math.min(chapters.length-1,idx));
const ch=chapters[chapterIdx];
localFrame=Number.isFinite(opts.frame)
?Math.max(0,Math.min(ch.duration-1,opts.frame))
:prefersReducedMotion()
?Math.floor(ch.duration*0.7)
:0;
render();
}
function onTourKeyDown(ev){
if(!backdrop)return;
const len=getChapters().length;
if(ev.key==="ArrowRight"){
ev.preventDefault();
selectChapter((chapterIdx+1)%len);
}else if(ev.key==="ArrowLeft"){
ev.preventDefault();
selectChapter((chapterIdx-1+len)%len);
}else if(ev.key===" "&&ev.target?.tagName!=="BUTTON"){
ev.preventDefault();
setPlaying(!playing);
}
}
function render(animateEnter=false){
if(!backdrop)return;
stopLoop();
clear(backdrop);
const chapters=getChapters();
const ch=chapters[chapterIdx];
const isLast=chapterIdx===chapters.length-1;
stageCtrl=ch.buildStage();
timecodeEl=el("span",{class:"rl-tour-timecode"});
progressFill=el("div",{class:"rl-tour-scrub-fill"});
const scrubber=el(
"div",
{
class:"rl-tour-scrub-track",
role:"slider",
"aria-label":t("tourTimeline","Preview timeline"),
"aria-valuemin":"0",
"aria-valuemax":String(ch.duration),
tabindex:"0",
onClick:(ev)=>{
const rect=scrubber.getBoundingClientRect();
const ratio=Math.max(0,Math.min(1,(ev.clientX-rect.left)/Math.max(1,rect.width)));
localFrame=Math.round(ratio*(ch.duration-1));
syncFrameUI();
},
},
[progressFill]
);
playBtn=el("button",{
class:"rl-tour-play-btn",
type:"button",
"aria-pressed":playing?"true":"false",
text:playing?t("pause","Pause"):t("play","Play"),
onClick:()=>setPlaying(!playing),
});
const tabs=el(
"div",
{class:"rl-tour-tabs",role:"tablist"},
chapters.map((item,i)=>
el("button",{
class:`rl-tour-tab${i===chapterIdx?" is-active":""}`,
type:"button",
role:"tab",
"aria-selected":i===chapterIdx?"true":"false",
text:item.tab,
onClick:()=>selectChapter(i),
})
)
);
const card=el(
"div",
{
class:`rl-tour-card${animateEnter?" is-entering":""}`,
role:"dialog",
"aria-modal":"true",
"aria-label":t("tourDialogLabel","Redline Atelier Product Tour"),
onClick:(ev)=>ev.stopPropagation(),
},
[
el("div",{class:"rl-tour-topbar"},[
el("div",{class:"rl-tour-brand-row"},[
el("span",{class:"rl-tour-emblem"},[svgIcon("brand",12)]),
el("span",{class:"rl-tour-kicker",text:ch.kicker}),
]),
el("div",{class:"rl-tour-top-right"},[
timecodeEl,
el(
"button",
{
class:"rl-icon-btn",
type:"button",
title:t("close","Close"),
onClick:close,
},
[svgIcon("close",15)]
),
]),
]),
el("div",{class:"rl-tour-stage-shell"},[
stageCtrl.node,
el("div",{class:"rl-tour-transport"},[playBtn,scrubber]),
]),
tabs,
el("div",{class:"rl-tour-copy"},[
el("div",{class:"rl-tour-title",text:ch.title}),
el("div",{class:"rl-tour-desc",text:ch.desc}),
]),
el("div",{class:"rl-tour-footer"},[
el("div",{class:"rl-tour-footer-left"},[
el("button",{
class:"rl-btn is-ghost is-sm",
type:"button",
text:t("skip","Skip"),
onClick:close,
}),
actions
?el("button",{
class:"rl-btn is-sm rl-tour-try-btn",
type:"button",
text:ch.tryLabel,
onClick:()=>{
close();
ch.runTry();
},
})
:null,
]),
el("div",{class:"rl-tour-footer-right"},[
chapterIdx>0
?el("button",{
class:"rl-btn is-sm",
type:"button",
text:t("back","Back"),
onClick:()=>selectChapter(chapterIdx-1),
})
:null,
el("button",{
class:"rl-btn is-primary is-sm",
type:"button",
text:isLast?t("tourStart","Start redlining"):t("next","Next"),
onClick:()=>{
if(isLast)close();
else selectChapter(chapterIdx+1);
},
}),
]),
]),
]
);
backdrop.appendChild(card);
syncFrameUI();
if(playing)startLoop();
}
function open(startIdx=0){
if(backdrop){
selectChapter(startIdx);
return;
}
const chapters=getChapters();
chapterIdx=Math.max(0,Math.min(chapters.length-1,startIdx));
playing=!prefersReducedMotion();
localFrame=playing?0:Math.floor(chapters[chapterIdx].duration*0.7);
backdrop=el("div",{
class:"rl-tour-backdrop",
onClick:close,
});
root.appendChild(backdrop);
window.addEventListener("keydown",onTourKeyDown,true);
document.addEventListener("visibilitychange",onTourVisibilityChange);
render(true);
}
function close(){
if(!backdrop)return;
stopLoop();
window.removeEventListener("keydown",onTourKeyDown,true);
document.removeEventListener("visibilitychange",onTourVisibilityChange);
backdrop.remove();
backdrop=null;
stageCtrl=null;
if(onFinish)onFinish();
}
function seek(idx,frame){
if(!backdrop)open(idx);
setPlaying(false);
selectChapter(idx,{frame});
}
return{
open,
close,
seek,
refresh:()=>{
if(backdrop)render(false);
},
setChapter:selectChapter,
isOpen:()=>Boolean(backdrop),
};
}
exports.createTour=createTour;
};
const __rt=globalThis.__LR_RUNTIME__;
if(__rt&&typeof __rt.register==="function"){
__rt.register("tour",__mods,{css:".rl-tour-backdrop{position:fixed;inset:0;z-index:80;pointer-events:auto;background:rgba(7,9,13,0.64);backdrop-filter:blur(8px);display:grid;place-items:center;padding:20px}.rl-tour-card{width:min(660px,calc(100vw - 24px));max-width:100%;max-height:calc(100vh - 32px);overflow-y:auto;border-radius:18px;background:var(--rl-bg-solid);border:1px solid var(--rl-border-strong);box-shadow:var(--rl-shadow-card),var(--rl-specular);padding:18px 20px 18px;display:flex;flex-direction:column;gap:13px}.rl-tour-card.is-entering{animation:rl-enter-up 220ms var(--rl-ease)}.rl-tour-topbar{display:flex;align-items:center;justify-content:space-between;gap:12px}.rl-tour-brand-row{display:inline-flex;align-items:center;gap:8px;min-width:0}.rl-tour-emblem{width:22px;height:22px;border-radius:6px;background:var(--rl-ink);color:var(--rl-ink-fg);display:grid;place-items:center;flex:none}.rl-tour-top-right{display:inline-flex;align-items:center;gap:10px}.rl-tour-timecode{font-family:var(--rl-font-mono);font-size:11px;font-variant-numeric:tabular-nums;color:var(--rl-text-muted);white-space:nowrap}.rl-tour-kicker{font-family:var(--rl-font-mono);font-size:11px;font-weight:600;color:var(--rl-ink);letter-spacing:0.06em;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-tour-stage-shell{border-radius:13px;border:1px solid var(--rl-border-strong);background:#0c0e13;overflow:hidden;display:flex;flex-direction:column;box-shadow:inset 0 1px 0 rgba(255,255,255,0.06)}.rl-hf-scene{position:relative;height:244px;width:100%;overflow:hidden;background-color:#0d1016;background-image:radial-gradient(480px 220px at 85% 0%,rgba(225,29,46,0.14),transparent 65%),radial-gradient(rgba(255,255,255,0.08) 1px,transparent 0);background-size:auto,18px 18px;color:#f3f5f8;user-select:none}.rl-hf-mock-card{position:absolute;left:22px;top:22px;width:288px;background:#f6f4ef;color:#14161b;border-radius:12px;padding:14px 16px;border:1px solid rgba(20,22,27,0.14);box-shadow:0 18px 40px -16px rgba(0,0,0,0.65)}.rl-hf-mock-head{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}.rl-hf-mock-title{font-family:var(--rl-font-display);font-size:14px;font-weight:700;letter-spacing:-0.02em}.rl-hf-mock-sub{font-size:11px;color:#5a606d;margin-top:2px}.rl-hf-mock-price{font-family:var(--rl-font-mono);font-size:12px;font-weight:700;color:#14161b}.rl-hf-mock-lines{margin-top:12px;display:flex;flex-direction:column;gap:6px}.rl-hf-skel{height:7px;border-radius:4px;background:#e2dfd7}.rl-hf-mock-cta-wrap{position:relative;margin-top:16px;display:inline-block}.rl-hf-mock-btn{display:inline-flex;align-items:center;justify-content:center;padding:8px 15px;border-radius:8px;background:#c81424;color:#ffffff;font-size:12px;font-weight:600}.rl-hf-reticle{position:absolute;inset:-4px;border:1.5px solid #f02e3f;border-radius:11px;background:rgba(225,29,46,0.08);opacity:0;pointer-events:none}.rl-hf-reticle-tag{position:absolute;left:0;top:-21px;padding:2px 6px;border-radius:5px;background:#e11d2e;color:#ffffff;font-family:var(--rl-font-mono);font-size:9.5px;font-weight:600;white-space:nowrap}.rl-hf-pin-dot{position:absolute;right:-11px;top:-11px;width:24px;height:24px;border-radius:999px;background:#e11d2e;color:#ffffff;border:2px solid #ffffff;box-shadow:0 6px 14px rgba(225,29,46,0.5);display:grid;place-items:center;font-family:var(--rl-font-mono);font-size:11px;font-weight:700;opacity:0}.rl-hf-popover{position:absolute;right:20px;top:40px;width:264px;background:#171a22;border:1px solid rgba(255,255,255,0.14);border-radius:12px;padding:12px;box-shadow:0 20px 44px rgba(0,0,0,0.55);display:flex;flex-direction:column;gap:8px;opacity:0}.rl-hf-pop-top{display:flex;align-items:center;justify-content:space-between;gap:6px}.rl-hf-pop-kicker{font-family:var(--rl-font-mono);font-size:10px;color:#ff5c6c;font-weight:600}.rl-hf-sent-badge{font-family:var(--rl-font-mono);font-size:9.5px;font-weight:600;padding:2px 6px;border-radius:5px;background:rgba(34,197,94,0.16);color:#4ade80;border:1px solid rgba(34,197,94,0.35);opacity:0}.rl-hf-pop-input{min-height:44px;border-radius:8px;background:#101218;border:1px solid rgba(255,255,255,0.1);padding:8px 9px;font-size:12px;color:#f3f5f8;line-height:1.4}.rl-hf-caret{display:inline-block;width:1.5px;height:12px;background:#f02e3f;vertical-align:-2px;margin-left:2px}.rl-hf-pop-meta{display:flex;align-items:center;justify-content:space-between;font-family:var(--rl-font-mono);font-size:10px;color:#9ba3b4}.rl-hf-pop-send{padding:3px 8px;border-radius:6px;background:#e11d2e;color:#ffffff;font-weight:600}.rl-hf-cursor{position:absolute;left:0;top:0;color:#ffffff;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.65));pointer-events:none;z-index:5}.rl-hf-scene-style,.rl-hf-scene-audit,.rl-hf-scene-handoff{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);gap:14px;padding:16px 18px;align-items:stretch}.rl-hf-style-left,.rl-hf-style-right,.rl-hf-audit-pane,.rl-hf-draw-pane,.rl-hf-dock-stage,.rl-hf-json-pane{background:#141720;border:1px solid rgba(255,255,255,0.1);border-radius:11px;padding:12px;display:flex;flex-direction:column;justify-content:space-between;gap:8px;min-width:0}.rl-hf-mini-label,.rl-hf-wb-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font-family:var(--rl-font-mono);font-size:10px;font-weight:600;color:#9ba3b4;letter-spacing:0.05em}.rl-hf-live-box{flex:1;border-radius:8px;background:#f6f4ef;display:grid;place-items:center;padding:10px}.rl-hf-live-btn{background:#c81424;color:#ffffff;font-size:12.5px;font-weight:600;white-space:nowrap;box-shadow:0 8px 18px -6px rgba(200,20,36,0.5)}.rl-hf-diff-card{border-radius:8px;background:#0d1016;border:1px solid rgba(255,255,255,0.08);padding:8px 10px;display:flex;flex-direction:column;gap:3px}.rl-hf-diff-head{font-family:var(--rl-font-mono);font-size:9px;color:#6f778a;letter-spacing:0.05em}.rl-hf-diff-row{font-family:var(--rl-font-mono);font-size:10.5px;color:#7dd3fc;font-variant-numeric:tabular-nums}.rl-hf-scrub-pill{padding:2px 6px;border-radius:5px;background:rgba(225,29,46,0.16);color:#ff6b7a;font-size:9.5px;transition:opacity 150ms ease}.rl-hf-bm-margin{flex:1;border-radius:9px;border:1px dashed rgba(245,158,11,0.55);background:rgba(245,158,11,0.09);padding:8px 10px 10px;display:flex;flex-direction:column;gap:6px}.rl-hf-bm-pad{flex:1;border-radius:8px;border:1px solid rgba(34,197,94,0.5);background:rgba(34,197,94,0.11);padding:8px;display:flex;flex-direction:column;justify-content:space-between;gap:6px}.rl-hf-bm-cap{font-family:var(--rl-font-mono);font-size:9px;font-weight:700;letter-spacing:0.06em}.rl-hf-bm-cap.is-amber{color:#fbbf24}.rl-hf-bm-cap.is-emerald{color:#4ade80}.rl-hf-bm-grid{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;justify-items:center;gap:5px}.rl-hf-bm-val{min-width:34px;padding:3px 6px;border-radius:5px;background:#10131a;border:1px solid rgba(255,255,255,0.14);font-family:var(--rl-font-mono);font-size:11px;font-variant-numeric:tabular-nums;color:#f3f5f8;text-align:center}.rl-hf-bm-val.is-active{border-color:#f02e3f;box-shadow:0 0 0 2px rgba(225,29,46,0.35);color:#ffffff}.rl-hf-bm-core{padding:5px 8px;border-radius:5px;background:#0d1016;border:1px solid rgba(56,189,248,0.35);font-family:var(--rl-font-mono);font-size:10.5px;font-weight:600;font-variant-numeric:tabular-nums;color:#38bdf8}.rl-hf-ratio-pill{padding:2px 6px;border-radius:5px;font-family:var(--rl-font-mono);font-size:9.5px;font-weight:700}.rl-hf-ratio-pill.is-fail{background:rgba(239,68,68,0.16);color:#f87171;border:1px solid rgba(239,68,68,0.35)}.rl-hf-ratio-pill.is-pass{background:rgba(34,197,94,0.16);color:#4ade80;border:1px solid rgba(34,197,94,0.35)}.rl-hf-a11y-card{flex:1;border-radius:9px;background:#ffffff;padding:14px;display:flex;flex-direction:column;justify-content:space-between;gap:14px}.rl-hf-a11y-sample{font-family:var(--rl-font-display);font-size:16px;font-weight:700;letter-spacing:-0.02em}.rl-hf-a11y-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:10px;border-top:1px solid rgba(20,22,27,0.1)}.rl-hf-a11y-meta{font-family:var(--rl-font-mono);font-size:10px;color:#6b7280}.rl-hf-fix-btn{padding:4px 10px;border-radius:6px;background:#e11d2e;color:#ffffff;font-size:11px;font-weight:600;transition:background 180ms ease}.rl-hf-fix-btn.is-done{background:#15803d}.rl-hf-mini-tag{padding:2px 6px;border-radius:5px;background:rgba(255,255,255,0.08);color:#cbd5e1;font-size:9.5px}.rl-hf-draw-stage{position:relative;flex:1;min-height:146px;border-radius:9px;background:#0b0e14;border:1px solid rgba(255,255,255,0.08);overflow:hidden}#rl-root .rl-hf-draw-svg{position:absolute;inset:0;width:100%;height:100%;display:block}.rl-hf-draw-guide{fill:none;stroke:#94a3b8;stroke-width:1.2;stroke-dasharray:4 4}.rl-hf-draw-curve{fill:none;stroke:#e11d2e;stroke-width:3.2;stroke-linecap:round}.rl-hf-draw-head{fill:#e11d2e}.rl-hf-handle{fill:#ffffff;stroke:#e11d2e;stroke-width:2}.rl-hf-handle.is-mid{fill:#fbbf24;stroke:#11141c}.rl-hf-canvas-text{position:absolute;left:16px;top:16px;font-family:var(--rl-font-display);font-size:13px;font-weight:700;color:#ffffff;background:rgba(225,29,46,0.16);border:1px dashed rgba(225,29,46,0.7);border-radius:6px;padding:3px 7px;pointer-events:none}.rl-hf-dock-stage{position:relative;overflow:hidden;background:radial-gradient(rgba(255,255,255,0.08) 1px,transparent 0),#0e1118;background-size:14px 14px}.rl-hf-dock-ghost{position:absolute;left:108px;top:34px;width:132px;height:30px;border-radius:10px;border:1.5px dashed rgba(240,46,63,0.85);background:rgba(225,29,46,0.14);backdrop-filter:blur(6px);display:grid;place-items:center;opacity:0}.rl-hf-ghost-label{font-family:var(--rl-font-mono);font-size:8.5px;font-weight:700;letter-spacing:0.08em;color:#ff7a86}.rl-hf-tether{position:absolute;left:118px;top:64px;width:2px;height:76px;border-left:1.5px dashed rgba(240,46,63,0.7);transform:rotate(22deg);transform-origin:top left;opacity:0}.rl-hf-mini-dock{position:absolute;left:0;top:0;width:132px;height:30px;border-radius:10px;background:rgba(24,28,38,0.96);border:1px solid rgba(255,255,255,0.18);box-shadow:0 12px 26px rgba(0,0,0,0.55);padding:0 8px;display:flex;align-items:center;gap:6px}.rl-hf-mini-dock.is-dragging{border-color:rgba(240,46,63,0.85);box-shadow:0 16px 32px rgba(0,0,0,0.65),0 0 0 2px rgba(225,29,46,0.25)}.rl-hf-dock-brand{width:14px;height:14px;border-radius:4px;background:#e11d2e}.rl-hf-dock-pill{flex:1;height:12px;border-radius:4px;background:rgba(255,255,255,0.1)}.rl-hf-dock-pill.is-on{background:rgba(225,29,46,0.45)}.rl-hf-json-body{margin:0;flex:1;border-radius:8px;background:#0b0e14;border:1px solid rgba(255,255,255,0.08);padding:10px 11px;font-family:var(--rl-font-mono);font-size:10.5px;line-height:1.65;color:#cbd5e1;overflow:hidden;white-space:pre-wrap}.rl-tour-transport{display:flex;align-items:center;gap:10px;padding:8px 12px;background:#12151d;border-top:1px solid rgba(255,255,255,0.08)}.rl-tour-play-btn{padding:3px 9px;border-radius:6px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.06);color:#f3f5f8;font-family:var(--rl-font-mono);font-size:10.5px;font-weight:600;cursor:pointer;flex:none}.rl-tour-play-btn:hover{background:rgba(255,255,255,0.14)}.rl-tour-scrub-track{flex:1;height:6px;border-radius:999px;background:rgba(255,255,255,0.12);overflow:hidden;cursor:pointer}.rl-tour-scrub-fill{height:100%;width:0%;background:linear-gradient(90deg,#e11d2e,#ff5c6c);border-radius:999px}.rl-tour-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.rl-tour-tab{padding:7px 8px;border-radius:8px;border:1px solid var(--rl-border);background:var(--rl-surface);color:var(--rl-text-dim);font-family:var(--rl-font-mono);font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:border-color 140ms ease,background 140ms ease,color 140ms ease}.rl-tour-tab:hover{color:var(--rl-text);border-color:var(--rl-border-strong)}.rl-tour-tab.is-active{background:var(--rl-ink-soft);border-color:var(--rl-ink);color:var(--rl-ink)}.rl-tour-copy{display:flex;flex-direction:column;gap:5px}.rl-tour-title{font-family:var(--rl-font-display);font-size:18.5px;font-weight:700;letter-spacing:-0.02em;color:var(--rl-text)}.rl-tour-desc{font-size:13px;color:var(--rl-text-dim);line-height:1.52}.rl-tour-footer{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding-top:6px;border-top:1px solid var(--rl-border)}.rl-tour-footer-left,.rl-tour-footer-right{display:flex;align-items:center;gap:6px}.rl-tour-try-btn{border-color:var(--rl-border-strong)}@media (max-width:680px){.rl-tour-backdrop{padding:12px}.rl-tour-card{padding:14px;gap:10px}.rl-hf-scene{height:auto;min-height:204px}.rl-hf-scene-pin{height:220px}.rl-hf-mock-card{left:10px;top:12px;width:196px;padding:10px}.rl-hf-popover{right:10px;top:58px;width:178px;padding:8px}.rl-hf-scene-style,.rl-hf-scene-audit,.rl-hf-scene-handoff{grid-template-columns:1fr;padding:10px;gap:8px}.rl-hf-draw-stage{min-height:112px}.rl-hf-style-left .rl-hf-diff-card,.rl-hf-dock-stage{display:none}.rl-tour-tabs{grid-template-columns:repeat(2,minmax(0,1fr))}}"});
}else{
(globalThis.__LR_PENDING_CHUNKS__=globalThis.__LR_PENDING_CHUNKS__||[]).push(["tour",__mods,{css:".rl-tour-backdrop{position:fixed;inset:0;z-index:80;pointer-events:auto;background:rgba(7,9,13,0.64);backdrop-filter:blur(8px);display:grid;place-items:center;padding:20px}.rl-tour-card{width:min(660px,calc(100vw - 24px));max-width:100%;max-height:calc(100vh - 32px);overflow-y:auto;border-radius:18px;background:var(--rl-bg-solid);border:1px solid var(--rl-border-strong);box-shadow:var(--rl-shadow-card),var(--rl-specular);padding:18px 20px 18px;display:flex;flex-direction:column;gap:13px}.rl-tour-card.is-entering{animation:rl-enter-up 220ms var(--rl-ease)}.rl-tour-topbar{display:flex;align-items:center;justify-content:space-between;gap:12px}.rl-tour-brand-row{display:inline-flex;align-items:center;gap:8px;min-width:0}.rl-tour-emblem{width:22px;height:22px;border-radius:6px;background:var(--rl-ink);color:var(--rl-ink-fg);display:grid;place-items:center;flex:none}.rl-tour-top-right{display:inline-flex;align-items:center;gap:10px}.rl-tour-timecode{font-family:var(--rl-font-mono);font-size:11px;font-variant-numeric:tabular-nums;color:var(--rl-text-muted);white-space:nowrap}.rl-tour-kicker{font-family:var(--rl-font-mono);font-size:11px;font-weight:600;color:var(--rl-ink);letter-spacing:0.06em;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-tour-stage-shell{border-radius:13px;border:1px solid var(--rl-border-strong);background:#0c0e13;overflow:hidden;display:flex;flex-direction:column;box-shadow:inset 0 1px 0 rgba(255,255,255,0.06)}.rl-hf-scene{position:relative;height:244px;width:100%;overflow:hidden;background-color:#0d1016;background-image:radial-gradient(480px 220px at 85% 0%,rgba(225,29,46,0.14),transparent 65%),radial-gradient(rgba(255,255,255,0.08) 1px,transparent 0);background-size:auto,18px 18px;color:#f3f5f8;user-select:none}.rl-hf-mock-card{position:absolute;left:22px;top:22px;width:288px;background:#f6f4ef;color:#14161b;border-radius:12px;padding:14px 16px;border:1px solid rgba(20,22,27,0.14);box-shadow:0 18px 40px -16px rgba(0,0,0,0.65)}.rl-hf-mock-head{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}.rl-hf-mock-title{font-family:var(--rl-font-display);font-size:14px;font-weight:700;letter-spacing:-0.02em}.rl-hf-mock-sub{font-size:11px;color:#5a606d;margin-top:2px}.rl-hf-mock-price{font-family:var(--rl-font-mono);font-size:12px;font-weight:700;color:#14161b}.rl-hf-mock-lines{margin-top:12px;display:flex;flex-direction:column;gap:6px}.rl-hf-skel{height:7px;border-radius:4px;background:#e2dfd7}.rl-hf-mock-cta-wrap{position:relative;margin-top:16px;display:inline-block}.rl-hf-mock-btn{display:inline-flex;align-items:center;justify-content:center;padding:8px 15px;border-radius:8px;background:#c81424;color:#ffffff;font-size:12px;font-weight:600}.rl-hf-reticle{position:absolute;inset:-4px;border:1.5px solid #f02e3f;border-radius:11px;background:rgba(225,29,46,0.08);opacity:0;pointer-events:none}.rl-hf-reticle-tag{position:absolute;left:0;top:-21px;padding:2px 6px;border-radius:5px;background:#e11d2e;color:#ffffff;font-family:var(--rl-font-mono);font-size:9.5px;font-weight:600;white-space:nowrap}.rl-hf-pin-dot{position:absolute;right:-11px;top:-11px;width:24px;height:24px;border-radius:999px;background:#e11d2e;color:#ffffff;border:2px solid #ffffff;box-shadow:0 6px 14px rgba(225,29,46,0.5);display:grid;place-items:center;font-family:var(--rl-font-mono);font-size:11px;font-weight:700;opacity:0}.rl-hf-popover{position:absolute;right:20px;top:40px;width:264px;background:#171a22;border:1px solid rgba(255,255,255,0.14);border-radius:12px;padding:12px;box-shadow:0 20px 44px rgba(0,0,0,0.55);display:flex;flex-direction:column;gap:8px;opacity:0}.rl-hf-pop-top{display:flex;align-items:center;justify-content:space-between;gap:6px}.rl-hf-pop-kicker{font-family:var(--rl-font-mono);font-size:10px;color:#ff5c6c;font-weight:600}.rl-hf-sent-badge{font-family:var(--rl-font-mono);font-size:9.5px;font-weight:600;padding:2px 6px;border-radius:5px;background:rgba(34,197,94,0.16);color:#4ade80;border:1px solid rgba(34,197,94,0.35);opacity:0}.rl-hf-pop-input{min-height:44px;border-radius:8px;background:#101218;border:1px solid rgba(255,255,255,0.1);padding:8px 9px;font-size:12px;color:#f3f5f8;line-height:1.4}.rl-hf-caret{display:inline-block;width:1.5px;height:12px;background:#f02e3f;vertical-align:-2px;margin-left:2px}.rl-hf-pop-meta{display:flex;align-items:center;justify-content:space-between;font-family:var(--rl-font-mono);font-size:10px;color:#9ba3b4}.rl-hf-pop-send{padding:3px 8px;border-radius:6px;background:#e11d2e;color:#ffffff;font-weight:600}.rl-hf-cursor{position:absolute;left:0;top:0;color:#ffffff;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.65));pointer-events:none;z-index:5}.rl-hf-scene-style,.rl-hf-scene-audit,.rl-hf-scene-handoff{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);gap:14px;padding:16px 18px;align-items:stretch}.rl-hf-style-left,.rl-hf-style-right,.rl-hf-audit-pane,.rl-hf-draw-pane,.rl-hf-dock-stage,.rl-hf-json-pane{background:#141720;border:1px solid rgba(255,255,255,0.1);border-radius:11px;padding:12px;display:flex;flex-direction:column;justify-content:space-between;gap:8px;min-width:0}.rl-hf-mini-label,.rl-hf-wb-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font-family:var(--rl-font-mono);font-size:10px;font-weight:600;color:#9ba3b4;letter-spacing:0.05em}.rl-hf-live-box{flex:1;border-radius:8px;background:#f6f4ef;display:grid;place-items:center;padding:10px}.rl-hf-live-btn{background:#c81424;color:#ffffff;font-size:12.5px;font-weight:600;white-space:nowrap;box-shadow:0 8px 18px -6px rgba(200,20,36,0.5)}.rl-hf-diff-card{border-radius:8px;background:#0d1016;border:1px solid rgba(255,255,255,0.08);padding:8px 10px;display:flex;flex-direction:column;gap:3px}.rl-hf-diff-head{font-family:var(--rl-font-mono);font-size:9px;color:#6f778a;letter-spacing:0.05em}.rl-hf-diff-row{font-family:var(--rl-font-mono);font-size:10.5px;color:#7dd3fc;font-variant-numeric:tabular-nums}.rl-hf-scrub-pill{padding:2px 6px;border-radius:5px;background:rgba(225,29,46,0.16);color:#ff6b7a;font-size:9.5px;transition:opacity 150ms ease}.rl-hf-bm-margin{flex:1;border-radius:9px;border:1px dashed rgba(245,158,11,0.55);background:rgba(245,158,11,0.09);padding:8px 10px 10px;display:flex;flex-direction:column;gap:6px}.rl-hf-bm-pad{flex:1;border-radius:8px;border:1px solid rgba(34,197,94,0.5);background:rgba(34,197,94,0.11);padding:8px;display:flex;flex-direction:column;justify-content:space-between;gap:6px}.rl-hf-bm-cap{font-family:var(--rl-font-mono);font-size:9px;font-weight:700;letter-spacing:0.06em}.rl-hf-bm-cap.is-amber{color:#fbbf24}.rl-hf-bm-cap.is-emerald{color:#4ade80}.rl-hf-bm-grid{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;justify-items:center;gap:5px}.rl-hf-bm-val{min-width:34px;padding:3px 6px;border-radius:5px;background:#10131a;border:1px solid rgba(255,255,255,0.14);font-family:var(--rl-font-mono);font-size:11px;font-variant-numeric:tabular-nums;color:#f3f5f8;text-align:center}.rl-hf-bm-val.is-active{border-color:#f02e3f;box-shadow:0 0 0 2px rgba(225,29,46,0.35);color:#ffffff}.rl-hf-bm-core{padding:5px 8px;border-radius:5px;background:#0d1016;border:1px solid rgba(56,189,248,0.35);font-family:var(--rl-font-mono);font-size:10.5px;font-weight:600;font-variant-numeric:tabular-nums;color:#38bdf8}.rl-hf-ratio-pill{padding:2px 6px;border-radius:5px;font-family:var(--rl-font-mono);font-size:9.5px;font-weight:700}.rl-hf-ratio-pill.is-fail{background:rgba(239,68,68,0.16);color:#f87171;border:1px solid rgba(239,68,68,0.35)}.rl-hf-ratio-pill.is-pass{background:rgba(34,197,94,0.16);color:#4ade80;border:1px solid rgba(34,197,94,0.35)}.rl-hf-a11y-card{flex:1;border-radius:9px;background:#ffffff;padding:14px;display:flex;flex-direction:column;justify-content:space-between;gap:14px}.rl-hf-a11y-sample{font-family:var(--rl-font-display);font-size:16px;font-weight:700;letter-spacing:-0.02em}.rl-hf-a11y-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:10px;border-top:1px solid rgba(20,22,27,0.1)}.rl-hf-a11y-meta{font-family:var(--rl-font-mono);font-size:10px;color:#6b7280}.rl-hf-fix-btn{padding:4px 10px;border-radius:6px;background:#e11d2e;color:#ffffff;font-size:11px;font-weight:600;transition:background 180ms ease}.rl-hf-fix-btn.is-done{background:#15803d}.rl-hf-mini-tag{padding:2px 6px;border-radius:5px;background:rgba(255,255,255,0.08);color:#cbd5e1;font-size:9.5px}.rl-hf-draw-stage{position:relative;flex:1;min-height:146px;border-radius:9px;background:#0b0e14;border:1px solid rgba(255,255,255,0.08);overflow:hidden}#rl-root .rl-hf-draw-svg{position:absolute;inset:0;width:100%;height:100%;display:block}.rl-hf-draw-guide{fill:none;stroke:#94a3b8;stroke-width:1.2;stroke-dasharray:4 4}.rl-hf-draw-curve{fill:none;stroke:#e11d2e;stroke-width:3.2;stroke-linecap:round}.rl-hf-draw-head{fill:#e11d2e}.rl-hf-handle{fill:#ffffff;stroke:#e11d2e;stroke-width:2}.rl-hf-handle.is-mid{fill:#fbbf24;stroke:#11141c}.rl-hf-canvas-text{position:absolute;left:16px;top:16px;font-family:var(--rl-font-display);font-size:13px;font-weight:700;color:#ffffff;background:rgba(225,29,46,0.16);border:1px dashed rgba(225,29,46,0.7);border-radius:6px;padding:3px 7px;pointer-events:none}.rl-hf-dock-stage{position:relative;overflow:hidden;background:radial-gradient(rgba(255,255,255,0.08) 1px,transparent 0),#0e1118;background-size:14px 14px}.rl-hf-dock-ghost{position:absolute;left:108px;top:34px;width:132px;height:30px;border-radius:10px;border:1.5px dashed rgba(240,46,63,0.85);background:rgba(225,29,46,0.14);backdrop-filter:blur(6px);display:grid;place-items:center;opacity:0}.rl-hf-ghost-label{font-family:var(--rl-font-mono);font-size:8.5px;font-weight:700;letter-spacing:0.08em;color:#ff7a86}.rl-hf-tether{position:absolute;left:118px;top:64px;width:2px;height:76px;border-left:1.5px dashed rgba(240,46,63,0.7);transform:rotate(22deg);transform-origin:top left;opacity:0}.rl-hf-mini-dock{position:absolute;left:0;top:0;width:132px;height:30px;border-radius:10px;background:rgba(24,28,38,0.96);border:1px solid rgba(255,255,255,0.18);box-shadow:0 12px 26px rgba(0,0,0,0.55);padding:0 8px;display:flex;align-items:center;gap:6px}.rl-hf-mini-dock.is-dragging{border-color:rgba(240,46,63,0.85);box-shadow:0 16px 32px rgba(0,0,0,0.65),0 0 0 2px rgba(225,29,46,0.25)}.rl-hf-dock-brand{width:14px;height:14px;border-radius:4px;background:#e11d2e}.rl-hf-dock-pill{flex:1;height:12px;border-radius:4px;background:rgba(255,255,255,0.1)}.rl-hf-dock-pill.is-on{background:rgba(225,29,46,0.45)}.rl-hf-json-body{margin:0;flex:1;border-radius:8px;background:#0b0e14;border:1px solid rgba(255,255,255,0.08);padding:10px 11px;font-family:var(--rl-font-mono);font-size:10.5px;line-height:1.65;color:#cbd5e1;overflow:hidden;white-space:pre-wrap}.rl-tour-transport{display:flex;align-items:center;gap:10px;padding:8px 12px;background:#12151d;border-top:1px solid rgba(255,255,255,0.08)}.rl-tour-play-btn{padding:3px 9px;border-radius:6px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.06);color:#f3f5f8;font-family:var(--rl-font-mono);font-size:10.5px;font-weight:600;cursor:pointer;flex:none}.rl-tour-play-btn:hover{background:rgba(255,255,255,0.14)}.rl-tour-scrub-track{flex:1;height:6px;border-radius:999px;background:rgba(255,255,255,0.12);overflow:hidden;cursor:pointer}.rl-tour-scrub-fill{height:100%;width:0%;background:linear-gradient(90deg,#e11d2e,#ff5c6c);border-radius:999px}.rl-tour-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.rl-tour-tab{padding:7px 8px;border-radius:8px;border:1px solid var(--rl-border);background:var(--rl-surface);color:var(--rl-text-dim);font-family:var(--rl-font-mono);font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:border-color 140ms ease,background 140ms ease,color 140ms ease}.rl-tour-tab:hover{color:var(--rl-text);border-color:var(--rl-border-strong)}.rl-tour-tab.is-active{background:var(--rl-ink-soft);border-color:var(--rl-ink);color:var(--rl-ink)}.rl-tour-copy{display:flex;flex-direction:column;gap:5px}.rl-tour-title{font-family:var(--rl-font-display);font-size:18.5px;font-weight:700;letter-spacing:-0.02em;color:var(--rl-text)}.rl-tour-desc{font-size:13px;color:var(--rl-text-dim);line-height:1.52}.rl-tour-footer{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding-top:6px;border-top:1px solid var(--rl-border)}.rl-tour-footer-left,.rl-tour-footer-right{display:flex;align-items:center;gap:6px}.rl-tour-try-btn{border-color:var(--rl-border-strong)}@media (max-width:680px){.rl-tour-backdrop{padding:12px}.rl-tour-card{padding:14px;gap:10px}.rl-hf-scene{height:auto;min-height:204px}.rl-hf-scene-pin{height:220px}.rl-hf-mock-card{left:10px;top:12px;width:196px;padding:10px}.rl-hf-popover{right:10px;top:58px;width:178px;padding:8px}.rl-hf-scene-style,.rl-hf-scene-audit,.rl-hf-scene-handoff{grid-template-columns:1fr;padding:10px;gap:8px}.rl-hf-draw-stage{min-height:112px}.rl-hf-style-left .rl-hf-diff-card,.rl-hf-dock-stage{display:none}.rl-tour-tabs{grid-template-columns:repeat(2,minmax(0,1fr))}}"}]);
}
})();
