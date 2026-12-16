(function(){
"use strict";
const __mods=Object.create(null);
__mods["ui/pin-ledger.js"]=function(__req,exports){
const{el,clear,svgIcon}=__req("ui/dom-builder.js");
const{locate}=__req("core/dom.js");
const{formatSourceSummary}=__req("core/component-source.js");
const{findBaselineForPin}=__req("core/baseline-diff-meta.js");
const{formatSimStateSummary}=__req("core/state-simulator-meta.js");
function createPinLedger(root,{store,t,actions}){
let drawerEl=null;
function close(){
if(drawerEl){
drawerEl.remove();
drawerEl=null;
}
}
function render(){
const state=store.getState();
if(!state.ledgerOpen||state.minimized){
close();
return;
}
if(!drawerEl){
drawerEl=el("aside",{class:"rl-drawer",role:"region","aria-label":t("ledgerTitle","Pin Ledger")});
root.appendChild(drawerEl);
}
clear(drawerEl);
const allPins=(state.pins||[]).filter((p)=>p.kind!=="draw");
const openPins=allPins.filter((p)=>!p.resolved);
const resolvedPins=allPins.filter((p)=>p.resolved);
const baselines=Array.isArray(state.baselines)?state.baselines:[];
const filter=state.ledgerFilter||"all";
const visible=
filter==="open"?openPins:filter==="resolved"?resolvedPins:allPins;
const head=el("div",{class:"rl-drawer-head"},[
el("div",{class:"rl-drawer-title"},[
svgIcon("ledger",16),
el("span",{text:t("ledgerTitle","Pin Ledger")}),
el("span",{class:"rl-mono",style:{fontSize:"12px",color:"var(--rl-text-dim)"},text:`${openPins.length}/${allPins.length}`}),
]),
el("div",{class:"rl-pop-actions"},[
el("button",{
class:"rl-icon-btn",
type:"button",
title:t("close","Close"),
onClick:()=>store.setState({ledgerOpen:false}),
},[svgIcon("close",15)]),
]),
]);
const tabs=el("div",{class:"rl-drawer-tabs",role:"tablist"},[
filterTab("all",`${t("all","All")} (${allPins.length})`,filter),
filterTab("open",`${t("open","Open")} (${openPins.length})`,filter),
filterTab("resolved",`${t("resolvedStatus","Resolved")} (${resolvedPins.length})`,filter),
filterTab("baselines",`${t("diffTabBaselines","Diffs")} (${baselines.length})`,filter),
]);
const body=el("div",{class:"rl-drawer-body"});
if(filter==="baselines"){
if(!baselines.length){
body.appendChild(
el("div",{class:"rl-empty-state"},[
svgIcon("compare",22),
el("div",{style:{fontWeight:"600",color:"var(--rl-text)"},text:t("diffEmptyTitle","No saved baselines yet")}),
el("div",{style:{fontSize:"12px"},text:t("diffEmptyHint","Drop a pin or style edit to save a Before snapshot automatically. After reload, compare Before vs After live.")}),
])
);
}else{
for(const base of baselines){
const isCurrent=state.activeDiffId===base.id;
const srcText=formatSourceSummary(base.source)||(base.component?`<${base.component}>`:"");
const capturedTime=base.capturedAt?new Date(base.capturedAt).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}):"";
const item=el(
"div",
{
class:`rl-list-item${isCurrent?" is-selected":""}`,
onMouseenter:()=>{
const target=base.selector?locate(base.selector):null;
if(target)actions.highlightElement(target);
},
onMouseleave:()=>actions.clearHighlight(),
},
[
el("div",{class:"rl-baseline-card"},[
base.thumbUrl||base.dataUrl
?el("img",{
class:"rl-baseline-thumb",
src:base.thumbUrl||base.dataUrl,
alt:t("diffBeforeAlt","Before baseline snapshot"),
})
:null,
el("div",{class:"rl-baseline-info"},[
el("div",{class:"rl-list-top"},[
el("span",{
style:{
fontSize:"12.5px",
fontWeight:"600",
color:"var(--rl-text)",
overflow:"hidden",
textOverflow:"ellipsis",
whiteSpace:"nowrap",
},
text:base.label||base.selector||t("pseudoElement","Element"),
}),
el("div",{class:"rl-pop-actions"},[
el("button",{
class:"rl-icon-btn",
type:"button",
title:t("diffAcceptTitle","Mark fix verified and clear baseline"),
onClick:()=>actions.acceptBaseline(base.id),
},[svgIcon("check",14)]),
el("button",{
class:"rl-icon-btn is-danger",
type:"button",
title:t("delete","Delete"),
onClick:()=>actions.deleteBaseline(base.id),
},[svgIcon("trash",14)]),
]),
]),
srcText?el("div",{class:"rl-list-source",title:base.source?.location||srcText,text:srcText}):null,
base.comment?el("div",{class:"rl-list-text",text:base.comment}):null,
]),
]),
el("div",{class:"rl-list-foot"},[
el("span",{
class:"rl-mono",
text:`${base.elWidth||base.width}×${base.elHeight||base.height}px${capturedTime?` · ${capturedTime}`:""}`,
}),
el("button",{
class:`rl-btn is-sm${isCurrent?"":" is-primary"}`,
type:"button",
onClick:()=>{
if(isCurrent){
actions.closeVisualDiff();
}else{
store.setState({ledgerOpen:false});
actions.openVisualDiff(base.id);
}
},
},[svgIcon("compare",13),el("span",{text:isCurrent?t("close","Close"):t("diffCompare","Compare")})]),
]),
]
);
body.appendChild(item);
}
}
}else if(!visible.length){
body.appendChild(
el("div",{class:"rl-empty-state"},[
svgIcon("comment",22),
el("div",{style:{fontWeight:"600",color:"var(--rl-text)"},text:t("ledgerEmpty","No pins in this view")}),
el("div",{style:{fontSize:"12px"},text:t("ledgerEmptyHint","Press C to annotate any element or V to record live CSS edits.")}),
])
);
}else{
visible.forEach((pin,idx)=>{
const num=pin.index||idx+1;
const idxCls=["rl-list-idx"];
if(pin.resolved)idxCls.push("is-resolved");
else if(pin.kind==="style")idxCls.push("is-style");
const matchedBaseline=findBaselineForPin(baselines,pin);
const summary=
pin.comment||
(Array.isArray(pin.changes)&&pin.changes.length
?pin.changes.map((c)=>`${c.prop}: ${c.after}`).slice(0,2).join(" · ")
:pin.kind==="group"
?t("groupedElementsCount","{n} elements grouped",{n:(pin.selectors||[]).length})
:t("annotationFallback","Annotation"));
const item=el("div",{
class:`rl-list-item${state.selectedPinId===pin.id?" is-selected":""}`,
onMouseenter:()=>{
const target=pin.selector?locate(pin.selector):null;
if(target)actions.highlightElement(target);
},
onMouseleave:()=>actions.clearHighlight(),
},[
el("div",{class:"rl-list-top"},[
el("button",{
class:"rl-list-label",
type:"button",
onClick:()=>actions.jumpToPin(pin.id),
},[
el("span",{class:idxCls.join(" "),text:String(num)}),
el("span",{
style:{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"},
text:pin.label||pin.selector||t("pseudoElement","Element"),
}),
]),
el("div",{class:"rl-pop-actions"},[
el("button",{
class:`rl-icon-btn${pin.resolved?" is-active":""}`,
type:"button",
title:pin.resolved?t("reopen","Reopen"):t("resolve","Resolve"),
onClick:()=>actions.toggleResolvePin(pin.id),
},[svgIcon("check",14)]),
el("button",{
class:"rl-icon-btn is-danger",
type:"button",
title:t("delete","Delete"),
onClick:()=>actions.deletePin(pin.id),
},[svgIcon("trash",14)]),
]),
]),
(()=>{
const srcText=formatSourceSummary(pin.source)||(pin.component?`<${pin.component}>`:"");
return srcText
?el("div",{class:"rl-list-source",title:pin.source?.location||srcText,text:srcText})
:null;
})(),
el("div",{class:"rl-list-text",text:summary}),
pin.reference
?(()=>{
const d=pin.reference.delta;
const fmt=(n)=>(n>0?`+${n}`:`${n}`);
const deltaStr=d?` · Δ${fmt(d.dx)},${fmt(d.dy)}px`:"";
return el("div",{class:"rl-ref-ledger-tag"},[
svgIcon("layers",12),
el("span",{text:`${pin.reference.name}${deltaStr}`}),
]);
})()
:null,
(()=>{
const simText=formatSimStateSummary(pin.simState);
return simText
?el("div",{class:"rl-sim-ledger-tag"},[
svgIcon("viewport",12),
el("span",{text:simText}),
])
:null;
})(),
pin.repro
?(()=>{
const rs=pin.repro.summary||{};
const dur=((pin.repro.durationMs||0)/1000).toFixed(1);
const issues=(rs.consoleErrors||0)+(rs.failedRequests||0);
return el("div",{class:`rl-repro-ledger-tag${issues>0?" has-issues":""}`},[
svgIcon(pin.repro.clip?"video":"activity",12),
el("span",{
text:`${dur}s · ${rs.interactions||0} act${rs.consoleErrors?` · ${rs.consoleErrors} err`:""}${rs.failedRequests?` · ${rs.failedRequests} net`:""}`,
}),
]);
})()
:null,
el("div",{class:"rl-list-foot"},[
el("span",{
class:"rl-mono",
text:`${t(
pin.kind==="style"?"pinKindStyle":pin.kind==="group"?"pinKindGroup":"pinKindComment",
pin.kind||"comment"
)}${pin.changes?.length?` · ${pin.changes.length} Δ`:""}`,
}),
el("div",{style:{display:"flex",alignItems:"center",gap:"4px"}},[
matchedBaseline
?el("button",{
class:"rl-btn is-ghost is-sm",
type:"button",
title:t("diffCompareBeforeAfter","Compare Before / After"),
onClick:()=>{
store.setState({ledgerOpen:false});
actions.openVisualDiff(matchedBaseline.id);
},
},[svgIcon("compare",12),el("span",{text:t("diffShort","Diff")})])
:null,
el("button",{
class:"rl-btn is-ghost is-sm",
type:"button",
text:t("inspect","Inspect"),
onClick:()=>actions.jumpToPin(pin.id),
}),
]),
]),
]);
body.appendChild(item);
});
}
drawerEl.appendChild(head);
drawerEl.appendChild(tabs);
drawerEl.appendChild(body);
}
function filterTab(id,label,current){
return el("button",{
class:`rl-filter-tab${current===id?" is-active":""}`,
type:"button",
role:"tab",
"aria-selected":String(current===id),
text:label,
onClick:()=>store.setState({ledgerFilter:id}),
});
}
const unsub=store.subscribe(render);
render();
return{
render,
close,
destroy(){
unsub();
close();
},
};
}
exports.createPinLedger=createPinLedger;
};
__mods["ui/pin-inspector.js"]=function(__req,exports){
const{el,clear,svgIcon,makeDraggable,copyText}=__req("ui/dom-builder.js");
const{locate,ancestorTrail,quickLabel,cssPath}=__req("core/dom.js");
const{inspectElementSource,frameworkDisplayName,hasSourceInfo}=__req("core/component-source.js");
const{placePopover,roundPx}=__req("core/geometry.js");
const{buildCssPatch}=__req("core/css-patch.js");
const{auditElement,imageFormatHint,imageScaleNote}=__req("core/color-a11y.js");
const{formatReferenceDeltaSummary}=__req("core/reference-overlay-meta.js");
const{formatSimStateSummary}=__req("core/state-simulator-meta.js");
function createPinInspector(root,{store,t,actions}){
let card=null;
let cleanupDrag=null;
let previewRevert=null;
function revertPreview(){
if(previewRevert){
previewRevert();
previewRevert=null;
}
}
function close(){
revertPreview();
if(cleanupDrag){
cleanupDrag();
cleanupDrag=null;
}
if(card){
card.remove();
card=null;
}
}
function open(pinId){
close();
const state=store.getState();
const pin=state.pins.find((p)=>p.id===pinId);
if(!pin)return;
const target=pin.selector?locate(pin.selector):null;
let editingComment=false;
card=el("section",{
class:"rl-card",
role:"dialog",
"aria-label":t("pinNumberLabel","Pin #{n}",{n:pin.index||""}),
});
function renderContent(){
if(!card)return;
const latest=store.getState().pins.find((p)=>p.id===pinId);
if(!latest){
close();
return;
}
clear(card);
const kindLabel=t(
latest.kind==="style"?"pinKindStyle":latest.kind==="group"?"pinKindGroup":"pinKindComment",
latest.kind||"comment"
);
const head=el("div",{class:"rl-pop-head"},[
el("div",{class:"rl-pop-title-wrap"},[
el("div",{
class:"rl-pop-title",
text:`#${latest.index||1} · ${latest.label||latest.selector||t("pinWord","Pin")}`,
}),
el("div",{
class:"rl-pop-sub",
text:`${kindLabel}${latest.pseudo||""}${latest.resolved?` · ${t("resolvedStatus","Resolved")}`:""}`,
}),
]),
el("div",{class:"rl-pop-actions"},[
el("button",{
class:`rl-icon-btn${store.getState().spotlightPinId===latest.id?" is-active":""}`,
type:"button",
title:t("spotlight","Toggle Focus Spotlight"),
onClick:()=>{
actions.toggleSpotlight(latest.id);
renderContent();
},
},[svgIcon("focus",15)]),
el("button",{
class:"rl-icon-btn",
type:"button",
title:t("duplicate","Duplicate pin"),
onClick:()=>actions.duplicatePin(latest.id),
},[svgIcon("duplicate",14)]),
el("button",{
class:"rl-icon-btn",
type:"button",
title:t("close","Close"),
onClick:()=>{
close();
store.setState({selectedPinId:null,spotlightPinId:null});
},
},[svgIcon("close",15)]),
]),
]);
const body=el("div",{class:"rl-pop-body"});
const liveTarget=latest.selector?locate(latest.selector):target;
if(liveTarget){
const parents=ancestorTrail(liveTarget,3).reverse();
const trail=[...parents,{element:liveTarget,label:quickLabel(liveTarget),selector:latest.selector||""}];
if(trail.length){
const crumbWrap=el("div",{class:"rl-breadcrumbs"});
trail.forEach((step,idx)=>{
if(idx>0)crumbWrap.appendChild(el("span",{class:"rl-crumb-sep",text:"›"}));
const isLeaf=idx===trail.length-1;
crumbWrap.appendChild(
el("button",{
class:`rl-crumb${isLeaf?" is-leaf":""}`,
type:"button",
text:step.label,
title:step.selector,
onMouseenter:()=>actions.highlightElement(step.element),
onMouseleave:()=>actions.clearHighlight(),
onClick:()=>{
const nextSource=inspectElementSource(step.element,{fresh:true});
const nextSelector=step.selector||cssPath(step.element);
actions.reanchorPin(latest.id,{
tag:step.element?.tagName?step.element.tagName.toLowerCase():latest.tag||"",
selector:nextSelector,
selectors:[nextSelector],
label:quickLabel(step.element),
component:nextSource?.component||null,
source:nextSource,
target:step.element,
});
actions.pulseElement(step.element);
renderContent();
},
})
);
});
body.appendChild(crumbWrap);
}
}
const pinSource=hasSourceInfo(latest.source)
?latest.source
:liveTarget
?inspectElementSource(liveTarget)
:latest.component
?{framework:"dom",component:latest.component,file:"",location:"",shortLocation:"",testId:"",stack:[]}
:null;
const copyableSource=pinSource?.location||(pinSource?.component?`<${pinSource.component}>`:"");
if(pinSource&&hasSourceInfo(pinSource)){
const fwLabel=frameworkDisplayName(pinSource.framework,pinSource.rsc);
const stackText=
Array.isArray(pinSource.stack)&&pinSource.stack.length>1
?pinSource.stack.join(" ‹ ")
:"";
body.appendChild(
el("div",{class:"rl-source-card"},[
el("div",{class:"rl-source-head"},[
el("div",{class:"rl-source-ident"},[
fwLabel?el("span",{class:`rl-source-fw is-${pinSource.framework}`,text:fwLabel}):null,
pinSource.component
?el("span",{class:"rl-source-comp",text:`<${pinSource.component}>`})
:el("span",{class:"rl-source-comp",text:t("sourceLocation","Source location")}),
]),
copyableSource
?el("button",{
class:"rl-icon-btn",
type:"button",
title:`${t("copySource","Copy source")} (${copyableSource})`,
onClick:async()=>{
await copyText(copyableSource);
actions.toast(t("copiedSource","Source location copied"));
},
},[svgIcon("copy",13)])
:null,
]),
pinSource.location
?el("div",{class:"rl-source-loc",title:pinSource.location,text:pinSource.location})
:null,
pinSource.testId
?el("div",{
class:"rl-source-meta",
text:`${pinSource.testIdAttr||"data-testid"}="${pinSource.testId}"`,
})
:null,
stackText
?el("div",{
class:"rl-source-stack",
title:t("componentStack","Component stack"),
text:stackText,
})
:null,
])
);
}
if(editingComment){
const ta=el("textarea",{class:"rl-textarea",rows:"3"});
ta.value=latest.comment||"";
const editBox=el("div",{class:"rl-textarea-shell"},[ta]);
const row=el("div",{style:{display:"flex",justifyContent:"flex-end",gap:"6px"}},[
el("button",{
class:"rl-btn is-ghost is-sm",
type:"button",
text:t("cancel","Cancel"),
onClick:()=>{
editingComment=false;
renderContent();
},
}),
el("button",{
class:"rl-btn is-primary is-sm",
type:"button",
text:t("save","Save"),
onClick:()=>{
actions.updatePinComment(latest.id,ta.value.trim());
editingComment=false;
renderContent();
},
}),
]);
body.appendChild(editBox);
body.appendChild(row);
}else{
const noteCard=el("div",{class:"rl-diag-card"},[
el("div",{class:"rl-diag-head"},[
el("span",{text:t("note","Feedback Note")}),
el("button",{
class:"rl-icon-btn",
type:"button",
title:t("editNote","Edit comment"),
onClick:()=>{
editingComment=true;
renderContent();
},
},[svgIcon("edit",14)]),
]),
el("div",{
style:{fontSize:"12.5px",color:"var(--rl-text)",whiteSpace:"pre-wrap"},
text:latest.comment||t("noComment","(No note attached)"),
}),
]);
body.appendChild(noteCard);
}
const imgSrc=latest.thumb||latest.attachment||latest.screenshot;
if(imgSrc){
body.appendChild(
el("div",{class:"rl-attach-preview"},[
el("img",{src:imgSrc,alt:t("capturedPinContextAlt","Captured pin context")}),
])
);
}
if(latest.reference){
body.appendChild(
el("div",{class:"rl-ref-pin-strip"},[
el("div",{class:"rl-ref-pin-strip-head"},[
el("span",{class:"rl-ref-pin-strip-title"},[
svgIcon("layers",12),
el("span",{text:t("refContextLabel","Figma / Reference Alignment")}),
]),
]),
el("div",{
class:"rl-ref-pin-strip-meta rl-mono",
text:formatReferenceDeltaSummary(latest.reference),
}),
])
);
}
const simSummary=formatSimStateSummary(latest.simState);
if(simSummary){
body.appendChild(
el("div",{class:"rl-sim-pin-strip"},[
el("div",{class:"rl-sim-pin-strip-head"},[
svgIcon("viewport",12),
el("span",{text:t("simPinContextLabel","Simulated State")}),
]),
el("div",{
class:"rl-sim-pin-strip-meta rl-mono",
text:simSummary,
}),
])
);
}
if(latest.repro&&typeof actions.mountReproCard==="function"){
const reproSlot=el("div",{class:"rl-repro-slot"});
body.appendChild(reproSlot);
actions.mountReproCard(reproSlot,latest.repro,{
t,
compact:false,
onCopy:()=>actions.toast(t("reproCopied","Micro-repro timeline copied")),
onRerecord:()=>{
close();
actions.startReproRecording({pinId:latest.id,anchorTarget:liveTarget||null});
},
onRemove:()=>{
actions.removePinRepro(latest.id);
renderContent();
},
onHighlightSelector:(sel)=>{
const node=locate(sel);
if(node)actions.highlightElement(node);
},
onClearHighlight:()=>actions.clearHighlight(),
});
}
const patchCss=buildCssPatch(latest);
if(Array.isArray(latest.changes)&&latest.changes.length){
const table=el("div",{class:"rl-diff-table"});
for(const ch of latest.changes){
table.appendChild(
el("div",{class:"rl-diff-row"},[
el("span",{class:"rl-diff-prop",text:ch.prop}),
el("span",{class:"rl-diff-vals"},[
ch.before?el("span",{class:"rl-diff-before",text:ch.before}):null,
el("span",{class:"rl-diff-after",text:ch.after}),
]),
])
);
}
body.appendChild(table);
}
const matchedBaseline=typeof actions.findBaselineForPin==="function"?actions.findBaselineForPin(latest):null;
const copyRow=el("div",{style:{display:"flex",gap:"6px",flexWrap:"wrap",flexShrink:"0"}},[
matchedBaseline
?el("button",{
class:"rl-btn is-primary is-sm",
type:"button",
onClick:()=>{
close();
actions.openVisualDiff(matchedBaseline.id);
},
},[svgIcon("compare",13),el("span",{text:t("diffCompareBeforeAfter","Compare Before / After")})])
:null,
copyableSource
?el("button",{
class:"rl-btn is-sm",
type:"button",
title:copyableSource,
onClick:async()=>{
await copyText(copyableSource);
actions.toast(t("copiedSource","Source location copied"));
},
},[svgIcon("copy",13),el("span",{text:t("copySource","Copy source")})])
:null,
el("button",{
class:"rl-btn is-sm",
type:"button",
onClick:async()=>{
await copyText(latest.selector||"");
actions.toast(t("copiedSelector","Selector copied"));
},
},[svgIcon("copy",13),el("span",{text:t("copySelector","Copy selector")})]),
patchCss
?el("button",{
class:"rl-btn is-sm",
type:"button",
onClick:async()=>{
await copyText(patchCss);
actions.toast(t("copiedCss","CSS patch copied"));
},
},[svgIcon("copy",13),el("span",{text:t("copyCss","Copy CSS")})])
:null,
liveTarget
?el("button",{
class:"rl-btn is-sm",
type:"button",
onClick:()=>{
close();
actions.openStyleWorkbench(liveTarget);
},
},[svgIcon("sliders",13),el("span",{text:t("tweakStyle","Tweak CSS")})])
:null,
el("button",{
class:"rl-btn is-sm",
type:"button",
onClick:()=>{
close();
actions.startReproRecording({pinId:latest.id,anchorTarget:liveTarget||null});
},
},[
svgIcon("record",13),
el("span",{
text:latest.repro?t("reproRerecord","Record again"):t("reproAttachBtn","Record Repro"),
}),
]),
]);
body.appendChild(copyRow);
if(target&&target.tagName==="IMG"){
const r=target.getBoundingClientRect();
const nat={w:target.naturalWidth||0,h:target.naturalHeight||0};
const ren={w:roundPx(r.width),h:roundPx(r.height)};
const fmt=imageFormatHint(target.currentSrc||target.src||"");
const scaleNote=imageScaleNote(nat,ren);
const scaleStr=scaleNote
?` · ${t(scaleNote.kind==="upscaled"?"imgScaleUpscaled":"imgScaleDownscaled",scaleNote.kind)} ${scaleNote.percent}%`
:"";
body.appendChild(
el("div",{class:"rl-diag-card"},[
el("div",{class:"rl-diag-head"},[
el("span",{text:t("imgDetails","Image details")}),
el("span",{class:"rl-mono",style:{fontSize:"11px",color:"var(--rl-sky)"},text:fmt||"IMG"}),
]),
el("div",{
class:"rl-diag-meta",
text:t("imgTelemetryLine","Natural {nw}×{nh} · Rendered {rw}×{rh}{scale}",{
nw:nat.w,
nh:nat.h,
rw:ren.w,
rh:ren.h,
scale:scaleStr,
}),
}),
])
);
}
if(target){
const findings=auditElement(target).filter((r)=>r.status!=="pass");
if(findings.length){
for(const f of findings.slice(0,2)){
const titleMap={
contrast:t("auditCheckContrast","Low text contrast"),
alt:t("auditCheckAlt","Missing image alt"),
name:t("auditCheckName","Missing accessible name"),
targetSize:t("auditCheckTargetSize","Undersized touch target"),
overflow:t("auditCheckOverflow","Horizontal overflow"),
textClipping:t("auditCheckClipping","Text clipped (WCAG 1.4.4 / 1.4.12)"),
};
const detail=f.fix
?`${f.fix.prop}: ${f.fix.before} → ${f.fix.after}`
:t("auditMeasured","Measured {val}",{val:f.value});
const diagCard=el("div",{class:"rl-diag-card"},[
el("div",{class:"rl-diag-head"},[
el("span",{style:{color:"var(--rl-amber)"},text:titleMap[f.check]||f.check}),
el("span",{class:"rl-mono",style:{fontSize:"11px"},text:f.value||""}),
]),
el("div",{class:"rl-diag-meta",text:detail}),
]);
if(f.fix){
const fixRow=el("div",{style:{display:"flex",gap:"6px"}});
const previewBtn=el("button",{
class:"rl-btn is-sm",
type:"button",
text:t("previewFix","Preview fix"),
onClick:()=>{
revertPreview();
const undoFn=actions.previewAuditFix(target,f);
previewRevert=undoFn;
clear(fixRow);
fixRow.appendChild(
el("button",{
class:"rl-btn is-primary is-sm",
type:"button",
text:t("applyFix","Apply & Pin"),
onClick:()=>{
previewRevert=null;
actions.commitAuditFix(target,f);
renderContent();
},
})
);
fixRow.appendChild(
el("button",{
class:"rl-btn is-ghost is-sm",
type:"button",
text:t("discard","Discard"),
onClick:()=>{
revertPreview();
renderContent();
},
})
);
},
});
fixRow.appendChild(previewBtn);
diagCard.appendChild(fixRow);
}
body.appendChild(diagCard);
}
}
}
const foot=el("div",{class:"rl-pop-foot"},[
el("button",{
class:`rl-btn is-sm${latest.resolved?"":" is-primary"}`,
type:"button",
onClick:()=>{
actions.toggleResolvePin(latest.id);
renderContent();
},
},[
svgIcon("check",13),
el("span",{text:latest.resolved?t("reopen","Reopen"):t("resolve","Resolve")}),
]),
el("button",{
class:"rl-btn is-ghost is-sm",
type:"button",
style:{color:"var(--rl-danger)"},
onClick:()=>{
close();
actions.deletePin(latest.id);
},
},[svgIcon("trash",13),el("span",{text:t("delete","Delete")})]),
]);
card.appendChild(head);
card.appendChild(body);
card.appendChild(foot);
if(cleanupDrag)cleanupDrag();
cleanupDrag=makeDraggable(card,head);
}
root.appendChild(card);
renderContent();
const hasRepro=Boolean(pin.repro);
if(hasRepro)card.classList.add("is-wide");
const anchorRect=target
?target.getBoundingClientRect()
:{left:120,top:120,right:160,bottom:160,width:40,height:40};
const cardW=hasRepro?396:356;
const cardH=Math.min(hasRepro?560:480,Math.max(320,window.innerHeight-118));
const pos=placePopover(
anchorRect,
{width:cardW,height:cardH},
{width:window.innerWidth,height:Math.max(340,window.innerHeight-98)}
);
card.style.maxHeight=`${Math.round(cardH)}px`;
card.style.left=`${Math.round(pos.left)}px`;
card.style.top=`${Math.round(Math.max(12,Math.min(pos.top,window.innerHeight-96-cardH)))}px`;
}
return{
open,
close,
refresh:()=>{
const id=store.getState().selectedPinId;
if(card&&id)open(id);
},
isOpen:()=>Boolean(card),
};
}
exports.createPinInspector=createPinInspector;
};
const __rt=globalThis.__LR_RUNTIME__;
if(__rt&&typeof __rt.register==="function"){
__rt.register("pins",__mods,{css:".rl-diff-table{display:flex;flex-direction:column;gap:5px;padding:8px 10px;border-radius:9px;background:var(--rl-recessed);border:1px solid var(--rl-border);flex-shrink:0}.rl-diff-row{display:grid;grid-template-columns:minmax(86px,auto) 1fr;gap:8px;font-family:var(--rl-font-mono);font-size:11px;align-items:baseline}.rl-diff-prop{color:var(--rl-sky)}.rl-diff-vals{color:var(--rl-text);overflow-wrap:anywhere}.rl-diff-before{color:var(--rl-text-muted);text-decoration:line-through;margin-right:6px}.rl-diff-after{color:var(--rl-emerald);font-weight:600}.rl-diag-card{padding:9px 10px;border-radius:9px;background:var(--rl-surface);border:1px solid var(--rl-border);display:flex;flex-direction:column;gap:7px;flex-shrink:0}.rl-diag-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:600}.rl-diag-meta{font-family:var(--rl-font-mono);font-size:11px;color:var(--rl-text-dim)}.rl-baseline-card{display:flex;gap:9px;align-items:center}.rl-baseline-thumb{width:56px;height:40px;border-radius:6px;object-fit:cover;border:1px solid var(--rl-border);background:var(--rl-recessed);flex-shrink:0}.rl-baseline-info{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}.rl-repro-ledger-tag{display:inline-flex;align-items:center;gap:5px;align-self:flex-start;padding:2px 7px;border-radius:6px;background:var(--rl-surface);border:1px solid var(--rl-border);font-family:var(--rl-font-mono);font-size:10.5px;color:var(--rl-text-dim);font-variant-numeric:tabular-nums}.rl-repro-ledger-tag.has-issues{background:rgba(244,63,94,0.12);border-color:rgba(244,63,94,0.3);color:var(--rl-danger)}.rl-ref-ledger-tag{display:inline-flex;align-items:center;gap:5px;align-self:flex-start;max-width:100%;padding:2px 7px;border-radius:6px;background:rgba(56,189,248,0.12);border:1px solid rgba(56,189,248,0.28);font-family:var(--rl-font-mono);font-size:10.5px;color:var(--rl-sky);font-variant-numeric:tabular-nums}.rl-ref-ledger-tag span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rl-sim-ledger-tag{display:inline-flex;align-items:center;gap:5px;align-self:flex-start;max-width:100%;padding:2px 7px;border-radius:6px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.28);font-family:var(--rl-font-mono);font-size:10.5px;color:var(--rl-amber,#f59e0b);font-variant-numeric:tabular-nums}.rl-sim-ledger-tag span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"});
}else{
(globalThis.__LR_PENDING_CHUNKS__=globalThis.__LR_PENDING_CHUNKS__||[]).push(["pins",__mods,{css:".rl-diff-table{display:flex;flex-direction:column;gap:5px;padding:8px 10px;border-radius:9px;background:var(--rl-recessed);border:1px solid var(--rl-border);flex-shrink:0}.rl-diff-row{display:grid;grid-template-columns:minmax(86px,auto) 1fr;gap:8px;font-family:var(--rl-font-mono);font-size:11px;align-items:baseline}.rl-diff-prop{color:var(--rl-sky)}.rl-diff-vals{color:var(--rl-text);overflow-wrap:anywhere}.rl-diff-before{color:var(--rl-text-muted);text-decoration:line-through;margin-right:6px}.rl-diff-after{color:var(--rl-emerald);font-weight:600}.rl-diag-card{padding:9px 10px;border-radius:9px;background:var(--rl-surface);border:1px solid var(--rl-border);display:flex;flex-direction:column;gap:7px;flex-shrink:0}.rl-diag-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:600}.rl-diag-meta{font-family:var(--rl-font-mono);font-size:11px;color:var(--rl-text-dim)}.rl-baseline-card{display:flex;gap:9px;align-items:center}.rl-baseline-thumb{width:56px;height:40px;border-radius:6px;object-fit:cover;border:1px solid var(--rl-border);background:var(--rl-recessed);flex-shrink:0}.rl-baseline-info{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}.rl-repro-ledger-tag{display:inline-flex;align-items:center;gap:5px;align-self:flex-start;padding:2px 7px;border-radius:6px;background:var(--rl-surface);border:1px solid var(--rl-border);font-family:var(--rl-font-mono);font-size:10.5px;color:var(--rl-text-dim);font-variant-numeric:tabular-nums}.rl-repro-ledger-tag.has-issues{background:rgba(244,63,94,0.12);border-color:rgba(244,63,94,0.3);color:var(--rl-danger)}.rl-ref-ledger-tag{display:inline-flex;align-items:center;gap:5px;align-self:flex-start;max-width:100%;padding:2px 7px;border-radius:6px;background:rgba(56,189,248,0.12);border:1px solid rgba(56,189,248,0.28);font-family:var(--rl-font-mono);font-size:10.5px;color:var(--rl-sky);font-variant-numeric:tabular-nums}.rl-ref-ledger-tag span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rl-sim-ledger-tag{display:inline-flex;align-items:center;gap:5px;align-self:flex-start;max-width:100%;padding:2px 7px;border-radius:6px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.28);font-family:var(--rl-font-mono);font-size:10.5px;color:var(--rl-amber,#f59e0b);font-variant-numeric:tabular-nums}.rl-sim-ledger-tag span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"}]);
}
})();
