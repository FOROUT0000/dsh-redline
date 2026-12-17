(function(){
"use strict";
const __mods=Object.create(null);
__mods["core/css-engine.js"]=function(__req,exports){
const{roundPx}=__req("core/geometry.js");
const{buildCssPatch}=__req("core/css-patch.js");
const{getCssomIndex,walkDocumentStyleSheets,matchesMediaConds}=__req("core/cssom-index.js");
const EDITABLE_PROPS=Object.freeze([
"color",
"background-color",
"opacity",
"font-family",
"font-size",
"font-weight",
"line-height",
"letter-spacing",
"text-align",
"text-transform",
"margin-top",
"margin-right",
"margin-bottom",
"margin-left",
"padding-top",
"padding-right",
"padding-bottom",
"padding-left",
"width",
"height",
"min-width",
"max-width",
"min-height",
"max-height",
"display",
"flex-direction",
"justify-content",
"align-items",
"flex-wrap",
"gap",
"row-gap",
"column-gap",
"grid-template-columns",
"grid-template-rows",
"justify-items",
"align-content",
"place-items",
"position",
"z-index",
"overflow",
"border-width",
"border-style",
"border-color",
"border-radius",
"border-top-left-radius",
"border-top-right-radius",
"border-bottom-right-radius",
"border-bottom-left-radius",
"box-shadow",
"backdrop-filter",
"transform",
]);
const EDITABLE_SET=new Set(EDITABLE_PROPS);
const FONT_OPTIONS=Object.freeze([
{label:"Inherit",value:""},
{label:"System UI",value:'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'},
{label:"DM Sans",value:'"DM Sans", system-ui, sans-serif'},
{label:"Bricolage Grotesque",value:'"Bricolage Grotesque", system-ui, sans-serif'},
{label:"Plus Jakarta Sans",value:'"Plus Jakarta Sans", system-ui, sans-serif'},
{label:"Newsreader Serif",value:'"Newsreader", Georgia, serif'},
{label:"Georgia Serif",value:"Georgia, Cambria, serif"},
{label:"JetBrains Mono",value:'"JetBrains Mono", ui-monospace, monospace'},
{label:"Monospace",value:"ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"},
]);
const FORCE_STATE_CLASSES=Object.freeze({
hover:"lr-force-hover",
focus:"lr-force-focus",
active:"lr-force-active",
});
const UNSAFE_CSS_RE=/url\s*\(|expression\s*\(|@import|behavior\s*:|javascript\s*:|-moz-binding|<\/style|[{}]/i;
function isSafeCssValue(raw){
if(raw==null)return false;
const s=String(raw).trim();
if(!s||s.length>400)return false;
if(s.includes(";"))return false;
return!UNSAFE_CSS_RE.test(s);
}
function parseNumeric(raw){
if(raw==null)return null;
const s=String(raw).trim();
if(!s)return null;
const m=s.match(/^(-?\d+(?:\.\d+)?)\s*(px|rem|em|%|vw|vh|deg|ch|fr)?$/i);
if(!m)return null;
const num=Number(m[1]);
if(!Number.isFinite(num))return null;
return{num,unit:(m[2]||"").toLowerCase()};
}
function formatNumeric(num,unit="px"){
if(!Number.isFinite(num))return"";
const rounded=Math.abs(num)<1e-6?0:Math.round(num*1000)/1000;
return`${rounded}${unit}`;
}
function rootFontSizePx(doc=globalThis.document){
try{
const view=doc?.defaultView||globalThis.window;
const root=doc?.documentElement;
if(!view||!root)return 16;
const px=parseFloat(view.getComputedStyle(root).fontSize);
return Number.isFinite(px)&&px>0?px:16;
}catch{
return 16;
}
}
function pxToRem(px,rootPx=16){
const base=Number.isFinite(rootPx)&&rootPx>0?rootPx:16;
return Math.round((px/base)*1000)/1000;
}
function remToPx(rem,rootPx=16){
const base=Number.isFinite(rootPx)&&rootPx>0?rootPx:16;
return Math.round(rem*base*100)/100;
}
function splitCssList(input,delimiter=","){
const s=String(input||"").trim();
if(!s)return[];
const out=[];
let depth=0;
let quote="";
let buf="";
for(let i=0;i<s.length;i++){
const ch=s[i];
if(quote){
buf+=ch;
if(ch===quote&&s[i-1]!=="\\")quote="";
continue;
}
if(ch==='"'||ch==="'"){
quote=ch;
buf+=ch;
continue;
}
if(ch==="("){
depth++;
buf+=ch;
continue;
}
if(ch===")"){
depth=Math.max(0,depth-1);
buf+=ch;
continue;
}
const isMatch=delimiter===" "?/\s/.test(ch):ch===delimiter;
if(depth===0&&isMatch){
if(buf.trim())out.push(buf.trim());
buf="";
}else{
buf+=ch;
}
}
if(buf.trim())out.push(buf.trim());
return out;
}
function expandFourSide(prefix,rawVal){
const parts=splitCssList(rawVal," ");
if(!parts.length||parts.length>4)return[];
const[a,b=a,c=a,d=b]=parts;
return[
[`${prefix}-top`,a],
[`${prefix}-right`,b],
[`${prefix}-bottom`,c],
[`${prefix}-left`,d],
];
}
function expandBorderShorthand(rawVal){
const parts=splitCssList(rawVal," ");
const out=[];
const styles=new Set(["none","solid","dashed","dotted","double","groove","ridge","inset","outset"]);
for(const part of parts){
if(styles.has(part.toLowerCase())){
out.push(["border-style",part.toLowerCase()]);
}else if(/^-?\d/.test(part)||/^(thin|medium|thick)$/i.test(part)){
out.push(["border-width",part]);
}else{
out.push(["border-color",part]);
}
}
return out;
}
function parseCssDeclarations(text){
if(!text||typeof text!=="string")return[];
let cleaned=text.replace(/\/\*[\s\S]*?\*\//g,"").trim();
const braceMatch=cleaned.match(/\{([\s\S]*)\}/);
if(braceMatch)cleaned=braceMatch[1];
const lines=cleaned.split(/[;\n]+/);
const result=[];
for(const line of lines){
const idx=line.indexOf(":");
if(idx<=0)continue;
const prop=line.slice(0,idx).trim().toLowerCase();
const value=line.slice(idx+1).replace(/!important\s*$/i,"").trim();
if(!prop||!value||!/^[a-z-]+$/.test(prop))continue;
if(!isSafeCssValue(value))continue;
result.push([prop,value]);
}
return result;
}
function cssPasteEntries(text){
const raw=parseCssDeclarations(text);
const expanded=[];
for(const[prop,val]of raw){
if(prop==="margin"){
expanded.push(...expandFourSide("margin",val));
}else if(prop==="padding"){
expanded.push(...expandFourSide("padding",val));
}else if(prop==="border"){
expanded.push(...expandBorderShorthand(val));
}else if(prop==="background"){
if(/^(#|rgb|hsl|oklch|var\(|transparent|currentcolor|[a-z]+$)/i.test(val)){
expanded.push(["background-color",val]);
}
}else if(EDITABLE_SET.has(prop)){
expanded.push([prop,val]);
}
}
const dedup=new Map();
for(const[prop,val]of expanded){
if(EDITABLE_SET.has(prop)&&isSafeCssValue(val)){
dedup.set(prop,val);
}
}
return Array.from(dedup.entries()).map(([prop,value])=>({prop,value}));
}
function parseSimpleShadow(raw){
const s=String(raw||"").trim();
if(!s||s==="none"){
return{enabled:false,inset:false,x:0,y:8,blur:24,spread:0,color:"rgba(0, 0, 0, 0.25)"};
}
const first=splitCssList(s,",")[0]||s;
const tokens=splitCssList(first," ");
let inset=false;
let color="rgba(0, 0, 0, 0.25)";
const nums=[];
for(const tok of tokens){
if(tok.toLowerCase()==="inset"){
inset=true;
}else if(/^-?\d/.test(tok)){
const p=parseNumeric(tok);
nums.push(p?p.num:0);
}else{
color=tok;
}
}
return{
enabled:true,
inset,
x:nums[0]??0,
y:nums[1]??0,
blur:nums[2]??0,
spread:nums[3]??0,
color,
};
}
function serializeSimpleShadow(sh){
if(!sh||sh.enabled===false)return"none";
const parts=[];
if(sh.inset)parts.push("inset");
parts.push(formatNumeric(Number(sh.x)||0,"px"));
parts.push(formatNumeric(Number(sh.y)||0,"px"));
parts.push(formatNumeric(Math.max(0,Number(sh.blur)||0),"px"));
parts.push(formatNumeric(Number(sh.spread)||0,"px"));
parts.push(sh.color||"rgba(0, 0, 0, 0.25)");
return parts.join(" ");
}
function parseSimpleTransform(raw){
const s=String(raw||"").trim();
const res={tx:0,ty:0,rotate:0,scale:1};
if(!s||s==="none")return res;
const matrixMatch=s.match(/^matrix\(\s*([^)]+)\s*\)$/i);
if(matrixMatch){
const parts=matrixMatch[1].split(",").map((v)=>parseFloat(v.trim()));
if(parts.length===6&&parts.every(Number.isFinite)){
const[a,b,,,tx,ty]=parts;
res.tx=Math.round(tx*100)/100;
res.ty=Math.round(ty*100)/100;
res.scale=Math.round(Math.hypot(a,b)*1000)/1000;
res.rotate=Math.round((Math.atan2(b,a)*180)/Math.PI*10)/10;
return res;
}
}
const tr=s.match(/translate\(\s*([^,)]+)(?:,\s*([^)]+))?\)/i);
if(tr){
const px=parseNumeric(tr[1]);
const py=tr[2]?parseNumeric(tr[2]):null;
if(px)res.tx=px.num;
if(py)res.ty=py.num;
}
const trx=s.match(/translateX\(\s*([^)]+)\)/i);
if(trx){
const px=parseNumeric(trx[1]);
if(px)res.tx=px.num;
}
const tryM=s.match(/translateY\(\s*([^)]+)\)/i);
if(tryM){
const py=parseNumeric(tryM[1]);
if(py)res.ty=py.num;
}
const rot=s.match(/rotate\(\s*([^)]+)\)/i);
if(rot){
const pr=parseNumeric(rot[1]);
if(pr)res.rotate=pr.num;
}
const sc=s.match(/scale\(\s*([^,)]+)/i);
if(sc){
const ps=parseFloat(sc[1]);
if(Number.isFinite(ps))res.scale=ps;
}
return res;
}
function serializeSimpleTransform(t){
if(!t)return"none";
const tx=Number(t.tx)||0;
const ty=Number(t.ty)||0;
const rotate=Number(t.rotate)||0;
const scale=Number.isFinite(Number(t.scale))?Number(t.scale):1;
const parts=[];
if(Math.abs(tx)>0.01||Math.abs(ty)>0.01){
parts.push(`translate(${formatNumeric(tx,"px")}, ${formatNumeric(ty,"px")})`);
}
if(Math.abs(rotate)>0.01){
parts.push(`rotate(${formatNumeric(rotate,"deg")})`);
}
if(Math.abs(scale-1)>0.001){
parts.push(`scale(${Math.round(scale*1000)/1000})`);
}
return parts.length?parts.join(" "):"none";
}
function collectCustomProps(el,doc=globalThis.document){
const colorTokens=[];
const tokens=[];
if(!doc)return{colorTokens,tokens};
const{customProps}=getCssomIndex(doc);
const target=el||doc.documentElement;
const cs=target&&doc.defaultView?doc.defaultView.getComputedStyle(target):null;
for(const[name,rawVal]of customProps.entries()){
const resolved=cs?cs.getPropertyValue(name).trim()||rawVal:rawVal;
const item={name,value:resolved,varRef:`var(${name})`};
tokens.push(item);
if(/^(#|rgb|hsl|oklch|lch|lab|color\()/i.test(resolved)){
colorTokens.push(item);
}
if(tokens.length>=64)break;
}
return{colorTokens:colorTokens.slice(0,18),tokens};
}
function editableTextNode(el){
if(!el||el.nodeType!==1)return null;
const tag=(el.tagName||"").toLowerCase();
if(tag==="input"||tag==="textarea"||tag==="select"||tag==="img"||tag==="svg"||tag==="canvas"){
return null;
}
const textNodes=[];
for(const child of Array.from(el.childNodes||[])){
if(child.nodeType===3&&child.nodeValue&&child.nodeValue.trim().length>0){
textNodes.push(child);
}else if(child.nodeType===1){
return null;
}
}
return textNodes.length===1?textNodes[0]:null;
}
function createLivePatch(el){
const view=el?.ownerDocument?.defaultView||globalThis.window;
const computed=el&&view?view.getComputedStyle(el):null;
const initialInline=new Map();
const initialComputed=new Map();
const applied=new Map();
const textNode=editableTextNode(el);
const initialText=textNode?textNode.nodeValue:null;
let currentText=initialText;
let reverted=false;
function snapshotProp(prop){
if(!initialInline.has(prop)){
initialInline.set(prop,{
value:el.style.getPropertyValue(prop),
priority:el.style.getPropertyPriority(prop),
});
}
if(!initialComputed.has(prop)){
initialComputed.set(prop,computed?computed.getPropertyValue(prop).trim():"");
}
}
return{
element:el,
canEditText:Boolean(textNode),
getInitialText:()=>initialText,
getText:()=>currentText,
getComputed(prop){
if(!el||!view)return"";
return view.getComputedStyle(el).getPropertyValue(prop).trim();
},
getInitialComputed(prop){
snapshotProp(prop);
return initialComputed.get(prop)||"";
},
set(prop,value){
if(!el||!prop)return false;
const val=value==null?"":String(value).trim();
if(val&&!isSafeCssValue(val))return false;
snapshotProp(prop);
if(!val){
const orig=initialInline.get(prop);
if(orig&&orig.value){
el.style.setProperty(prop,orig.value,orig.priority);
}else{
el.style.removeProperty(prop);
}
applied.delete(prop);
}else{
el.style.setProperty(prop,val,"important");
applied.set(prop,val);
}
reverted=false;
return true;
},
setText(next){
if(!textNode)return false;
currentText=String(next??"");
textNode.nodeValue=currentText;
reverted=false;
return true;
},
applySnapshot(snap){
if(!snap||typeof snap!=="object")return;
for(const prop of Array.from(applied.keys())){
if(!(prop in snap.styles)){
this.set(prop,"");
}
}
for(const[prop,val]of Object.entries(snap.styles||{})){
this.set(prop,val);
}
if(textNode&&typeof snap.text==="string"){
this.setText(snap.text);
}
},
snapshot(){
const styles={};
for(const[prop,val]of applied.entries()){
styles[prop]=val;
}
return{styles,text:currentText};
},
diff(){
const changes=[];
for(const[prop,after]of applied.entries()){
const before=initialComputed.get(prop)||"";
if(after!==before){
changes.push({prop,before,after});
}
}
if(textNode&&currentText!==initialText){
changes.push({
prop:"text-content",
before:(initialText||"").trim(),
after:(currentText||"").trim(),
});
}
return changes;
},
editsObject(){
const edits={};
for(const[prop,val]of applied.entries()){
edits[prop]=val;
}
if(textNode&&currentText!==initialText){
edits.__text__=currentText;
}
return edits;
},
hasChanges(){
return this.diff().length>0;
},
revert(){
if(reverted||!el)return;
for(const[prop,orig]of initialInline.entries()){
if(orig.value){
el.style.setProperty(prop,orig.value,orig.priority);
}else{
el.style.removeProperty(prop);
}
}
if(textNode&&initialText!==null){
textNode.nodeValue=initialText;
currentText=initialText;
}
applied.clear();
reverted=true;
},
};
}
const FORCE_STATE_MAP={
hover:{pseudo:":hover",cls:`.${FORCE_STATE_CLASSES.hover}`},
focus:{pseudo:":focus",cls:`.${FORCE_STATE_CLASSES.focus}`},
active:{pseudo:":active",cls:`.${FORCE_STATE_CLASSES.active}`},
};
function getIndexedForceRules(doc){
const index=getCssomIndex(doc);
if(index.pseudoRules)return index.pseudoRules;
const byState={hover:[],focus:[],active:[]};
walkDocumentStyleSheets(doc,(rule,mediaConds)=>{
const cssText=rule.style?.cssText;
if(!cssText||!rule.selectorText)return;
const selText=rule.selectorText;
let hasAny=false;
for(const st of["hover","focus","active"]){
if(selText.includes(FORCE_STATE_MAP[st].pseudo)){
hasAny=true;
break;
}
}
if(!hasAny)return;
const selectors=splitCssList(selText,",");
for(const st of["hover","focus","active"]){
const cfg=FORCE_STATE_MAP[st];
if(!selText.includes(cfg.pseudo))continue;
const pairs=[];
for(const sel of selectors){
if(!sel.includes(cfg.pseudo))continue;
const base=sel.replaceAll(cfg.pseudo,"").trim();
if(!base)continue;
pairs.push({base,rewritten:sel.replaceAll(cfg.pseudo,cfg.cls)});
}
if(pairs.length){
byState[st].push({pairs,cssText,mediaConds});
}
}
});
index.pseudoRules=byState;
return byState;
}
function buildForceRules(el,activeStates,doc=globalThis.document){
if(!el||!doc||!activeStates||!activeStates.length)return"";
const byState=getIndexedForceRules(doc);
const win=doc.defaultView||(typeof window!=="undefined"?window:null);
const cssOut=[];
for(const st of activeStates){
const entries=byState[st];
if(!entries||!entries.length)continue;
for(let i=0;i<entries.length;i+=1){
const entry=entries[i];
if(!matchesMediaConds(entry.mediaConds,win))continue;
const matched=[];
for(let j=0;j<entry.pairs.length;j+=1){
const pair=entry.pairs[j];
try{
if(el.matches(pair.base)){
matched.push(pair.rewritten);
}
}catch{
}
}
if(matched.length){
cssOut.push(`${matched.join(", ")} { ${entry.cssText} }`);
}
}
}
return cssOut.join("\n");
}
function createHistoryStack(initial){
const stack=[structuredCloneSafe(initial)];
let index=0;
return{
push(snapshot){
const cloned=structuredCloneSafe(snapshot);
if(JSON.stringify(cloned)===JSON.stringify(stack[index]))return false;
stack.splice(index+1);
stack.push(cloned);
if(stack.length>60){
stack.shift();
}
index=stack.length-1;
return true;
},
undo(){
if(index<=0)return null;
index-=1;
return structuredCloneSafe(stack[index]);
},
redo(){
if(index>=stack.length-1)return null;
index+=1;
return structuredCloneSafe(stack[index]);
},
canUndo:()=>index>0,
canRedo:()=>index<stack.length-1,
current:()=>structuredCloneSafe(stack[index]),
size:()=>stack.length,
reset(next){
stack.length=0;
stack.push(structuredCloneSafe(next));
index=0;
},
};
}
function structuredCloneSafe(v){
return JSON.parse(JSON.stringify(v??{}));
}
function roundMetric(n){
return roundPx(n);
}
exports.buildCssPatch=buildCssPatch;
exports.isSafeCssValue=isSafeCssValue;
exports.parseNumeric=parseNumeric;
exports.formatNumeric=formatNumeric;
exports.rootFontSizePx=rootFontSizePx;
exports.pxToRem=pxToRem;
exports.remToPx=remToPx;
exports.splitCssList=splitCssList;
exports.parseCssDeclarations=parseCssDeclarations;
exports.cssPasteEntries=cssPasteEntries;
exports.parseSimpleShadow=parseSimpleShadow;
exports.serializeSimpleShadow=serializeSimpleShadow;
exports.parseSimpleTransform=parseSimpleTransform;
exports.serializeSimpleTransform=serializeSimpleTransform;
exports.collectCustomProps=collectCustomProps;
exports.editableTextNode=editableTextNode;
exports.createLivePatch=createLivePatch;
exports.buildForceRules=buildForceRules;
exports.createHistoryStack=createHistoryStack;
exports.roundMetric=roundMetric;
exports.EDITABLE_PROPS=EDITABLE_PROPS;
exports.FONT_OPTIONS=FONT_OPTIONS;
exports.FORCE_STATE_CLASSES=FORCE_STATE_CLASSES;
};
__mods["core/state-simulator.js"]=function(__req,exports){
const{splitCssList}=__req("core/css-engine.js");
const{isOverlayNode,quickLabel,cssPath}=__req("core/dom.js");
const{INTERACTIVE_STATES,ZOOM_PRESETS,COLOR_SCHEMES,DEFAULT_ENV_SIM,normalizeEnvSim,isEnvSimActive,normalizeForcedStates,buildPinSimState,serializeSimStateForTransport,formatSimStateSummary}=__req("core/state-simulator-meta.js");
const FORCE_STATE_CLASSES=Object.freeze({
hover:"lr-force-hover",
focus:"lr-force-focus",
"focus-visible":"lr-force-focus-visible",
active:"lr-force-active",
disabled:"lr-force-disabled",
});
const WCAG_TEXT_SPACING_METRICS=Object.freeze({
lineHeight:"1.5",
letterSpacing:"0.12em",
wordSpacing:"0.16em",
paragraphSpacing:"2em",
});
const STATE_MATCHERS=Object.freeze({
hover:{
tokens:[/:hover(?![a-zA-Z0-9_-])/g],
cls:`.${FORCE_STATE_CLASSES.hover}`,
},
focus:{
tokens:[/:focus(?![a-zA-Z0-9_-])/g],
cls:`.${FORCE_STATE_CLASSES.focus}`,
},
"focus-visible":{
tokens:[/:focus-visible(?![a-zA-Z0-9_-])/g,/:focus(?![a-zA-Z0-9_-])/g],
strictTokens:[/:focus-visible(?![a-zA-Z0-9_-])/g],
cls:`.${FORCE_STATE_CLASSES["focus-visible"]}`,
},
active:{
tokens:[/:active(?![a-zA-Z0-9_-])/g],
cls:`.${FORCE_STATE_CLASSES.active}`,
},
disabled:{
tokens:[
/:disabled(?![a-zA-Z0-9_-])/g,
/\[disabled(?:\s*=\s*(?:""|''|"disabled"|'disabled'|true|"true"|'true'))?\]/gi,
/\[aria-disabled\s*=\s*(?:"true"|'true'|true)\]/gi,
],
cls:`.${FORCE_STATE_CLASSES.disabled}`,
},
});
const NATIVE_DISABLEABLE_TAGS=new Set([
"BUTTON",
"INPUT",
"SELECT",
"TEXTAREA",
"FIELDSET",
"OPTGROUP",
"OPTION",
]);
function testAnyRegex(str,list){
for(const re of list){
re.lastIndex=0;
if(re.test(str))return true;
}
return false;
}
function replaceAllRegex(str,list,replacement){
let out=str;
for(const re of list){
re.lastIndex=0;
out=out.replace(re,replacement);
}
return out;
}
function rewriteSelectorForStates(selector,activeStates){
const states=normalizeForcedStates(activeStates);
if(!selector||!states.length)return null;
const sel=String(selector).trim();
if(!sel)return null;
const ordered=[];
for(const st of["focus-visible","hover","focus","active","disabled"]){
if(states.includes(st))ordered.push(st);
}
let rewritten=sel;
let base=sel;
const hitStates=[];
for(const st of ordered){
const cfg=STATE_MATCHERS[st];
if(!cfg)continue;
const tokenList=
st==="focus-visible"&&states.includes("focus")
?cfg.strictTokens
:cfg.tokens;
if(!testAnyRegex(rewritten,tokenList))continue;
hitStates.push(st);
rewritten=replaceAllRegex(rewritten,tokenList,cfg.cls);
base=replaceAllRegex(base,tokenList,"");
}
if(!hitStates.length)return null;
const cleanBase=base
.replace(/(^|[\s>+~])(?=$|[\s>+~])/g,"$1*")
.replace(/\s+/g," ")
.trim();
if(!cleanBase||rewritten===sel)return null;
return{rewritten,base:cleanBase,hitStates};
}
function walkCssRulesRecursive(ruleList,visit,wrappers=[]){
if(!ruleList)return;
const arr=Array.from(ruleList);
for(const rule of arr){
if(!rule)continue;
if(rule.type===1&&rule.selectorText){
visit(rule,wrappers);
if(rule.cssRules&&rule.cssRules.length){
}
continue;
}
if(rule.cssRules&&rule.cssRules.length){
let header="";
if(rule.type===4&&rule.conditionText){
header=`@media ${rule.conditionText}`;
}else if(rule.type===12&&rule.conditionText){
header=`@supports ${rule.conditionText}`;
}else if(typeof rule.name==="string"&&rule.constructor?.name?.includes("Layer")){
header=rule.name?`@layer ${rule.name}`:"@layer";
}
walkCssRulesRecursive(rule.cssRules,visit,header?[...wrappers,header]:wrappers);
}
}
}
function wrapRuleText(bodyText,wrappers){
let out=bodyText;
for(let i=wrappers.length-1;i>=0;i-=1){
out=`${wrappers[i]} { ${out} }`;
}
return out;
}
function buildForcedStateStyles(el,activeStates,doc=globalThis.document){
const states=normalizeForcedStates(activeStates);
const matchedByState=Object.fromEntries(INTERACTIVE_STATES.map((s)=>[s,0]));
if(!el||!doc||!states.length){
return{css:"",matchedByState,totalRules:0,states};
}
const cssOut=[];
let totalRules=0;
const sheets=Array.from(doc.styleSheets||[]);
for(const sheet of sheets){
if(sheet.ownerNode&&sheet.ownerNode.dataset&&sheet.ownerNode.dataset.rlForce==="1"){
continue;
}
let rules;
try{
rules=sheet.cssRules;
}catch{
continue;
}
if(!rules)continue;
walkCssRulesRecursive(rules,(rule,wrappers)=>{
if(!rule.style?.cssText)return;
const selectors=splitCssList(rule.selectorText,",");
const matchedSelectors=[];
const statesForRule=new Set();
for(const sel of selectors){
const res=rewriteSelectorForStates(sel,states);
if(!res)continue;
let isMatch=false;
try{
if(typeof el.matches==="function"&&el.matches(res.base)){
isMatch=true;
}
}catch{
}
if(!isMatch&&/[\s>+~]/.test(res.base)){
const forcedSeg=res.rewritten.split(/[\s>+~]+/).find((part)=>part.includes(".lr-force-"));
if(forcedSeg){
const segBase=forcedSeg.replace(/\.lr-force-[a-z-]+/g,"").trim()||"*";
try{
if(typeof el.matches==="function"&&el.matches(segBase)){
isMatch=true;
}
}catch{
}
}
}
if(isMatch){
matchedSelectors.push(res.rewritten);
for(const st of res.hitStates)statesForRule.add(st);
}
}
if(matchedSelectors.length){
totalRules+=1;
for(const st of statesForRule){
matchedByState[st]=(matchedByState[st]||0)+1;
}
const rawBlock=`${matchedSelectors.join(", ")} { ${rule.style.cssText} }`;
cssOut.push(wrapRuleText(rawBlock,wrappers));
}
});
}
return{
css:cssOut.join("\n"),
matchedByState,
totalRules,
states,
};
}
function inspectFocusIndicator(el,baselineStyle,doc=globalThis.document){
if(!el||!doc?.defaultView){
return{hasVisibleRing:false,reason:"unavailable"};
}
const cs=doc.defaultView.getComputedStyle(el);
const outlineWidth=parseFloat(cs.outlineWidth)||0;
const outlineVisible=
cs.outlineStyle&&cs.outlineStyle!=="none"&&cs.outlineStyle!=="hidden"&&outlineWidth>0;
if(outlineVisible){
return{
hasVisibleRing:true,
reason:`outline ${cs.outlineWidth} ${cs.outlineStyle}`,
};
}
if(baselineStyle){
if(cs.boxShadow&&cs.boxShadow!=="none"&&cs.boxShadow!==baselineStyle.boxShadow){
return{hasVisibleRing:true,reason:"box-shadow ring"};
}
if(cs.borderColor!==baselineStyle.borderColor||cs.backgroundColor!==baselineStyle.backgroundColor){
return{hasVisibleRing:true,reason:"surface/border shift"};
}
}else if(cs.boxShadow&&cs.boxShadow!=="none"){
return{hasVisibleRing:true,reason:"box-shadow"};
}
return{hasVisibleRing:false,reason:"missing-focus-ring"};
}
function createElementStateController(doc=globalThis.document){
let target=null;
let forceStyleEl=null;
let activeStates=new Set();
let baselineSnapshot=null;
let savedDisabledAttr=null;
let savedAriaDisabled=null;
let lastReport={
css:"",
matchedByState:Object.fromEntries(INTERACTIVE_STATES.map((s)=>[s,0])),
totalRules:0,
states:[],
focusRing:null,
};
function captureBaseline(el){
if(!el||!doc?.defaultView)return null;
const cs=doc.defaultView.getComputedStyle(el);
return{
outlineStyle:cs.outlineStyle,
outlineWidth:cs.outlineWidth,
boxShadow:cs.boxShadow,
borderColor:cs.borderColor,
backgroundColor:cs.backgroundColor,
};
}
function restoreDisabledAttrs(el){
if(!el)return;
if(savedDisabledAttr!==null){
if(savedDisabledAttr===false){
el.removeAttribute("disabled");
}else{
el.setAttribute("disabled",savedDisabledAttr);
}
savedDisabledAttr=null;
}
if(savedAriaDisabled!==null){
if(savedAriaDisabled===false){
el.removeAttribute("aria-disabled");
}else{
el.setAttribute("aria-disabled",savedAriaDisabled);
}
savedAriaDisabled=null;
}
}
function applyDisabledAttrs(el,enabled){
if(!el)return;
if(enabled){
if(savedDisabledAttr===null&&NATIVE_DISABLEABLE_TAGS.has(el.tagName)){
savedDisabledAttr=el.hasAttribute("disabled")?el.getAttribute("disabled")||"":false;
el.setAttribute("disabled","");
}
if(savedAriaDisabled===null){
savedAriaDisabled=el.hasAttribute("aria-disabled")?el.getAttribute("aria-disabled")||"":false;
el.setAttribute("aria-disabled","true");
}
}else{
restoreDisabledAttrs(el);
}
}
function clear(){
if(target){
for(const cls of Object.values(FORCE_STATE_CLASSES)){
target.classList.remove(cls);
}
target.removeAttribute("data-lr-force-states");
restoreDisabledAttrs(target);
}
if(forceStyleEl){
forceStyleEl.remove();
forceStyleEl=null;
}
activeStates.clear();
baselineSnapshot=null;
lastReport={
css:"",
matchedByState:Object.fromEntries(INTERACTIVE_STATES.map((s)=>[s,0])),
totalRules:0,
states:[],
focusRing:null,
};
}
function setTarget(el){
if(target===el)return;
clear();
target=el||null;
if(target){
baselineSnapshot=captureBaseline(target);
}
}
function sync(){
if(!target)return lastReport;
const states=normalizeForcedStates(Array.from(activeStates));
for(const[key,cls]of Object.entries(FORCE_STATE_CLASSES)){
target.classList.toggle(cls,states.includes(key));
}
if(states.length){
target.setAttribute("data-lr-force-states",states.join(" "));
}else{
target.removeAttribute("data-lr-force-states");
}
applyDisabledAttrs(target,states.includes("disabled"));
if(forceStyleEl){
forceStyleEl.remove();
forceStyleEl=null;
}
const report=buildForcedStateStyles(target,states,doc);
if(report.css&&doc?.head){
forceStyleEl=doc.createElement("style");
forceStyleEl.dataset.rlForce="1";
forceStyleEl.textContent=report.css;
doc.head.appendChild(forceStyleEl);
}
const checkFocus=states.includes("focus-visible")||states.includes("focus");
const focusRing=checkFocus?inspectFocusIndicator(target,baselineSnapshot,doc):null;
lastReport={
...report,
focusRing,
};
return lastReport;
}
return{
setTarget,
toggle(st){
const clean=normalizeForcedStates([st])[0];
if(!clean)return lastReport;
if(activeStates.has(clean))activeStates.delete(clean);
else activeStates.add(clean);
return sync();
},
setStates(list){
activeStates=new Set(normalizeForcedStates(list));
return sync();
},
has:(st)=>activeStates.has(st),
getStates:()=>normalizeForcedStates(Array.from(activeStates)),
getReport:()=>lastReport,
clear,
};
}
function collectPrefersColorSchemeRules(scheme,doc=globalThis.document){
if((scheme!=="dark"&&scheme!=="light")||!doc){
return{css:"",count:0};
}
const targetRe=new RegExp(`prefers-color-scheme\\s*:\\s*${scheme}\\b`,"i");
const blocks=[];
let count=0;
function walk(ruleList){
if(!ruleList)return;
for(const rule of Array.from(ruleList)){
if(!rule)continue;
if(rule.type===4&&typeof rule.conditionText==="string"&&targetRe.test(rule.conditionText)){
const inner=Array.from(rule.cssRules||[])
.map((r)=>r.cssText)
.filter(Boolean);
if(inner.length){
count+=inner.length;
blocks.push(inner.join("\n"));
}
continue;
}
if(rule.cssRules&&rule.cssRules.length){
walk(rule.cssRules);
}
}
}
for(const sheet of Array.from(doc.styleSheets||[])){
if(sheet.ownerNode&&sheet.ownerNode.id==="dsh-redline-env-style")continue;
let rules;
try{
rules=sheet.cssRules;
}catch{
continue;
}
walk(rules);
}
return{css:blocks.join("\n"),count};
}
function buildPageEnvCss(envInput,options={}){
const env=normalizeEnvSim(envInput);
const parts=[];
if(env.colorScheme==="dark"||env.colorScheme==="light"){
parts.push(`:root { color-scheme: ${env.colorScheme} !important; }`);
if(options.schemeMediaCss){
parts.push(`/* Extracted @media (prefers-color-scheme: ${env.colorScheme}) */\n${options.schemeMediaCss}`);
}
}
if(env.textSpacing){
parts.push(
[
"/* WCAG 1.4.12 Text Spacing */",
"body, body *:not(svg):not(svg *):not(script):not(style) {",
`  line-height: ${WCAG_TEXT_SPACING_METRICS.lineHeight} !important;`,
`  letter-spacing: ${WCAG_TEXT_SPACING_METRICS.letterSpacing} !important;`,
`  word-spacing: ${WCAG_TEXT_SPACING_METRICS.wordSpacing} !important;`,
"}",
"body p, body li, body blockquote, body dd, body dt {",
`  margin-bottom: ${WCAG_TEXT_SPACING_METRICS.paragraphSpacing} !important;`,
"}",
].join("\n")
);
}
if(env.reducedMotion){
parts.push(
[
"/* Simulated prefers-reduced-motion: reduce */",
"body, body *, body *::before, body *::after {",
"  animation-duration: 0.01ms !important;",
"  animation-iteration-count: 1 !important;",
"  transition-duration: 0.01ms !important;",
"  scroll-behavior: auto !important;",
"}",
].join("\n")
);
}
return parts.join("\n\n");
}
function scanReflowAndClipping(doc=globalThis.document,maxItems=12){
const win=doc?.defaultView||globalThis.window;
if(!doc||!doc.body||!win){
return{horizontalOverflowPx:0,clippedCount:0,clipped:[]};
}
const vw=win.innerWidth||doc.documentElement.clientWidth||0;
const horizontalOverflowPx=Math.max(0,Math.round((doc.documentElement.scrollWidth||0)-vw));
const clipped=[];
const nodes=doc.body.querySelectorAll("*");
for(let i=0;i<nodes.length;i+=1){
const node=nodes[i];
if(!node||isOverlayNode(node))continue;
const tag=node.tagName;
if(tag==="SCRIPT"||tag==="STYLE"||tag==="SVG"||tag==="PATH"||tag==="IFRAME")continue;
const cs=win.getComputedStyle(node);
if(!cs||cs.display==="none"||cs.visibility==="hidden")continue;
const ovX=cs.overflowX||cs.overflow||"";
const ovY=cs.overflowY||cs.overflow||"";
const clipsX=ovX==="hidden"||ovX==="clip";
const clipsY=ovY==="hidden"||ovY==="clip";
if(!clipsX&&!clipsY)continue;
const text=(node.textContent||"").trim();
if(!text)continue;
const rect=node.getBoundingClientRect();
if(rect.width<8||rect.height<8)continue;
const overflowY=clipsY?Math.round(node.scrollHeight-node.clientHeight):0;
const overflowX=clipsX&&cs.textOverflow!=="ellipsis"?Math.round(node.scrollWidth-node.clientWidth):0;
if(overflowY>3||overflowX>4){
const parentAlready=clipped.some((c)=>c.element&&node.contains(c.element));
if(!parentAlready){
clipped.push({
element:node,
label:quickLabel(node),
selector:cssPath(node),
axis:overflowY>3&&overflowX>4?"both":overflowY>3?"vertical":"horizontal",
overflowX:Math.max(0,overflowX),
overflowY:Math.max(0,overflowY),
height:Math.round(rect.height),
});
}
if(clipped.length>=maxItems)break;
}
}
return{
horizontalOverflowPx,
clippedCount:clipped.length,
clipped,
};
}
function createPageEnvController(doc=globalThis.document){
let styleEl=null;
let current={...DEFAULT_ENV_SIM};
let schemeRulesMatched=0;
let capturedOriginals=false;
let origHtmlColorScheme="";
let origDataTheme=null;
let origHadDarkClass=false;
let origHadLightClass=false;
let origBodyZoom="";
function captureOriginals(){
if(capturedOriginals||!doc?.documentElement||!doc?.body)return;
capturedOriginals=true;
const html=doc.documentElement;
origHtmlColorScheme=html.style.colorScheme||"";
origDataTheme=html.hasAttribute("data-theme")?html.getAttribute("data-theme"):null;
origHadDarkClass=html.classList.contains("dark");
origHadLightClass=html.classList.contains("light");
origBodyZoom=doc.body.style.zoom||"";
}
function restoreOriginals(){
if(!capturedOriginals||!doc?.documentElement||!doc?.body)return;
const html=doc.documentElement;
html.style.colorScheme=origHtmlColorScheme;
if(origDataTheme===null)html.removeAttribute("data-theme");
else html.setAttribute("data-theme",origDataTheme);
html.classList.toggle("dark",origHadDarkClass);
html.classList.toggle("light",origHadLightClass);
html.removeAttribute("data-lr-page-scheme");
html.removeAttribute("data-lr-zoom");
html.removeAttribute("data-lr-text-spacing");
html.removeAttribute("data-lr-reduced-motion");
doc.body.style.zoom=origBodyZoom;
capturedOriginals=false;
}
function apply(nextEnv){
current=normalizeEnvSim(nextEnv);
const active=isEnvSimActive(current);
if(styleEl){
styleEl.remove();
styleEl=null;
}
schemeRulesMatched=0;
if(!active){
restoreOriginals();
return{env:current,schemeRulesMatched:0};
}
if(!doc?.documentElement||!doc?.body){
return{env:current,schemeRulesMatched:0};
}
captureOriginals();
const html=doc.documentElement;
let schemeMediaCss="";
if(current.colorScheme==="dark"||current.colorScheme==="light"){
const extracted=collectPrefersColorSchemeRules(current.colorScheme,doc);
schemeMediaCss=extracted.css;
schemeRulesMatched=extracted.count;
html.style.colorScheme=current.colorScheme;
html.setAttribute("data-lr-page-scheme",current.colorScheme);
html.setAttribute("data-theme",current.colorScheme);
html.classList.toggle("dark",current.colorScheme==="dark");
html.classList.toggle("light",current.colorScheme==="light");
}else{
html.style.colorScheme=origHtmlColorScheme;
html.removeAttribute("data-lr-page-scheme");
if(origDataTheme===null)html.removeAttribute("data-theme");
else html.setAttribute("data-theme",origDataTheme);
html.classList.toggle("dark",origHadDarkClass);
html.classList.toggle("light",origHadLightClass);
}
if(current.zoom!==1){
doc.body.style.zoom=String(current.zoom);
html.setAttribute("data-lr-zoom",String(Math.round(current.zoom*100)));
}else{
doc.body.style.zoom=origBodyZoom;
html.removeAttribute("data-lr-zoom");
}
if(current.textSpacing)html.setAttribute("data-lr-text-spacing","1");
else html.removeAttribute("data-lr-text-spacing");
if(current.reducedMotion)html.setAttribute("data-lr-reduced-motion","1");
else html.removeAttribute("data-lr-reduced-motion");
const cssText=buildPageEnvCss(current,{schemeMediaCss});
if(cssText&&doc.head){
styleEl=doc.createElement("style");
styleEl.id="dsh-redline-env-style";
styleEl.textContent=cssText;
doc.head.appendChild(styleEl);
}
return{env:current,schemeRulesMatched};
}
return{
apply,
getState:()=>({...current}),
getSchemeRulesMatched:()=>schemeRulesMatched,
scanReflow:()=>scanReflowAndClipping(doc),
reset(){
return apply(DEFAULT_ENV_SIM);
},
destroy(){
apply(DEFAULT_ENV_SIM);
},
};
}
exports.INTERACTIVE_STATES=INTERACTIVE_STATES;
exports.ZOOM_PRESETS=ZOOM_PRESETS;
exports.COLOR_SCHEMES=COLOR_SCHEMES;
exports.DEFAULT_ENV_SIM=DEFAULT_ENV_SIM;
exports.normalizeEnvSim=normalizeEnvSim;
exports.isEnvSimActive=isEnvSimActive;
exports.normalizeForcedStates=normalizeForcedStates;
exports.buildPinSimState=buildPinSimState;
exports.serializeSimStateForTransport=serializeSimStateForTransport;
exports.formatSimStateSummary=formatSimStateSummary;
exports.rewriteSelectorForStates=rewriteSelectorForStates;
exports.buildForcedStateStyles=buildForcedStateStyles;
exports.inspectFocusIndicator=inspectFocusIndicator;
exports.createElementStateController=createElementStateController;
exports.collectPrefersColorSchemeRules=collectPrefersColorSchemeRules;
exports.buildPageEnvCss=buildPageEnvCss;
exports.scanReflowAndClipping=scanReflowAndClipping;
exports.createPageEnvController=createPageEnvController;
exports.FORCE_STATE_CLASSES=FORCE_STATE_CLASSES;
exports.WCAG_TEXT_SPACING_METRICS=WCAG_TEXT_SPACING_METRICS;
};
__mods["core/workbench-engine.js"]=function(__req,exports){
const{parseColor,hexOf,colorDistanceRgb,contrastRatio}=__req("core/color-a11y.js");
const{parseNumeric,formatNumeric,remToPx,rootFontSizePx,splitCssList}=__req("core/css-engine.js");
const GRID_COLUMN_PRESETS=Object.freeze([
{id:"1col",label:"1 col",value:"1fr"},
{id:"2col",label:"2 col",value:"repeat(2, minmax(0, 1fr))"},
{id:"3col",label:"3 col",value:"repeat(3, minmax(0, 1fr))"},
{id:"split",label:"1.25 / 0.9",value:"1.25fr 0.9fr"},
{id:"autofit",label:"auto-fit",value:"repeat(auto-fit, minmax(220px, 1fr))"},
]);
const COLOR_PROP_SET=new Set(["color","background-color","border-color"]);
const SPACING_PROP_SET=new Set([
"gap",
"row-gap",
"column-gap",
"padding-top",
"padding-right",
"padding-bottom",
"padding-left",
"margin-top",
"margin-right",
"margin-bottom",
"margin-left",
"width",
"height",
"min-width",
"max-width",
"min-height",
"max-height",
]);
const RADIUS_PROP_SET=new Set([
"border-radius",
"border-top-left-radius",
"border-top-right-radius",
"border-bottom-right-radius",
"border-bottom-left-radius",
]);
function isRootLikeSelector(selectorText){
if(!selectorText||typeof selectorText!=="string")return false;
return /(^|[\s,])(:root|html)([.:\[\s,]|$)/i.test(selectorText);
}
function toPxValue(raw,rootPx=16){
const parsed=parseNumeric(raw);
if(!parsed)return null;
if(parsed.unit==="px"||parsed.unit==="")return parsed.num;
if(parsed.unit==="rem"||parsed.unit==="em")return remToPx(parsed.num,rootPx);
return null;
}
function classifyDesignToken(name,resolvedValue,rootPx=16){
const n=String(name||"").toLowerCase();
const val=String(resolvedValue||"").trim();
const parsedColor=parseColor(val);
if(parsedColor||/^(color-mix|oklch|oklab|lch|lab|color)\(/i.test(val)){
return{
category:"color",
rgb:parsedColor,
hex:parsedColor?hexOf(parsedColor):null,
pxValue:null,
};
}
if(/(shadow|elev|glow)/i.test(n)||(/^\s*(inset\s+)?-?\d+(?:\.\d+)?px\s+-?\d+(?:\.\d+)?px\s+\d+/i.test(val)&&/(rgb|hsl|#)/i.test(val))){
return{category:"shadow",rgb:null,hex:null,pxValue:null};
}
if(
(/(^|[-_])(font|ff)([-_]|$)/i.test(n)&&!/(size|weight|leading|height|tracking)/i.test(n))||
(/,/.test(val)&&/(sans-serif|serif|monospace|system-ui|grotesque|mono|inter|sans)/i.test(val))
){
return{category:"fontFamily",rgb:null,hex:null,pxValue:null};
}
const pxValue=toPxValue(val,rootPx);
if(pxValue!==null){
if(/(radius|round|corner|pill)/i.test(n)){
return{category:"radius",rgb:null,hex:null,pxValue};
}
if(/(font-size|fontsize|text-size|text-(xs|sm|md|base|lg|xl|2xl|3xl|4xl)|^--fs-|^--type-)/i.test(n)){
return{category:"fontSize",rgb:null,hex:null,pxValue};
}
if(/(space|spacing|gap|gutter|pad|margin|inset|step|grid|size|width|height|topbar)/i.test(n)){
return{category:"spacing",rgb:null,hex:null,pxValue};
}
return{category:"spacing",rgb:null,hex:null,pxValue};
}
return{category:"other",rgb:null,hex:null,pxValue:null};
}
function buildTokenCatalog(entries=[],{rootPx=16}={}){
const byCategory={
color:[],
spacing:[],
radius:[],
fontSize:[],
fontFamily:[],
shadow:[],
other:[],
};
const all=[];
const dedup=new Map();
for(const entry of entries){
if(!entry||!entry.name||!entry.name.startsWith("--")||entry.name.startsWith("--rl-"))continue;
const value=String(entry.value||entry.rawValue||"").trim();
if(!value)continue;
const prev=dedup.get(entry.name);
if(prev&&prev.isRoot&&!entry.isRoot)continue;
const meta=classifyDesignToken(entry.name,value,rootPx);
const item={
name:entry.name,
value,
rawValue:String(entry.rawValue||value).trim(),
varRef:`var(${entry.name})`,
isRoot:Boolean(entry.isRoot),
category:meta.category,
rgb:meta.rgb,
hex:meta.hex,
pxValue:meta.pxValue,
};
dedup.set(entry.name,item);
}
const ordered=Array.from(dedup.values()).sort((a,b)=>{
if(a.isRoot!==b.isRoot)return a.isRoot?-1:1;
if(a.pxValue!==null&&b.pxValue!==null&&a.category===b.category){
return a.pxValue-b.pxValue;
}
return a.name.localeCompare(b.name);
});
for(const item of ordered){
all.push(item);
const bucket=byCategory[item.category]||byCategory.other;
bucket.push(item);
if(all.length>=240)break;
}
return{
all,
tokens:all,
byCategory,
colorTokens:byCategory.color,
spacingTokens:byCategory.spacing,
radiusTokens:byCategory.radius,
fontSizeTokens:byCategory.fontSize,
fontFamilyTokens:byCategory.fontFamily,
shadowTokens:byCategory.shadow,
rootPx,
};
}
function collectRuleCustomProps(rules,seen,view,depth=0){
if(!rules||depth>5)return;
for(const rule of Array.from(rules)){
if(!rule)continue;
if(rule.style&&typeof rule.style.length==="number"){
const rootLike=isRootLikeSelector(rule.selectorText||"");
for(let i=0;i<rule.style.length;i+=1){
const name=rule.style[i];
if(!name||!name.startsWith("--")||name.startsWith("--rl-"))continue;
const rawValue=rule.style.getPropertyValue(name).trim();
if(!rawValue)continue;
const existing=seen.get(name);
if(!existing||(rootLike&&!existing.isRoot)){
seen.set(name,{name,rawValue,isRoot:rootLike});
}
}
}
if(rule.cssRules&&rule.cssRules.length>0){
if(rule.media&&typeof rule.media.mediaText==="string"&&view&&typeof view.matchMedia==="function"){
try{
if(rule.media.mediaText&&!view.matchMedia(rule.media.mediaText).matches){
}
}catch{
}
}
collectRuleCustomProps(rule.cssRules,seen,view,depth+1);
}
}
}
function collectPageTokenCatalog(el,doc=globalThis.document){
const rootPx=rootFontSizePx(doc);
if(!doc)return buildTokenCatalog([],{rootPx});
const view=doc.defaultView||globalThis.window;
const seen=new Map();
const readInlineVars=(node,isRoot)=>{
if(!node||!node.style)return;
for(let i=0;i<node.style.length;i+=1){
const name=node.style[i];
if(name&&name.startsWith("--")&&!name.startsWith("--rl-")){
const rawValue=node.style.getPropertyValue(name).trim();
if(rawValue)seen.set(name,{name,rawValue,isRoot});
}
}
};
readInlineVars(doc.documentElement,true);
if(el&&el!==doc.documentElement)readInlineVars(el,false);
try{
for(const sheet of Array.from(doc.styleSheets||[])){
let rules;
try{
rules=sheet.cssRules;
}catch{
continue;
}
collectRuleCustomProps(rules,seen,view,0);
}
}catch{
}
const target=el||doc.documentElement;
const cs=target&&view&&typeof view.getComputedStyle==="function"?view.getComputedStyle(target):null;
const rootCs=
doc.documentElement&&view&&typeof view.getComputedStyle==="function"
?view.getComputedStyle(doc.documentElement)
:null;
const entries=[];
for(const item of seen.values()){
const resolved=
(cs?cs.getPropertyValue(item.name).trim():"")||
(rootCs?rootCs.getPropertyValue(item.name).trim():"")||
item.rawValue;
entries.push({
name:item.name,
rawValue:item.rawValue,
value:resolved,
isRoot:item.isRoot,
});
}
return buildTokenCatalog(entries,{rootPx});
}
function semanticAffinityBonus(prop,tokenName){
const n=tokenName.toLowerCase();
if(prop==="color"){
if(/(ink|text|fg|foreground|brand|primary|accent|danger|success)/i.test(n))return 14;
if(/(canvas|surface|bg|backdrop|topbar)/i.test(n))return-8;
}else if(prop==="background-color"){
if(/(bg|surface|canvas|card|subtle|fill|brand|primary|accent)/i.test(n))return 14;
if(/(ink|text|line|border)/i.test(n))return-6;
}else if(prop==="border-color"){
if(/(line|border|stroke|hair|divider|ring)/i.test(n))return 16;
}else if(prop==="gap"||prop==="row-gap"||prop==="column-gap"){
if(/(gap|space|spacing|gutter)/i.test(n))return 14;
}else if(prop.startsWith("padding")||prop.startsWith("margin")){
if(/(space|spacing|pad|margin|inset)/i.test(n))return 14;
}else if(RADIUS_PROP_SET.has(prop)){
if(/(radius|round|corner|pill)/i.test(n))return 18;
}else if(prop==="font-size"){
if(/(text|font-size|fs|type)/i.test(n))return 16;
}else if(prop==="font-family"){
if(/(font|ff)/i.test(n))return 16;
}else if(prop==="box-shadow"){
if(/(shadow|elev)/i.test(n))return 16;
}
return 0;
}
function extractVarTokenName(rawValue){
const m=/^var\(\s*(--[a-z0-9_-]+)/i.exec(String(rawValue||"").trim());
return m?m[1]:null;
}
function suggestTokensForProp(prop,rawValue,catalog,{rootPx=16,limit=3}={}){
if(!catalog||!Array.isArray(catalog.all)||!catalog.all.length){
return{activeToken:null,suggestions:[]};
}
const trimmed=String(rawValue||"").trim();
const varName=extractVarTokenName(trimmed);
if(varName){
const activeToken=catalog.all.find((tok)=>tok.name===varName)||{
name:varName,
varRef:`var(${varName})`,
value:"",
};
return{activeToken,suggestions:[]};
}
const candidates=[];
if(COLOR_PROP_SET.has(prop)){
const inputRgb=parseColor(trimmed);
if(!inputRgb||inputRgb.a===0)return{activeToken:null,suggestions:[]};
const pool=catalog.byCategory?.color||[];
for(const tok of pool){
if(!tok.rgb||tok.rgb.a===0)continue;
const dist=colorDistanceRgb(inputRgb,tok.rgb);
if(dist>82)continue;
const exact=dist<=2;
const baseScore=exact?100:Math.max(20,92-dist);
const score=baseScore+semanticAffinityBonus(prop,tok.name)+(tok.isRoot?6:0);
candidates.push({
token:tok,
exact,
score,
deltaLabel:exact?"=":"≈",
});
}
}else if(RADIUS_PROP_SET.has(prop)){
const inputPx=toPxValue(trimmed,rootPx);
if(inputPx===null||inputPx<=0)return{activeToken:null,suggestions:[]};
const pool=catalog.byCategory?.radius||[];
for(const tok of pool){
if(tok.pxValue===null)continue;
const diff=Math.abs(inputPx-tok.pxValue);
const maxTol=Math.max(4,inputPx*0.28);
if(diff>maxTol)continue;
const exact=diff<=0.5;
const score=(exact?100:Math.max(25,88-diff*6))+semanticAffinityBonus(prop,tok.name)+(tok.isRoot?6:0);
candidates.push({
token:tok,
exact,
score,
deltaLabel:exact?"=":"≈",
});
}
}else if(SPACING_PROP_SET.has(prop)){
const inputPx=toPxValue(trimmed,rootPx);
if(inputPx===null||inputPx<=0)return{activeToken:null,suggestions:[]};
const pool=catalog.byCategory?.spacing||[];
for(const tok of pool){
if(tok.pxValue===null)continue;
const diff=Math.abs(inputPx-tok.pxValue);
const maxTol=Math.max(3,inputPx*0.2);
if(diff>maxTol)continue;
const exact=diff<=0.5;
const score=(exact?100:Math.max(25,88-diff*8))+semanticAffinityBonus(prop,tok.name)+(tok.isRoot?6:0);
candidates.push({
token:tok,
exact,
score,
deltaLabel:exact?"=":"≈",
});
}
}else if(prop==="font-size"){
const inputPx=toPxValue(trimmed,rootPx);
if(inputPx===null||inputPx<=0)return{activeToken:null,suggestions:[]};
const pool=catalog.byCategory?.fontSize||[];
for(const tok of pool){
if(tok.pxValue===null)continue;
const diff=Math.abs(inputPx-tok.pxValue);
if(diff>2.5)continue;
const exact=diff<=0.5;
const score=(exact?100:84-diff*10)+semanticAffinityBonus(prop,tok.name)+(tok.isRoot?6:0);
candidates.push({
token:tok,
exact,
score,
deltaLabel:exact?"=":"≈",
});
}
}else if(prop==="font-family"){
const first=trimmed.toLowerCase().split(",")[0].replace(/['"]/g,"").trim();
if(!first)return{activeToken:null,suggestions:[]};
const pool=catalog.byCategory?.fontFamily||[];
for(const tok of pool){
const tokFirst=tok.value.toLowerCase().split(",")[0].replace(/['"]/g,"").trim();
if(!tokFirst)continue;
const exact=tokFirst===first;
const partial=!exact&&(tokFirst.includes(first)||first.includes(tokFirst));
if(!exact&&!partial)continue;
candidates.push({
token:tok,
exact,
score:(exact?100:75)+semanticAffinityBonus(prop,tok.name)+(tok.isRoot?6:0),
deltaLabel:exact?"=":"≈",
});
}
}else if(prop==="box-shadow"){
if(!trimmed||trimmed==="none")return{activeToken:null,suggestions:[]};
const pool=catalog.byCategory?.shadow||[];
for(const tok of pool){
const exact=tok.value.replace(/\s+/g," ")===trimmed.replace(/\s+/g," ");
candidates.push({
token:tok,
exact,
score:(exact?100:68)+semanticAffinityBonus(prop,tok.name)+(tok.isRoot?6:0),
deltaLabel:exact?"=":"≈",
});
}
}
candidates.sort((a,b)=>b.score-a.score);
return{
activeToken:null,
suggestions:candidates.slice(0,Math.max(1,limit)),
};
}
function findAccessibleColorToken(prop,otherColorInput,catalog,{minRatio=4.5,preferColor=null}={}){
if(!catalog||!Array.isArray(catalog.colorTokens)||!catalog.colorTokens.length)return null;
const otherRgb=typeof otherColorInput==="string"?parseColor(otherColorInput):otherColorInput;
if(!otherRgb)return null;
const preferRgb=preferColor?(typeof preferColor==="string"?parseColor(preferColor):preferColor):null;
let best=null;
for(const tok of catalog.colorTokens){
if(!tok.rgb||tok.rgb.a<0.85)continue;
const ratio=prop==="color"?contrastRatio(tok.rgb,otherRgb):contrastRatio(otherRgb,tok.rgb);
if(ratio===null||ratio<minRatio)continue;
const affinity=semanticAffinityBonus(prop,tok.name);
if(affinity<0)continue;
const dist=preferRgb?colorDistanceRgb(tok.rgb,preferRgb):0;
const rank=affinity*4-dist*0.25+(tok.isRoot?10:0);
if(!best||rank>best.rank){
best={token:tok,ratio,rank};
}
}
return best?{token:best.token,ratio:best.ratio}:null;
}
function parseComputedTrackSizes(computedStr){
const s=String(computedStr||"").trim();
if(!s||s==="none"||s==="auto")return[];
const matches=s.match(/-?\d+(?:\.\d+)?px/gi);
if(!matches)return[];
return matches
.map((m)=>parseFloat(m))
.filter((n)=>Number.isFinite(n)&&n>=0);
}
function numPx(v){
const n=parseFloat(v);
return Number.isFinite(n)?n:0;
}
function innerContentBox(rect,styles={}){
const padL=numPx(styles.paddingLeft);
const padR=numPx(styles.paddingRight);
const padT=numPx(styles.paddingTop);
const padB=numPx(styles.paddingBottom);
const bdL=numPx(styles.borderLeftWidth);
const bdR=numPx(styles.borderRightWidth);
const bdT=numPx(styles.borderTopWidth);
const bdB=numPx(styles.borderBottomWidth);
const left=rect.left+bdL+padL;
const top=rect.top+bdT+padT;
const width=Math.max(0,rect.width-bdL-bdR-padL-padR);
const height=Math.max(0,rect.height-bdT-bdB-padT-padB);
return{left,top,width,height,right:left+width,bottom:top+height};
}
function computeGridTrackOverlay(containerRect,styles={}){
if(!containerRect||containerRect.width<=0||containerRect.height<=0)return null;
const contentBox=innerContentBox(containerRect,styles);
const colSizes=parseComputedTrackSizes(styles.gridTemplateColumns);
const rowSizes=parseComputedTrackSizes(styles.gridTemplateRows);
const columnGapPx=Math.max(0,numPx(styles.columnGap??styles.gap));
const rowGapPx=Math.max(0,numPx(styles.rowGap??styles.gap));
const columns=[];
const colGaps=[];
let cx=contentBox.left;
for(let i=0;i<colSizes.length;i+=1){
const w=colSizes[i];
columns.push({
index:i+1,
left:Math.round(cx),
top:Math.round(contentBox.top),
width:Math.round(w),
height:Math.round(contentBox.height),
sizePx:Math.round(w),
});
cx+=w;
if(i<colSizes.length-1&&columnGapPx>0.5){
colGaps.push({
left:Math.round(cx),
top:Math.round(contentBox.top),
width:Math.round(columnGapPx),
height:Math.round(contentBox.height),
gapPx:Math.round(columnGapPx),
});
}
cx+=columnGapPx;
}
const rows=[];
const rowGaps=[];
let cy=contentBox.top;
for(let i=0;i<rowSizes.length;i+=1){
const h=rowSizes[i];
rows.push({
index:i+1,
left:Math.round(contentBox.left),
top:Math.round(cy),
width:Math.round(contentBox.width),
height:Math.round(h),
sizePx:Math.round(h),
});
cy+=h;
if(i<rowSizes.length-1&&rowGapPx>0.5){
rowGaps.push({
left:Math.round(contentBox.left),
top:Math.round(cy),
width:Math.round(contentBox.width),
height:Math.round(rowGapPx),
gapPx:Math.round(rowGapPx),
});
}
cy+=rowGapPx;
}
const colCount=columns.length||1;
const rowCount=rows.length||1;
const gapSummary=
columnGapPx===rowGapPx
?`${Math.round(columnGapPx)}px gap`
:`${Math.round(columnGapPx)}×${Math.round(rowGapPx)}px gap`;
return{
kind:"grid",
containerRect,
contentBox,
columns,
rows,
colGaps,
rowGaps,
columnGapPx:Math.round(columnGapPx),
rowGapPx:Math.round(rowGapPx),
justifyContent:styles.justifyContent||"normal",
alignItems:styles.alignItems||"normal",
summary:`GRID ${colCount}×${rowCount} · ${gapSummary}`,
};
}
function computeFlexOverlay(containerRect,childRects=[],styles={}){
if(!containerRect||containerRect.width<=0||containerRect.height<=0)return null;
const contentBox=innerContentBox(containerRect,styles);
const flexDirection=String(styles.flexDirection||"row").toLowerCase();
const flexWrap=String(styles.flexWrap||"nowrap").toLowerCase();
const justifyContent=String(styles.justifyContent||"flex-start").toLowerCase();
const alignItems=String(styles.alignItems||"stretch").toLowerCase();
const isColumn=flexDirection.startsWith("column");
const isReverse=flexDirection.endsWith("reverse");
const columnGapPx=Math.max(0,numPx(styles.columnGap??styles.gap));
const rowGapPx=Math.max(0,numPx(styles.rowGap??styles.gap));
const mainGapPx=isColumn?rowGapPx:columnGapPx;
const directionArrow=isColumn?(isReverse?"↑":"↓"):isReverse?"←":"→";
const items=(childRects||[])
.filter((r)=>r&&r.width>0&&r.height>0)
.slice(0,32)
.map((r,i)=>({
index:i+1,
left:Math.round(r.left),
top:Math.round(r.top),
width:Math.round(r.width),
height:Math.round(r.height),
right:r.left+r.width,
bottom:r.top+r.height,
}));
const gaps=[];
if(items.length>=2){
if(!isColumn){
const sorted=[...items].sort((a,b)=>(Math.abs(a.top-b.top)>10?a.top-b.top:a.left-b.left));
for(let i=0;i<sorted.length-1;i+=1){
const a=sorted[i];
const b=sorted[i+1];
const overlapY=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
const dx=Math.round(b.left-a.right);
if(overlapY>4&&dx>=2){
gaps.push({
axis:"x",
left:Math.round(a.right),
top:Math.round(Math.max(a.top,b.top)),
width:dx,
height:Math.round(overlapY),
gapPx:dx,
});
}
}
}else{
const sorted=[...items].sort((a,b)=>(Math.abs(a.left-b.left)>10?a.left-b.left:a.top-b.top));
for(let i=0;i<sorted.length-1;i+=1){
const a=sorted[i];
const b=sorted[i+1];
const overlapX=Math.min(a.right,b.right)-Math.max(a.left,b.left);
const dy=Math.round(b.top-a.bottom);
if(overlapX>4&&dy>=2){
gaps.push({
axis:"y",
left:Math.round(Math.max(a.left,b.left)),
top:Math.round(a.bottom),
width:Math.round(overlapX),
height:dy,
gapPx:dy,
});
}
}
}
}
let crossLine=null;
if(!isColumn){
let y=contentBox.top;
if(alignItems==="center")y=contentBox.top+contentBox.height/2;
else if(alignItems==="flex-end"||alignItems==="end")y=contentBox.bottom;
else if(alignItems==="stretch")y=contentBox.top+contentBox.height/2;
crossLine={
orientation:"h",
left:Math.round(contentBox.left),
top:Math.round(y),
width:Math.round(contentBox.width),
height:1,
};
}else{
let x=contentBox.left;
if(alignItems==="center")x=contentBox.left+contentBox.width/2;
else if(alignItems==="flex-end"||alignItems==="end")x=contentBox.right;
else if(alignItems==="stretch")x=contentBox.left+contentBox.width/2;
crossLine={
orientation:"v",
left:Math.round(x),
top:Math.round(contentBox.top),
width:1,
height:Math.round(contentBox.height),
};
}
return{
kind:"flex",
containerRect,
contentBox,
flexDirection,
flexWrap,
justifyContent,
alignItems,
isColumn,
isReverse,
directionArrow,
crossLine,
items,
gaps,
gapPx:Math.round(mainGapPx),
summary:`FLEX ${directionArrow} ${flexDirection} · ${Math.round(mainGapPx)}px gap`,
};
}
const GLASSMORPHISM_PRESETS=Object.freeze([
{id:"off",label:"Off",value:"none"},
{id:"subtle",label:"Subtle",value:"blur(6px) saturate(120%)"},
{id:"frosted",label:"Frosted",value:"blur(12px) saturate(160%)"},
{id:"liquid",label:"Liquid",value:"blur(20px) saturate(180%) brightness(106%)"},
{id:"smoked",label:"Smoked",value:"blur(16px) saturate(135%) brightness(88%)"},
]);
function parseBackdropFilter(raw){
const s=String(raw||"").trim();
const base={enabled:false,blur:0,saturate:100,brightness:100};
if(!s||s==="none")return base;
const blurM=/blur\(\s*(-?\d+(?:\.\d+)?)\s*(px|rem)?\s*\)/i.exec(s);
const satM=/saturate\(\s*(-?\d+(?:\.\d+)?)\s*(%)?\s*\)/i.exec(s);
const brM=/brightness\(\s*(-?\d+(?:\.\d+)?)\s*(%)?\s*\)/i.exec(s);
let blur=0;
if(blurM){
const n=Number(blurM[1]);
blur=Number.isFinite(n)?Math.max(0,Math.round(blurM[2]==="rem"?n*16:n)):0;
}
let saturate=100;
if(satM){
const n=Number(satM[1]);
if(Number.isFinite(n)){
saturate=Math.max(0,Math.min(300,Math.round(satM[2]==="%"?n:n*100)));
}
}
let brightness=100;
if(brM){
const n=Number(brM[1]);
if(Number.isFinite(n)){
brightness=Math.max(20,Math.min(200,Math.round(brM[2]==="%"?n:n*100)));
}
}
const enabled=blur>0||saturate!==100||brightness!==100;
return{enabled,blur,saturate,brightness};
}
function serializeBackdropFilter(cfg){
if(!cfg||cfg.enabled===false)return"none";
const blur=Math.max(0,Math.round(Number(cfg.blur)||0));
const saturate=Number.isFinite(Number(cfg.saturate))?Math.max(0,Math.min(300,Math.round(Number(cfg.saturate)))):100;
const brightness=Number.isFinite(Number(cfg.brightness))?Math.max(20,Math.min(200,Math.round(Number(cfg.brightness)))):100;
const parts=[];
if(blur>0)parts.push(`blur(${blur}px)`);
if(saturate!==100)parts.push(`saturate(${saturate}%)`);
if(brightness!==100)parts.push(`brightness(${brightness}%)`);
return parts.length?parts.join(" "):"none";
}
const SHADOW_LAYER_PRESETS=Object.freeze([
{id:"none",label:"None",value:"none"},
{
id:"soft",
label:"Soft",
value:"0px 4px 12px -2px rgba(15, 23, 42, 0.12), 0px 2px 4px -2px rgba(15, 23, 42, 0.08)",
},
{
id:"card",
label:"Card",
value:"0px 10px 28px -8px rgba(15, 23, 42, 0.18), 0px 2px 6px -2px rgba(15, 23, 42, 0.08)",
},
{
id:"floating",
label:"Floating",
value:
"0px 24px 48px -12px rgba(15, 23, 42, 0.28), 0px 8px 18px -6px rgba(15, 23, 42, 0.14), 0px 0px 0px 1px rgba(15, 23, 42, 0.06)",
},
{
id:"ring",
label:"Crisp Ring",
value:"0px 0px 0px 1px rgba(15, 23, 42, 0.12), 0px 4px 10px -2px rgba(15, 23, 42, 0.08)",
},
{
id:"glow",
label:"Glass Glow",
value:"0px 12px 32px -6px rgba(200, 20, 36, 0.26), inset 0px 1px 0px 0px rgba(255, 255, 255, 0.24)",
},
]);
function parseShadowLayers(raw){
const s=String(raw||"").trim();
if(!s||s==="none")return[];
const items=splitCssList(s,",");
const layers=[];
for(const item of items){
const tokens=splitCssList(item," ");
if(!tokens.length)continue;
let inset=false;
let colorToken="rgba(15, 23, 42, 0.2)";
const nums=[];
for(const tok of tokens){
if(tok.toLowerCase()==="inset"){
inset=true;
}else if(/^-?(?:\d+|\.\d)/.test(tok)){
const p=parseNumeric(tok);
nums.push(p?p.num:0);
}else{
colorToken=tok;
}
}
const parsedColor=parseColor(colorToken);
const hex=parsedColor?hexOf(parsedColor):"#0f172a";
const opacity=parsedColor?Math.round(parsedColor.a*100)/100:0.2;
layers.push({
enabled:true,
inset,
x:Math.round((nums[0]??0)*100)/100,
y:Math.round((nums[1]??0)*100)/100,
blur:Math.max(0,Math.round((nums[2]??0)*100)/100),
spread:Math.round((nums[3]??0)*100)/100,
color:hex,
opacity,
});
}
return layers;
}
function serializeShadowLayers(layers){
if(!Array.isArray(layers)||layers.length===0)return"none";
const parts=[];
for(const layer of layers){
if(!layer||layer.enabled===false)continue;
const parsed=parseColor(layer.color||"#0f172a")||{r:15,g:23,b:42,a:1};
const alpha=Number.isFinite(Number(layer.opacity))
?Math.max(0,Math.min(1,Math.round(Number(layer.opacity)*100)/100))
:parsed.a;
const colorOut=
alpha>=0.995
?hexOf({r:parsed.r,g:parsed.g,b:parsed.b,a:1})
:`rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${alpha})`;
const segs=[];
if(layer.inset)segs.push("inset");
segs.push(formatNumeric(Number(layer.x)||0,"px"));
segs.push(formatNumeric(Number(layer.y)||0,"px"));
segs.push(formatNumeric(Math.max(0,Number(layer.blur)||0),"px"));
segs.push(formatNumeric(Number(layer.spread)||0,"px"));
segs.push(colorOut);
parts.push(segs.join(" "));
}
return parts.length?parts.join(", "):"none";
}
function parseSingleTrackToken(tok){
const s=String(tok||"").trim();
if(!s)return null;
if(s==="auto"||s==="min-content"||s==="max-content"){
return{value:1,unit:"auto"};
}
const mm=/^minmax\(\s*0(?:px)?\s*,\s*(-?\d+(?:\.\d+)?)(fr|px|%)\s*\)$/i.exec(s);
if(mm){
return{value:Number(mm[1])||1,unit:mm[2].toLowerCase()};
}
const p=parseNumeric(s);
if(p&&(p.unit==="fr"||p.unit==="px"||p.unit==="%")){
return{value:p.num,unit:p.unit};
}
return null;
}
function parseGridColumnTracks(raw){
const s=String(raw||"").trim();
if(!s||s==="none"){
return{
mode:"tracks",
tracks:[
{value:1,unit:"fr"},
{value:1,unit:"fr"},
],
minWidth:220,
raw:s,
};
}
const autoRepeat=/^repeat\(\s*(auto-fit|auto-fill)\s*,\s*minmax\(\s*(\d+(?:\.\d+)?)\s*px\s*,\s*1fr\s*\)\s*\)$/i.exec(s);
if(autoRepeat){
return{
mode:autoRepeat[1].toLowerCase(),
tracks:[],
minWidth:Math.max(60,Math.round(Number(autoRepeat[2])||220)),
raw:s,
};
}
const fixedRepeat=/^repeat\(\s*(\d+)\s*,\s*([^)]+\)?)\s*\)$/i.exec(s);
if(fixedRepeat){
const count=Math.max(1,Math.min(12,parseInt(fixedRepeat[1],10)||1));
const single=parseSingleTrackToken(fixedRepeat[2]);
if(single){
const tracks=[];
for(let i=0;i<count;i+=1)tracks.push({...single});
return{mode:"tracks",tracks,minWidth:220,raw:s};
}
}
const tokens=splitCssList(s," ");
if(tokens.length>0&&tokens.length<=12){
const parsed=tokens.map(parseSingleTrackToken);
if(parsed.every(Boolean)){
return{mode:"tracks",tracks:parsed,minWidth:220,raw:s};
}
}
return{mode:"custom",tracks:[],minWidth:220,raw:s};
}
function serializeGridColumnTracks(model){
if(!model||typeof model!=="object")return"none";
if(model.mode==="auto-fit"||model.mode==="auto-fill"){
const minW=Math.max(60,Math.min(800,Math.round(Number(model.minWidth)||220)));
return`repeat(${model.mode}, minmax(${minW}px, 1fr))`;
}
if(model.mode==="custom"){
return String(model.raw||"").trim()||"none";
}
const tracks=Array.isArray(model.tracks)?model.tracks.filter(Boolean):[];
if(!tracks.length)return"none";
const allEqual1Fr=tracks.length>=2&&tracks.every((t)=>t.unit==="fr"&&Math.abs((Number(t.value)||0)-1)<0.001);
if(allEqual1Fr){
return`repeat(${tracks.length}, minmax(0, 1fr))`;
}
return tracks
.map((t)=>{
if(t.unit==="auto")return"auto";
const val=Number(t.value);
const safeVal=Number.isFinite(val)&&val>0?Math.round(val*100)/100:1;
const unit=t.unit==="px"||t.unit==="%"?t.unit:"fr";
return`${safeVal}${unit}`;
})
.join(" ");
}
exports.toPxValue=toPxValue;
exports.classifyDesignToken=classifyDesignToken;
exports.buildTokenCatalog=buildTokenCatalog;
exports.collectPageTokenCatalog=collectPageTokenCatalog;
exports.extractVarTokenName=extractVarTokenName;
exports.suggestTokensForProp=suggestTokensForProp;
exports.findAccessibleColorToken=findAccessibleColorToken;
exports.parseComputedTrackSizes=parseComputedTrackSizes;
exports.computeGridTrackOverlay=computeGridTrackOverlay;
exports.computeFlexOverlay=computeFlexOverlay;
exports.parseBackdropFilter=parseBackdropFilter;
exports.serializeBackdropFilter=serializeBackdropFilter;
exports.parseShadowLayers=parseShadowLayers;
exports.serializeShadowLayers=serializeShadowLayers;
exports.parseGridColumnTracks=parseGridColumnTracks;
exports.serializeGridColumnTracks=serializeGridColumnTracks;
exports.GRID_COLUMN_PRESETS=GRID_COLUMN_PRESETS;
exports.GLASSMORPHISM_PRESETS=GLASSMORPHISM_PRESETS;
exports.SHADOW_LAYER_PRESETS=SHADOW_LAYER_PRESETS;
};
__mods["core/tailwind-diff.js"]=function(__req,exports){
const{parseColor,hexOf}=__req("core/color-a11y.js");
const{parseNumeric,splitCssList}=__req("core/css-engine.js");
const{parseBackdropFilter,parseGridColumnTracks}=__req("core/workbench-engine.js");
const INTERNAL_CLASS_RE=/^(?:dsh-redline-|lr-)/;
const TAILWIND_EXACT_UTILITIES=new Set([
"flex",
"inline-flex",
"grid",
"inline-grid",
"block",
"inline-block",
"inline",
"hidden",
"contents",
"static",
"fixed",
"absolute",
"relative",
"sticky",
"visible",
"invisible",
"collapse",
"truncate",
"uppercase",
"lowercase",
"capitalize",
"normal-case",
"underline",
"overline",
"line-through",
"no-underline",
"italic",
"not-italic",
"antialiased",
"subpixel-antialiased",
"sr-only",
"not-sr-only",
"container",
"mx-auto",
"my-auto",
"border",
"rounded",
"shadow",
"ring",
"outline",
"transition",
"transform",
"filter",
"backdrop-filter",
"backdrop-blur",
"grow",
"shrink",
"flex-1",
"flex-auto",
"flex-initial",
"flex-none",
"flex-row",
"flex-col",
"flex-row-reverse",
"flex-col-reverse",
"flex-wrap",
"flex-nowrap",
"flex-wrap-reverse",
]);
const TAILWIND_PREFIX_RE=
/^-?(?:p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y|w|h|size|min-w|max-w|min-h|max-h|inset|top|right|bottom|left|z|order|col-span|col-start|col-end|row-span|grid-cols|grid-rows|auto-cols|auto-rows|justify|justify-items|justify-self|items|self|content|place-items|place-content|place-self|text|font|leading|tracking|align|whitespace|break|bg|from|via|to|border|border-t|border-r|border-b|border-l|border-x|border-y|divide|outline|ring|rounded|rounded-t|rounded-r|rounded-b|rounded-l|rounded-tl|rounded-tr|rounded-bl|rounded-br|shadow|opacity|mix-blend|bg-blend|blur|brightness|contrast|grayscale|hue-rotate|invert|saturate|sepia|drop-shadow|backdrop-blur|backdrop-brightness|backdrop-contrast|backdrop-saturate|backdrop-opacity|transition|duration|ease|delay|animate|scale|rotate|translate-x|translate-y|skew-x|skew-y|origin|cursor|select|resize|scroll|snap|touch|will-change|overflow|overflow-x|overflow-y|overscroll|aspect|columns|basis|grow|shrink)-(?:[a-z0-9./%-]+|\[[^\]]+\])$/i;
const UNOCSS_HINT_RE=/^(?:uno-|i-[a-z0-9-]+:[a-z0-9-]+|lt-(?:sm|md|lg|xl|2xl):|at-(?:sm|md|lg|xl):|op-\d+|fw-\d+|b-\d+|rd-[a-z0-9[\].-]+|pos-(?:rel|abs|fix|sticky))/i;
const VARIANT_PREFIX_RE=/^(?:(?:[a-z0-9-]+|max-\[[^\]]+\]|min-\[[^\]]+\]|\[[^\]]+\]):)+/i;
function stripVariants(cls){
const s=String(cls||"").trim();
const m=VARIANT_PREFIX_RE.exec(s);
if(!m)return{variant:"",base:s};
return{variant:m[0],base:s.slice(m[0].length)};
}
function isUtilityClassName(cls){
if(!cls||typeof cls!=="string")return false;
const trimmed=cls.trim();
if(!trimmed||INTERNAL_CLASS_RE.test(trimmed))return false;
if(UNOCSS_HINT_RE.test(trimmed))return true;
const{base}=stripVariants(trimmed);
const cleanBase=base.startsWith("!")?base.slice(1):base;
if(TAILWIND_EXACT_UTILITIES.has(cleanBase))return true;
return TAILWIND_PREFIX_RE.test(cleanBase);
}
function buildResponsiveStyleContext(viewportWidth){
const w=Number(viewportWidth);
if(!Number.isFinite(w)||w<=0)return null;
const px=Math.round(w);
let breakpointLabel=`${px}px`;
let standardVariant="";
if(px<=480){
breakpointLabel=`mobile (${px}px)`;
standardVariant="max-sm:";
}else if(px<=639){
breakpointLabel=`small (${px}px)`;
standardVariant="max-sm:";
}else if(px<=768){
breakpointLabel=`tablet (${px}px)`;
standardVariant=px<768?"max-md:":"max-lg:";
}else if(px<=1024){
breakpointLabel=`laptop (${px}px)`;
standardVariant=px<1024?"max-lg:":"max-xl:";
}else{
breakpointLabel=`desktop (${px}px)`;
}
return{
viewportWidth:px,
mediaQuery:`@media (max-width: ${px}px)`,
tailwindVariant:`max-[${px}px]:`,
standardVariant,
breakpointLabel,
};
}
function detectUtilityFramework(classes,el=null){
const list=Array.isArray(classes)
?classes
:el&&el.classList
?Array.from(el.classList)
:[];
const filtered=list
.map((c)=>String(c||"").trim())
.filter((c)=>c&&!INTERNAL_CLASS_RE.test(c));
const matchedClasses=[];
let unoHits=0;
let strongTwHits=0;
for(const cls of filtered){
if(UNOCSS_HINT_RE.test(cls)){
unoHits+=1;
matchedClasses.push(cls);
continue;
}
if(isUtilityClassName(cls)){
matchedClasses.push(cls);
const{variant,base}=stripVariants(cls);
if(variant||base.includes("[")||/^(?:p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|bg|text|rounded|grid-cols|backdrop-blur|items|justify|w|h|min-w|max-w)-/.test(base)){
strongTwHits+=1;
}
}
}
if(el&&typeof el.hasAttribute==="function"){
const attrHints=["uno-p","uno-px","uno-bg","uno-text","uno-flex","uno-grid"];
for(const attr of attrHints){
if(el.hasAttribute(attr))unoHits+=2;
}
}
const totalClasses=filtered.length;
const ratio=totalClasses>0?matchedClasses.length/totalClasses:0;
const detected=
unoHits>=1||
strongTwHits>=2||
(matchedClasses.length>=2&&ratio>=0.4)||
(matchedClasses.length>=1&&strongTwHits>=1&&totalClasses<=2);
const framework=!detected?null:unoHits>0?"unocss":"tailwind";
return{
detected,
framework,
matchedClasses,
totalClasses,
confidence:totalClasses>0?Math.round(ratio*100)/100:0,
};
}
const TW_SPACING_PX_TO_TOKEN=new Map([
[0,"0"],
[1,"px"],
[2,"0.5"],
[4,"1"],
[6,"1.5"],
[8,"2"],
[10,"2.5"],
[12,"3"],
[14,"3.5"],
[16,"4"],
[20,"5"],
[24,"6"],
[28,"7"],
[32,"8"],
[36,"9"],
[40,"10"],
[44,"11"],
[48,"12"],
[56,"14"],
[64,"16"],
[80,"20"],
[96,"24"],
[112,"28"],
[128,"32"],
[144,"36"],
[160,"40"],
[176,"44"],
[192,"48"],
[208,"52"],
[224,"56"],
[240,"60"],
[256,"64"],
[288,"72"],
[320,"80"],
[384,"96"],
]);
function normalizeArbitrary(val){
return String(val||"")
.trim()
.replace(/\s+/g,"_");
}
function toPxValue(raw,rootPx=16){
const parsed=parseNumeric(raw);
if(!parsed)return null;
if(parsed.unit==="px"||parsed.unit==="")return parsed.num;
if(parsed.unit==="rem")return parsed.num*(rootPx||16);
return null;
}
function spacingToken(raw,rootPx=16,{allowNegative=false,allowAuto=false}={}){
const s=String(raw||"").trim();
if(!s)return null;
if(allowAuto&&s==="auto")return{neg:false,token:"auto"};
if(s.startsWith("var(")){
return{neg:false,token:`[${normalizeArbitrary(s)}]`};
}
const px=toPxValue(s,rootPx);
if(px===null){
return{neg:false,token:`[${normalizeArbitrary(s)}]`};
}
const neg=allowNegative&&px<0;
const absPx=Math.round(Math.abs(px)*100)/100;
if(TW_SPACING_PX_TO_TOKEN.has(absPx)){
return{neg,token:TW_SPACING_PX_TO_TOKEN.get(absPx)};
}
if(absPx>0&&absPx<=384&&Math.abs((absPx/4)-Math.round(absPx/4))<0.01){
return{neg,token:String(Math.round(absPx/4))};
}
const cleanPx=Math.abs(absPx-Math.round(absPx))<0.01?`${Math.round(absPx)}px`:`${absPx}px`;
return{neg,token:`[${cleanPx}]`};
}
function formatSpacingUtility(prefix,raw,rootPx,opts={}){
const sp=spacingToken(raw,rootPx,opts);
if(!sp)return null;
return`${sp.neg?"-":""}${prefix}-${sp.token}`;
}
function radiusUtility(raw,rootPx=16){
const s=String(raw||"").trim();
if(!s)return null;
if(s.startsWith("var("))return`rounded-[${normalizeArbitrary(s)}]`;
const px=toPxValue(s,rootPx);
if(px===null)return`rounded-[${normalizeArbitrary(s)}]`;
const rounded=Math.round(px);
if(rounded<=0)return"rounded-none";
if(rounded===2)return"rounded-xs";
if(rounded===4)return"rounded-sm";
if(rounded===6)return"rounded-md";
if(rounded===8)return"rounded-lg";
if(rounded===12)return"rounded-xl";
if(rounded===16)return"rounded-2xl";
if(rounded===24)return"rounded-3xl";
if(rounded>=999)return"rounded-full";
return`rounded-[${rounded}px]`;
}
function colorUtility(prefix,raw){
const s=String(raw||"").trim();
if(!s)return null;
if(s==="transparent")return`${prefix}-transparent`;
if(s.startsWith("var("))return`${prefix}-[${normalizeArbitrary(s)}]`;
const parsed=parseColor(s);
if(!parsed)return`${prefix}-[${normalizeArbitrary(s)}]`;
if(parsed.a<=0.001)return`${prefix}-transparent`;
const hex=hexOf(parsed).toLowerCase();
if(parsed.a>=0.995){
if(hex==="#ffffff")return`${prefix}-white`;
if(hex==="#000000")return`${prefix}-black`;
return`${prefix}-[${hex}]`;
}
const pct=Math.round(parsed.a*100);
if(hex==="#ffffff")return`${prefix}-white/${pct}`;
if(hex==="#000000")return`${prefix}-black/${pct}`;
return`${prefix}-[${hex}]/${pct}`;
}
function fontSizeUtility(raw,rootPx=16){
const s=String(raw||"").trim();
if(!s)return null;
if(s.startsWith("var("))return`text-[${normalizeArbitrary(s)}]`;
const px=toPxValue(s,rootPx);
if(px===null)return`text-[${normalizeArbitrary(s)}]`;
const r=Math.round(px);
const map={
12:"text-xs",
14:"text-sm",
16:"text-base",
18:"text-lg",
20:"text-xl",
24:"text-2xl",
30:"text-3xl",
36:"text-4xl",
48:"text-5xl",
60:"text-6xl",
};
return map[r]||`text-[${r}px]`;
}
function fontWeightUtility(raw){
const w=String(raw||"").trim();
const map={
"100":"font-thin",
"200":"font-extralight",
"300":"font-light",
"400":"font-normal",
"500":"font-medium",
"600":"font-semibold",
"700":"font-bold",
"800":"font-extrabold",
"900":"font-black",
};
return map[w]||(w?`font-[${normalizeArbitrary(w)}]`:null);
}
function lineHeightUtility(raw,rootPx=16){
const s=String(raw||"").trim();
if(!s)return null;
if(s==="1")return"leading-none";
if(s==="1.25")return"leading-tight";
if(s==="1.375")return"leading-snug";
if(s==="1.5")return"leading-normal";
if(s==="1.625")return"leading-relaxed";
if(s==="2")return"leading-loose";
const px=toPxValue(s,rootPx);
if(px!==null&&TW_SPACING_PX_TO_TOKEN.has(Math.round(px))){
return`leading-${TW_SPACING_PX_TO_TOKEN.get(Math.round(px))}`;
}
return`leading-[${normalizeArbitrary(s)}]`;
}
function letterSpacingUtility(raw){
const s=String(raw||"").trim();
if(!s)return null;
const map={
"-0.05em":"tracking-tighter",
"-0.025em":"tracking-tight",
"0px":"tracking-normal",
"0em":"tracking-normal",
"0":"tracking-normal",
"0.025em":"tracking-wide",
"0.05em":"tracking-wider",
"0.1em":"tracking-widest",
};
return map[s]||`tracking-[${normalizeArbitrary(s)}]`;
}
function opacityUtility(raw){
const n=parseFloat(String(raw||"").trim());
if(!Number.isFinite(n))return null;
const pct=Math.max(0,Math.min(100,Math.round(n<=1?n*100:n)));
if(pct%5===0)return`opacity-${pct}`;
return`opacity-[${pct}%]`;
}
function borderWidthUtility(raw,rootPx=16){
const px=toPxValue(raw,rootPx);
if(px===null)return`border-[${normalizeArbitrary(raw)}]`;
const r=Math.round(px);
if(r===0)return"border-0";
if(r===1)return"border";
if(r===2||r===4||r===8)return`border-${r}`;
return`border-[${r}px]`;
}
function gridColsUtility(raw){
const s=String(raw||"").trim();
if(!s||s==="none")return"grid-cols-none";
const parsed=parseGridColumnTracks(s);
if(parsed.mode==="tracks"&&parsed.tracks.length>=1&&parsed.tracks.length<=12){
const allEqualFr=parsed.tracks.every((tr)=>tr.unit==="fr"&&Number(tr.value)===1);
if(allEqualFr)return`grid-cols-${parsed.tracks.length}`;
}
return`grid-cols-[${normalizeArbitrary(s)}]`;
}
function backdropFilterUtilities(raw){
const s=String(raw||"").trim();
if(!s||s==="none")return[{family:"backdrop-blur",cls:"backdrop-blur-none"}];
const cfg=parseBackdropFilter(s);
if(!cfg.enabled)return[{family:"backdrop-blur",cls:"backdrop-blur-none"}];
const out=[];
if(cfg.blur>0){
const blurMap={
4:"backdrop-blur-xs",
8:"backdrop-blur-sm",
12:"backdrop-blur-md",
16:"backdrop-blur-lg",
24:"backdrop-blur-xl",
40:"backdrop-blur-2xl",
64:"backdrop-blur-3xl",
};
const r=Math.round(cfg.blur);
out.push({
family:"backdrop-blur",
cls:blurMap[r]||`backdrop-blur-[${r}px]`,
});
}
if(cfg.saturate!==100){
const satMap={0:"backdrop-saturate-0",50:"backdrop-saturate-50",100:"backdrop-saturate-100",150:"backdrop-saturate-150",200:"backdrop-saturate-200"};
const r=Math.round(cfg.saturate);
out.push({
family:"backdrop-saturate",
cls:satMap[r]||`backdrop-saturate-[${r}%]`,
});
}
if(cfg.brightness!==100){
const brMap={50:"backdrop-brightness-50",75:"backdrop-brightness-75",90:"backdrop-brightness-90",95:"backdrop-brightness-95",100:"backdrop-brightness-100",105:"backdrop-brightness-105",110:"backdrop-brightness-110",125:"backdrop-brightness-125"};
const r=Math.round(cfg.brightness);
out.push({
family:"backdrop-brightness",
cls:brMap[r]||`backdrop-brightness-[${r}%]`,
});
}
return out;
}
function boxShadowUtility(raw){
const s=String(raw||"").trim();
if(!s||s==="none")return"shadow-none";
if(s.startsWith("var("))return`shadow-[${normalizeArbitrary(s)}]`;
return`shadow-[${normalizeArbitrary(s)}]`;
}
const FAMILY_MATCHERS={
p:(b)=>/^p-(?:\d|px|\[)/.test(b),
px:(b)=>/^px-(?:\d|px|\[)/.test(b),
py:(b)=>/^py-(?:\d|px|\[)/.test(b),
pt:(b)=>/^pt-(?:\d|px|\[)/.test(b),
pr:(b)=>/^pr-(?:\d|px|\[)/.test(b),
pb:(b)=>/^pb-(?:\d|px|\[)/.test(b),
pl:(b)=>/^pl-(?:\d|px|\[)/.test(b),
m:(b)=>/^-?m-(?:\d|px|auto|\[)/.test(b),
mx:(b)=>/^-?mx-(?:\d|px|auto|\[)/.test(b),
my:(b)=>/^-?my-(?:\d|px|auto|\[)/.test(b),
mt:(b)=>/^-?mt-(?:\d|px|auto|\[)/.test(b),
mr:(b)=>/^-?mr-(?:\d|px|auto|\[)/.test(b),
mb:(b)=>/^-?mb-(?:\d|px|auto|\[)/.test(b),
ml:(b)=>/^-?ml-(?:\d|px|auto|\[)/.test(b),
gap:(b)=>/^gap-(?:\d|px|\[)/.test(b),
"gap-x":(b)=>/^gap-x-(?:\d|px|\[)/.test(b),
"gap-y":(b)=>/^gap-y-(?:\d|px|\[)/.test(b),
rounded:(b)=>/^rounded(?:$|-(?:none|xs|sm|md|lg|xl|2xl|3xl|full|\[))/.test(b),
"text-color":(b)=>
/^text-(?:transparent|current|inherit|white|black|\[(?:#|rgb|hsl|oklch|var\()|[a-z]+-\d{2,3}(?:\/\d+)?)/.test(b),
"bg-color":(b)=>
/^bg-(?:transparent|current|inherit|white|black|\[(?:#|rgb|hsl|oklch|var\()|[a-z]+-\d{2,3}(?:\/\d+)?)/.test(b),
"border-color":(b)=>
/^border-(?:transparent|current|inherit|white|black|\[(?:#|rgb|hsl|oklch|var\()|[a-z]+-\d{2,3}(?:\/\d+)?)/.test(b),
"border-width":(b)=>/^border(?:$|-(?:0|2|4|8|\[\d))/.test(b),
"border-style":(b)=>/^border-(?:solid|dashed|dotted|double|hidden|none)$/.test(b),
"font-size":(b)=>/^text-(?:xs|sm|base|lg|xl|[2-9]xl|\[\d)/.test(b),
"font-weight":(b)=>/^font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\[\d)/.test(b),
leading:(b)=>/^leading-/.test(b),
tracking:(b)=>/^tracking-/.test(b),
"text-align":(b)=>/^text-(?:left|center|right|justify|start|end)$/.test(b),
"text-transform":(b)=>/^(?:uppercase|lowercase|capitalize|normal-case)$/.test(b),
opacity:(b)=>/^opacity-/.test(b),
display:(b)=>/^(?:block|inline-block|inline|flex|inline-flex|grid|inline-grid|hidden|contents|table)$/.test(b),
"flex-direction":(b)=>/^flex-(?:row|col|row-reverse|col-reverse)$/.test(b),
"flex-wrap":(b)=>/^flex-(?:wrap|nowrap|wrap-reverse)$/.test(b),
"justify-content":(b)=>/^justify-(?:start|end|center|between|around|evenly|stretch|normal)$/.test(b),
"align-items":(b)=>/^items-(?:start|end|center|baseline|stretch)$/.test(b),
"justify-items":(b)=>/^justify-items-(?:start|end|center|stretch)$/.test(b),
"grid-cols":(b)=>/^grid-cols-/.test(b),
overflow:(b)=>/^overflow-(?:auto|hidden|clip|visible|scroll)$/.test(b),
position:(b)=>/^(?:static|fixed|absolute|relative|sticky)$/.test(b),
"z-index":(b)=>/^-?z-(?:\d+|auto|\[)/.test(b),
width:(b)=>/^w-/.test(b),
height:(b)=>/^h-/.test(b),
"min-width":(b)=>/^min-w-/.test(b),
"max-width":(b)=>/^max-w-/.test(b),
"backdrop-blur":(b)=>/^backdrop-blur(?:$|-)/.test(b),
"backdrop-saturate":(b)=>/^backdrop-saturate-/.test(b),
"backdrop-brightness":(b)=>/^backdrop-brightness-/.test(b),
"box-shadow":(b)=>/^shadow(?:$|-(?:none|2xs|xs|sm|md|lg|xl|2xl|inner|\[))/.test(b),
};
function findExistingClassForFamily(existingClasses,family,variantPrefix){
const matcher=FAMILY_MATCHERS[family];
if(!matcher||!Array.isArray(existingClasses))return null;
for(const rawCls of existingClasses){
const cls=String(rawCls||"").trim();
if(!cls||INTERNAL_CLASS_RE.test(cls))continue;
const{variant,base}=stripVariants(cls);
if(variant!==variantPrefix)continue;
if(matcher(base))return cls;
}
return null;
}
function collapseFourSideChanges(changeMap,prefix,rootPx){
const sides=["top","right","bottom","left"];
const present=sides.filter((s)=>changeMap.has(`${prefix}-${s}`));
if(!present.length)return[];
const allowNegative=prefix==="margin";
const allowAuto=prefix==="margin";
const pCode=prefix==="padding"?"p":"m";
const valOf=(s)=>changeMap.get(`${prefix}-${s}`)?.after??null;
const beforeOf=(s)=>changeMap.get(`${prefix}-${s}`)?.before??null;
const out=[];
const consumed=new Set();
if(present.length===4&&valOf("top")===valOf("right")&&valOf("top")===valOf("bottom")&&valOf("top")===valOf("left")){
const cls=formatSpacingUtility(pCode,valOf("top"),rootPx,{allowNegative,allowAuto});
const beforeCls=
beforeOf("top")===beforeOf("right")&&beforeOf("top")===beforeOf("bottom")&&beforeOf("top")===beforeOf("left")
?formatSpacingUtility(pCode,beforeOf("top"),rootPx,{allowNegative,allowAuto})
:null;
if(cls)out.push({prop:prefix,family:pCode,cls,inferredBeforeCls:beforeCls});
for(const s of sides)consumed.add(`${prefix}-${s}`);
return{items:out,consumed};
}
if(changeMap.has(`${prefix}-left`)&&changeMap.has(`${prefix}-right`)&&valOf("left")===valOf("right")){
const cls=formatSpacingUtility(`${pCode}x`,valOf("left"),rootPx,{allowNegative,allowAuto});
const beforeCls=
beforeOf("left")===beforeOf("right")
?formatSpacingUtility(`${pCode}x`,beforeOf("left"),rootPx,{allowNegative,allowAuto})
:null;
if(cls)out.push({prop:`${prefix}-inline`,family:`${pCode}x`,cls,inferredBeforeCls:beforeCls});
consumed.add(`${prefix}-left`);
consumed.add(`${prefix}-right`);
}
if(changeMap.has(`${prefix}-top`)&&changeMap.has(`${prefix}-bottom`)&&valOf("top")===valOf("bottom")){
const cls=formatSpacingUtility(`${pCode}y`,valOf("top"),rootPx,{allowNegative,allowAuto});
const beforeCls=
beforeOf("top")===beforeOf("bottom")
?formatSpacingUtility(`${pCode}y`,beforeOf("top"),rootPx,{allowNegative,allowAuto})
:null;
if(cls)out.push({prop:`${prefix}-block`,family:`${pCode}y`,cls,inferredBeforeCls:beforeCls});
consumed.add(`${prefix}-top`);
consumed.add(`${prefix}-bottom`);
}
const sideLetter={top:"t",right:"r",bottom:"b",left:"l"};
for(const s of present){
const key=`${prefix}-${s}`;
if(consumed.has(key))continue;
const fam=`${pCode}${sideLetter[s]}`;
const cls=formatSpacingUtility(fam,valOf(s),rootPx,{allowNegative,allowAuto});
const beforeCls=formatSpacingUtility(fam,beforeOf(s),rootPx,{allowNegative,allowAuto});
if(cls)out.push({prop:key,family:fam,cls,inferredBeforeCls:beforeCls});
consumed.add(key);
}
return{items:out,consumed};
}
function mapSingleCssChangeToUtilities(prop,before,after,rootPx){
switch(prop){
case"gap":{
const cls=formatSpacingUtility("gap",after,rootPx);
const beforeCls=formatSpacingUtility("gap",before,rootPx);
return cls?[{prop,family:"gap",cls,inferredBeforeCls:beforeCls}]:[];
}
case"column-gap":{
const cls=formatSpacingUtility("gap-x",after,rootPx);
const beforeCls=formatSpacingUtility("gap-x",before,rootPx);
return cls?[{prop,family:"gap-x",cls,inferredBeforeCls:beforeCls}]:[];
}
case"row-gap":{
const cls=formatSpacingUtility("gap-y",after,rootPx);
const beforeCls=formatSpacingUtility("gap-y",before,rootPx);
return cls?[{prop,family:"gap-y",cls,inferredBeforeCls:beforeCls}]:[];
}
case"border-radius":{
const cls=radiusUtility(after,rootPx);
const beforeCls=radiusUtility(before,rootPx);
return cls?[{prop,family:"rounded",cls,inferredBeforeCls:beforeCls}]:[];
}
case"color":{
const cls=colorUtility("text",after);
return cls?[{prop,family:"text-color",cls}]:[];
}
case"background-color":{
const cls=colorUtility("bg",after);
return cls?[{prop,family:"bg-color",cls}]:[];
}
case"border-color":{
const cls=colorUtility("border",after);
return cls?[{prop,family:"border-color",cls}]:[];
}
case"border-width":{
const cls=borderWidthUtility(after,rootPx);
const beforeCls=borderWidthUtility(before,rootPx);
return cls?[{prop,family:"border-width",cls,inferredBeforeCls:beforeCls}]:[];
}
case"border-style":{
const s=String(after||"").trim().toLowerCase();
return s?[{prop,family:"border-style",cls:`border-${s}`}]:[];
}
case"font-size":{
const cls=fontSizeUtility(after,rootPx);
const beforeCls=fontSizeUtility(before,rootPx);
return cls?[{prop,family:"font-size",cls,inferredBeforeCls:beforeCls}]:[];
}
case"font-weight":{
const cls=fontWeightUtility(after);
const beforeCls=fontWeightUtility(before);
return cls?[{prop,family:"font-weight",cls,inferredBeforeCls:beforeCls}]:[];
}
case"line-height":{
const cls=lineHeightUtility(after,rootPx);
return cls?[{prop,family:"leading",cls}]:[];
}
case"letter-spacing":{
const cls=letterSpacingUtility(after);
return cls?[{prop,family:"tracking",cls}]:[];
}
case"text-align":{
const s=String(after||"").trim().toLowerCase();
return["left","center","right","justify"].includes(s)
?[{prop,family:"text-align",cls:`text-${s}`}]
:[];
}
case"text-transform":{
const s=String(after||"").trim().toLowerCase();
const map={uppercase:"uppercase",lowercase:"lowercase",capitalize:"capitalize",none:"normal-case"};
return map[s]?[{prop,family:"text-transform",cls:map[s]}]:[];
}
case"opacity":{
const cls=opacityUtility(after);
return cls?[{prop,family:"opacity",cls}]:[];
}
case"display":{
const s=String(after||"").trim().toLowerCase();
const map={
block:"block",
"inline-block":"inline-block",
inline:"inline",
flex:"flex",
"inline-flex":"inline-flex",
grid:"grid",
"inline-grid":"inline-grid",
none:"hidden",
};
return map[s]?[{prop,family:"display",cls:map[s]}]:[];
}
case"flex-direction":{
const s=String(after||"").trim().toLowerCase();
const map={row:"flex-row",column:"flex-col","row-reverse":"flex-row-reverse","column-reverse":"flex-col-reverse"};
return map[s]?[{prop,family:"flex-direction",cls:map[s]}]:[];
}
case"flex-wrap":{
const s=String(after||"").trim().toLowerCase();
const map={wrap:"flex-wrap",nowrap:"flex-nowrap","wrap-reverse":"flex-wrap-reverse"};
return map[s]?[{prop,family:"flex-wrap",cls:map[s]}]:[];
}
case"justify-content":{
const s=String(after||"").trim().toLowerCase();
const map={
"flex-start":"justify-start",
start:"justify-start",
center:"justify-center",
"flex-end":"justify-end",
end:"justify-end",
"space-between":"justify-between",
"space-around":"justify-around",
"space-evenly":"justify-evenly",
};
return map[s]?[{prop,family:"justify-content",cls:map[s]}]:[];
}
case"align-items":{
const s=String(after||"").trim().toLowerCase();
const map={
"flex-start":"items-start",
start:"items-start",
center:"items-center",
"flex-end":"items-end",
end:"items-end",
stretch:"items-stretch",
baseline:"items-baseline",
};
return map[s]?[{prop,family:"align-items",cls:map[s]}]:[];
}
case"justify-items":{
const s=String(after||"").trim().toLowerCase();
const map={start:"justify-items-start",center:"justify-items-center",end:"justify-items-end",stretch:"justify-items-stretch"};
return map[s]?[{prop,family:"justify-items",cls:map[s]}]:[];
}
case"grid-template-columns":{
const cls=gridColsUtility(after);
return cls?[{prop,family:"grid-cols",cls}]:[];
}
case"overflow":{
const s=String(after||"").trim().toLowerCase();
return["visible","hidden","auto","clip","scroll"].includes(s)
?[{prop,family:"overflow",cls:`overflow-${s}`}]
:[];
}
case"position":{
const s=String(after||"").trim().toLowerCase();
return["static","relative","absolute","fixed","sticky"].includes(s)
?[{prop,family:"position",cls:s}]
:[];
}
case"z-index":{
const s=String(after||"").trim();
if(!s)return[];
if(s==="auto"||["0","10","20","30","40","50"].includes(s)){
return[{prop,family:"z-index",cls:`z-${s}`}];
}
return[{prop,family:"z-index",cls:`z-[${normalizeArbitrary(s)}]`}];
}
case"width":
case"height":
case"min-width":
case"max-width":{
const prefMap={width:"w",height:"h","min-width":"min-w","max-width":"max-w"};
const cls=formatSpacingUtility(prefMap[prop],after,rootPx,{allowAuto:true});
return cls?[{prop,family:prop,cls}]:[];
}
case"backdrop-filter":{
return backdropFilterUtilities(after).map((item)=>({prop,family:item.family,cls:item.cls}));
}
case"box-shadow":{
const cls=boxShadowUtility(after);
return cls?[{prop,family:"box-shadow",cls}]:[];
}
default:
return[];
}
}
function buildUtilityClassDiff(changes,existingClasses=[],opts={}){
const list=Array.isArray(changes)?changes:[];
const rootPx=Number.isFinite(Number(opts.rootPx))&&Number(opts.rootPx)>0?Number(opts.rootPx):16;
const responsive=buildResponsiveStyleContext(opts.viewportWidth);
const pseudo=typeof opts.pseudo==="string"&&/^:[a-z-]+$/i.test(opts.pseudo.trim())
?`${opts.pseudo.trim().slice(1)}:`
:"";
const variantPrefix=`${responsive?responsive.tailwindVariant:""}${pseudo}`;
const framework=opts.framework||detectUtilityFramework(existingClasses).framework||"tailwind";
const changeMap=new Map();
for(const ch of list){
if(!ch||typeof ch.prop!=="string"||ch.prop==="text-content")continue;
changeMap.set(ch.prop,ch);
}
const mappedCandidates=[];
const consumed=new Set();
for(const boxPrefix of["padding","margin"]){
const collapsed=collapseFourSideChanges(changeMap,boxPrefix,rootPx);
if(collapsed&&collapsed.items){
for(const item of collapsed.items)mappedCandidates.push(item);
for(const key of collapsed.consumed)consumed.add(key);
}
}
const unmapped=[];
for(const ch of list){
if(!ch||typeof ch.prop!=="string"||ch.prop==="text-content")continue;
if(consumed.has(ch.prop))continue;
const mapped=mapSingleCssChangeToUtilities(ch.prop,ch.before,ch.after,rootPx);
if(mapped.length>0){
mappedCandidates.push(...mapped);
}else{
unmapped.push({prop:ch.prop,before:String(ch.before||""),after:String(ch.after||"")});
}
}
const replacements=[];
const added=[];
const seenTargets=new Set();
for(const cand of mappedCandidates){
const targetCls=`${variantPrefix}${cand.cls}`;
if(seenTargets.has(targetCls))continue;
seenTargets.add(targetCls);
const existing=findExistingClassForFamily(existingClasses,cand.family,variantPrefix);
if(existing){
if(existing!==targetCls){
replacements.push({from:existing,to:targetCls,prop:cand.prop});
}
continue;
}
if(!variantPrefix&&cand.inferredBeforeCls&&existingClasses.includes(cand.inferredBeforeCls)&&cand.inferredBeforeCls!==targetCls){
replacements.push({from:cand.inferredBeforeCls,to:targetCls,prop:cand.prop});
continue;
}
added.push(targetCls);
}
const summaryParts=[
...replacements.map((r)=>`${r.from} → ${r.to}`),
...added.map((c)=>`+${c}`),
];
return{
framework,
variantPrefix,
responsive,
replacements,
added,
removed:[],
unmapped,
hasUtilities:replacements.length>0||added.length>0,
summary:summaryParts.join(", "),
};
}
exports.buildResponsiveStyleContext=buildResponsiveStyleContext;
exports.detectUtilityFramework=detectUtilityFramework;
exports.buildUtilityClassDiff=buildUtilityClassDiff;
};
__mods["ui/style-inspector.js"]=function(__req,exports){
const{el,clear,svgIcon,makeDraggable,installScrub,installInputScrub}=__req("ui/dom-builder.js");
const{quickLabel,cssPath}=__req("core/dom.js");
const{inspectElementSource,formatSourceSummary}=__req("core/component-source.js");
const{placePopover,roundPx}=__req("core/geometry.js");
const{parseColor,hexOf,effectiveBackgroundColor,evaluateLiveContrast}=__req("core/color-a11y.js");
const{FONT_OPTIONS,parseNumeric,formatNumeric,rootFontSizePx,pxToRem,remToPx,cssPasteEntries,parseSimpleTransform,serializeSimpleTransform,createLivePatch,createHistoryStack}=__req("core/css-engine.js");
const{GRID_COLUMN_PRESETS,GLASSMORPHISM_PRESETS,SHADOW_LAYER_PRESETS,collectPageTokenCatalog,suggestTokensForProp,findAccessibleColorToken,parseComputedTrackSizes,parseBackdropFilter,serializeBackdropFilter,parseShadowLayers,serializeShadowLayers,parseGridColumnTracks,serializeGridColumnTracks}=__req("core/workbench-engine.js");
const{detectUtilityFramework,buildUtilityClassDiff,buildResponsiveStyleContext}=__req("core/tailwind-diff.js");
const{INTERACTIVE_STATES,createElementStateController,buildPinSimState,formatSimStateSummary}=__req("core/state-simulator.js");
const SVG_NS="http://www.w3.org/2000/svg";
function buildAlignGlyph(kind){
const svg=document.createElementNS(SVG_NS,"svg");
svg.setAttribute("viewBox","0 0 16 16");
svg.setAttribute("width","14");
svg.setAttribute("height","14");
svg.setAttribute("aria-hidden","true");
const rect=(x,y,w,h,opacity=1)=>{
const r=document.createElementNS(SVG_NS,"rect");
r.setAttribute("x",String(x));
r.setAttribute("y",String(y));
r.setAttribute("width",String(w));
r.setAttribute("height",String(h));
r.setAttribute("rx","1");
r.setAttribute("fill","currentColor");
if(opacity!==1)r.setAttribute("opacity",String(opacity));
svg.appendChild(r);
};
if(kind==="j-start"){
rect(1.5,2,1.2,12,0.45);
rect(4,4,3.2,8);
rect(8.5,5,3.2,6);
}else if(kind==="j-center"){
rect(7.4,1.5,1.2,13,0.35);
rect(3.5,4,3.5,8);
rect(9,5,3.5,6);
}else if(kind==="j-end"){
rect(13.3,2,1.2,12,0.45);
rect(4.3,5,3.2,6);
rect(8.8,4,3.2,8);
}else if(kind==="j-between"){
rect(1.5,2,1.2,12,0.45);
rect(13.3,2,1.2,12,0.45);
rect(3.8,4,3,8);
rect(9.2,4,3,8);
}else if(kind==="j-around"){
rect(3.2,4,3.2,8);
rect(9.6,4,3.2,8);
rect(1.5,2,1,12,0.3);
rect(13.5,2,1,12,0.3);
}else if(kind==="a-start"){
rect(2,1.5,12,1.2,0.45);
rect(4,4,3.2,8);
rect(8.8,4,3.2,5.5);
}else if(kind==="a-center"){
rect(1.5,7.4,13,1.2,0.35);
rect(4,3.5,3.2,9);
rect(8.8,5,3.2,6);
}else if(kind==="a-end"){
rect(2,13.3,12,1.2,0.45);
rect(4,4,3.2,8);
rect(8.8,6.5,3.2,5.5);
}else if(kind==="a-stretch"){
rect(2,1.5,12,1.2,0.45);
rect(2,13.3,12,1.2,0.45);
rect(4,3.8,3.2,8.4);
rect(8.8,3.8,3.2,8.4);
}
return svg;
}
function isFlexDisplay(disp){
const d=String(disp||"").toLowerCase();
return d==="flex"||d==="inline-flex";
}
function isGridDisplay(disp){
const d=String(disp||"").toLowerCase();
return d==="grid"||d==="inline-grid";
}
function createStyleInspector(
root,
{t,onConfirm,onCancel,onToast,getEnvSim,onUpdateEnvSim,onLayoutOverlay,getViewportWidth}
){
let card=null;
let cleanupDrag=null;
let livePatch=null;
let activeTarget=null;
let refreshMetaFn=null;
const stateCtrl=createElementStateController(document);
function close(revert=true){
if(typeof onLayoutOverlay==="function"){
onLayoutOverlay(null,false);
}
if(revert&&livePatch){
livePatch.revert();
}
stateCtrl.clear();
if(cleanupDrag){
cleanupDrag();
cleanupDrag=null;
}
if(card){
card.remove();
card=null;
}
livePatch=null;
activeTarget=null;
refreshMetaFn=null;
}
function open(target){
close(true);
if(!target||target.nodeType!==1)return;
activeTarget=target;
stateCtrl.setTarget(target);
livePatch=createLivePatch(target);
const history=createHistoryStack(livePatch.snapshot());
let tokens=collectPageTokenCatalog(target);
const rootPx=rootFontSizePx();
const label=quickLabel(target);
const source=inspectElementSource(target,{fresh:true});
const sourceSummary=formatSourceSummary(source);
const initialDisplay=livePatch.getComputed("display");
const targetClasses=Array.from(target.classList||[]);
const utilityDetect=detectUtilityFramework(targetClasses,target);
let utilityModeEnabled=utilityDetect.detected;
let activeTab="visual";
let unit="px";
let searchQuery="";
let linkMargin=false;
let linkPadding=false;
let noteText="";
let layoutOverlayEnabled=isFlexDisplay(initialDisplay)||isGridDisplay(initialDisplay);
let activeShadowLayerIdx=0;
let activeGridTrackIdx=0;
function getActiveResponsive(){
const vw=typeof getViewportWidth==="function"?getViewportWidth():null;
return buildResponsiveStyleContext(vw);
}
let contrastListeners=[];
let colorFieldControllers=new Map();
function syncLayoutOverlay(){
if(typeof onLayoutOverlay!=="function"||!activeTarget)return;
const disp=livePatch.getComputed("display");
const canShow=isFlexDisplay(disp)||isGridDisplay(disp);
onLayoutOverlay(activeTarget,Boolean(layoutOverlayEnabled&&canShow));
}
function computeElementContrast(){
if(!activeTarget||!livePatch)return null;
const fgStr=livePatch.getComputed("color");
const bgRgb=effectiveBackgroundColor(activeTarget);
const fontSizePx=parseFloat(livePatch.getComputed("font-size"))||14;
const fontWeight=parseInt(livePatch.getComputed("font-weight"),10)||400;
const opacity=parseFloat(livePatch.getComputed("opacity"));
const evaluation=evaluateLiveContrast(fgStr,bgRgb,{
fontSizePx,
fontWeight,
opacity:Number.isFinite(opacity)?opacity:1,
});
if(!evaluation)return null;
let tokenFix=null;
if(!evaluation.aaPass){
tokenFix=findAccessibleColorToken("color",evaluation.bgHex,tokens,{
minRatio:evaluation.thresholdAA,
preferColor:evaluation.fgHex,
});
}
return{...evaluation,tokenFix};
}
function notifyContrastListeners(){
if(!contrastListeners.length)return;
const info=computeElementContrast();
for(const fn of contrastListeners){
try{
fn(info);
}catch{
}
}
}
card=el("section",{
class:"rl-card is-workbench",
role:"dialog",
"aria-label":t("styleWorkbench","Style Workbench"),
});
card.addEventListener("paste",(ev)=>{
const targetNode=ev.target;
if(targetNode&&(targetNode.tagName==="INPUT"||targetNode.tagName==="TEXTAREA")){
const text=ev.clipboardData?.getData("text/plain")||"";
if(!text.includes(":"))return;
const parsed=cssPasteEntries(text);
if(parsed.length>=2||text.includes(";")){
ev.preventDefault();
for(const entry of parsed){
livePatch.set(entry.prop,entry.value);
}
history.push(livePatch.snapshot());
if(onToast)onToast(t("cssPastedApplied","{n} adjustments applied",{n:parsed.length}));
renderBody();
updateMeta();
syncLayoutOverlay();
}
return;
}
const text=ev.clipboardData?.getData("text/plain")||"";
const parsed=cssPasteEntries(text);
if(parsed.length){
ev.preventDefault();
for(const entry of parsed){
livePatch.set(entry.prop,entry.value);
}
history.push(livePatch.snapshot());
if(onToast)onToast(t("cssPastedApplied","{n} adjustments applied",{n:parsed.length}));
renderBody();
updateMeta();
syncLayoutOverlay();
}
});
const diffBadge=el("span",{class:"rl-diff-badge",text:"0 Δ"});
const undoBtn=el("button",{
class:"rl-icon-btn",
type:"button",
title:t("undo","Undo"),
onClick:()=>{
const prev=history.undo();
if(prev){
livePatch.applySnapshot(prev);
renderBody();
updateMeta();
syncLayoutOverlay();
}
},
},[svgIcon("undo",14)]);
const redoBtn=el("button",{
class:"rl-icon-btn",
type:"button",
title:t("redo","Redo"),
onClick:()=>{
const next=history.redo();
if(next){
livePatch.applySnapshot(next);
renderBody();
updateMeta();
syncLayoutOverlay();
}
},
},[svgIcon("redo",14)]);
const head=el("div",{class:"rl-pop-head"},[
el("div",{class:"rl-pop-title-wrap"},[
el("div",{class:"rl-pop-title",text:t("styleWorkbench","Style Workbench")}),
el("div",{
class:"rl-pop-sub",
title:source?.location||label,
text:sourceSummary?`${label} · ${sourceSummary}`:label,
}),
]),
el("div",{class:"rl-pop-actions"},[
diffBadge,
undoBtn,
redoBtn,
el("button",{
class:"rl-icon-btn",
type:"button",
title:t("close","Close"),
onClick:()=>{
close(true);
if(onCancel)onCancel();
},
},[svgIcon("close",15)]),
]),
]);
const forceWrap=el("div",{
class:"rl-seg-sm rl-state-seg",
role:"group",
"aria-label":t("simStatesAria","Force interactive states"),
});
const stateDiagEl=el("div",{class:"rl-state-diag",style:{display:"none"}});
function updateStateDiagnostics(){
const report=stateCtrl.getReport();
if(!report.states.length){
stateDiagEl.style.display="none";
clear(stateDiagEl);
return;
}
stateDiagEl.style.display="flex";
clear(stateDiagEl);
const ruleText=
report.totalRules>0
?t("simMatchedRules","{n} CSS rule(s) matched",{n:report.totalRules})
:t("simNoMatchedRules","0 CSS rules matched");
stateDiagEl.appendChild(el("span",{class:"rl-mono",text:ruleText}));
if(report.focusRing){
if(report.focusRing.hasVisibleRing){
stateDiagEl.appendChild(
el("span",{
class:"rl-state-ok",
text:`· ${t("simFocusRingOk","Focus ring")} (${report.focusRing.reason})`,
})
);
}else{
stateDiagEl.appendChild(
el("span",{
class:"rl-state-warn",
text:`· ${t("simFocusRingMissing","No visible focus ring (WCAG 2.4.7)")}`,
})
);
}
}
}
for(const st of INTERACTIVE_STATES){
const shortLabel=st==="focus-visible"?":focus-vis":`:${st}`;
const b=el("button",{
class:"rl-seg-btn",
type:"button",
title:`:${st}`,
"aria-label":t("simForceStateAria","Force :{state} state",{state:st}),
"aria-pressed":"false",
text:shortLabel,
onClick:()=>{
stateCtrl.toggle(st);
const isOn=stateCtrl.has(st);
b.classList.toggle("is-active",isOn);
b.setAttribute("aria-pressed",String(isOn));
updateStateDiagnostics();
renderBody();
syncLayoutOverlay();
},
});
forceWrap.appendChild(b);
}
const unitWrap=el("div",{class:"rl-seg-sm"});
const pxBtn=el("button",{
class:"rl-seg-btn is-active",
type:"button",
text:"px",
onClick:()=>{
unit="px";
pxBtn.classList.add("is-active");
remBtn.classList.remove("is-active");
renderBody();
},
});
const remBtn=el("button",{
class:"rl-seg-btn",
type:"button",
text:"rem",
onClick:()=>{
unit="rem";
remBtn.classList.add("is-active");
pxBtn.classList.remove("is-active");
renderBody();
},
});
unitWrap.appendChild(pxBtn);
unitWrap.appendChild(remBtn);
const envQuickBar=el("div",{class:"rl-env-quick-bar"});
function syncEnvQuickButtons(){
if(!getEnvSim||!onUpdateEnvSim){
envQuickBar.style.display="none";
return;
}
clear(envQuickBar);
const env=getEnvSim();
const mkQuick=(btnLabel,active,title,onClick)=>
el("button",{
class:`rl-env-pill-btn${active?" is-active":""}`,
type:"button",
title,
"aria-pressed":String(Boolean(active)),
text:btnLabel,
onClick:()=>{
onClick();
tokens=collectPageTokenCatalog(activeTarget);
syncEnvQuickButtons();
renderBody();
syncLayoutOverlay();
},
});
envQuickBar.appendChild(
mkQuick(
env.colorScheme==="dark"
?t("simSchemeDark","Dark")
:env.colorScheme==="light"
?t("simSchemeLight","Light")
:t("simSchemeAuto","Dark/Light"),
env.colorScheme!=="auto",
t("simSchemeCycleHint","Cycle page color scheme (Auto → Dark → Light)"),
()=>{
const next=env.colorScheme==="auto"?"dark":env.colorScheme==="dark"?"light":"auto";
onUpdateEnvSim({colorScheme:next});
}
)
);
envQuickBar.appendChild(
mkQuick(
env.zoom===2?"200%":env.zoom===1.5?"150%":t("simZoom200Short","Zoom 200%"),
env.zoom>1,
t("simZoomHint","Test WCAG 1.4.4 Resize Text / Zoom 200%"),
()=>{
const nextZoom=env.zoom===1?2:env.zoom===2?1.5:1;
onUpdateEnvSim({zoom:nextZoom});
}
)
);
envQuickBar.appendChild(
mkQuick(
t("simTextSpacingShort","WCAG 1.4.12"),
env.textSpacing,
t("simTextSpacingHint","Test WCAG 1.4.12 Text Spacing (1.5× line, 0.12em letter, 0.16em word)"),
()=>{
onUpdateEnvSim({textSpacing:!env.textSpacing});
}
)
);
}
syncEnvQuickButtons();
const twToggleBtn=el("button",{
class:`rl-env-pill-btn rl-tw-toggle${utilityModeEnabled?" is-active":""}`,
type:"button",
"aria-pressed":String(Boolean(utilityModeEnabled)),
title:utilityDetect.detected
?t("wbUtilityDetectedHint","{fw} detected ({n} classes) — include utility class diff in handoff",{
fw:utilityDetect.framework==="unocss"?"UnoCSS":"Tailwind",
n:utilityDetect.matchedClasses.length,
})
:t("wbUtilityToggleHint","Toggle Tailwind / UnoCSS utility class diff output in handoff"),
text:utilityDetect.framework==="unocss"?"UnoCSS":"Tailwind",
onClick:()=>{
utilityModeEnabled=!utilityModeEnabled;
twToggleBtn.classList.toggle("is-active",utilityModeEnabled);
twToggleBtn.setAttribute("aria-pressed",String(Boolean(utilityModeEnabled)));
updateMeta();
},
});
const responsiveScopeBar=el("div",{class:"rl-resp-scope-bar",style:{display:"none"}});
const toolbar=el("div",{class:"rl-insp-toolbar is-stacked"},[
forceWrap,
stateDiagEl,
responsiveScopeBar,
el("div",{class:"rl-insp-toolbar-row"},[envQuickBar,unitWrap]),
]);
const tabBtns={};
const tabsRow=el("div",{class:"rl-insp-tabs",role:"tablist"},[
makeTab("visual",t("tabVisual","Visual")),
makeTab("layout",t("tabLayout","Layout")),
makeTab("type",t("tabTypeFx","Type & FX")),
]);
function makeTab(id,title){
const btn=el("button",{
class:`rl-tab-btn${activeTab===id?" is-active":""}`,
type:"button",
role:"tab",
text:title,
onClick:()=>{
activeTab=id;
for(const[k,node]of Object.entries(tabBtns)){
node.classList.toggle("is-active",k===id);
}
renderBody();
},
});
tabBtns[id]=btn;
return btn;
}
const searchInput=el("input",{
class:"rl-input",
type:"search",
placeholder:t("searchProps","Filter properties (e.g. padding, radius, shadow)…"),
onInput:(ev)=>{
searchQuery=ev.target.value.trim().toLowerCase();
renderBody();
},
});
const searchRow=el("div",{class:"rl-search-row rl-search-row-split"},[searchInput,twToggleBtn]);
const body=el("div",{class:"rl-pop-body"});
const noteInput=el("input",{
class:"rl-input",
type:"text",
placeholder:t("styleNotePlaceholder","Optional note for agent…"),
style:{flex:"1"},
onInput:(ev)=>{
noteText=ev.target.value;
},
});
const utilityPreviewEl=el("div",{class:"rl-tw-diff-bar",style:{display:"none"}});
const confirmBtn=el("button",{
class:"rl-btn is-primary is-sm",
type:"button",
onClick:()=>{
const changes=livePatch.diff();
const edits=livePatch.editsObject();
const forcedStates=stateCtrl.getStates();
const pseudo=forcedStates.length===1?`:${forcedStates[0]}`:"";
const envSim=typeof getEnvSim==="function"?getEnvSim():null;
const simState=buildPinSimState({forcedStates,envSim});
const stateSummary=simState?formatSimStateSummary(simState):"";
const responsive=getActiveResponsive();
const computedUtility=utilityModeEnabled
?buildUtilityClassDiff(changes,targetClasses,{
rootPx,
viewportWidth:responsive?responsive.viewportWidth:null,
pseudo,
framework:utilityDetect.framework||"tailwind",
})
:null;
const rect=activeTarget.getBoundingClientRect();
const payload={
kind:"style",
tag:activeTarget?.tagName?activeTarget.tagName.toLowerCase():"",
target:activeTarget,
selector:cssPath(activeTarget),
pseudo,
label,
component:source?.component||null,
source,
simState,
viewportWidth:responsive?responsive.viewportWidth:null,
responsive:responsive||null,
utilityDiff:computedUtility&&computedUtility.hasUtilities?computedUtility:null,
comment:
noteText.trim()||
(changes.length
?t("styleAdjustedComment","Adjusted {n} style property(ies)",{n:changes.length})
:stateSummary
?t("styleStateNote","State inspection ({state})",{state:stateSummary})
:t("styleInspectionNote","Style inspection note")),
changes,
edits,
relX:0.92,
relY:0.14,
pageX:Math.round(rect.right+(window.scrollX||0)),
pageY:Math.round(rect.top+(window.scrollY||0)),
};
close(false);
if(onConfirm)onConfirm(payload);
},
},[svgIcon("check",13),el("span",{text:t("confirmPin","Confirm & Pin")})]);
const foot=el("div",{class:"rl-pop-foot",style:{flexDirection:"column",alignItems:"stretch",gap:"8px"}},[
utilityPreviewEl,
noteInput,
el("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center"}},[
el("button",{
class:"rl-btn is-ghost is-sm",
type:"button",
text:t("cancelRevert","Cancel & Revert"),
onClick:()=>{
close(true);
if(onCancel)onCancel();
},
}),
confirmBtn,
]),
]);
card.appendChild(head);
card.appendChild(toolbar);
card.appendChild(tabsRow);
card.appendChild(searchRow);
card.appendChild(body);
card.appendChild(foot);
root.appendChild(card);
function updateMeta(){
const changes=livePatch.diff();
const count=changes.length;
diffBadge.textContent=`${count} Δ`;
undoBtn.disabled=!history.canUndo();
redoBtn.disabled=!history.canRedo();
const responsive=getActiveResponsive();
if(responsive){
responsiveScopeBar.style.display="flex";
clear(responsiveScopeBar);
responsiveScopeBar.appendChild(
el("span",{class:"rl-resp-tag rl-mono",text:responsive.mediaQuery})
);
responsiveScopeBar.appendChild(
el("span",{
class:"rl-resp-note",
text:t("wbResponsiveHandoffTag","Responsive handoff active"),
})
);
}else{
responsiveScopeBar.style.display="none";
clear(responsiveScopeBar);
}
if(utilityModeEnabled&&count>0){
const forcedStates=stateCtrl.getStates();
const pseudo=forcedStates.length===1?`:${forcedStates[0]}`:"";
const uDiff=buildUtilityClassDiff(changes,targetClasses,{
rootPx,
viewportWidth:responsive?responsive.viewportWidth:null,
pseudo,
framework:utilityDetect.framework||"tailwind",
});
if(uDiff.hasUtilities){
utilityPreviewEl.style.display="flex";
clear(utilityPreviewEl);
utilityPreviewEl.appendChild(
el("div",{class:"rl-tw-diff-head"},[
el("span",{
class:"rl-tw-diff-label",
text:uDiff.framework==="unocss"?"UnoCSS diff":"Tailwind diff",
}),
responsive
?el("span",{class:"rl-tw-diff-mq rl-mono",text:responsive.mediaQuery})
:null,
])
);
const list=el("div",{class:"rl-tw-diff-items rl-mono"});
for(const rep of uDiff.replacements.slice(0,6)){
list.appendChild(
el("span",{class:"rl-tw-diff-entry",title:`${rep.from} → ${rep.to}`},[
el("span",{class:"rl-tw-old",text:rep.from}),
el("span",{class:"rl-tw-arrow",text:"→"}),
el("span",{class:"rl-tw-new",text:rep.to}),
])
);
}
for(const addCls of uDiff.added.slice(0,6)){
list.appendChild(
el("span",{class:"rl-tw-diff-entry",title:`+${addCls}`},[
el("span",{class:"rl-tw-new",text:`+${addCls}`}),
])
);
}
utilityPreviewEl.appendChild(list);
}else{
utilityPreviewEl.style.display="none";
clear(utilityPreviewEl);
}
}else{
utilityPreviewEl.style.display="none";
clear(utilityPreviewEl);
}
}
function applyProp(prop,val,commitHistory=true){
if(!livePatch)return;
livePatch.set(prop,val);
if(commitHistory)history.push(livePatch.snapshot());
updateMeta();
if(
prop==="color"||
prop==="background-color"||
prop==="opacity"||
prop==="font-size"||
prop==="font-weight"
){
notifyContrastListeners();
}
if(
prop==="display"||
prop==="flex-direction"||
prop==="flex-wrap"||
prop==="justify-content"||
prop==="align-items"||
prop==="justify-items"||
prop==="align-content"||
prop==="gap"||
prop==="row-gap"||
prop==="column-gap"||
prop==="grid-template-columns"||
prop==="grid-template-rows"||
prop.startsWith("padding")||
prop.startsWith("margin")||
prop==="width"||
prop==="height"
){
syncLayoutOverlay();
}
}
function isChanged(prop){
return livePatch.diff().some((d)=>d.prop===prop);
}
function currentEditOrComputed(prop){
const edits=livePatch.editsObject();
if(edits&&typeof edits[prop]==="string"&&edits[prop]){
return edits[prop];
}
return livePatch.getComputed(prop);
}
function displayLength(prop){
const edits=livePatch.editsObject();
if(edits&&typeof edits[prop]==="string"&&edits[prop].startsWith("var(")){
return edits[prop];
}
const raw=livePatch.getComputed(prop);
const p=parseNumeric(raw);
if(!p)return raw||"";
if(unit==="rem"&&p.unit==="px"){
return formatNumeric(pxToRem(p.num,rootPx),"rem");
}
if(unit==="px"&&p.unit==="rem"){
return formatNumeric(remToPx(p.num,rootPx),"px");
}
return formatNumeric(p.num,p.unit||unit);
}
function normalizeLengthInput(raw){
const s=String(raw||"").trim();
if(!s)return"";
if(s.startsWith("var("))return s;
if(/^-?\d+(\.\d+)?$/.test(s))return`${s}${unit}`;
return s;
}
function matchesSearch(...keywords){
if(!searchQuery)return true;
return keywords.some((k)=>String(k).toLowerCase().includes(searchQuery));
}
function createTokenSuggestionBar(prop,getValue,onPickToken,{limit=2}={}){
const wrap=el("div",{class:"rl-token-suggest",style:{display:"none"}});
function update(){
clear(wrap);
const val=getValue();
const res=suggestTokensForProp(prop,val,tokens,{rootPx,limit});
if(res.activeToken){
wrap.style.display="flex";
wrap.appendChild(
el("span",{
class:"rl-token-active-pill rl-mono",
title:res.activeToken.value?`${res.activeToken.name}: ${res.activeToken.value}`:res.activeToken.varRef,
text:`✓ ${res.activeToken.varRef}`,
})
);
return;
}
if(!res.suggestions.length){
wrap.style.display="none";
return;
}
wrap.style.display="flex";
for(const sug of res.suggestions){
const tok=sug.token;
const swatchDot=
tok.category==="color"
?el("span",{class:"rl-token-dot",style:{background:tok.value}})
:null;
const valHint=
tok.pxValue!==null?` (${Math.round(tok.pxValue)}px)`:"";
const btn=el("button",{
class:`rl-token-sug-btn rl-mono${sug.exact?" is-exact":""}`,
type:"button",
title:t("wbUseTokenHint","Replace hardcoded value with {token} ({val})",{
token:tok.varRef,
val:tok.value,
}),
onClick:()=>{
onPickToken(tok);
update();
},
},[
swatchDot,
el("span",{text:`${sug.deltaLabel} ${tok.varRef}${valHint}`}),
]);
wrap.appendChild(btn);
}
}
update();
return{node:wrap,update};
}
function buildLiveContrastCard(){
const sampleEl=el("div",{class:"rl-wcag-sample",text:"Aa"});
const ratioEl=el("span",{class:"rl-wcag-ratio rl-mono",text:"—"});
const sizeTagEl=el("span",{class:"rl-wcag-size",text:""});
const aaBadge=el("span",{class:"rl-wcag-badge",text:"AA"});
const aaaBadge=el("span",{class:"rl-wcag-badge",text:"AAA"});
const fixBtn=el("button",{
class:"rl-btn is-sm rl-wcag-fix-btn",
type:"button",
style:{display:"none"},
});
let currentInfo=null;
fixBtn.addEventListener("click",()=>{
if(!currentInfo)return;
const targetVal=currentInfo.tokenFix
?currentInfo.tokenFix.token.varRef
:currentInfo.fixAA?.after;
if(!targetVal)return;
applyProp("color",targetVal,true);
const ctrl=colorFieldControllers.get("color");
if(ctrl)ctrl.syncFromPatch();
if(onToast){
onToast(
t("wbContrastFixedToast","Contrast fixed → {val}",{val:targetVal})
);
}
});
const cardNode=el("div",{
class:"rl-wcag-card",
"aria-live":"polite",
},[
sampleEl,
el("div",{class:"rl-wcag-meta"},[
el("div",{class:"rl-wcag-row"},[
ratioEl,
aaBadge,
aaaBadge,
]),
sizeTagEl,
]),
fixBtn,
]);
const sync=(info)=>{
currentInfo=info;
if(!info){
cardNode.style.display="none";
return;
}
cardNode.style.display="flex";
sampleEl.style.color=info.fgHex;
sampleEl.style.background=info.bgHex;
sampleEl.style.fontWeight=String(info.fontWeight||600);
ratioEl.textContent=info.ratioText;
sizeTagEl.textContent=info.isLargeText
?t("wbContrastLargeMeta","Large text ({px}px) · AA ≥ 3.0",{px:Math.round(info.fontSizePx)})
:t("wbContrastNormalMeta","Normal ({px}px) · AA ≥ 4.5",{px:Math.round(info.fontSizePx)});
aaBadge.className=`rl-wcag-badge ${info.aaPass?"is-pass":"is-fail"}`;
aaBadge.textContent=info.aaPass?"AA ✓":"AA ✕";
aaaBadge.className=`rl-wcag-badge ${info.aaaPass?"is-pass":"is-dim"}`;
aaaBadge.textContent=info.aaaPass?"AAA ✓":"AAA";
if(!info.aaPass&&(info.tokenFix||info.fixAA)){
fixBtn.style.display="inline-flex";
fixBtn.textContent=t("wbFixContrastAA","Fix AA");
fixBtn.title=info.tokenFix
?`${t("wbFixWithToken","Fix AA ({tok})",{tok:info.tokenFix.token.name})} · ${info.tokenFix.ratio.toFixed(1)}:1`
:`${info.fixAA.after} (${info.fixAA.ratioAfter}:1)`;
}else{
fixBtn.style.display="none";
}
};
contrastListeners.push(sync);
sync(computeElementContrast());
return cardNode;
}
function buildCompactContrastPill(){
const pill=el("span",{class:"rl-wcag-pill rl-mono"});
const sync=(info)=>{
if(!info){
pill.style.display="none";
return;
}
pill.style.display="inline-flex";
pill.className=`rl-wcag-pill rl-mono ${info.aaaPass?"is-aaa":info.aaPass?"is-aa":"is-fail"}`;
pill.textContent=`${info.ratioText} · ${info.grade}`;
pill.title=t("wbContrastLiveTitle","Live WCAG contrast ({fg} on {bg})",{
fg:info.fgHex,
bg:info.bgHex,
});
};
contrastListeners.push(sync);
sync(computeElementContrast());
return pill;
}
function numericField(prop,title,step=1,opts={}){
const val=displayLength(prop);
const labelNode=el("label",{class:`rl-field-label${isChanged(prop)?" is-changed":""}`},[
el("span",{text:title}),
]);
const input=el("input",{
class:"rl-input rl-mono",
type:"text",
value:val,
});
const sugBar=createTokenSuggestionBar(
prop,
()=>input.value,
(tok)=>{
input.value=tok.varRef;
applyProp(prop,tok.varRef,true);
labelNode.classList.toggle("is-changed",isChanged(prop));
},
{limit:opts.suggestLimit??1}
);
input.addEventListener("input",()=>{
sugBar.update();
});
input.addEventListener("change",()=>{
const normalized=normalizeLengthInput(input.value);
applyProp(prop,normalized);
labelNode.classList.toggle("is-changed",isChanged(prop));
sugBar.update();
});
installScrub(
labelNode,
()=>{
const p=parseNumeric(input.value)||parseNumeric(livePatch.getComputed(prop));
return p?p.num:0;
},
(nextNum)=>{
const formatted=formatNumeric(nextNum,unit);
input.value=formatted;
applyProp(prop,formatted,false);
labelNode.classList.toggle("is-changed",isChanged(prop));
sugBar.update();
},
unit==="rem"?0.125:step
);
labelNode.addEventListener("pointerup",()=>history.push(livePatch.snapshot()));
let quickTokenRow=null;
if(opts.quickTokens&&opts.quickTokens.length>0){
quickTokenRow=el(
"div",
{class:"rl-quick-tokens"},
opts.quickTokens.slice(0,6).map((tok)=>
el("button",{
class:`rl-quick-tok-btn rl-mono${currentEditOrComputed(prop)===tok.varRef?" is-active":""}`,
type:"button",
title:`${tok.name}: ${tok.value}`,
text:tok.name.replace(/^--/,""),
onClick:()=>{
input.value=tok.varRef;
applyProp(prop,tok.varRef,true);
labelNode.classList.toggle("is-changed",isChanged(prop));
sugBar.update();
},
})
)
);
}
return el("div",{class:"rl-field"},[labelNode,input,sugBar.node,quickTokenRow]);
}
function colorField(prop,title){
const currentRaw=currentEditOrComputed(prop);
const computed=livePatch.getComputed(prop);
const parsed=parseColor(computed);
const hex=parsed?hexOf(parsed):"#000000";
const displayVal=currentRaw.startsWith("var(")?currentRaw:hex;
const labelNode=el("label",{class:`rl-field-label${isChanged(prop)?" is-changed":""}`},[
el("span",{text:title}),
]);
const swatch=el("input",{
class:"rl-swatch-input",
type:"color",
value:hex,
});
const textIn=el("input",{
class:"rl-input rl-mono",
type:"text",
value:displayVal,
});
const sugBar=createTokenSuggestionBar(
prop,
()=>textIn.value,
(tok)=>{
textIn.value=tok.varRef;
const pTok=parseColor(tok.value);
if(pTok)swatch.value=hexOf(pTok);
applyProp(prop,tok.varRef,true);
labelNode.classList.toggle("is-changed",isChanged(prop));
},
{limit:2}
);
swatch.addEventListener("input",()=>{
textIn.value=swatch.value;
applyProp(prop,swatch.value,false);
labelNode.classList.toggle("is-changed",isChanged(prop));
sugBar.update();
});
swatch.addEventListener("change",()=>history.push(livePatch.snapshot()));
textIn.addEventListener("input",()=>{
const v=textIn.value.trim();
const p=parseColor(v);
if(p){
swatch.value=hexOf(p);
applyProp(prop,v,false);
}else if(v.startsWith("var(")&&v.endsWith(")")){
applyProp(prop,v,false);
const compNow=parseColor(livePatch.getComputed(prop));
if(compNow)swatch.value=hexOf(compNow);
}
labelNode.classList.toggle("is-changed",isChanged(prop));
sugBar.update();
});
textIn.addEventListener("change",()=>{
const v=textIn.value.trim();
applyProp(prop,v,true);
const compNow=parseColor(livePatch.getComputed(prop));
if(compNow)swatch.value=hexOf(compNow);
labelNode.classList.toggle("is-changed",isChanged(prop));
sugBar.update();
});
colorFieldControllers.set(prop,{
syncFromPatch(){
const nextRaw=currentEditOrComputed(prop);
const nextComp=parseColor(livePatch.getComputed(prop));
const nextHex=nextComp?hexOf(nextComp):"#000000";
swatch.value=nextHex;
textIn.value=nextRaw.startsWith("var(")?nextRaw:nextHex;
labelNode.classList.toggle("is-changed",isChanged(prop));
sugBar.update();
},
});
const eyeBtn=
typeof window.EyeDropper==="function"
?el("button",{
class:"rl-icon-btn",
type:"button",
title:t("eyedropper","Pick a color from the page"),
onClick:async()=>{
try{
const picked=await new window.EyeDropper().open();
if(picked?.sRGBHex){
swatch.value=picked.sRGBHex;
textIn.value=picked.sRGBHex;
applyProp(prop,picked.sRGBHex);
labelNode.classList.toggle("is-changed",isChanged(prop));
sugBar.update();
}
}catch{
}
},
},[svgIcon("eyedropper",14)])
:null;
const tokenStrip=
tokens.colorTokens.length>0
?el(
"div",
{class:"rl-token-strip"},
tokens.colorTokens.slice(0,12).map((tok)=>
el("button",{
class:`rl-token-chip${currentRaw===tok.varRef?" is-active":""}`,
type:"button",
title:`${tok.name}: ${tok.value}`,
style:{background:tok.value},
onClick:()=>{
textIn.value=tok.varRef;
const pTok=parseColor(tok.value);
if(pTok)swatch.value=hexOf(pTok);
applyProp(prop,tok.varRef);
labelNode.classList.toggle("is-changed",isChanged(prop));
sugBar.update();
},
})
)
)
:null;
const showLiveContrast=prop==="color"||prop==="background-color";
let inlineContrastEl=null;
if(showLiveContrast){
const ratioSpan=el("span",{class:"rl-color-wcag-ratio rl-mono",text:"--"});
const gradeSpan=el("span",{class:"rl-color-wcag-grade rl-mono",text:""});
const quickFixBtn=el("button",{
class:"rl-color-wcag-fix",
type:"button",
text:"AA",
style:{display:"none"},
onClick:()=>{
const cur=computeElementContrast();
if(!cur||cur.aaPass)return;
const targetVal=cur.tokenFix?.token?.varRef||cur.fixAA?.hex;
if(!targetVal)return;
applyProp("color",targetVal,true);
const ctrl=colorFieldControllers.get("color");
if(ctrl)ctrl.syncFromPatch();
if(onToast){
onToast(
t("wbContrastFixed","Contrast fixed to {ratio}:1 ({val})",{
ratio:(cur.tokenFix?.ratio||cur.fixAA?.ratioAfter||4.5).toFixed(1),
val:targetVal,
})
);
}
},
});
inlineContrastEl=el("span",{class:"rl-color-wcag-inline"},[ratioSpan,gradeSpan,quickFixBtn]);
const updateInlineContrast=(info)=>{
if(!info){
inlineContrastEl.style.display="none";
return;
}
inlineContrastEl.style.display="inline-flex";
ratioSpan.textContent=`${info.ratio.toFixed(1)}:1`;
gradeSpan.textContent=info.aaaPass?"AAA":info.aaPass?(info.isLargeText?"AA Lg":"AA"):"Fail";
gradeSpan.className=`rl-color-wcag-grade rl-mono ${info.aaaPass?"is-aaa":info.aaPass?"is-aa":"is-fail"}`;
const canFix=!info.aaPass&&(info.tokenFix||info.fixAA);
quickFixBtn.style.display=canFix?"inline-flex":"none";
if(canFix){
const targetVal=info.tokenFix?.token?.varRef||info.fixAA?.hex;
quickFixBtn.title=t("wbFixContrastHint","Apply accessible color {val}",{val:targetVal});
}
};
contrastListeners.push(updateInlineContrast);
updateInlineContrast(computeElementContrast());
labelNode.appendChild(inlineContrastEl);
}
return el("div",{class:"rl-field"},[
labelNode,
el("div",{class:"rl-color-row"},[swatch,textIn,eyeBtn]),
sugBar.node,
tokenStrip,
]);
}
function selectField(prop,title,options,onAfterChange=null){
const curRaw=currentEditOrComputed(prop);
const curComp=livePatch.getComputed(prop);
const labelNode=el("label",{class:`rl-field-label${isChanged(prop)?" is-changed":""}`},[
el("span",{text:title}),
]);
const sel=el("select",{
class:"rl-select",
onChange:()=>{
applyProp(prop,sel.value);
labelNode.classList.toggle("is-changed",isChanged(prop));
if(onAfterChange)onAfterChange(sel.value);
},
});
for(const opt of options){
const val=typeof opt==="string"?opt:opt.value;
const text=typeof opt==="string"?opt:opt.label;
const o=el("option",{value:val,text});
if(val&&(curRaw===val||curComp.toLowerCase().includes(val.toLowerCase().split(",")[0].replace(/"/g,"")))){
o.selected=true;
}
sel.appendChild(o);
}
return el("div",{class:"rl-field"},[labelNode,sel]);
}
function buildVisualSections(){
const nodes=[];
if(livePatch.canEditText&&matchesSearch("text","copy","content","label")){
const textInput=el("input",{
class:"rl-input",
type:"text",
value:livePatch.getText()||"",
onInput:()=>{
livePatch.setText(textInput.value);
updateMeta();
},
onChange:()=>history.push(livePatch.snapshot()),
});
nodes.push(
el("div",{class:"rl-section"},[
el("div",{class:"rl-section-head",text:t("directText","Text Content")}),
textInput,
])
);
}
if(matchesSearch("color","background","fill","opacity","token","contrast","wcag")){
const opVal=Math.round((parseFloat(livePatch.getComputed("opacity"))||1)*100);
const opReadout=el("span",{class:"rl-mono",text:`${opVal}%`});
const opRange=el("input",{
class:"rl-range",
type:"range",
min:"0",
max:"100",
value:String(opVal),
onInput:()=>{
opReadout.textContent=`${opRange.value}%`;
applyProp("opacity",String(Number(opRange.value)/100),false);
},
onChange:()=>history.push(livePatch.snapshot()),
});
const tokenCountBadge=
tokens.all.length>0
?el("span",{
class:"rl-token-count rl-mono",
text:t("wbTokensDetected","{n} :root tokens",{n:tokens.all.length}),
})
:null;
nodes.push(
el("div",{class:"rl-section"},[
el("div",{class:"rl-section-head"},[
el("span",{text:t("surfaceColor","Color & Tokens")}),
tokenCountBadge,
]),
buildLiveContrastCard(),
colorField("color",t("prop.color","Text color")),
colorField("background-color",t("prop.background-color","Background")),
el("div",{class:"rl-field"},[
el("div",{class:"rl-field-label"},[el("span",{text:t("prop.opacity","Opacity")}),opReadout]),
el("div",{class:"rl-range-row"},[opRange]),
]),
])
);
}
if(matchesSearch("border","radius","corner","stroke","token")){
nodes.push(
el("div",{class:"rl-section"},[
el("div",{class:"rl-section-head",text:t("borderRadius","Border & Radius")}),
el("div",{class:"rl-grid-2"},[
numericField("border-radius",t("prop.border-radius","Border radius"),1,{
quickTokens:tokens.radiusTokens,
}),
numericField("border-width",t("prop.border-width","Border width")),
]),
el("div",{class:"rl-grid-2"},[
selectField("border-style",t("prop.border-style","Border style"),["none","solid","dashed","dotted"]),
colorField("border-color",t("prop.border-color","Border color")),
]),
])
);
}
if(matchesSearch("glass","glassmorphism","backdrop","blur","frosted","filter","saturate")){
const rawBackdrop=currentEditOrComputed("backdrop-filter")||livePatch.getComputed("-webkit-backdrop-filter");
const glass=parseBackdropFilter(rawBackdrop);
const commitGlass=(commitHistory=true)=>{
const val=serializeBackdropFilter(glass);
applyProp("backdrop-filter",val,commitHistory);
};
const glassPresetRow=el(
"div",
{class:"rl-quick-tokens"},
GLASSMORPHISM_PRESETS.map((preset)=>{
const isAct=
(preset.value==="none"&&!glass.enabled)||
(preset.value!=="none"&&serializeBackdropFilter(glass)===preset.value);
return el("button",{
class:`rl-quick-tok-btn rl-mono${isAct?" is-active":""}`,
type:"button",
title:`backdrop-filter: ${preset.value}`,
text:preset.label,
onClick:()=>{
applyProp("backdrop-filter",preset.value,true);
renderBody();
},
});
})
);
const mkGlassSlider=(key,lbl,min,max,unitSuffix)=>{
const valReadout=el("span",{class:"rl-mono",text:`${glass[key]}${unitSuffix}`});
const range=el("input",{
class:"rl-range",
type:"range",
min:String(min),
max:String(max),
value:String(glass[key]),
onInput:()=>{
glass.enabled=true;
glass[key]=Number(range.value);
valReadout.textContent=`${glass[key]}${unitSuffix}`;
commitGlass(false);
},
onChange:()=>{
history.push(livePatch.snapshot());
updateMeta();
},
});
return el("div",{class:"rl-field"},[
el("div",{class:"rl-field-label"},[el("span",{text:lbl}),valReadout]),
el("div",{class:"rl-range-row"},[range]),
]);
};
nodes.push(
el("div",{class:"rl-section"},[
el("div",{class:"rl-section-head"},[
el("span",{text:t("wbGlassmorphism","Glassmorphism")}),
el("span",{
class:"rl-mono rl-glass-status",
text:glass.enabled?`${glass.blur}px · ${glass.saturate}%`:t("toggleOff","Off"),
}),
]),
glassPresetRow,
mkGlassSlider("blur",t("wbGlassBlur","Backdrop blur"),0,40,"px"),
el("div",{class:"rl-grid-2"},[
mkGlassSlider("saturate",t("wbGlassSaturate","Saturate"),50,250,"%"),
mkGlassSlider("brightness",t("wbGlassBrightness","Brightness"),60,140,"%"),
]),
])
);
}
if(matchesSearch("shadow","elevation","glow","box-shadow","layer","inset","token")){
const curShadowRaw=currentEditOrComputed("box-shadow");
const layers=parseShadowLayers(curShadowRaw);
if(activeShadowLayerIdx>=layers.length)activeShadowLayerIdx=Math.max(0,layers.length-1);
const commitLayers=(commitHistory=true)=>{
applyProp("box-shadow",serializeShadowLayers(layers),commitHistory);
};
const addLayerBtn=el("button",{
class:"rl-btn is-sm",
type:"button",
text:"+ Layer",
disabled:layers.length>=5,
title:t("wbAddShadowLayer","Add another box-shadow layer"),
onClick:()=>{
if(layers.length>=5)return;
const nextDefault=
layers.length===0
?{enabled:true,inset:false,x:0,y:10,blur:24,spread:-6,color:"#0f172a",opacity:0.18}
:{enabled:true,inset:false,x:0,y:2,blur:6,spread:-1,color:"#0f172a",opacity:0.1};
layers.push(nextDefault);
activeShadowLayerIdx=layers.length-1;
commitLayers(true);
renderBody();
},
});
const presetRow=el(
"div",
{class:"rl-quick-tokens"},
SHADOW_LAYER_PRESETS.map((preset)=>
el("button",{
class:`rl-quick-tok-btn rl-mono${curShadowRaw===preset.value?" is-active":""}`,
type:"button",
title:preset.value,
text:preset.label,
onClick:()=>{
activeShadowLayerIdx=0;
applyProp("box-shadow",preset.value,true);
renderBody();
},
})
)
);
const shadowTokenRow=
tokens.shadowTokens.length>0
?el(
"div",
{class:"rl-quick-tokens"},
tokens.shadowTokens.slice(0,4).map((tok)=>
el("button",{
class:`rl-quick-tok-btn rl-mono${curShadowRaw===tok.varRef?" is-active":""}`,
type:"button",
title:`${tok.name}: ${tok.value}`,
text:tok.varRef,
onClick:()=>{
activeShadowLayerIdx=0;
applyProp("box-shadow",tok.varRef,true);
renderBody();
},
})
)
)
:null;
const shadowChildren=[
el("div",{class:"rl-section-head"},[
el("span",{text:t("elevationShadow","Elevation Shadow")}),
addLayerBtn,
]),
presetRow,
shadowTokenRow,
];
if(layers.length>0){
const activeLayer=layers[activeShadowLayerIdx]||layers[0];
const layerTabs=el(
"div",
{class:"rl-shadow-layers-bar"},
layers.map((layer,idx)=>
el("button",{
class:`rl-shadow-layer-tab rl-mono${idx===activeShadowLayerIdx?" is-active":""}${layer.enabled===false?" is-muted":""}`,
type:"button",
text:`${layer.inset?"in:":""}L${idx+1}`,
title:`Layer ${idx+1}: ${layer.x}px ${layer.y}px ${layer.blur}px ${layer.spread}px`,
onClick:()=>{
activeShadowLayerIdx=idx;
renderBody();
},
})
)
);
const layerActions=el("div",{class:"rl-shadow-layer-actions"},[
el("button",{
class:`rl-btn is-sm${activeLayer.inset?" is-primary":""}`,
type:"button",
text:"Inset",
onClick:()=>{
activeLayer.inset=!activeLayer.inset;
commitLayers(true);
renderBody();
},
}),
el("button",{
class:"rl-btn is-ghost is-sm",
type:"button",
text:t("remove","Remove"),
onClick:()=>{
layers.splice(activeShadowLayerIdx,1);
activeShadowLayerIdx=Math.max(0,activeShadowLayerIdx-1);
commitLayers(true);
renderBody();
},
}),
]);
const mkLayerNum=(key,lbl)=>{
const inp=el("input",{
class:"rl-input rl-mono",
type:"number",
value:String(activeLayer[key]),
onInput:()=>{
activeLayer.enabled=true;
activeLayer[key]=Number(inp.value)||0;
commitLayers(false);
},
onChange:()=>{
history.push(livePatch.snapshot());
updateMeta();
},
});
return el("div",{class:"rl-field"},[el("span",{class:"rl-field-label",text:lbl}),inp]);
};
const colSwatch=el("input",{
class:"rl-swatch-input",
type:"color",
value:activeLayer.color||"#0f172a",
onInput:()=>{
activeLayer.color=colSwatch.value;
commitLayers(false);
},
onChange:()=>{
history.push(livePatch.snapshot());
updateMeta();
},
});
const alphaPct=Math.round((Number(activeLayer.opacity)??0.2)*100);
const alphaReadout=el("span",{class:"rl-mono",text:`${alphaPct}%`});
const alphaRange=el("input",{
class:"rl-range",
type:"range",
min:"0",
max:"100",
value:String(alphaPct),
onInput:()=>{
activeLayer.opacity=Math.round(Number(alphaRange.value))/100;
alphaReadout.textContent=`${alphaRange.value}%`;
commitLayers(false);
},
onChange:()=>{
history.push(livePatch.snapshot());
updateMeta();
},
});
shadowChildren.push(
el("div",{class:"rl-shadow-layer-header"},[layerTabs,layerActions]),
el("div",{class:"rl-grid-2"},[
mkLayerNum("x",t("shadowSX","Offset X")),
mkLayerNum("y",t("shadowSY","Offset Y")),
]),
el("div",{class:"rl-grid-2"},[
mkLayerNum("blur",t("shadowBlur","Blur")),
mkLayerNum("spread",t("shadowSpread","Spread")),
]),
el("div",{class:"rl-shadow-color-row"},[
colSwatch,
el("div",{class:"rl-field",style:{flex:"1"}},[
el("div",{class:"rl-field-label"},[el("span",{text:t("prop.opacity","Opacity")}),alphaReadout]),
el("div",{class:"rl-range-row"},[alphaRange]),
]),
])
);
}
nodes.push(el("div",{class:"rl-section"},shadowChildren));
}
return nodes;
}
function buildLayoutSections(){
const nodes=[];
if(matchesSearch("display","flex","grid","gap","align","justify","position","z-index","overflow","tracks","columns")){
const curDisplay=String(livePatch.getComputed("display")||"block").toLowerCase();
const isFlex=isFlexDisplay(curDisplay);
const isGrid=isGridDisplay(curDisplay);
const hasTracks=isFlex||isGrid;
const tracksToggleBtn=hasTracks
?el("button",{
class:`rl-tracks-toggle${layoutOverlayEnabled?" is-active":""}`,
type:"button",
"aria-pressed":String(Boolean(layoutOverlayEnabled)),
title:t("wbToggleTracksTitle","Toggle live Flex / Grid tracks overlay on page"),
text:layoutOverlayEnabled
?t("wbTracksOn","Tracks ON")
:t("wbTracksOff","Tracks OFF"),
onClick:()=>{
layoutOverlayEnabled=!layoutOverlayEnabled;
syncLayoutOverlay();
renderBody();
},
})
:null;
const modeOpts=[
{val:"block",label:"Block"},
{val:"flex",label:"Flex"},
{val:"grid",label:"Grid"},
{val:"inline-flex",label:"In-Flex"},
{val:"none",label:"None"},
];
const modeSeg=el(
"div",
{class:"rl-seg-sm rl-layout-mode-seg"},
modeOpts.map((opt)=>
el("button",{
class:`rl-seg-btn${curDisplay===opt.val?" is-active":""}`,
type:"button",
text:opt.label,
onClick:()=>{
applyProp("display",opt.val,true);
if(isFlexDisplay(opt.val)||isGridDisplay(opt.val)){
layoutOverlayEnabled=true;
if(opt.val==="grid"&&(!livePatch.getComputed("grid-template-columns")||livePatch.getComputed("grid-template-columns")==="none")){
applyProp("grid-template-columns","repeat(2, minmax(0, 1fr))",true);
}
}
syncLayoutOverlay();
renderBody();
},
})
)
);
const studioChildren=[
el("div",{class:"rl-section-head"},[
el("span",{text:t("layoutFlow","Layout & Flow")}),
tracksToggleBtn,
]),
modeSeg,
];
const buildIconMatrix=(prop,title,items)=>{
const curVal=String(livePatch.getComputed(prop)||"").toLowerCase();
const row=el(
"div",
{class:"rl-align-matrix",role:"group","aria-label":title},
items.map((item)=>{
const active=curVal===item.val||(item.alias&&curVal===item.alias);
return el("button",{
class:`rl-align-btn${active?" is-active":""}`,
type:"button",
title:`${prop}: ${item.val}`,
"aria-label":`${title}: ${item.val}`,
"aria-pressed":String(Boolean(active)),
onClick:()=>{
applyProp(prop,item.val,true);
renderBody();
},
},[item.glyph?buildAlignGlyph(item.glyph):el("span",{class:"rl-mono",text:item.text})]);
})
);
return el("div",{class:"rl-field"},[
el("span",{class:`rl-field-label${isChanged(prop)?" is-changed":""}`,text:title}),
row,
]);
};
if(isFlex){
const curDir=String(livePatch.getComputed("flex-direction")||"row").toLowerCase();
const curWrap=String(livePatch.getComputed("flex-wrap")||"nowrap").toLowerCase();
const dirRow=el("div",{class:"rl-flex-dir-row"},[
el(
"div",
{class:"rl-seg-sm",style:{flex:"1",display:"grid",gridTemplateColumns:"repeat(4, 1fr)"}},
[
{val:"row",text:"→",title:"row"},
{val:"column",text:"↓",title:"column"},
{val:"row-reverse",text:"←",title:"row-reverse"},
{val:"column-reverse",text:"↑",title:"column-reverse"},
].map((d)=>
el("button",{
class:`rl-seg-btn rl-mono${curDir===d.val?" is-active":""}`,
type:"button",
title:`flex-direction: ${d.title}`,
text:d.text,
onClick:()=>{
applyProp("flex-direction",d.val,true);
renderBody();
},
})
)
),
el("button",{
class:`rl-btn is-sm${curWrap==="wrap"?" is-primary":""}`,
type:"button",
title:"flex-wrap: wrap / nowrap",
text:t("wbWrap","Wrap"),
onClick:()=>{
applyProp("flex-wrap",curWrap==="wrap"?"nowrap":"wrap",true);
renderBody();
},
}),
]);
studioChildren.push(
el("div",{class:"rl-field"},[
el("span",{class:`rl-field-label${isChanged("flex-direction")?" is-changed":""}`,text:t("wbFlexDirWrap","Direction & Wrap")}),
dirRow,
]),
el("div",{class:"rl-grid-2"},[
buildIconMatrix("justify-content",t("prop.justify-content","Justify"),[
{val:"flex-start",alias:"start",glyph:"j-start"},
{val:"center",glyph:"j-center"},
{val:"flex-end",alias:"end",glyph:"j-end"},
{val:"space-between",glyph:"j-between"},
{val:"space-around",glyph:"j-around"},
]),
buildIconMatrix("align-items",t("prop.align-items","Align"),[
{val:"flex-start",alias:"start",glyph:"a-start"},
{val:"center",glyph:"a-center"},
{val:"flex-end",alias:"end",glyph:"a-end"},
{val:"stretch",alias:"normal",glyph:"a-stretch"},
]),
]),
numericField("gap",t("prop.gap","Gap"),1,{quickTokens:tokens.spacingTokens})
);
}else if(isGrid){
const curColsComputed=livePatch.getComputed("grid-template-columns");
const curColsVal=currentEditOrComputed("grid-template-columns");
const parsedCols=parseComputedTrackSizes(curColsComputed);
const trackSummaryText=parsedCols.length
?`${parsedCols.length} cols: ${parsedCols.map((n)=>`${Math.round(n)}px`).join(" · ")}`
:curColsComputed||"none";
const gridModel=parseGridColumnTracks(curColsVal);
const commitGridModel=(nextModel,commitHistory=true,rerender=true)=>{
const cssVal=serializeGridColumnTracks(nextModel);
applyProp("grid-template-columns",cssVal,commitHistory);
if(rerender)renderBody();
};
const colsInput=el("input",{
class:"rl-input rl-mono",
type:"text",
value:curColsVal,
placeholder:"repeat(2, minmax(0, 1fr))",
onChange:()=>{
applyProp("grid-template-columns",colsInput.value.trim(),true);
renderBody();
},
});
const presetsRow=el(
"div",
{class:"rl-quick-tokens"},
GRID_COLUMN_PRESETS.map((preset)=>
el("button",{
class:`rl-quick-tok-btn rl-mono${curColsVal===preset.value?" is-active":""}`,
type:"button",
title:preset.value,
text:preset.label,
onClick:()=>{
activeGridTrackIdx=0;
applyProp("grid-template-columns",preset.value,true);
renderBody();
},
})
)
);
let visualGridBuilder=null;
if(gridModel.mode==="tracks"&&gridModel.tracks.length>0){
if(activeGridTrackIdx>=gridModel.tracks.length)activeGridTrackIdx=gridModel.tracks.length-1;
const selTrack=gridModel.tracks[activeGridTrackIdx]||gridModel.tracks[0];
const trackStrip=el(
"div",
{class:"rl-grid-visual-strip"},
[
...gridModel.tracks.map((tr,idx)=>{
const weight=tr.unit==="fr"?Math.max(0.35,Number(tr.value)||1):tr.unit==="px"?Math.max(0.4,(Number(tr.value)||120)/140):0.7;
const lbl=tr.unit==="auto"?"auto":`${tr.value}${tr.unit}`;
return el("button",{
class:`rl-grid-visual-col rl-mono${idx===activeGridTrackIdx?" is-active":""}`,
type:"button",
style:{flexGrow:String(Math.round(weight*100)/100)},
title:`Column ${idx+1}: ${lbl}`,
text:lbl,
onClick:()=>{
activeGridTrackIdx=idx;
renderBody();
},
});
}),
gridModel.tracks.length<8
?el("button",{
class:"rl-grid-visual-add rl-mono",
type:"button",
title:t("wbAddGridCol","Add column track"),
text:"+",
onClick:()=>{
gridModel.tracks.push({value:1,unit:"fr"});
activeGridTrackIdx=gridModel.tracks.length-1;
commitGridModel(gridModel,true,true);
},
})
:null,
]
);
const trackValInput=el("input",{
class:"rl-input rl-mono",
type:"number",
step:selTrack.unit==="fr"?"0.25":"10",
min:"0.25",
disabled:selTrack.unit==="auto",
value:selTrack.unit==="auto"?"":String(selTrack.value),
placeholder:"auto",
onInput:()=>{
const n=Number(trackValInput.value);
if(Number.isFinite(n)&&n>0){
selTrack.value=n;
commitGridModel(gridModel,false,false);
colsInput.value=serializeGridColumnTracks(gridModel);
}
},
onChange:()=>{
history.push(livePatch.snapshot());
updateMeta();
renderBody();
},
});
const trackUnitSelect=el(
"select",
{
class:"rl-select rl-mono",
onChange:()=>{
const nextU=trackUnitSelect.value;
selTrack.unit=nextU;
if(nextU==="fr"&&selTrack.value>10)selTrack.value=1;
if(nextU==="px"&&selTrack.value<20)selTrack.value=200;
if(nextU==="%"&&(selTrack.value<5||selTrack.value>100))selTrack.value=33;
commitGridModel(gridModel,true,true);
},
},
["fr","px","%","auto"].map((u)=>{
const o=el("option",{value:u,text:u});
if(selTrack.unit===u)o.selected=true;
return o;
})
);
const removeTrackBtn=el("button",{
class:"rl-btn is-ghost is-sm",
type:"button",
disabled:gridModel.tracks.length<=1,
title:t("wbRemoveGridCol","Remove selected column track"),
text:"×",
onClick:()=>{
if(gridModel.tracks.length<=1)return;
gridModel.tracks.splice(activeGridTrackIdx,1);
activeGridTrackIdx=Math.max(0,activeGridTrackIdx-1);
commitGridModel(gridModel,true,true);
},
});
visualGridBuilder=el("div",{class:"rl-grid-builder"},[
trackStrip,
el("div",{class:"rl-grid-track-editor"},[
el("span",{class:"rl-grid-track-tag rl-mono",text:`C${activeGridTrackIdx+1}`}),
trackValInput,
trackUnitSelect,
removeTrackBtn,
]),
]);
}else if(gridModel.mode==="auto-fit"||gridModel.mode==="auto-fill"){
const minReadout=el("span",{class:"rl-mono",text:`${gridModel.minWidth}px`});
const minRange=el("input",{
class:"rl-range",
type:"range",
min:"80",
max:"420",
step:"10",
value:String(gridModel.minWidth),
onInput:()=>{
gridModel.minWidth=Number(minRange.value)||220;
minReadout.textContent=`${gridModel.minWidth}px`;
commitGridModel(gridModel,false,false);
colsInput.value=serializeGridColumnTracks(gridModel);
},
onChange:()=>{
history.push(livePatch.snapshot());
updateMeta();
},
});
visualGridBuilder=el("div",{class:"rl-grid-builder"},[
el("div",{class:"rl-field-label"},[
el("span",{text:`${gridModel.mode} min width`}),
minReadout,
]),
el("div",{class:"rl-range-row"},[minRange]),
]);
}
studioChildren.push(
el("div",{class:"rl-field"},[
el("div",{class:"rl-field-label"},[
el("span",{text:t("wbGridColumns","Grid Columns")}),
el("span",{class:"rl-grid-track-readout rl-mono",text:trackSummaryText}),
]),
visualGridBuilder,
presetsRow,
colsInput,
]),
el("div",{class:"rl-grid-2"},[
numericField("column-gap",t("wbColGap","Column gap"),1,{suggestLimit:1}),
numericField("row-gap",t("wbRowGap","Row gap"),1,{suggestLimit:1}),
]),
tokens.spacingTokens.length>0
?el(
"div",
{class:"rl-quick-tokens"},
tokens.spacingTokens.slice(0,6).map((tok)=>
el("button",{
class:`rl-quick-tok-btn rl-mono${currentEditOrComputed("gap")===tok.varRef?" is-active":""}`,
type:"button",
title:`gap: ${tok.varRef} (${tok.value})`,
text:`gap ${tok.name.replace(/^--/,"")}`,
onClick:()=>{
applyProp("column-gap","",false);
applyProp("row-gap","",false);
applyProp("gap",tok.varRef,true);
renderBody();
},
})
)
)
:null,
el("div",{class:"rl-grid-2"},[
buildIconMatrix("justify-items",t("wbJustifyItems","Justify items"),[
{val:"start",glyph:"j-start"},
{val:"center",glyph:"j-center"},
{val:"end",glyph:"j-end"},
{val:"stretch",alias:"normal",glyph:"a-stretch"},
]),
buildIconMatrix("align-items",t("prop.align-items","Align items"),[
{val:"start",alias:"flex-start",glyph:"a-start"},
{val:"center",glyph:"a-center"},
{val:"end",alias:"flex-end",glyph:"a-end"},
{val:"stretch",alias:"normal",glyph:"a-stretch"},
]),
])
);
}
studioChildren.push(
el("div",{class:"rl-grid-3"},[
selectField("overflow",t("prop.overflow","Overflow"),["visible","hidden","auto","clip"]),
selectField("position",t("prop.position","Position"),["static","relative","absolute","fixed","sticky"]),
numericField("z-index",t("prop.z-index","Z-Index"),1),
])
);
nodes.push(el("div",{class:"rl-section"},studioChildren));
}
if(matchesSearch("margin","padding","box","spacing","model","token")){
const SIDES=["top","right","bottom","left"];
const rect=activeTarget.getBoundingClientRect();
const coreEl=el("div",{class:"rl-bm-core",text:`${roundPx(rect.width)}×${roundPx(rect.height)}`});
const sideInputs={margin:{},padding:{}};
const scrubStep=unit==="rem"?0.125:1;
let activeBmProp="padding-top";
const bmTokenSlot=createTokenSuggestionBar(
"padding-top",
()=>{
const[pref,side]=activeBmProp.split("-");
const inp=sideInputs[pref]?.[side];
return inp?normalizeLengthInput(inp.value):livePatch.getComputed(activeBmProp);
},
(tok)=>{
const[pref,side]=activeBmProp.split("-");
const allSides=pref==="margin"?linkMargin:linkPadding;
if(allSides){
for(const s of SIDES){
livePatch.set(`${pref}-${s}`,tok.varRef);
const peer=sideInputs[pref][s];
if(peer){
peer.value=tok.name.replace(/^--/,"");
peer.classList.add("is-changed");
}
}
history.push(livePatch.snapshot());
updateMeta();
syncLayoutOverlay();
}else{
applyProp(activeBmProp,tok.varRef,true);
const peer=sideInputs[pref]?.[side];
if(peer){
peer.value=tok.name.replace(/^--/,"");
peer.classList.add("is-changed");
}
}
refreshCoreDims();
},
{limit:2}
);
const refreshCoreDims=()=>{
if(!activeTarget)return;
const r=activeTarget.getBoundingClientRect();
coreEl.textContent=`${roundPx(r.width)}×${roundPx(r.height)}`;
};
const applyBoxValue=(prefix,side,nextNum,allSides,commitHistory)=>{
if(!livePatch)return;
activeBmProp=`${prefix}-${side}`;
const safeNum=prefix==="padding"?Math.max(0,nextNum):nextNum;
const formatted=formatNumeric(safeNum,unit);
const displayNum=String(safeNum);
if(allSides){
for(const s of SIDES){
const pName=`${prefix}-${s}`;
livePatch.set(pName,formatted);
const peer=sideInputs[prefix][s];
if(peer){
peer.value=displayNum;
peer.classList.toggle("is-changed",isChanged(pName));
}
}
if(commitHistory)history.push(livePatch.snapshot());
updateMeta();
syncLayoutOverlay();
}else{
const pName=`${prefix}-${side}`;
applyProp(pName,formatted,commitHistory);
const peer=sideInputs[prefix][side];
if(peer){
peer.value=displayNum;
peer.classList.toggle("is-changed",isChanged(pName));
}
}
refreshCoreDims();
bmTokenSlot.update();
};
const mkBmInput=(prefix,side,linked)=>{
const prop=`${prefix}-${side}`;
const rawEdit=currentEditOrComputed(prop);
const p=parseNumeric(livePatch.getComputed(prop));
const val=rawEdit.startsWith("var(")
?rawEdit
:String(p?(unit==="rem"?pxToRem(p.num,rootPx):roundPx(p.num)):0);
const inp=el("input",{
class:`rl-bm-input${isChanged(prop)?" is-changed":""}`,
type:"text",
value:val,
title:t("boxScrubHint","{prop} — drag left/right to scrub, click to type",{prop:t(`prop.${prop}`,prop)}),
"aria-label":t(`prop.${prop}`,prop),
onFocus:()=>{
activeBmProp=prop;
bmTokenSlot.update();
},
onInput:()=>{
activeBmProp=prop;
bmTokenSlot.update();
},
onChange:()=>{
activeBmProp=prop;
const parsed=parseNumeric(normalizeLengthInput(inp.value));
if(parsed){
applyBoxValue(prefix,side,parsed.num,linked(),true);
}else{
const normalized=normalizeLengthInput(inp.value);
if(linked()){
for(const s of SIDES)livePatch.set(`${prefix}-${s}`,normalized);
history.push(livePatch.snapshot());
updateMeta();
syncLayoutOverlay();
renderBody();
}else{
applyProp(prop,normalized);
inp.classList.toggle("is-changed",isChanged(prop));
refreshCoreDims();
}
}
bmTokenSlot.update();
},
});
installInputScrub(inp,{
getVal:()=>{
const parsed=parseNumeric(inp.value)||parseNumeric(livePatch.getComputed(prop));
return parsed?parsed.num:0;
},
setVal:(nextNum)=>applyBoxValue(prefix,side,nextNum,linked(),false),
onCommit:()=>{
if(!livePatch)return;
history.push(livePatch.snapshot());
updateMeta();
},
step:scrubStep,
min:prefix==="padding"?0:-Infinity,
});
sideInputs[prefix][side]=inp;
return inp;
};
const mLinkBtn=el("button",{
class:`rl-icon-btn${linkMargin?" is-active":""}`,
type:"button",
title:t("linkMarginSides","Link all margin sides"),
onClick:()=>{
linkMargin=!linkMargin;
renderBody();
},
},[svgIcon(linkMargin?"link":"unlink",13)]);
const pLinkBtn=el("button",{
class:`rl-icon-btn${linkPadding?" is-active":""}`,
type:"button",
title:t("linkPaddingSides","Link all padding sides"),
onClick:()=>{
linkPadding=!linkPadding;
renderBody();
},
},[svgIcon(linkPadding?"link":"unlink",13)]);
const marginTag=el("span",{
class:"rl-bm-tag is-scrubbable",
title:t("scrubMarginHint","Drag left/right to scrub all margin sides"),
text:`${t("marginQ","Margin")} (${unit})`,
});
installScrub(
marginTag,
()=>{
const p=parseNumeric(sideInputs.margin.top?.value);
return p?p.num:0;
},
(nextNum)=>applyBoxValue("margin","top",nextNum,true,false),
scrubStep,
()=>{
history.push(livePatch.snapshot());
updateMeta();
}
);
const paddingTag=el("span",{
class:"rl-bm-tag is-scrubbable",
title:t("scrubPaddingHint","Drag left/right to scrub all padding sides"),
text:`${t("paddingQ","Padding")} (${unit})`,
});
installScrub(
paddingTag,
()=>{
const p=parseNumeric(sideInputs.padding.top?.value);
return p?p.num:0;
},
(nextNum)=>applyBoxValue("padding","top",Math.max(0,nextNum),true,false),
scrubStep,
()=>{
history.push(livePatch.snapshot());
updateMeta();
}
);
const diagram=el("div",{class:"rl-boxmodel"},[
el("div",{style:{width:"100%",display:"flex",justifyContent:"space-between",alignItems:"center"}},[
marginTag,
mLinkBtn,
]),
mkBmInput("margin","top",()=>linkMargin),
el("div",{class:"rl-bm-mid"},[
mkBmInput("margin","left",()=>linkMargin),
el("div",{class:"rl-bm-pad-frame"},[
el("div",{style:{width:"100%",display:"flex",justifyContent:"space-between",alignItems:"center"}},[
paddingTag,
pLinkBtn,
]),
mkBmInput("padding","top",()=>linkPadding),
el("div",{class:"rl-bm-mid"},[
mkBmInput("padding","left",()=>linkPadding),
coreEl,
mkBmInput("padding","right",()=>linkPadding),
]),
mkBmInput("padding","bottom",()=>linkPadding),
]),
mkBmInput("margin","right",()=>linkMargin),
]),
mkBmInput("margin","bottom",()=>linkMargin),
]);
bmTokenSlot.update();
nodes.push(
el("div",{class:"rl-section"},[
el("div",{class:"rl-section-head",text:t("visualBoxModel","Interactive Box Model")}),
diagram,
bmTokenSlot.node,
])
);
}
if(matchesSearch("width","height","size","min","max")){
nodes.push(
el("div",{class:"rl-section"},[
el("div",{class:"rl-section-head",text:t("dimensions","Dimensions")}),
el("div",{class:"rl-grid-2"},[
numericField("width",t("prop.width","Width")),
numericField("height",t("prop.height","Height")),
numericField("min-width",t("prop.min-width","Min width")),
numericField("max-width",t("prop.max-width","Max width")),
]),
])
);
}
return nodes;
}
function buildTypeFxSections(){
const nodes=[];
if(matchesSearch("font","type","size","weight","line","letter","align","case","typography","contrast","wcag")){
const curAlign=livePatch.getComputed("text-align");
const alignSeg=el("div",{class:"rl-seg-sm",style:{width:"100%",display:"grid",gridTemplateColumns:"repeat(4, 1fr)"}});
const alignBtns=[];
const alignDefs=[
{val:"left",key:"alignL",fb:"L",titleKey:"alignLeft",titleFb:"Align left"},
{val:"center",key:"alignC",fb:"C",titleKey:"alignCenter",titleFb:"Align center"},
{val:"right",key:"alignR",fb:"R",titleKey:"alignRight",titleFb:"Align right"},
{val:"justify",key:"alignJ",fb:"J",titleKey:"alignJustify",titleFb:"Align justify"},
];
for(const a of alignDefs){
const b=el("button",{
class:`rl-seg-btn${curAlign===a.val?" is-active":""}`,
type:"button",
text:t(a.key,a.fb),
title:t(a.titleKey,a.titleFb),
onClick:()=>{
applyProp("text-align",a.val);
alignBtns.forEach((x)=>x.classList.toggle("is-active",x===b));
},
});
alignBtns.push(b);
alignSeg.appendChild(b);
}
const fontOptions=[
...tokens.fontFamilyTokens.map((tok)=>({
label:`${tok.name} (${tok.value.split(",")[0].replace(/['"]/g,"").trim()})`,
value:tok.varRef,
})),
...FONT_OPTIONS,
];
const fontSug=createTokenSuggestionBar(
"font-family",
()=>currentEditOrComputed("font-family"),
(tok)=>{
applyProp("font-family",tok.varRef,true);
renderBody();
},
{limit:1}
);
nodes.push(
el("div",{class:"rl-section"},[
el("div",{class:"rl-section-head"},[
el("span",{text:t("typography","Typography")}),
buildCompactContrastPill(),
]),
selectField("font-family",t("prop.font-family","Font"),fontOptions,()=>fontSug.update()),
fontSug.node,
el("div",{class:"rl-grid-2"},[
numericField("font-size",t("prop.font-size","Font size"),1,{
quickTokens:tokens.fontSizeTokens,
}),
selectField("font-weight",t("prop.font-weight","Weight"),["300","400","500","600","700","800"]),
numericField("line-height",t("prop.line-height","Line height")),
numericField("letter-spacing",t("prop.letter-spacing","Letter spacing")),
]),
el("div",{class:"rl-grid-2"},[
el("div",{class:"rl-field"},[el("span",{class:"rl-field-label",text:t("prop.text-align","Alignment")}),alignSeg]),
selectField("text-transform",t("prop.text-transform","Case"),["none","uppercase","lowercase","capitalize"]),
]),
])
);
}
if(matchesSearch("transform","rotate","scale","translate","move","fx")){
const tr=parseSimpleTransform(livePatch.getComputed("transform"));
const commitTr=()=>applyProp("transform",serializeSimpleTransform(tr));
const mkTr=(key,lbl,step=1)=>{
const inp=el("input",{
class:"rl-input rl-mono",
type:"number",
step:String(step),
value:String(tr[key]),
onInput:()=>{
tr[key]=Number(inp.value)||0;
commitTr();
},
});
return el("div",{class:"rl-field"},[el("span",{class:"rl-field-label",text:lbl}),inp]);
};
nodes.push(
el("div",{class:"rl-section"},[
el("div",{class:"rl-section-head"},[
el("span",{text:t("transformFx","Transform FX")}),
el("button",{
class:"rl-btn is-ghost is-sm",
type:"button",
text:t("reset","Reset"),
onClick:()=>{
tr.tx=0;
tr.ty=0;
tr.rotate=0;
tr.scale=1;
commitTr();
renderBody();
},
}),
]),
el("div",{class:"rl-grid-2"},[
mkTr("tx",`${t("tfTX","Move X")} (px)`,1),
mkTr("ty",`${t("tfTY","Move Y")} (px)`,1),
mkTr("rotate",`${t("tfRot","Rotate")} (deg)`,1),
mkTr("scale",t("tfScale","Scale"),0.05),
]),
])
);
}
return nodes;
}
function renderBody(){
clear(body);
contrastListeners=[];
colorFieldControllers=new Map();
let sections=[];
if(searchQuery){
sections=[...buildVisualSections(),...buildLayoutSections(),...buildTypeFxSections()];
}else if(activeTab==="visual"){
sections=buildVisualSections();
}else if(activeTab==="layout"){
sections=buildLayoutSections();
}else{
sections=buildTypeFxSections();
}
if(!sections.length){
body.appendChild(
el("div",{class:"rl-empty-state"},[
el("div",{text:t("noPropMatches","No matching CSS properties")}),
])
);
return;
}
for(const s of sections)body.appendChild(s);
}
refreshMetaFn=()=>{
updateMeta();
syncLayoutOverlay();
};
renderBody();
updateMeta();
syncLayoutOverlay();
const panelH=Math.min(580,Math.max(420,window.innerHeight-124));
const pos=placePopover(
target.getBoundingClientRect(),
{width:396,height:panelH},
{width:window.innerWidth,height:Math.max(420,window.innerHeight-108)}
);
card.style.left=`${Math.round(pos.left)}px`;
card.style.top=`${Math.round(Math.max(12,Math.min(pos.top,window.innerHeight-112-panelH)))}px`;
cleanupDrag=makeDraggable(card,head);
}
return{
open,
close,
refreshContext(){
if(refreshMetaFn)refreshMetaFn();
},
isOpen:()=>Boolean(card),
};
}
exports.createStyleInspector=createStyleInspector;
};
const __rt=globalThis.__LR_RUNTIME__;
if(__rt&&typeof __rt.register==="function"){
__rt.register("style",__mods,{css:".rl-insp-toolbar{flex-shrink:0;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 14px;border-bottom:1px solid var(--rl-border);background:var(--rl-recessed)}.rl-insp-tabs{flex-shrink:0;display:grid;grid-template-columns:repeat(3,1fr);gap:4px;padding:6px 14px;border-bottom:1px solid var(--rl-border)}.rl-tab-btn{height:30px;border-radius:8px;font-size:12px;font-weight:600;color:var(--rl-text-dim);display:inline-flex;align-items:center;justify-content:center;gap:5px;transition:background 140ms var(--rl-ease),color 140ms var(--rl-ease)}.rl-tab-btn:hover{color:var(--rl-text);background:var(--rl-surface)}.rl-tab-btn.is-active{background:var(--rl-surface-hover);color:var(--rl-text);box-shadow:inset 0 0 0 1px var(--rl-border-strong)}.rl-search-row{flex-shrink:0;padding:8px 14px 0}.rl-input,.rl-select{width:100%;height:30px;padding:0 9px;border-radius:7px;background:var(--rl-recessed);border:1px solid var(--rl-border);color:var(--rl-text);font-size:12px;outline:none;transition:border-color 130ms var(--rl-ease)}.rl-input:focus,.rl-select:focus{border-color:var(--rl-ink)}.rl-section{flex-shrink:0;display:flex;flex-direction:column;gap:8px;padding:10px 11px;border-radius:10px;background:var(--rl-surface);border:1px solid var(--rl-border)}.rl-section-head{display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--rl-text-dim)}.rl-grid-2{display:grid;grid-template-columns:1fr 1fr;gap:8px}.rl-grid-3{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.rl-field{display:flex;flex-direction:column;gap:4px;min-width:0}.rl-field-label{display:flex;align-items:center;justify-content:space-between;font-size:11px;color:var(--rl-text-dim);cursor:ew-resize;user-select:none}.rl-field-label.is-changed{color:var(--rl-ink);font-weight:600}.rl-color-row{display:flex;align-items:center;gap:6px}.rl-swatch-input{width:30px;height:30px;padding:2px;border-radius:7px;border:1px solid var(--rl-border-strong);background:var(--rl-recessed);cursor:pointer;flex-shrink:0}.rl-token-strip{display:flex;flex-wrap:wrap;gap:5px;margin-top:2px}.rl-token-chip{width:20px;height:20px;border-radius:5px;border:1.5px solid rgba(255,255,255,0.25);transition:transform 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-token-chip:hover{transform:scale(1.18);border-color:var(--rl-text)}.rl-boxmodel{position:relative;border-radius:10px;padding:10px 12px 12px;background:rgba(245,158,11,0.1);border:1px dashed rgba(245,158,11,0.55);display:flex;flex-direction:column;align-items:center;gap:6px}.rl-bm-tag{align-self:flex-start;font-family:var(--rl-font-mono);font-size:9.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--rl-amber)}.rl-bm-tag.is-scrubbable{cursor:ew-resize;user-select:none}.rl-bm-pad-frame{width:100%;border-radius:8px;padding:8px 10px 10px;background:rgba(34,197,94,0.1);border:1px solid rgba(34,197,94,0.5);display:flex;flex-direction:column;align-items:center;gap:6px}.rl-bm-pad-frame .rl-bm-tag{color:var(--rl-emerald)}.rl-bm-mid{width:100%;display:grid;grid-template-columns:52px 1fr 52px;align-items:center;gap:6px}.rl-bm-core{height:34px;border-radius:6px;background:var(--rl-recessed);border:1px solid var(--rl-border-strong);display:grid;place-items:center;font-family:var(--rl-font-mono);font-size:11px;font-weight:600;color:var(--rl-sky);font-variant-numeric:tabular-nums}.rl-bm-input{width:52px;height:24px;padding:0 4px;border-radius:5px;background:var(--rl-bg-solid);border:1px solid var(--rl-border-strong);text-align:center;font-family:var(--rl-font-mono);font-size:11px;font-variant-numeric:tabular-nums;color:var(--rl-text);outline:none;cursor:ew-resize;user-select:none;transition:border-color 120ms var(--rl-ease),background 120ms var(--rl-ease),box-shadow 120ms var(--rl-ease)}.rl-bm-input:hover{border-color:var(--rl-ink);background:var(--rl-surface-hover)}.rl-bm-input:focus{border-color:var(--rl-ink);cursor:text;user-select:text}.rl-bm-input.is-scrubbing{border-color:var(--rl-ink);background:var(--rl-ink-soft);color:var(--rl-ink);box-shadow:0 0 0 2px rgba(225,29,46,0.22);cursor:ew-resize}.rl-bm-input.is-changed{border-color:var(--rl-ink);color:var(--rl-ink);font-weight:600}.rl-diff-badge{font-family:var(--rl-font-mono);font-size:11px;font-weight:700;color:var(--rl-ink)}.rl-insp-toolbar.is-stacked{flex-direction:column;align-items:stretch;gap:6px}.rl-insp-toolbar-row{display:flex;align-items:center;justify-content:space-between;gap:6px}.rl-state-seg{width:100%;min-width:0;display:flex;align-items:center;justify-content:space-between;gap:2px}.rl-state-seg .rl-seg-btn{flex:1 1 auto;padding:0 5px;font-size:10.5px;font-family:var(--rl-font-mono);white-space:nowrap}.rl-state-diag{display:flex;align-items:center;flex-wrap:wrap;gap:5px;font-size:11px;color:var(--rl-text-dim);padding:2px 2px 0}.rl-state-ok{color:var(--rl-emerald,#22c55e);font-weight:600}.rl-state-warn{color:var(--rl-amber,#f59e0b);font-weight:600}.rl-env-quick-bar{flex:1;min-width:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}.rl-env-pill-btn{height:24px;padding:0 7px;border-radius:6px;border:1px solid var(--rl-border);background:var(--rl-surface);color:var(--rl-text-dim);font-family:var(--rl-font-mono);font-size:10.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-env-pill-btn:hover{background:var(--rl-surface-hover);color:var(--rl-text)}.rl-env-pill-btn.is-active{background:var(--rl-ink-soft);border-color:var(--rl-ink);color:var(--rl-ink)}.rl-layout-overlay{position:fixed;inset:0;pointer-events:none;z-index:19}.rl-lo-frame{position:fixed;top:0;left:0;pointer-events:none;border-radius:3px}.rl-lo-frame.is-grid{border:1.5px solid #a855f7;box-shadow:inset 0 0 0 1px rgba(168,85,247,0.25)}.rl-lo-frame.is-flex{border:1.5px solid #0ea5e9;box-shadow:inset 0 0 0 1px rgba(14,165,233,0.25)}.rl-lo-track{position:fixed;top:0;left:0;pointer-events:none}.rl-lo-track.is-col{border:1px dashed rgba(168,85,247,0.65);background:rgba(168,85,247,0.045)}.rl-lo-track.is-row{border-top:1px dashed rgba(168,85,247,0.42);border-bottom:1px dashed rgba(168,85,247,0.42)}.rl-lo-track-badge{position:absolute;font-family:var(--rl-font-mono);font-size:9.5px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1;padding:2px 5px;border-radius:4px;white-space:nowrap;pointer-events:none}.rl-lo-track-badge.is-col{top:3px;left:4px;background:rgba(126,34,206,0.92);color:#ffffff}.rl-lo-track-badge.is-row{bottom:3px;left:4px;background:rgba(88,28,135,0.88);color:#f3e8ff}.rl-lo-gap{position:fixed;top:0;left:0;pointer-events:none;display:grid;place-items:center;font-family:var(--rl-font-mono);font-size:9.5px;font-weight:700;font-variant-numeric:tabular-nums}.rl-lo-gap.is-grid{background:repeating-linear-gradient(-45deg,rgba(168,85,247,0.24),rgba(168,85,247,0.24) 4px,rgba(168,85,247,0.08) 4px,rgba(168,85,247,0.08) 8px);color:#f3e8ff;text-shadow:0 1px 2px rgba(0,0,0,0.65)}.rl-lo-gap.is-flex{background:repeating-linear-gradient(-45deg,rgba(14,165,233,0.24),rgba(14,165,233,0.24) 4px,rgba(14,165,233,0.07) 4px,rgba(14,165,233,0.07) 8px);color:#e0f2fe;text-shadow:0 1px 2px rgba(0,0,0,0.65)}.rl-lo-flex-item{position:fixed;top:0;left:0;pointer-events:none;border:1px dashed rgba(14,165,233,0.55);background:rgba(14,165,233,0.05);border-radius:3px}.rl-lo-axis-line{position:fixed;top:0;left:0;pointer-events:none}.rl-lo-axis-line.is-h{border-top:1.5px dashed rgba(56,189,248,0.85)}.rl-lo-axis-line.is-v{border-left:1.5px dashed rgba(56,189,248,0.85)}.rl-lo-summary{position:fixed;top:0;left:0;pointer-events:none;padding:3px 7px;border-radius:5px;font-family:var(--rl-font-mono);font-size:10px;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:0.02em;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.35)}.rl-lo-summary.is-grid{background:#7e22ce;color:#ffffff}.rl-lo-summary.is-flex{background:#0369a1;color:#ffffff}.rl-token-count{font-size:10px;font-weight:600;color:var(--rl-text-muted);text-transform:none;letter-spacing:0}.rl-token-chip.is-active{border-color:var(--rl-ink);box-shadow:0 0 0 2px var(--rl-ink-soft)}.rl-token-suggest{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-top:2px}.rl-token-sug-btn{display:inline-flex;align-items:center;gap:5px;max-width:100%;padding:2px 7px;border-radius:6px;font-size:10.5px;font-weight:600;color:var(--rl-sky);background:var(--rl-sky-soft);border:1px solid color-mix(in srgb,var(--rl-sky) 35%,transparent);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background 120ms var(--rl-ease),border-color 120ms var(--rl-ease),transform 100ms var(--rl-ease)}.rl-token-sug-btn:hover{background:color-mix(in srgb,var(--rl-sky) 26%,transparent);border-color:var(--rl-sky)}.rl-token-sug-btn.is-exact{color:var(--rl-emerald);background:var(--rl-emerald-soft);border-color:color-mix(in srgb,var(--rl-emerald) 38%,transparent)}.rl-token-sug-btn.is-exact:hover{background:color-mix(in srgb,var(--rl-emerald) 24%,transparent);border-color:var(--rl-emerald)}.rl-token-dot{width:9px;height:9px;border-radius:3px;border:1px solid rgba(255,255,255,0.35);flex-shrink:0}.rl-token-active-pill{display:inline-flex;align-items:center;padding:2px 7px;border-radius:6px;font-size:10.5px;font-weight:600;color:var(--rl-emerald);background:var(--rl-emerald-soft);border:1px solid color-mix(in srgb,var(--rl-emerald) 32%,transparent);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rl-quick-tokens{display:flex;flex-wrap:wrap;gap:4px;margin-top:2px}.rl-quick-tok-btn{padding:2px 6px;border-radius:5px;font-size:10px;font-weight:600;color:var(--rl-text-dim);background:var(--rl-recessed);border:1px solid var(--rl-border);transition:border-color 120ms var(--rl-ease),color 120ms var(--rl-ease),background 120ms var(--rl-ease)}.rl-quick-tok-btn:hover{color:var(--rl-text);border-color:var(--rl-border-strong);background:var(--rl-surface-hover)}.rl-quick-tok-btn.is-active{color:var(--rl-ink);border-color:var(--rl-ink);background:var(--rl-ink-soft)}.rl-wcag-card{display:flex;align-items:center;gap:9px;padding:7px 9px;border-radius:9px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-wcag-sample{width:34px;height:30px;border-radius:7px;border:1px solid var(--rl-border-strong);display:grid;place-items:center;font-size:13px;font-weight:700;letter-spacing:-0.02em;flex-shrink:0}.rl-wcag-meta{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}.rl-wcag-row{display:flex;align-items:center;gap:5px;flex-wrap:wrap}.rl-wcag-ratio{font-size:12px;font-weight:700;color:var(--rl-text)}.rl-wcag-size{font-size:10.5px;color:var(--rl-text-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-wcag-badge{padding:1px 5px;border-radius:5px;font-family:var(--rl-font-mono);font-size:10px;font-weight:700;line-height:1.4}.rl-wcag-badge.is-pass{background:var(--rl-emerald-soft);color:var(--rl-emerald)}.rl-wcag-badge.is-fail{background:rgba(244,63,94,0.18);color:var(--rl-danger)}.rl-wcag-badge.is-dim{background:var(--rl-surface-hover);color:var(--rl-text-muted)}.rl-wcag-fix-btn{flex-shrink:0;white-space:nowrap;padding:0 9px;background:var(--rl-ink-soft);border-color:color-mix(in srgb,var(--rl-ink) 45%,transparent);color:var(--rl-ink)}.rl-wcag-fix-btn:hover{background:var(--rl-ink);color:var(--rl-ink-fg)}.rl-wcag-pill{display:inline-flex;align-items:center;padding:1px 6px;border-radius:5px;font-size:10px;font-weight:700;text-transform:none;letter-spacing:0}.rl-wcag-pill.is-aaa,.rl-wcag-pill.is-aa{background:var(--rl-emerald-soft);color:var(--rl-emerald)}.rl-wcag-pill.is-fail{background:rgba(244,63,94,0.18);color:var(--rl-danger)}.rl-tracks-toggle{padding:2px 7px;border-radius:6px;font-family:var(--rl-font-mono);font-size:10px;font-weight:700;text-transform:none;letter-spacing:0;background:var(--rl-recessed);border:1px solid var(--rl-border);color:var(--rl-text-dim);transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-tracks-toggle:hover{color:var(--rl-text);border-color:var(--rl-border-strong)}.rl-tracks-toggle.is-active{background:var(--rl-sky-soft);border-color:color-mix(in srgb,var(--rl-sky) 55%,transparent);color:var(--rl-sky)}.rl-layout-mode-seg{width:100%;display:grid;grid-template-columns:repeat(5,1fr)}.rl-flex-dir-row{display:flex;align-items:center;gap:6px}.rl-align-matrix{display:flex;align-items:center;gap:2px;padding:2px;border-radius:8px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-align-btn{flex:1;height:26px;border-radius:6px;display:grid;place-items:center;color:var(--rl-text-dim);transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease)}.rl-align-btn:hover{background:var(--rl-surface-hover);color:var(--rl-text)}.rl-align-btn.is-active{background:var(--rl-ink-soft);color:var(--rl-ink);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--rl-ink) 45%,transparent)}.rl-grid-track-readout{font-size:10px;color:var(--rl-sky);max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}.rl-search-row-split{display:flex;align-items:center;gap:6px}.rl-search-row-split .rl-input{flex:1;min-width:0}.rl-tw-toggle{flex-shrink:0;height:28px;padding:0 9px;white-space:nowrap}.rl-resp-scope-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 8px;border-radius:7px;background:var(--rl-sky-soft);border:1px solid color-mix(in srgb,var(--rl-sky) 35%,transparent);font-size:11px}.rl-resp-tag{color:var(--rl-sky);font-weight:700;font-variant-numeric:tabular-nums}.rl-resp-note{color:var(--rl-text-dim);font-size:10px}.rl-tw-diff-bar{display:flex;flex-direction:column;gap:4px;padding:6px 9px;border-radius:8px;background:var(--rl-recessed);border:1px solid var(--rl-border);max-height:76px;overflow-y:auto}.rl-tw-diff-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;color:var(--rl-text-dim);text-transform:uppercase;letter-spacing:0.04em;font-weight:600}.rl-tw-diff-mq{color:var(--rl-sky);text-transform:none;letter-spacing:0;font-variant-numeric:tabular-nums}.rl-tw-diff-items{display:flex;flex-wrap:wrap;gap:3px 8px;font-size:11px;line-height:1.45;font-variant-numeric:tabular-nums;min-width:0}.rl-tw-diff-entry{display:inline-flex;align-items:center;gap:3px;max-width:100%;min-width:0}.rl-tw-old{color:var(--rl-text-muted);text-decoration:line-through;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rl-tw-arrow{color:var(--rl-text-dim);flex-shrink:0}.rl-tw-new{color:var(--rl-emerald);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rl-color-wcag-inline{margin-left:auto;display:inline-flex;align-items:center;gap:4px;font-variant-numeric:tabular-nums}.rl-color-wcag-ratio{font-size:10px;color:var(--rl-text);font-weight:700}.rl-color-wcag-grade{padding:1px 4px;border-radius:4px;font-size:9px;font-weight:700;line-height:1.3}.rl-color-wcag-grade.is-aaa,.rl-color-wcag-grade.is-aa{background:var(--rl-emerald-soft);color:var(--rl-emerald)}.rl-color-wcag-grade.is-fail{background:rgba(244,63,94,0.18);color:var(--rl-danger)}.rl-color-wcag-fix{padding:1px 5px;border-radius:4px;font-family:var(--rl-font-mono);font-size:9px;font-weight:700;background:var(--rl-ink-soft);border:1px solid color-mix(in srgb,var(--rl-ink) 45%,transparent);color:var(--rl-ink);cursor:pointer}.rl-color-wcag-fix:hover{background:var(--rl-ink);color:var(--rl-ink-fg)}.rl-glass-status{font-size:10px;color:var(--rl-text-dim);font-variant-numeric:tabular-nums}.rl-shadow-layer-header{display:flex;align-items:center;justify-content:space-between;gap:6px}.rl-shadow-layers-bar{display:flex;align-items:center;gap:4px;flex-wrap:wrap}.rl-shadow-layer-tab{padding:3px 7px;border-radius:6px;font-size:10px;font-weight:700;background:var(--rl-recessed);border:1px solid var(--rl-border);color:var(--rl-text-dim);cursor:pointer}.rl-shadow-layer-tab.is-active{background:var(--rl-ink-soft);border-color:color-mix(in srgb,var(--rl-ink) 50%,transparent);color:var(--rl-ink)}.rl-shadow-layer-tab.is-muted{opacity:0.45}.rl-shadow-layer-actions{display:inline-flex;align-items:center;gap:4px}.rl-shadow-color-row{display:flex;align-items:center;gap:8px}.rl-grid-builder{display:flex;flex-direction:column;gap:6px}.rl-grid-visual-strip{display:flex;align-items:stretch;gap:4px;padding:4px;border-radius:8px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-grid-visual-col{min-width:34px;height:28px;padding:0 5px;border-radius:5px;font-size:10px;font-weight:600;font-variant-numeric:tabular-nums;background:var(--rl-surface);border:1px solid var(--rl-border);color:var(--rl-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer}.rl-grid-visual-col.is-active{background:var(--rl-sky-soft);border-color:color-mix(in srgb,var(--rl-sky) 60%,transparent);color:var(--rl-sky)}.rl-grid-visual-add{width:26px;flex-shrink:0;height:28px;border-radius:5px;border:1px dashed var(--rl-border-strong);background:transparent;color:var(--rl-text-dim);font-size:13px;font-weight:700;cursor:pointer}.rl-grid-visual-add:hover{color:var(--rl-text);border-color:var(--rl-sky)}.rl-grid-track-editor{display:grid;grid-template-columns:auto 1fr 64px auto;align-items:center;gap:6px}.rl-grid-track-tag{font-size:10px;font-weight:700;color:var(--rl-sky);min-width:22px}"});
}else{
(globalThis.__LR_PENDING_CHUNKS__=globalThis.__LR_PENDING_CHUNKS__||[]).push(["style",__mods,{css:".rl-insp-toolbar{flex-shrink:0;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 14px;border-bottom:1px solid var(--rl-border);background:var(--rl-recessed)}.rl-insp-tabs{flex-shrink:0;display:grid;grid-template-columns:repeat(3,1fr);gap:4px;padding:6px 14px;border-bottom:1px solid var(--rl-border)}.rl-tab-btn{height:30px;border-radius:8px;font-size:12px;font-weight:600;color:var(--rl-text-dim);display:inline-flex;align-items:center;justify-content:center;gap:5px;transition:background 140ms var(--rl-ease),color 140ms var(--rl-ease)}.rl-tab-btn:hover{color:var(--rl-text);background:var(--rl-surface)}.rl-tab-btn.is-active{background:var(--rl-surface-hover);color:var(--rl-text);box-shadow:inset 0 0 0 1px var(--rl-border-strong)}.rl-search-row{flex-shrink:0;padding:8px 14px 0}.rl-input,.rl-select{width:100%;height:30px;padding:0 9px;border-radius:7px;background:var(--rl-recessed);border:1px solid var(--rl-border);color:var(--rl-text);font-size:12px;outline:none;transition:border-color 130ms var(--rl-ease)}.rl-input:focus,.rl-select:focus{border-color:var(--rl-ink)}.rl-section{flex-shrink:0;display:flex;flex-direction:column;gap:8px;padding:10px 11px;border-radius:10px;background:var(--rl-surface);border:1px solid var(--rl-border)}.rl-section-head{display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--rl-text-dim)}.rl-grid-2{display:grid;grid-template-columns:1fr 1fr;gap:8px}.rl-grid-3{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.rl-field{display:flex;flex-direction:column;gap:4px;min-width:0}.rl-field-label{display:flex;align-items:center;justify-content:space-between;font-size:11px;color:var(--rl-text-dim);cursor:ew-resize;user-select:none}.rl-field-label.is-changed{color:var(--rl-ink);font-weight:600}.rl-color-row{display:flex;align-items:center;gap:6px}.rl-swatch-input{width:30px;height:30px;padding:2px;border-radius:7px;border:1px solid var(--rl-border-strong);background:var(--rl-recessed);cursor:pointer;flex-shrink:0}.rl-token-strip{display:flex;flex-wrap:wrap;gap:5px;margin-top:2px}.rl-token-chip{width:20px;height:20px;border-radius:5px;border:1.5px solid rgba(255,255,255,0.25);transition:transform 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-token-chip:hover{transform:scale(1.18);border-color:var(--rl-text)}.rl-boxmodel{position:relative;border-radius:10px;padding:10px 12px 12px;background:rgba(245,158,11,0.1);border:1px dashed rgba(245,158,11,0.55);display:flex;flex-direction:column;align-items:center;gap:6px}.rl-bm-tag{align-self:flex-start;font-family:var(--rl-font-mono);font-size:9.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--rl-amber)}.rl-bm-tag.is-scrubbable{cursor:ew-resize;user-select:none}.rl-bm-pad-frame{width:100%;border-radius:8px;padding:8px 10px 10px;background:rgba(34,197,94,0.1);border:1px solid rgba(34,197,94,0.5);display:flex;flex-direction:column;align-items:center;gap:6px}.rl-bm-pad-frame .rl-bm-tag{color:var(--rl-emerald)}.rl-bm-mid{width:100%;display:grid;grid-template-columns:52px 1fr 52px;align-items:center;gap:6px}.rl-bm-core{height:34px;border-radius:6px;background:var(--rl-recessed);border:1px solid var(--rl-border-strong);display:grid;place-items:center;font-family:var(--rl-font-mono);font-size:11px;font-weight:600;color:var(--rl-sky);font-variant-numeric:tabular-nums}.rl-bm-input{width:52px;height:24px;padding:0 4px;border-radius:5px;background:var(--rl-bg-solid);border:1px solid var(--rl-border-strong);text-align:center;font-family:var(--rl-font-mono);font-size:11px;font-variant-numeric:tabular-nums;color:var(--rl-text);outline:none;cursor:ew-resize;user-select:none;transition:border-color 120ms var(--rl-ease),background 120ms var(--rl-ease),box-shadow 120ms var(--rl-ease)}.rl-bm-input:hover{border-color:var(--rl-ink);background:var(--rl-surface-hover)}.rl-bm-input:focus{border-color:var(--rl-ink);cursor:text;user-select:text}.rl-bm-input.is-scrubbing{border-color:var(--rl-ink);background:var(--rl-ink-soft);color:var(--rl-ink);box-shadow:0 0 0 2px rgba(225,29,46,0.22);cursor:ew-resize}.rl-bm-input.is-changed{border-color:var(--rl-ink);color:var(--rl-ink);font-weight:600}.rl-diff-badge{font-family:var(--rl-font-mono);font-size:11px;font-weight:700;color:var(--rl-ink)}.rl-insp-toolbar.is-stacked{flex-direction:column;align-items:stretch;gap:6px}.rl-insp-toolbar-row{display:flex;align-items:center;justify-content:space-between;gap:6px}.rl-state-seg{width:100%;min-width:0;display:flex;align-items:center;justify-content:space-between;gap:2px}.rl-state-seg .rl-seg-btn{flex:1 1 auto;padding:0 5px;font-size:10.5px;font-family:var(--rl-font-mono);white-space:nowrap}.rl-state-diag{display:flex;align-items:center;flex-wrap:wrap;gap:5px;font-size:11px;color:var(--rl-text-dim);padding:2px 2px 0}.rl-state-ok{color:var(--rl-emerald,#22c55e);font-weight:600}.rl-state-warn{color:var(--rl-amber,#f59e0b);font-weight:600}.rl-env-quick-bar{flex:1;min-width:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}.rl-env-pill-btn{height:24px;padding:0 7px;border-radius:6px;border:1px solid var(--rl-border);background:var(--rl-surface);color:var(--rl-text-dim);font-family:var(--rl-font-mono);font-size:10.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-env-pill-btn:hover{background:var(--rl-surface-hover);color:var(--rl-text)}.rl-env-pill-btn.is-active{background:var(--rl-ink-soft);border-color:var(--rl-ink);color:var(--rl-ink)}.rl-layout-overlay{position:fixed;inset:0;pointer-events:none;z-index:19}.rl-lo-frame{position:fixed;top:0;left:0;pointer-events:none;border-radius:3px}.rl-lo-frame.is-grid{border:1.5px solid #a855f7;box-shadow:inset 0 0 0 1px rgba(168,85,247,0.25)}.rl-lo-frame.is-flex{border:1.5px solid #0ea5e9;box-shadow:inset 0 0 0 1px rgba(14,165,233,0.25)}.rl-lo-track{position:fixed;top:0;left:0;pointer-events:none}.rl-lo-track.is-col{border:1px dashed rgba(168,85,247,0.65);background:rgba(168,85,247,0.045)}.rl-lo-track.is-row{border-top:1px dashed rgba(168,85,247,0.42);border-bottom:1px dashed rgba(168,85,247,0.42)}.rl-lo-track-badge{position:absolute;font-family:var(--rl-font-mono);font-size:9.5px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1;padding:2px 5px;border-radius:4px;white-space:nowrap;pointer-events:none}.rl-lo-track-badge.is-col{top:3px;left:4px;background:rgba(126,34,206,0.92);color:#ffffff}.rl-lo-track-badge.is-row{bottom:3px;left:4px;background:rgba(88,28,135,0.88);color:#f3e8ff}.rl-lo-gap{position:fixed;top:0;left:0;pointer-events:none;display:grid;place-items:center;font-family:var(--rl-font-mono);font-size:9.5px;font-weight:700;font-variant-numeric:tabular-nums}.rl-lo-gap.is-grid{background:repeating-linear-gradient(-45deg,rgba(168,85,247,0.24),rgba(168,85,247,0.24) 4px,rgba(168,85,247,0.08) 4px,rgba(168,85,247,0.08) 8px);color:#f3e8ff;text-shadow:0 1px 2px rgba(0,0,0,0.65)}.rl-lo-gap.is-flex{background:repeating-linear-gradient(-45deg,rgba(14,165,233,0.24),rgba(14,165,233,0.24) 4px,rgba(14,165,233,0.07) 4px,rgba(14,165,233,0.07) 8px);color:#e0f2fe;text-shadow:0 1px 2px rgba(0,0,0,0.65)}.rl-lo-flex-item{position:fixed;top:0;left:0;pointer-events:none;border:1px dashed rgba(14,165,233,0.55);background:rgba(14,165,233,0.05);border-radius:3px}.rl-lo-axis-line{position:fixed;top:0;left:0;pointer-events:none}.rl-lo-axis-line.is-h{border-top:1.5px dashed rgba(56,189,248,0.85)}.rl-lo-axis-line.is-v{border-left:1.5px dashed rgba(56,189,248,0.85)}.rl-lo-summary{position:fixed;top:0;left:0;pointer-events:none;padding:3px 7px;border-radius:5px;font-family:var(--rl-font-mono);font-size:10px;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:0.02em;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.35)}.rl-lo-summary.is-grid{background:#7e22ce;color:#ffffff}.rl-lo-summary.is-flex{background:#0369a1;color:#ffffff}.rl-token-count{font-size:10px;font-weight:600;color:var(--rl-text-muted);text-transform:none;letter-spacing:0}.rl-token-chip.is-active{border-color:var(--rl-ink);box-shadow:0 0 0 2px var(--rl-ink-soft)}.rl-token-suggest{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-top:2px}.rl-token-sug-btn{display:inline-flex;align-items:center;gap:5px;max-width:100%;padding:2px 7px;border-radius:6px;font-size:10.5px;font-weight:600;color:var(--rl-sky);background:var(--rl-sky-soft);border:1px solid color-mix(in srgb,var(--rl-sky) 35%,transparent);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background 120ms var(--rl-ease),border-color 120ms var(--rl-ease),transform 100ms var(--rl-ease)}.rl-token-sug-btn:hover{background:color-mix(in srgb,var(--rl-sky) 26%,transparent);border-color:var(--rl-sky)}.rl-token-sug-btn.is-exact{color:var(--rl-emerald);background:var(--rl-emerald-soft);border-color:color-mix(in srgb,var(--rl-emerald) 38%,transparent)}.rl-token-sug-btn.is-exact:hover{background:color-mix(in srgb,var(--rl-emerald) 24%,transparent);border-color:var(--rl-emerald)}.rl-token-dot{width:9px;height:9px;border-radius:3px;border:1px solid rgba(255,255,255,0.35);flex-shrink:0}.rl-token-active-pill{display:inline-flex;align-items:center;padding:2px 7px;border-radius:6px;font-size:10.5px;font-weight:600;color:var(--rl-emerald);background:var(--rl-emerald-soft);border:1px solid color-mix(in srgb,var(--rl-emerald) 32%,transparent);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rl-quick-tokens{display:flex;flex-wrap:wrap;gap:4px;margin-top:2px}.rl-quick-tok-btn{padding:2px 6px;border-radius:5px;font-size:10px;font-weight:600;color:var(--rl-text-dim);background:var(--rl-recessed);border:1px solid var(--rl-border);transition:border-color 120ms var(--rl-ease),color 120ms var(--rl-ease),background 120ms var(--rl-ease)}.rl-quick-tok-btn:hover{color:var(--rl-text);border-color:var(--rl-border-strong);background:var(--rl-surface-hover)}.rl-quick-tok-btn.is-active{color:var(--rl-ink);border-color:var(--rl-ink);background:var(--rl-ink-soft)}.rl-wcag-card{display:flex;align-items:center;gap:9px;padding:7px 9px;border-radius:9px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-wcag-sample{width:34px;height:30px;border-radius:7px;border:1px solid var(--rl-border-strong);display:grid;place-items:center;font-size:13px;font-weight:700;letter-spacing:-0.02em;flex-shrink:0}.rl-wcag-meta{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}.rl-wcag-row{display:flex;align-items:center;gap:5px;flex-wrap:wrap}.rl-wcag-ratio{font-size:12px;font-weight:700;color:var(--rl-text)}.rl-wcag-size{font-size:10.5px;color:var(--rl-text-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-wcag-badge{padding:1px 5px;border-radius:5px;font-family:var(--rl-font-mono);font-size:10px;font-weight:700;line-height:1.4}.rl-wcag-badge.is-pass{background:var(--rl-emerald-soft);color:var(--rl-emerald)}.rl-wcag-badge.is-fail{background:rgba(244,63,94,0.18);color:var(--rl-danger)}.rl-wcag-badge.is-dim{background:var(--rl-surface-hover);color:var(--rl-text-muted)}.rl-wcag-fix-btn{flex-shrink:0;white-space:nowrap;padding:0 9px;background:var(--rl-ink-soft);border-color:color-mix(in srgb,var(--rl-ink) 45%,transparent);color:var(--rl-ink)}.rl-wcag-fix-btn:hover{background:var(--rl-ink);color:var(--rl-ink-fg)}.rl-wcag-pill{display:inline-flex;align-items:center;padding:1px 6px;border-radius:5px;font-size:10px;font-weight:700;text-transform:none;letter-spacing:0}.rl-wcag-pill.is-aaa,.rl-wcag-pill.is-aa{background:var(--rl-emerald-soft);color:var(--rl-emerald)}.rl-wcag-pill.is-fail{background:rgba(244,63,94,0.18);color:var(--rl-danger)}.rl-tracks-toggle{padding:2px 7px;border-radius:6px;font-family:var(--rl-font-mono);font-size:10px;font-weight:700;text-transform:none;letter-spacing:0;background:var(--rl-recessed);border:1px solid var(--rl-border);color:var(--rl-text-dim);transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-tracks-toggle:hover{color:var(--rl-text);border-color:var(--rl-border-strong)}.rl-tracks-toggle.is-active{background:var(--rl-sky-soft);border-color:color-mix(in srgb,var(--rl-sky) 55%,transparent);color:var(--rl-sky)}.rl-layout-mode-seg{width:100%;display:grid;grid-template-columns:repeat(5,1fr)}.rl-flex-dir-row{display:flex;align-items:center;gap:6px}.rl-align-matrix{display:flex;align-items:center;gap:2px;padding:2px;border-radius:8px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-align-btn{flex:1;height:26px;border-radius:6px;display:grid;place-items:center;color:var(--rl-text-dim);transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease)}.rl-align-btn:hover{background:var(--rl-surface-hover);color:var(--rl-text)}.rl-align-btn.is-active{background:var(--rl-ink-soft);color:var(--rl-ink);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--rl-ink) 45%,transparent)}.rl-grid-track-readout{font-size:10px;color:var(--rl-sky);max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}.rl-search-row-split{display:flex;align-items:center;gap:6px}.rl-search-row-split .rl-input{flex:1;min-width:0}.rl-tw-toggle{flex-shrink:0;height:28px;padding:0 9px;white-space:nowrap}.rl-resp-scope-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 8px;border-radius:7px;background:var(--rl-sky-soft);border:1px solid color-mix(in srgb,var(--rl-sky) 35%,transparent);font-size:11px}.rl-resp-tag{color:var(--rl-sky);font-weight:700;font-variant-numeric:tabular-nums}.rl-resp-note{color:var(--rl-text-dim);font-size:10px}.rl-tw-diff-bar{display:flex;flex-direction:column;gap:4px;padding:6px 9px;border-radius:8px;background:var(--rl-recessed);border:1px solid var(--rl-border);max-height:76px;overflow-y:auto}.rl-tw-diff-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;color:var(--rl-text-dim);text-transform:uppercase;letter-spacing:0.04em;font-weight:600}.rl-tw-diff-mq{color:var(--rl-sky);text-transform:none;letter-spacing:0;font-variant-numeric:tabular-nums}.rl-tw-diff-items{display:flex;flex-wrap:wrap;gap:3px 8px;font-size:11px;line-height:1.45;font-variant-numeric:tabular-nums;min-width:0}.rl-tw-diff-entry{display:inline-flex;align-items:center;gap:3px;max-width:100%;min-width:0}.rl-tw-old{color:var(--rl-text-muted);text-decoration:line-through;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rl-tw-arrow{color:var(--rl-text-dim);flex-shrink:0}.rl-tw-new{color:var(--rl-emerald);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rl-color-wcag-inline{margin-left:auto;display:inline-flex;align-items:center;gap:4px;font-variant-numeric:tabular-nums}.rl-color-wcag-ratio{font-size:10px;color:var(--rl-text);font-weight:700}.rl-color-wcag-grade{padding:1px 4px;border-radius:4px;font-size:9px;font-weight:700;line-height:1.3}.rl-color-wcag-grade.is-aaa,.rl-color-wcag-grade.is-aa{background:var(--rl-emerald-soft);color:var(--rl-emerald)}.rl-color-wcag-grade.is-fail{background:rgba(244,63,94,0.18);color:var(--rl-danger)}.rl-color-wcag-fix{padding:1px 5px;border-radius:4px;font-family:var(--rl-font-mono);font-size:9px;font-weight:700;background:var(--rl-ink-soft);border:1px solid color-mix(in srgb,var(--rl-ink) 45%,transparent);color:var(--rl-ink);cursor:pointer}.rl-color-wcag-fix:hover{background:var(--rl-ink);color:var(--rl-ink-fg)}.rl-glass-status{font-size:10px;color:var(--rl-text-dim);font-variant-numeric:tabular-nums}.rl-shadow-layer-header{display:flex;align-items:center;justify-content:space-between;gap:6px}.rl-shadow-layers-bar{display:flex;align-items:center;gap:4px;flex-wrap:wrap}.rl-shadow-layer-tab{padding:3px 7px;border-radius:6px;font-size:10px;font-weight:700;background:var(--rl-recessed);border:1px solid var(--rl-border);color:var(--rl-text-dim);cursor:pointer}.rl-shadow-layer-tab.is-active{background:var(--rl-ink-soft);border-color:color-mix(in srgb,var(--rl-ink) 50%,transparent);color:var(--rl-ink)}.rl-shadow-layer-tab.is-muted{opacity:0.45}.rl-shadow-layer-actions{display:inline-flex;align-items:center;gap:4px}.rl-shadow-color-row{display:flex;align-items:center;gap:8px}.rl-grid-builder{display:flex;flex-direction:column;gap:6px}.rl-grid-visual-strip{display:flex;align-items:stretch;gap:4px;padding:4px;border-radius:8px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-grid-visual-col{min-width:34px;height:28px;padding:0 5px;border-radius:5px;font-size:10px;font-weight:600;font-variant-numeric:tabular-nums;background:var(--rl-surface);border:1px solid var(--rl-border);color:var(--rl-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer}.rl-grid-visual-col.is-active{background:var(--rl-sky-soft);border-color:color-mix(in srgb,var(--rl-sky) 60%,transparent);color:var(--rl-sky)}.rl-grid-visual-add{width:26px;flex-shrink:0;height:28px;border-radius:5px;border:1px dashed var(--rl-border-strong);background:transparent;color:var(--rl-text-dim);font-size:13px;font-weight:700;cursor:pointer}.rl-grid-visual-add:hover{color:var(--rl-text);border-color:var(--rl-sky)}.rl-grid-track-editor{display:grid;grid-template-columns:auto 1fr 64px auto;align-items:center;gap:6px}.rl-grid-track-tag{font-size:10px;font-weight:700;color:var(--rl-sky);min-width:22px}"}]);
}
})();
