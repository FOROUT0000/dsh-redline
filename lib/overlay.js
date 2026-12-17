(function () {
  "use strict";
if(
typeof window!=="undefined"&&
window.__LR_LOADED__===true&&
globalThis.__LR_RUNTIME__&&
typeof globalThis.__LR_RUNTIME__.register==="function"&&
(typeof document==="undefined"||document.getElementById("dsh-redline-host")!==null)
){
return;
}
const __mods=Object.create(null);
const __cache=Object.create(null);
const __loadedChunks=new Set();
const __locales=Object.create(null);
const __styles=Object.create(null);
const __styleListeners=new Set();
function __req(id){
if(__cache[id])return __cache[id];
const fn=__mods[id];
if(!fn)throw new Error("Redline module not found: "+id);
const exports=Object.create(null);
__cache[id]=exports;
fn(__req,exports);
return exports;
}
function __registerChunk(chunkName,modMap,extra){
if(modMap&&typeof modMap==="object"){
for(const id of Object.keys(modMap)){
if(!__mods[id])__mods[id]=modMap[id];
}
}
if(extra&&extra.locales&&typeof extra.locales==="object"){
for(const lang of Object.keys(extra.locales)){
__locales[lang]=extra.locales[lang];
}
}
if(extra&&typeof extra.css==="string"&&extra.css&&typeof chunkName==="string"&&chunkName!==""){
__styles[chunkName]=extra.css;
for(const listener of __styleListeners){
try{
listener(chunkName,extra.css);
}catch{
}
}
}
if(typeof chunkName==="string"&&chunkName!==""){
__loadedChunks.add(chunkName);
}
}
const __runtime={
register:__registerChunk,
hasChunk(name){
return __loadedChunks.has(name);
},
hasModule(id){
return Boolean(__mods[id]);
},
req:__req,
loadedChunks:__loadedChunks,
locales:__locales,
styles:__styles,
onStyle(listener){
if(typeof listener!=="function")return()=>{};
__styleListeners.add(listener);
for(const name of Object.keys(__styles)){
try{
listener(name,__styles[name]);
}catch{
}
}
return()=>{
__styleListeners.delete(listener);
};
},
};
globalThis.__LR_RUNTIME__=__runtime;
if(Array.isArray(globalThis.__LR_PENDING_CHUNKS__)){
for(const pending of globalThis.__LR_PENDING_CHUNKS__){
if(Array.isArray(pending)){
__registerChunk(pending[0],pending[1],pending[2]);
}
}
globalThis.__LR_PENDING_CHUNKS__.length=0;
}
__mods["core/chunk-loader.js"]=function(__req,exports){
const FEATURE_CHUNKS=Object.freeze([
"pins",
"draw",
"audit",
"tour",
"style",
"repro",
"diff",
"reference",
]);
const LOCALE_CHUNKS=Object.freeze([
"locale-pt",
"locale-es",
"locale-fr",
"locale-de",
"locale-ja",
"locale-zh",
"locale-ru",
]);
const VENDOR_CHUNKS=Object.freeze(["html2canvas"]);
const ALLOWED_CHUNK_NAMES=Object.freeze([
...FEATURE_CHUNKS,
...LOCALE_CHUNKS,
...VENDOR_CHUNKS,
]);
const ALLOWED_SET=new Set(ALLOWED_CHUNK_NAMES);
function isAllowedChunkName(name){
return typeof name==="string"&&ALLOWED_SET.has(name);
}
function chunkUrlFor(name,apiBase=""){
if(!isAllowedChunkName(name))return null;
const base=String(apiBase||"").replace(/\/+$/,"");
if(name==="html2canvas"){
return`${base}/.lr/vendor/html2canvas.min.js`;
}
return`${base}/.lr/chunks/${name}.js`;
}
function localeChunkNameFor(lang){
const normalized=String(lang||"").toLowerCase();
if(!normalized||normalized==="en")return null;
const candidate=`locale-${normalized}`;
return ALLOWED_SET.has(candidate)?candidate:null;
}
function getOverlayRuntime(env=globalThis){
return env&&env.__LR_RUNTIME__&&typeof env.__LR_RUNTIME__.register==="function"
?env.__LR_RUNTIME__
:null;
}
function createChunkLoader(options={}){
const env=options.env||globalThis;
const explicitRuntime=options.runtime||null;
const initialRuntime=explicitRuntime||getOverlayRuntime(env);
const bridge=options.bridge||null;
const apiBase=String(options.apiBase||"").replace(/\/+$/,"");
const timeoutMs=
Number.isFinite(options.timeoutMs)&&options.timeoutMs>0?options.timeoutMs:15000;
const onLocaleLoaded=typeof options.onLocaleLoaded==="function"?options.onLocaleLoaded:null;
const inFlight=new Map();
const loadedLocal=new Set();
function getRuntime(){
return explicitRuntime||getOverlayRuntime(env)||initialRuntime;
}
function hasRegistry(){
const rt=getRuntime();
return Boolean(
(rt&&typeof rt.hasChunk==="function")||
(initialRuntime&&typeof initialRuntime.hasChunk==="function")
);
}
function isLoaded(name){
if(!isAllowedChunkName(name))return false;
if(name==="html2canvas"){
return typeof env?.window?.html2canvas==="function"||typeof env?.html2canvas==="function";
}
const rt=getRuntime();
if(rt&&typeof rt.hasChunk==="function"){
if(rt.hasChunk(name))return true;
if(initialRuntime&&initialRuntime!==rt&&typeof initialRuntime.hasChunk==="function"){
return Boolean(initialRuntime.hasChunk(name));
}
return false;
}
if(initialRuntime&&typeof initialRuntime.hasChunk==="function"){
return Boolean(initialRuntime.hasChunk(name));
}
return loadedLocal.has(name);
}
function hasModule(moduleId){
const rt=getRuntime();
if(rt&&typeof rt.hasModule==="function"&&rt.hasModule(moduleId))return true;
if(initialRuntime&&initialRuntime!==rt&&typeof initialRuntime.hasModule==="function"){
return Boolean(initialRuntime.hasModule(moduleId));
}
return false;
}
function requireModule(moduleId){
const rt=getRuntime();
if(rt&&typeof rt.hasModule==="function"&&rt.hasModule(moduleId)&&typeof rt.req==="function"){
return rt.req(moduleId);
}
if(
initialRuntime&&
initialRuntime!==rt&&
typeof initialRuntime.hasModule==="function"&&
initialRuntime.hasModule(moduleId)&&
typeof initialRuntime.req==="function"
){
return initialRuntime.req(moduleId);
}
if(rt&&typeof rt.req==="function"){
return rt.req(moduleId);
}
throw new Error(`Overlay runtime unavailable for module: ${moduleId}`);
}
function loadViaScriptTag(name){
const doc=env?.document;
const url=chunkUrlFor(name,apiBase);
if(!doc||!url)return Promise.resolve(false);
return new Promise((resolve)=>{
let settled=false;
let timer=null;
const script=doc.createElement("script");
script.src=url;
script.async=true;
script.setAttribute("data-lr-chunk",name);
const finish=(ok)=>{
if(settled)return;
settled=true;
if(timer!==null){
clearTimeout(timer);
timer=null;
}
script.onload=null;
script.onerror=null;
if(script.parentNode){
try{
script.parentNode.removeChild(script);
}catch{
}
}
resolve(Boolean(ok));
};
timer=setTimeout(()=>finish(isLoaded(name)),timeoutMs);
script.onload=()=>{
const verified=name==="html2canvas"||hasRegistry()?isLoaded(name):true;
if(verified&&!hasRegistry()&&name!=="html2canvas"){
loadedLocal.add(name);
}
finish(verified);
};
script.onerror=()=>finish(false);
const target=doc.head||doc.documentElement||doc.body;
if(!target){
finish(false);
return;
}
target.appendChild(script);
});
}
async function loadViaClientBridge(name){
if(!bridge||typeof bridge.send!=="function")return false;
try{
const res=await bridge.send("chunk.load",{name});
if(res&&res.ok!==false){
if(name==="html2canvas"||hasRegistry()){
return isLoaded(name);
}
loadedLocal.add(name);
return true;
}
return isLoaded(name);
}catch{
return false;
}
}
function notifyLocaleChunkIfLoaded(name){
if(!name.startsWith("locale-")||!onLocaleLoaded)return;
const lang=name.slice("locale-".length);
const rt=getRuntime();
const dict=rt?.locales?.[lang]||initialRuntime?.locales?.[lang];
if(dict)onLocaleLoaded(lang,dict);
}
async function loadViaClientBridgeBatch(names){
if(!bridge||typeof bridge.send!=="function"||!names.length)return false;
try{
const res=await bridge.send("chunk.load",{names});
if(res&&res.ok!==false){
for(const name of names){
if(name!=="html2canvas"&&!hasRegistry()){
loadedLocal.add(name);
}
if(isLoaded(name)){
notifyLocaleChunkIfLoaded(name);
}
}
return true;
}
return false;
}catch{
return false;
}
}
async function load(name){
if(!isAllowedChunkName(name))return false;
if(isLoaded(name))return true;
const existing=inFlight.get(name);
if(existing)return existing;
const task=(async()=>{
const preferClientBridge=Boolean(
bridge&&bridge.mode==="client"&&typeof bridge.send==="function"
);
let ok=false;
if(preferClientBridge){
ok=await loadViaClientBridge(name);
if(!ok&&env?.document){
ok=await loadViaScriptTag(name);
}
}else{
ok=await loadViaScriptTag(name);
}
if(ok){
notifyLocaleChunkIfLoaded(name);
}
return ok;
})();
inFlight.set(name,task);
try{
return await task;
}finally{
inFlight.delete(name);
}
}
async function loadMany(names,loadOptions={}){
const rawList=Array.isArray(names)?names:typeof names==="string"?[names]:[];
const unique=[];
for(const name of rawList){
if(isAllowedChunkName(name)&&!unique.includes(name)){
unique.push(name);
}
}
if(!unique.length)return{};
const results={};
const toFetch=[];
const awaitingExisting=[];
for(const name of unique){
if(isLoaded(name)){
results[name]=true;
}else if(inFlight.has(name)){
awaitingExisting.push(
inFlight.get(name).then((ok)=>{
results[name]=Boolean(ok);
})
);
}else{
toFetch.push(name);
}
}
const preferClientBridge=Boolean(
bridge&&bridge.mode==="client"&&typeof bridge.send==="function"
);
if(preferClientBridge&&toFetch.length>=2){
const batchPromise=(async()=>{
await loadViaClientBridgeBatch(toFetch);
const missing=toFetch.filter((name)=>!isLoaded(name));
if(missing.length>0){
await Promise.all(
missing.map(async(name)=>{
let ok=await loadViaClientBridge(name);
if(!ok&&env?.document){
ok=await loadViaScriptTag(name);
}
if(ok)notifyLocaleChunkIfLoaded(name);
})
);
}
return true;
})();
const perChunkTasks=[];
for(const name of toFetch){
const chunkTask=batchPromise
.then(()=>isLoaded(name))
.catch(()=>isLoaded(name))
.finally(()=>{
if(inFlight.get(name)===chunkTask){
inFlight.delete(name);
}
});
inFlight.set(name,chunkTask);
perChunkTasks.push(
chunkTask.then((ok)=>{
results[name]=Boolean(ok);
})
);
}
await Promise.all([...awaitingExisting,...perChunkTasks]);
return results;
}
const batchSize=
Number.isFinite(loadOptions.batchSize)&&loadOptions.batchSize>0
?Math.floor(loadOptions.batchSize)
:toFetch.length||1;
const batchDelayMs=
Number.isFinite(loadOptions.batchDelayMs)&&loadOptions.batchDelayMs>0
?Math.floor(loadOptions.batchDelayMs)
:0;
for(let i=0;i<toFetch.length;i+=batchSize){
if(i>0&&batchDelayMs>0){
await new Promise((resolve)=>setTimeout(resolve,batchDelayMs));
}
const slice=toFetch.slice(i,i+batchSize);
await Promise.all(
slice.map(async(name)=>{
results[name]=await load(name);
})
);
}
if(awaitingExisting.length>0){
await Promise.all(awaitingExisting);
}
return results;
}
function prefetch(names,prefetchOptions={}){
return loadMany(names,prefetchOptions).catch(()=>({}));
}
async function loadModule(chunkName,moduleId){
if(hasModule(moduleId)){
return requireModule(moduleId);
}
const ok=await load(chunkName);
if(!ok||!hasModule(moduleId))return null;
return requireModule(moduleId);
}
async function loadLocale(lang){
const chunkName=localeChunkNameFor(lang);
if(!chunkName)return true;
return load(chunkName);
}
return{
isLoaded,
hasModule,
requireModule,
load,
loadMany,
prefetch,
loadModule,
loadLocale,
getLoadedChunks(){
const names=new Set(loadedLocal);
const rt=getRuntime();
if(rt&&rt.loadedChunks){
for(const n of rt.loadedChunks)names.add(n);
}
if(initialRuntime&&initialRuntime!==rt&&initialRuntime.loadedChunks){
for(const n of initialRuntime.loadedChunks)names.add(n);
}
if(isLoaded("html2canvas"))names.add("html2canvas");
return Array.from(names);
},
};
}
exports.isAllowedChunkName=isAllowedChunkName;
exports.chunkUrlFor=chunkUrlFor;
exports.localeChunkNameFor=localeChunkNameFor;
exports.getOverlayRuntime=getOverlayRuntime;
exports.createChunkLoader=createChunkLoader;
exports.FEATURE_CHUNKS=FEATURE_CHUNKS;
exports.LOCALE_CHUNKS=LOCALE_CHUNKS;
exports.VENDOR_CHUNKS=VENDOR_CHUNKS;
exports.ALLOWED_CHUNK_NAMES=ALLOWED_CHUNK_NAMES;
};
__mods["core/hotkeys.js"]=function(__req,exports){
const MODIFIER_ORDER=["ctrl","alt","shift","meta"];
const MODIFIER_LABELS={ctrl:"Ctrl",alt:"Alt",shift:"Shift",meta:"Meta"};
const KEY_RE=/^[a-z0-9]$/i;
const MAX_SPEC_LEN=32;
function parseHotkey(spec){
if(typeof spec!=="string"||spec.length===0||spec.length>32)return undefined;
const parts=spec.split("+").map((p)=>p.trim()).filter(Boolean);
if(parts.length===0)return undefined;
const rawKey=parts[parts.length-1];
if(!/^[a-z0-9]$/i.test(rawKey))return undefined;
const order=["ctrl","alt","shift","meta"];
const rawMods=parts.slice(0,-1).map((m)=>m.toLowerCase());
const modSet=new Set(rawMods);
if(modSet.size!==rawMods.length)return undefined;
for(const mod of modSet){
if(!order.includes(mod))return undefined;
}
return{
key:rawKey.toLowerCase(),
modifiers:order.filter((m)=>modSet.has(m)),
};
}
function normalizeEventKey(event,hasModifiers){
const produced=String(event?.key??"").toLowerCase();
if(!hasModifiers&&/^[a-z0-9]$/.test(produced))return produced;
const code=String(event?.code??"");
const letter=/^Key([A-Za-z])$/.exec(code);
if(letter)return letter[1].toLowerCase();
const digit=/^(?:Digit|Numpad)(\d)$/.exec(code);
if(digit)return digit[1];
return produced;
}
function hotkeyMatches(event,hotkeySpec){
const parsed=typeof hotkeySpec==="string"?parseHotkey(hotkeySpec):hotkeySpec;
if(!parsed)return false;
if(Boolean(event?.ctrlKey)!==parsed.modifiers.includes("ctrl"))return false;
if(Boolean(event?.altKey)!==parsed.modifiers.includes("alt"))return false;
if(Boolean(event?.shiftKey)!==parsed.modifiers.includes("shift"))return false;
if(Boolean(event?.metaKey)!==parsed.modifiers.includes("meta"))return false;
return normalizeEventKey(event,parsed.modifiers.length>0)===parsed.key;
}
function formatHotkey(hotkeySpec,fallback=""){
const parsed=typeof hotkeySpec==="string"?parseHotkey(hotkeySpec):hotkeySpec;
if(!parsed)return String(fallback).toUpperCase();
const mods=parsed.modifiers.map((m)=>MODIFIER_LABELS[m]??m);
return[...mods,parsed.key.toUpperCase()].join("+");
}
function isEditableEventTarget(event){
const path=typeof event?.composedPath==="function"?event.composedPath():[event?.target];
for(const node of path){
if(!node||typeof node!=="object")continue;
const tag=typeof node.tagName==="string"?node.tagName.toUpperCase():"";
if(tag==="INPUT"||tag==="TEXTAREA"||tag==="SELECT")return true;
if(node.isContentEditable===true)return true;
}
return false;
}
exports.parseHotkey=parseHotkey;
exports.normalizeEventKey=normalizeEventKey;
exports.hotkeyMatches=hotkeyMatches;
exports.formatHotkey=formatHotkey;
exports.isEditableEventTarget=isEditableEventTarget;
};
__mods["core/i18n.js"]=function(__req,exports){
const SUPPORTED_LANGUAGES=["en","pt","es","fr","de","ja","zh","ru"];
function resolveUiLanguage(raw,navigatorLang="en"){
if(typeof raw==="string"&&SUPPORTED_LANGUAGES.includes(raw))return raw;
const probe=String(raw&&raw!=="auto"?raw:navigatorLang||"en").toLowerCase();
if(probe.startsWith("pt"))return"pt";
if(probe.startsWith("es"))return"es";
if(probe.startsWith("fr"))return"fr";
if(probe.startsWith("de"))return"de";
if(probe.startsWith("ja"))return"ja";
if(probe.startsWith("zh"))return"zh";
if(probe.startsWith("ru"))return"ru";
return"en";
}
function dictateLocale(lang,navigatorLang="en-US"){
if(lang==="pt")return"pt-BR";
if(lang==="es")return"es-ES";
if(lang==="fr")return"fr-FR";
if(lang==="de")return"de-DE";
if(lang==="ja")return"ja-JP";
if(lang==="zh")return"zh-CN";
if(lang==="ru")return"ru-RU";
if(lang==="en")return"en-US";
return navigatorLang||"en-US";
}
function interpolate(template,vars){
if(typeof template!=="string")return"";
if(!vars||typeof vars!=="object")return template;
return template.replace(/\{(\w+)\}/g,(match,key)=>
Object.prototype.hasOwnProperty.call(vars,key)?String(vars[key]):match
);
}
function createTranslator(dictionaries,initialLang="auto",navLang){
const browserLang=
navLang||(typeof navigator!=="undefined"&&navigator.language?navigator.language:"en");
let activeLang=resolveUiLanguage(initialLang,browserLang);
function t(key,fallbackOrVars,maybeVars){
const dict=dictionaries[activeLang]??dictionaries.en??{};
const enDict=dictionaries.en??{};
const fallbackStr=typeof fallbackOrVars==="string"?fallbackOrVars:key;
const vars=typeof fallbackOrVars==="string"?maybeVars:fallbackOrVars;
const raw=Object.prototype.hasOwnProperty.call(dict,key)
?dict[key]
:Object.prototype.hasOwnProperty.call(enDict,key)
?enDict[key]
:fallbackStr;
return interpolate(raw,vars);
}
t.setLang=(next,nextNav)=>{
activeLang=resolveUiLanguage(next,nextNav||browserLang);
return activeLang;
};
t.getLang=()=>activeLang;
t.hasLocale=(lang)=>Boolean(lang&&Object.prototype.hasOwnProperty.call(dictionaries,lang));
t.registerLocale=(lang,dict)=>{
if(typeof lang==="string"&&lang&&dict&&typeof dict==="object"){
dictionaries[lang]=dict;
return true;
}
return false;
};
return t;
}
exports.resolveUiLanguage=resolveUiLanguage;
exports.dictateLocale=dictateLocale;
exports.interpolate=interpolate;
exports.createTranslator=createTranslator;
exports.SUPPORTED_LANGUAGES=SUPPORTED_LANGUAGES;
};
__mods["core/component-source.js"]=function(__req,exports){
const SOURCE_CACHE=typeof WeakMap==="function"?new WeakMap():null;
const MAX_DOM_ANCESTORS=6;
const MAX_FIBER_HOPS=28;
const MAX_VUE_HOPS=16;
const MAX_SVELTE_HOPS=12;
const MAX_STACK_ITEMS=4;
const TEST_ID_ATTRS=["data-testid","data-test-id","data-cy","data-qa"];
const INTERNAL_COMPONENT_NAMES=new Set([
"Fragment",
"Suspense",
"SuspenseList",
"StrictMode",
"Profiler",
"Provider",
"Consumer",
"ContextProvider",
"ContextConsumer",
"Anonymous",
"anonymous",
"default",
"Default",
"Root",
"ServerRoot",
"AppRouter",
"Router",
"OuterLayoutRouter",
"InnerLayoutRouter",
"InnerScrollAndFocusHandler",
"ScrollAndFocusHandler",
"RenderFromTemplateContext",
"TemplateContext",
"SegmentBoundary",
"SegmentViewNode",
"LayoutRouter",
"RedirectBoundary",
"RedirectErrorBoundary",
"NotFoundBoundary",
"NotFoundErrorBoundary",
"ErrorBoundary",
"ErrorBoundaryHandler",
"HotReload",
"ReactDevOverlay",
"PathnameContextProviderAdapter",
"SearchParamsContextProviderAdapter",
"GlobalError",
"ClientSegmentRoot",
"ServerInsertedHTMLProvider",
"HTTPAccessFallbackBoundary",
"HTTPAccessFallbackErrorBoundary",
"LoadingBoundary",
"MetadataBoundary",
"ViewportBoundary",
"Transition",
"TransitionGroup",
"KeepAlive",
"Teleport",
"RouterView",
"NuxtPage",
"NuxtLayout",
"NuxtRoot",
"ClientOnly",
]);
const INTERNAL_PATH_RE=
/(?:^|\/)(?:node_modules|@vite|@react-refresh|@id|__vite-browser-external|webpack\/runtime|next\/dist|react-dom|react\/cjs|scheduler\/cjs)\//i;
const SRC_ROOT_RE=/^.*\/(src\/.+)$/;
const TOP_ROOT_RE=/^.*\/((?:app|pages|routes|packages|apps)\/.+)$/;
const SUB_ROOT_RE=/(?:^|\/)((?:components|views|layouts|features|modules|widgets|sections|screens|islands|lib)\/.+)$/;
function safeGet(obj,key){
if(!obj||(typeof obj!=="object"&&typeof obj!=="function"))return undefined;
try{
return obj[key];
}catch{
return undefined;
}
}
function safeAttr(el,name){
const getter=safeGet(el,"getAttribute");
if(typeof getter!=="function")return"";
try{
const val=getter.call(el,name);
return typeof val==="string"?val.trim():"";
}catch{
return"";
}
}
function toPosInt(value){
const num=Number(value);
if(!Number.isFinite(num)||num<=0)return null;
return Math.floor(num);
}
function isUserComponentName(name){
if(typeof name!=="string")return false;
const trimmed=name.trim();
if(!trimmed||trimmed.length>80)return false;
if(trimmed.startsWith("_")||trimmed.startsWith("$"))return false;
if(INTERNAL_COMPONENT_NAMES.has(trimmed))return false;
if(/^(?:Proxy|Bound|Anonymous|Object|Function|Module)\b/.test(trimmed))return false;
if(trimmed.includes("-"))return true;
return /^[A-Z][A-Za-z0-9_$]*$/.test(trimmed);
}
function componentNameFromFile(filePath){
if(typeof filePath!=="string"||!filePath)return"";
const clean=filePath.replace(/\\/g,"/").split(/[?#]/)[0];
const parts=clean.split("/").filter(Boolean);
if(!parts.length)return"";
let stem=parts[parts.length-1].replace(/\.(?:tsx|ts|jsx|js|mjs|cjs|vue|svelte|astro|mdx)$/i,"");
if(/^(?:index|page|layout|route|\+page|\+layout)$/i.test(stem)&&parts.length>=2){
const parent=parts[parts.length-2].replace(/^\[+|\]+$/g,"");
if(parent&&parent!=="src"&&parent!=="components"){
stem=`${parent}-${stem.replace(/^\+/,"")}`;
}
}
const normalized=stem
.replace(/^\+/,"")
.split(/[^A-Za-z0-9]+/)
.filter(Boolean)
.map((seg)=>seg[0].toUpperCase()+seg.slice(1))
.join("");
return isUserComponentName(normalized)?normalized:"";
}
function normalizeSourcePath(rawPath){
if(typeof rawPath!=="string")return"";
let s=rawPath.trim();
if(!s)return"";
s=s.replace(/^[(["'`]+|[)\]"'`]+$/g,"");
s=s.replace(/[?#].*$/,"");
s=s.replace(/\\/g,"/");
s=s
.replace(/^rsc:\/\/React\/[^/]+\//i,"")
.replace(/^webpack-internal:\/\/\/(?:\([^)]*\)\/)?/i,"")
.replace(/^webpack:\/\/[^/]*\//i,"")
.replace(/^turbopack:\/\/\/(?:\[[^\]]+\]\/)?/i,"")
.replace(/^vite-fs:\//i,"")
.replace(/^about:\/\/React\/[^/]+\//i,"")
.replace(/^file:\/\/\/?/i,"")
.replace(/^https?:\/\/[^/]+\//i,"")
.replace(/^\/?@fs\//i,"")
.replace(/^\[project\]\//i,"")
.replace(/^\(app-pages-browser\)\//i,"")
.replace(/^\(ssr\)\//i,"")
.replace(/^\(rsc\)\//i,"")
.replace(/^\.\//,"");
try{
if(s.includes("%"))s=decodeURIComponent(s);
}catch{
}
s=s.replace(/\/{2,}/g,"/").replace(/^\/+/,"");
if(!s||INTERNAL_PATH_RE.test(s)||/^_next\/static\/chunks\/(?:webpack|main|framework|polyfills)/i.test(s)){
return"";
}
const prefixed=`/${s}`;
const srcMatch=SRC_ROOT_RE.exec(prefixed);
if(srcMatch)return srcMatch[1];
const topMatch=TOP_ROOT_RE.exec(prefixed);
if(topMatch)return topMatch[1];
const subMatch=SUB_ROOT_RE.exec(s);
if(subMatch)return subMatch[1];
s=s.replace(/^[A-Za-z]:\//,"");
const segments=s.split("/").filter(Boolean);
if(segments.length>4){
return segments.slice(-3).join("/");
}
return segments.join("/");
}
function basenameOfPath(filePath){
if(typeof filePath!=="string"||!filePath)return"";
const clean=filePath.replace(/\\/g,"/");
const idx=clean.lastIndexOf("/");
return idx>=0?clean.slice(idx+1):clean;
}
function parseLocationString(raw){
if(typeof raw!=="string")return null;
const trimmed=raw.trim();
if(!trimmed)return null;
const match=/^(.+?):(\d+)(?::(\d+))?$/.exec(trimmed);
if(match){
const file=normalizeSourcePath(match[1]);
if(!file)return null;
return{
file,
line:toPosInt(match[2]),
column:toPosInt(match[3]),
};
}
const file=normalizeSourcePath(trimmed);
return file?{file,line:null,column:null}:null;
}
function parseDebugStack(debugStack){
const stackText=
typeof debugStack==="string"
?debugStack
:typeof safeGet(debugStack,"stack")==="string"
?safeGet(debugStack,"stack")
:"";
if(!stackText)return null;
const lines=stackText.split(/\r?\n/);
for(const rawLine of lines){
const line=rawLine.trim();
if(!line||line==="Error"||line.startsWith("Error:"))continue;
if(line.includes("react_stack_bottom_frame")||line.includes("jsxDEV")||line.includes("createElementWithValidation")){
continue;
}
let fnName="";
let locPart="";
const v8Named=/^at\s+([^\s(]+)\s+\((.+)\)$/.exec(line);
if(v8Named){
fnName=v8Named[1].replace(/^(?:Object\.|exports\.|__WEBPACK_DEFAULT_EXPORT__)/,"");
locPart=v8Named[2];
}else{
const v8Bare=/^at\s+(.+)$/.exec(line);
if(v8Bare){
locPart=v8Bare[1];
}else{
const ffMatch=/^([^@]*)@(.+)$/.exec(line);
if(ffMatch){
fnName=ffMatch[1].trim();
locPart=ffMatch[2].trim();
}
}
}
if(!locPart)continue;
const locMatch=/^(.+?):(\d+):(\d+)$/.exec(locPart)||/^(.+?):(\d+)$/.exec(locPart);
if(!locMatch)continue;
const rawUrl=locMatch[1];
if(INTERNAL_PATH_RE.test(rawUrl))continue;
const file=normalizeSourcePath(rawUrl);
if(!file)continue;
const cleanFn=fnName.replace(/^async\s+/,"").split(".").pop()||"";
return{
file,
line:toPosInt(locMatch[2]),
column:toPosInt(locMatch[3]),
component:isUserComponentName(cleanFn)?cleanFn:"",
rawUrl,
};
}
return null;
}
function unwrapReactTypeName(type){
if(!type)return"";
if(typeof type==="function"){
return safeGet(type,"displayName")||safeGet(type,"name")||"";
}
if(typeof type==="object"){
const direct=safeGet(type,"displayName")||safeGet(type,"name");
if(typeof direct==="string"&&direct)return direct;
const render=safeGet(type,"render");
if(render){
const rName=safeGet(render,"displayName")||safeGet(render,"name");
if(typeof rName==="string"&&rName)return rName;
}
const inner=safeGet(type,"type");
if(inner)return unwrapReactTypeName(inner);
}
return"";
}
function readFiberDebugLocation(fiber){
if(!fiber||typeof fiber!=="object")return null;
const dbg=safeGet(fiber,"_debugSource");
if(dbg&&typeof dbg==="object"){
const rawFile=safeGet(dbg,"fileName");
const file=normalizeSourcePath(rawFile);
if(file){
return{
file,
line:toPosInt(safeGet(dbg,"lineNumber")),
column:toPosInt(safeGet(dbg,"columnNumber")),
rawUrl:typeof rawFile==="string"?rawFile:"",
};
}
}
const dbgLoc=safeGet(fiber,"debugLocation");
if(dbgLoc&&typeof dbgLoc==="object"){
const rawFile=safeGet(dbgLoc,"fileName")||safeGet(dbgLoc,"file");
const file=normalizeSourcePath(rawFile);
if(file){
return{
file,
line:toPosInt(safeGet(dbgLoc,"lineNumber")??safeGet(dbgLoc,"line")),
column:toPosInt(safeGet(dbgLoc,"columnNumber")??safeGet(dbgLoc,"column")),
rawUrl:typeof rawFile==="string"?rawFile:"",
};
}
}
const dbgStack=safeGet(fiber,"_debugStack")||safeGet(fiber,"debugStack");
if(dbgStack){
const parsed=parseDebugStack(dbgStack);
if(parsed)return parsed;
}
return null;
}
function isNextRuntimeHint(rawUrl,file,rsc,win){
if(rsc)return true;
if(typeof rawUrl==="string"&&(rawUrl.includes("/_next/")||rawUrl.includes("rsc://React/Server"))){
return true;
}
if(typeof file==="string"&&/^(?:app|src\/app|pages|src\/pages)\//.test(file)){
return true;
}
if(win&&typeof win==="object"){
try{
if(win.__NEXT_DATA__||win.next)return true;
if(win.document?.getElementById?.("__next"))return true;
}catch{
}
}
return false;
}
function findReactFiberOnElement(el){
if(!el||typeof el!=="object")return null;
let keys;
try{
keys=Object.keys(el);
}catch{
return null;
}
for(let i=0;i<keys.length;i+=1){
const k=keys[i];
if(k.startsWith("__reactFiber$")||k.startsWith("__reactInternalInstance$")){
return safeGet(el,k)||null;
}
}
return null;
}
function extractReactSource(el,win){
let cur=el;
let hostFiber=null;
for(let d=0;cur&&d<MAX_DOM_ANCESTORS;d+=1){
hostFiber=findReactFiberOnElement(cur);
if(hostFiber)break;
cur=safeGet(cur,"parentElement");
}
if(!hostFiber)return null;
let location=readFiberDebugLocation(hostFiber);
let component="";
let rsc=false;
const stack=[];
const seenStack=new Set();
const pushStack=(name)=>{
if(!isUserComponentName(name)||seenStack.has(name))return;
seenStack.add(name);
if(!component)component=name;
if(stack.length<MAX_STACK_ITEMS)stack.push(name);
};
let owner=safeGet(hostFiber,"_debugOwner");
let ownerHops=0;
while(owner&&ownerHops<MAX_FIBER_HOPS){
const env=safeGet(owner,"env");
if(typeof env==="string"&&/server/i.test(env))rsc=true;
const ownerName=
unwrapReactTypeName(safeGet(owner,"type"))||
(typeof safeGet(owner,"name")==="string"?safeGet(owner,"name"):"");
pushStack(ownerName);
if(!location){
const ownerLoc=readFiberDebugLocation(owner);
if(ownerLoc)location=ownerLoc;
}
owner=safeGet(owner,"_debugOwner")||safeGet(owner,"owner");
ownerHops+=1;
}
let fiber=safeGet(hostFiber,"return");
let hops=0;
while(fiber&&hops<MAX_FIBER_HOPS){
const env=safeGet(fiber,"env");
if(typeof env==="string"&&/server/i.test(env))rsc=true;
const name=unwrapReactTypeName(safeGet(fiber,"type"));
pushStack(name);
if(!location){
const fibLoc=readFiberDebugLocation(fiber);
if(fibLoc)location=fibLoc;
}
if(stack.length>=MAX_STACK_ITEMS&&location)break;
fiber=safeGet(fiber,"return");
hops+=1;
}
if(!component&&location?.component){
pushStack(location.component);
}
if(!component&&location?.file){
const derived=componentNameFromFile(location.file);
if(derived)pushStack(derived);
}
if(!component&&!location)return null;
const framework=isNextRuntimeHint(location?.rawUrl,location?.file,rsc,win)?"next":"react";
return{
framework,
component:component||"",
file:location?.file||"",
line:location?.line??null,
column:location?.column??null,
rsc,
stack,
};
}
function extractVueSource(el){
let cur=el;
let comp=null;
let vue2=null;
let inspectorAttr="";
let vnodeLoc=null;
for(let d=0;cur&&d<MAX_DOM_ANCESTORS;d+=1){
if(!inspectorAttr){
inspectorAttr=safeAttr(cur,"data-v-inspector");
}
if(!vnodeLoc){
const vnode=safeGet(cur,"__vnode")||safeGet(cur,"_vnode");
const start=safeGet(safeGet(vnode,"loc"),"start");
if(start&&toPosInt(safeGet(start,"line"))){
vnodeLoc={
line:toPosInt(safeGet(start,"line")),
column:toPosInt(safeGet(start,"column")),
};
}
}
const v3=safeGet(cur,"__vueParentComponent");
if(v3&&typeof v3==="object"){
comp=v3;
break;
}
const v2=safeGet(cur,"__vue__");
if(v2&&typeof v2==="object"){
vue2=v2;
break;
}
cur=safeGet(cur,"parentElement");
}
if(!comp&&!vue2&&!inspectorAttr)return null;
let file="";
let line=vnodeLoc?.line??null;
let column=vnodeLoc?.column??null;
let component="";
const stack=[];
const seen=new Set();
const pushStack=(name)=>{
if(!isUserComponentName(name)||seen.has(name))return;
seen.add(name);
if(!component)component=name;
if(stack.length<MAX_STACK_ITEMS)stack.push(name);
};
if(inspectorAttr){
const parsed=parseLocationString(inspectorAttr);
if(parsed){
file=parsed.file;
if(parsed.line)line=parsed.line;
if(parsed.column)column=parsed.column;
}
}
if(comp){
let node=comp;
let hops=0;
while(node&&hops<MAX_VUE_HOPS){
const type=safeGet(node,"type");
const rawFile=safeGet(type,"__file");
const normFile=normalizeSourcePath(rawFile);
if(!file&&normFile)file=normFile;
if(!line){
const start=safeGet(safeGet(safeGet(node,"vnode"),"loc"),"start");
const l=toPosInt(safeGet(start,"line"));
if(l){
line=l;
column=toPosInt(safeGet(start,"column"));
}
}
const explicitName=
safeGet(type,"name")||
safeGet(type,"__name")||
safeGet(type,"displayName")||
componentNameFromFile(normFile);
pushStack(explicitName);
if(stack.length>=MAX_STACK_ITEMS&&file)break;
node=safeGet(node,"parent");
hops+=1;
}
}else if(vue2){
let node=vue2;
let hops=0;
while(node&&hops<MAX_VUE_HOPS){
const opts=safeGet(node,"$options");
const rawFile=safeGet(opts,"__file");
const normFile=normalizeSourcePath(rawFile);
if(!file&&normFile)file=normFile;
const explicitName=
safeGet(opts,"name")||
safeGet(opts,"_componentTag")||
componentNameFromFile(normFile);
pushStack(explicitName);
if(stack.length>=MAX_STACK_ITEMS&&file)break;
node=safeGet(node,"$parent");
hops+=1;
}
}
if(!component&&file){
const derived=componentNameFromFile(file);
if(derived)pushStack(derived);
}
if(!component&&!file)return null;
return{
framework:"vue",
component,
file,
line,
column,
rsc:false,
stack,
};
}
function extractSvelteSource(el){
let cur=el;
let meta=null;
for(let d=0;cur&&d<MAX_DOM_ANCESTORS;d+=1){
const candidate=safeGet(cur,"__svelte_meta");
if(candidate&&typeof candidate==="object"){
meta=candidate;
break;
}
cur=safeGet(cur,"parentElement");
}
if(!meta)return null;
let file="";
let line=null;
let column=null;
let component="";
const stack=[];
const seen=new Set();
const pushStack=(name)=>{
if(!isUserComponentName(name)||seen.has(name))return;
seen.add(name);
if(!component)component=name;
if(stack.length<MAX_STACK_ITEMS)stack.push(name);
};
let node=meta;
let hops=0;
while(node&&hops<MAX_SVELTE_HOPS){
const loc=safeGet(node,"loc");
const rawFile=safeGet(loc,"file");
const normFile=normalizeSourcePath(rawFile);
if(!file&&normFile){
file=normFile;
const rawLine=safeGet(loc,"line");
if(typeof rawLine==="number"&&Number.isFinite(rawLine)&&rawLine>=0){
line=rawLine===0?1:Math.floor(rawLine);
}
const rawCol=safeGet(loc,"column");
if(typeof rawCol==="number"&&Number.isFinite(rawCol)&&rawCol>=0){
column=rawCol===0?1:Math.floor(rawCol);
}
}
const derived=componentNameFromFile(normFile);
if(derived)pushStack(derived);
if(stack.length>=MAX_STACK_ITEMS&&file)break;
node=safeGet(node,"parent");
hops+=1;
}
if(!component&&!file)return null;
return{
framework:"svelte",
component,
file,
line,
column,
rsc:false,
stack,
};
}
function extractAttributeSource(el){
let cur=el;
for(let d=0;cur&&d<MAX_DOM_ANCESTORS;d+=1){
const astroFile=safeAttr(cur,"data-astro-source-file");
if(astroFile){
const file=normalizeSourcePath(astroFile);
const locStr=safeAttr(cur,"data-astro-source-loc");
const[lStr,cStr]=locStr?locStr.split(":"):[];
const component=safeAttr(cur,"data-component")||componentNameFromFile(file);
return{
framework:"astro",
component,
file,
line:toPosInt(lStr),
column:toPosInt(cStr),
rsc:false,
stack:component?[component]:[],
};
}
const inspectorPath=safeAttr(cur,"data-inspector-relative-path")||safeAttr(cur,"data-source-file");
if(inspectorPath){
const file=normalizeSourcePath(inspectorPath);
const line=toPosInt(safeAttr(cur,"data-inspector-line")||safeAttr(cur,"data-source-line"));
const column=toPosInt(safeAttr(cur,"data-inspector-column")||safeAttr(cur,"data-source-column"));
const component=safeAttr(cur,"data-component")||safeAttr(cur,"data-component-name")||componentNameFromFile(file);
const fw=file.endsWith(".vue")
?"vue"
:file.endsWith(".svelte")
?"svelte"
:file.endsWith(".astro")
?"astro"
:/\.[jt]sx$/.test(file)
?"react"
:"dom";
return{
framework:fw,
component,
file,
line,
column,
rsc:false,
stack:component?[component]:[],
};
}
const combined=safeAttr(cur,"data-source")||safeAttr(cur,"data-source-loc")||safeAttr(cur,"data-loc");
if(combined){
const parsed=parseLocationString(combined);
if(parsed){
const component=safeAttr(cur,"data-component")||safeAttr(cur,"data-component-name")||componentNameFromFile(parsed.file);
const fw=parsed.file.endsWith(".vue")
?"vue"
:parsed.file.endsWith(".svelte")
?"svelte"
:parsed.file.endsWith(".astro")
?"astro"
:/\.[jt]sx$/.test(parsed.file)
?"react"
:"dom";
return{
framework:fw,
component,
file:parsed.file,
line:parsed.line,
column:parsed.column,
rsc:false,
stack:component?[component]:[],
};
}
}
const explicitComp=safeAttr(cur,"data-component")||safeAttr(cur,"data-component-name");
if(explicitComp){
return{
framework:"dom",
component:explicitComp.slice(0,80),
file:"",
line:null,
column:null,
rsc:false,
stack:[explicitComp.slice(0,80)],
};
}
const tag=typeof safeGet(cur,"tagName")==="string"?safeGet(cur,"tagName").toLowerCase():"";
if(tag.includes("-")){
return{
framework:"web-component",
component:tag,
file:"",
line:null,
column:null,
rsc:false,
stack:[tag],
};
}
cur=safeGet(cur,"parentElement");
}
return null;
}
function extractTestId(el){
if(!el)return{testId:"",testIdAttr:""};
for(let i=0;i<TEST_ID_ATTRS.length;i+=1){
const attr=TEST_ID_ATTRS[i];
const val=safeAttr(el,attr);
if(val){
return{testId:val.slice(0,120),testIdAttr:attr};
}
}
return{testId:"",testIdAttr:""};
}
function formatSourceLocation(file,line=null,column=null,{includeColumn=false}={}){
if(!file)return"";
if(Number.isFinite(line)&&line>0){
if(includeColumn&&Number.isFinite(column)&&column>0){
return`${file}:${line}:${column}`;
}
return`${file}:${line}`;
}
return file;
}
function frameworkDisplayName(framework,rsc=false){
switch(framework){
case"next":
return rsc?"Next.js · RSC":"Next.js";
case"react":
return rsc?"React · RSC":"React";
case"vue":
return"Vue";
case"svelte":
return"Svelte";
case"astro":
return"Astro";
case"web-component":
return"Web Component";
default:
return"";
}
}
function formatSourceSummary(source){
if(!source||typeof source!=="object")return"";
const comp=source.component?`<${source.component}>`:"";
const loc=source.shortLocation||source.location||"";
if(comp&&loc)return`${comp} · ${loc}`;
if(loc)return loc;
if(comp)return comp;
if(source.testId)return`[${source.testIdAttr||"data-testid"}="${source.testId}"]`;
return"";
}
function hasSourceInfo(source){
if(!source||typeof source!=="object")return false;
return Boolean(source.component||source.file||source.testId);
}
function clearSourceCache(el=null){
if(!SOURCE_CACHE)return;
if(el&&typeof el==="object"){
SOURCE_CACHE.delete(el);
}
}
function inspectElementSource(el,{fresh=false,win=typeof window!=="undefined"?window:null}={}){
if(!el||typeof el!=="object")return null;
if(!fresh&&SOURCE_CACHE&&SOURCE_CACHE.has(el)){
return SOURCE_CACHE.get(el);
}
let detected=
extractReactSource(el,win)||
extractVueSource(el)||
extractSvelteSource(el)||
extractAttributeSource(el);
const{testId,testIdAttr}=extractTestId(el);
if(!detected&&!testId){
if(SOURCE_CACHE)SOURCE_CACHE.set(el,null);
return null;
}
const file=detected?.file||"";
const shortFile=basenameOfPath(file);
const line=detected?.line??null;
const column=detected?.column??null;
const location=formatSourceLocation(file,line,column,{includeColumn:false});
const shortLocation=formatSourceLocation(shortFile,line,column,{includeColumn:false});
const result={
framework:detected?.framework||"dom",
component:detected?.component||"",
file,
shortFile,
line,
column,
location,
shortLocation,
testId,
testIdAttr,
rsc:Boolean(detected?.rsc),
stack:Array.isArray(detected?.stack)?detected.stack.slice(0,MAX_STACK_ITEMS):[],
};
if(SOURCE_CACHE)SOURCE_CACHE.set(el,result);
return result;
}
exports.componentNameFromFile=componentNameFromFile;
exports.normalizeSourcePath=normalizeSourcePath;
exports.basenameOfPath=basenameOfPath;
exports.parseLocationString=parseLocationString;
exports.parseDebugStack=parseDebugStack;
exports.formatSourceLocation=formatSourceLocation;
exports.frameworkDisplayName=frameworkDisplayName;
exports.formatSourceSummary=formatSourceSummary;
exports.hasSourceInfo=hasSourceInfo;
exports.clearSourceCache=clearSourceCache;
exports.inspectElementSource=inspectElementSource;
};
__mods["core/dom.js"]=function(__req,exports){
const{inspectElementSource}=__req("core/component-source.js");
const OVERLAY_HOST_ID="dsh-redline-host";
const UTILITY_CLASS_RE=/^(?:css-[a-z0-9]+|sc-[a-zA-Z0-9]+|jsx-\d+|_[a-zA-Z0-9]{5,}|[a-z]{1,2}-[0-9a-z[\]/]+)$/;
const HASH_ID_RE=/^(?:[0-9a-f]{8,}|:r[0-9a-z]+:|react-.*-\d+|radix-.*|headlessui-.*)$/i;
function escapeIdent(value){
const str=String(value??"");
if(typeof CSS!=="undefined"&&typeof CSS.escape==="function"){
return CSS.escape(str);
}
return str.replace(/([^\w-])/g,"\\$1");
}
function isOverlayNode(node){
let cur=node;
while(cur){
if(cur.id===OVERLAY_HOST_ID||cur.id==="dsh-redline-ref-layer")return true;
if(cur.dataset&&(cur.dataset.dshRedlineForce==="1"||cur.dataset.dshRedlineIgnore==="1"))return true;
const root=typeof cur.getRootNode==="function"?cur.getRootNode():null;
if(root&&root.host&&root.host.id===OVERLAY_HOST_ID)return true;
cur=cur.parentNode||cur.host||null;
}
return false;
}
function countSelectorMatches(selector,root=typeof document!=="undefined"?document:null){
if(!selector||!root||typeof root.querySelectorAll!=="function")return 0;
try{
return root.querySelectorAll(selector).length;
}catch{
return 0;
}
}
function locate(selector,root=typeof document!=="undefined"?document:null){
if(!selector||!root||typeof root.querySelector!=="function")return null;
try{
const found=root.querySelector(selector);
return found&&!isOverlayNode(found)?found:null;
}catch{
return null;
}
}
function stableClasses(el){
if(!el||!el.classList)return[];
return[...el.classList]
.filter((c)=>c&&c.length<=36&&!c.startsWith("dsh-redline-")&&!UTILITY_CLASS_RE.test(c))
.slice(0,2);
}
function cssPath(el,root=typeof document!=="undefined"?document:null){
if(!el||el.nodeType!==1)return"";
const tag=el.tagName.toLowerCase();
for(const attr of["data-testid","data-test-id","data-cy"]){
const val=el.getAttribute?.(attr);
if(val&&val.trim()){
const sel=`[${attr}="${val.replace(/"/g,'\\"')}"]`;
if(countSelectorMatches(sel,root)===1)return sel;
}
}
const id=el.getAttribute?.("id");
if(id&&id.trim()&&!HASH_ID_RE.test(id.trim())){
const sel=`#${escapeIdent(id.trim())}`;
if(countSelectorMatches(sel,root)===1)return sel;
}
const queryRoot=
root||
(typeof el.getRootNode==="function"?el.getRootNode():null)||
(typeof document!=="undefined"?document:null);
const isUniqueTarget=(candidate)=>{
if(!candidate)return false;
if(!queryRoot||typeof queryRoot.querySelectorAll!=="function")return false;
try{
const list=queryRoot.querySelectorAll(candidate);
return list.length===1&&list[0]===el;
}catch{
return false;
}
};
const segments=[];
let cur=el;
let depth=0;
while(cur&&cur.nodeType===1&&depth<16){
const cTag=cur.tagName.toLowerCase();
if(cTag==="html")break;
const cId=cur.getAttribute?.("id");
if(cId&&cId.trim()&&!HASH_ID_RE.test(cId.trim())){
const idSeg=`#${escapeIdent(cId.trim())}`;
segments.unshift(idSeg);
const candidate=segments.join(" > ");
if(isUniqueTarget(candidate))return candidate;
break;
}
const classes=stableClasses(cur);
let seg=classes.length>0?`${cTag}.${classes.map(escapeIdent).join(".")}`:cTag;
const parent=cur.parentElement;
if(parent){
const siblings=[...parent.children].filter((s)=>s.tagName===cur.tagName);
if(siblings.length>1){
const idx=siblings.indexOf(cur)+1;
seg=`${seg}:nth-of-type(${idx})`;
}
}
segments.unshift(seg);
const candidate=segments.join(" > ");
if(isUniqueTarget(candidate))return candidate;
if(cTag==="body")break;
cur=parent;
depth+=1;
}
const best=segments.join(" > ");
if(best&&isUniqueTarget(best))return best;
const strictSegs=[];
let node=el;
while(node&&node.nodeType===1){
const nTag=node.tagName.toLowerCase();
if(nTag==="html")break;
if(nTag==="body"){
strictSegs.unshift("body");
break;
}
const parent=node.parentElement;
if(parent&&parent.children){
const idx=[...parent.children].indexOf(node)+1;
strictSegs.unshift(idx>0?`${nTag}:nth-child(${idx})`:nTag);
}else{
strictSegs.unshift(nTag);
}
const candidate=strictSegs.join(" > ");
if(isUniqueTarget(candidate))return candidate;
node=parent;
}
return strictSegs.join(" > ")||best||tag;
}
function quickLabel(el){
if(!el||el.nodeType!==1)return"";
const tag=el.tagName.toLowerCase();
const id=el.getAttribute?.("id");
if(id&&id.trim()&&!HASH_ID_RE.test(id.trim()))return`${tag}#${id.trim()}`;
const testId=el.getAttribute?.("data-testid");
if(testId&&testId.trim())return`${tag}[${testId.trim().slice(0,22)}]`;
const classes=stableClasses(el);
if(classes.length>0)return`${tag}.${classes[0]}`;
const aria=el.getAttribute?.("aria-label");
if(aria&&aria.trim())return`${tag}[${aria.trim().slice(0,20)}]`;
return tag;
}
function ancestorTrail(el,maxDepth=10){
const trail=[];
let cur=el?.parentElement??null;
while(cur&&trail.length<maxDepth){
const tag=cur.tagName?.toLowerCase?.()??"";
if(tag==="html")break;
if(!isOverlayNode(cur)){
trail.push({
element:cur,
label:quickLabel(cur),
selector:cssPath(cur),
});
}
if(tag==="body")break;
cur=cur.parentElement;
}
return trail;
}
function detectComponentName(el){
const source=inspectElementSource(el);
return source?.component||"";
}
function detectPseudos(el,getStyle=typeof getComputedStyle==="function"?getComputedStyle:null){
if(!el||el.nodeType!==1||!getStyle)return[];
const found=[];
for(const pseudo of["::before","::after"]){
try{
const cs=getStyle(el,pseudo);
const content=cs?.content;
if(content&&content!=="none"&&content!=="normal"&&content!=='""'&&content!=="''"){
found.push(pseudo);
}
}catch{
}
}
return found;
}
function elementTextSnippet(el,maxLen=140){
if(!el)return"";
const raw=String(el.innerText||el.textContent||"").replace(/\s+/g," ").trim();
return raw.length>maxLen?`${raw.slice(0,maxLen-1)}…`:raw;
}
function elementRole(el){
if(!el||el.nodeType!==1)return"";
const explicit=el.getAttribute?.("role");
if(explicit)return explicit.trim();
const tag=el.tagName.toLowerCase();
const IMPLICIT={
a:"link",
button:"button",
input:"textbox",
textarea:"textbox",
select:"combobox",
img:"img",
nav:"navigation",
main:"main",
header:"banner",
footer:"contentinfo",
aside:"complementary",
h1:"heading",
h2:"heading",
h3:"heading",
h4:"heading",
};
return IMPLICIT[tag]||"";
}
function captureViewport(win=typeof window!=="undefined"?window:null){
if(!win)return{width:0,height:0,scrollX:0,scrollY:0,dpr:1};
return{
width:Math.round(win.innerWidth||0),
height:Math.round(win.innerHeight||0),
scrollX:Math.round(win.scrollX||0),
scrollY:Math.round(win.scrollY||0),
dpr:Number((win.devicePixelRatio||1).toFixed(2)),
};
}
exports.escapeIdent=escapeIdent;
exports.isOverlayNode=isOverlayNode;
exports.countSelectorMatches=countSelectorMatches;
exports.locate=locate;
exports.cssPath=cssPath;
exports.quickLabel=quickLabel;
exports.ancestorTrail=ancestorTrail;
exports.detectComponentName=detectComponentName;
exports.detectPseudos=detectPseudos;
exports.elementTextSnippet=elementTextSnippet;
exports.elementRole=elementRole;
exports.captureViewport=captureViewport;
exports.OVERLAY_HOST_ID=OVERLAY_HOST_ID;
};
__mods["core/cssom-index.js"]=function(__req,exports){
const CACHE=new WeakMap();
const VAR_REF_RE=/var\(\s*(--[A-Za-z0-9_-]+)/g;
const ID_RE=/(?:^|[^\\])#((?:\\[^0-9a-fA-F\s]|[A-Za-z0-9_-])+)/;
const CLS_RE=/(?:^|[^\\])\.((?:\\[^0-9a-fA-F\s]|[A-Za-z0-9_-])+)/;
const TAG_RE=/^([A-Za-z][A-Za-z0-9-]*)(?=$|[:[])/;
function isInternalSheet(sheet){
const n=sheet?.ownerNode;
return Boolean(n&&(n.dataset?.rlForce==="1"||String(n.id||"").startsWith("dsh-redline")));
}
function walkCssRules(rules,visit,mediaConds=[],depth=0){
if(!rules||depth>12)return;
for(let i=0;i<rules.length;i+=1){
const r=rules[i];
if(!r)continue;
if(r.type===3&&r.styleSheet){
try{walkCssRules(r.styleSheet.cssRules,visit,mediaConds,depth+1);}catch{}
continue;
}
if(r.style&&typeof r.selectorText==="string"){
visit(r,mediaConds);
if(r.cssRules?.length)walkCssRules(r.cssRules,visit,mediaConds,depth+1);
continue;
}
if(r.cssRules?.length){
const m=(r.type===4||r.media)?String(r.conditionText||r.media?.mediaText||"").trim():"";
walkCssRules(r.cssRules,visit,m?[...mediaConds,m]:mediaConds,depth+1);
}
}
}
function walkDocumentStyleSheets(doc,visit){
if(!doc)return;
const lists=[doc.styleSheets,doc.adoptedStyleSheets];
for(const list of lists){
if(!list)continue;
for(let i=0;i<list.length;i+=1){
const sheet=list[i];
if(!sheet||isInternalSheet(sheet))continue;
let rules;
try{rules=sheet.cssRules;}catch{continue;}
if(rules)walkCssRules(rules,visit);
}
}
}
function matchesMediaConds(conds,win){
if(!conds?.length||typeof win?.matchMedia!=="function")return true;
for(let i=0;i<conds.length;i+=1){
try{
if(!win.matchMedia(conds[i]).matches)return false;
}catch{}
}
return true;
}
function splitTopLevel(str,delim){
const out=[];
let cur="";
let dp=0;
let db=0;
for(let i=0;i<str.length;i+=1){
const ch=str[i];
if(ch==="\\"&&i+1<str.length){cur+=ch+str[++i];continue;}
if(ch==="(")dp+=1;
else if(ch===")"&&dp>0)dp-=1;
else if(ch==="[")db+=1;
else if(ch==="]"&&db>0)db-=1;
if(ch===delim&&dp===0&&db===0){
if(cur.trim())out.push(cur.trim());
cur="";
}else cur+=ch;
}
if(cur.trim())out.push(cur.trim());
return out;
}
function subjectBucket(sel){
let dp=0;
let db=0;
let start=0;
for(let i=0;i<sel.length;i+=1){
const ch=sel[i];
if(ch==="\\"&&i+1<sel.length){i+=1;continue;}
if(ch==="(")dp+=1;
else if(ch===")"&&dp>0)dp-=1;
else if(ch==="[")db+=1;
else if(ch==="]"&&db>0)db-=1;
else if(dp===0&&db===0&&(ch===" "||ch===">"||ch==="+"||ch==="~"))start=i+1;
}
const subj=sel.slice(start).trim();
if(!subj||/:(?:is|where|not|has)\(/i.test(subj)||/\\[0-9a-fA-F]/.test(subj))return null;
const unesc=(s)=>s.replace(/\\([^0-9a-fA-F\s])/g,"$1");
const idM=ID_RE.exec(subj);
if(idM)return{k:"id",v:unesc(idM[1])};
const clsM=CLS_RE.exec(subj);
if(clsM)return{k:"cls",v:unesc(clsM[1])};
const tagM=TAG_RE.exec(subj);
if(tagM)return{k:"tag",v:tagM[1].toLowerCase()};
return null;
}
function pushMap(map,key,item){
let arr=map.get(key);
if(!arr){arr=[];map.set(key,arr);}
arr.push(item);
}
function captureSheetMeta(doc){
const sheets=[];
const lens=[];
for(const list of[doc.styleSheets,doc.adoptedStyleSheets]){
if(!list)continue;
for(let i=0;i<list.length;i+=1){
const s=list[i];
if(!s||isInternalSheet(s))continue;
sheets.push(s);
let len=-1;
try{len=s.cssRules?s.cssRules.length:0;}catch{}
lens.push(len);
}
}
return{sheets,lens};
}
function sameSheetMeta(a,b){
if(!a||!b||a.sheets.length!==b.sheets.length)return false;
for(let i=0;i<a.sheets.length;i+=1){
if(a.sheets[i]!==b.sheets[i]||a.lens[i]!==b.lens[i])return false;
}
return true;
}
function isStyleMutation(m){
const isRel=(n)=>{
if(!n||n.nodeType!==1)return false;
if(n.dataset?.rlForce==="1"||String(n.id||"").startsWith("dsh-redline"))return false;
const t=(n.tagName||"").toUpperCase();
return t==="STYLE"||t==="LINK";
};
if(m.type==="attributes")return isRel(m.target);
if(m.type==="characterData")return isRel(m.target?.parentNode);
if(isRel(m.target))return true;
for(const list of[m.addedNodes,m.removedNodes]){
if(!list)continue;
for(let i=0;i<list.length;i+=1)if(isRel(list[i]))return true;
}
return false;
}
function buildIndex(doc,buildCount){
const customProps=new Map();
const rootPropNames=new Set();
const byId=new Map();
const byClass=new Map();
const byTag=new Map();
const universal=[];
let totalRules=0;
let varRules=0;
walkDocumentStyleSheets(doc,(rule,mediaConds)=>{
totalRules+=1;
const st=rule.style;
const selText=rule.selectorText||"";
const isRoot=selText.includes(":root")||selText.includes("html")||selText.includes(":host");
for(let i=0;i<st.length;i+=1){
const name=st[i];
if(!name||!name.startsWith("--")||name.startsWith("--rl-")||name.startsWith("--lr-"))continue;
const val=st.getPropertyValue(name).trim();
if(val&&(!customProps.has(name)||isRoot))customProps.set(name,val);
if(isRoot)rootPropNames.add(name);
}
const cssText=String(st.cssText||"");
if(!cssText.includes("var(--"))return;
const varNames=[];
VAR_REF_RE.lastIndex=0;
let m;
while((m=VAR_REF_RE.exec(cssText))!==null){
if(!m[1].startsWith("--rl-")&&!m[1].startsWith("--lr-")&&!varNames.includes(m[1]))varNames.push(m[1]);
}
if(!varNames.length)return;
varRules+=1;
for(const sel of splitTopLevel(selText,",")){
const entry={selector:sel,varNames,mediaConds};
const b=subjectBucket(sel);
if(!b)universal.push(entry);
else if(b.k==="id")pushMap(byId,b.v,entry);
else if(b.k==="cls")pushMap(byClass,b.v,entry);
else pushMap(byTag,b.v,entry);
}
});
return{
customProps,
rootPropNames,
varBuckets:{byId,byClass,byTag,universal},
pseudoRules:null,
rootValueMap:null,
stats:{totalRules,varRules,buildCount},
};
}
function getCssomIndex(doc){
if(!doc)return buildIndex(null,0);
let state=CACHE.get(doc);
if(!state){
state={dirty:true,meta:null,index:null,buildCount:0,observer:null};
if(typeof MutationObserver==="function"&&doc.head){
try{
const obs=new MutationObserver((muts)=>{
for(let i=0;i<muts.length;i+=1){
if(isStyleMutation(muts[i])){state.dirty=true;break;}
}
});
obs.observe(doc.head,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["href","media","disabled"]});
state.observer=obs;
}catch{}
}
CACHE.set(doc,state);
}
const meta=captureSheetMeta(doc);
if(state.dirty||!state.index||!sameSheetMeta(state.meta,meta)){
state.buildCount+=1;
state.index=buildIndex(doc,state.buildCount);
state.meta=meta;
state.dirty=false;
}
return state.index;
}
function queryMatchingVarTokens(el,doc,maxTokens=10){
if(!el||!doc||typeof el.matches!=="function")return[];
const{varBuckets}=getCssomIndex(doc);
const win=doc.defaultView||(typeof window!=="undefined"?window:null);
const groups=[];
if(el.id){const g=varBuckets.byId.get(el.id);if(g)groups.push(g);}
const cl=el.classList;
if(cl){
for(let i=0;i<cl.length;i+=1){
const g=varBuckets.byClass.get(cl[i]);
if(g)groups.push(g);
}
}
const tag=(el.tagName||"").toLowerCase();
if(tag){const g=varBuckets.byTag.get(tag);if(g)groups.push(g);}
if(varBuckets.universal.length)groups.push(varBuckets.universal);
const out=[];
const seen=new Set();
for(let g=0;g<groups.length&&out.length<maxTokens;g+=1){
const arr=groups[g];
for(let i=0;i<arr.length&&out.length<maxTokens;i+=1){
const entry=arr[i];
if(!matchesMediaConds(entry.mediaConds,win))continue;
let hit=false;
try{hit=el.matches(entry.selector);}catch{continue;}
if(!hit)continue;
for(let j=0;j<entry.varNames.length&&out.length<maxTokens;j+=1){
const v=entry.varNames[j];
if(!seen.has(v)){seen.add(v);out.push(v);}
}
}
}
return out;
}
function invalidateCssomIndex(doc){
const s=doc&&CACHE.get(doc);
if(s)s.dirty=true;
}
function disposeCssomIndex(doc){
const s=doc&&CACHE.get(doc);
if(!s)return;
try{s.observer?.disconnect();}catch{}
CACHE.delete(doc);
}
exports.walkCssRules=walkCssRules;
exports.walkDocumentStyleSheets=walkDocumentStyleSheets;
exports.matchesMediaConds=matchesMediaConds;
exports.getCssomIndex=getCssomIndex;
exports.queryMatchingVarTokens=queryMatchingVarTokens;
exports.invalidateCssomIndex=invalidateCssomIndex;
exports.disposeCssomIndex=disposeCssomIndex;
};
__mods["core/telemetry-bus.js"]=function(__req,exports){
const SENSITIVE_QUERY_RE=
/^(?:token|access_token|refresh_token|id_token|key|apikey|api_key|secret|client_secret|auth|authorization|password|passwd|pwd|session|sessionid|sig|signature|jwt|code)$|token|secret|password|apikey/i;
const INTERNAL_URL_RE=/(?:^|\/)\.lr(?:\/|$|\?)/;
const API_URL_RE=/\/api\/|\.json(\?|$)/i;
const RE_AUTH=/\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi;
const RE_KEY=
/\b(sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{12,}|pk_(?:live|test)_[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z\-_]{20,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|dsh_(?:live|sec)_[A-Za-z0-9_-]{10,})\b/g;
const RE_JWT=/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}\b/g;
const RE_QS=
/([?&](?:token|access_token|refresh_token|id_token|key|apikey|api_key|secret|client_secret|auth|authorization|password|passwd|pwd|session|sessionid|sig|signature|jwt)=)[^&#\s]+/gi;
const RE_KV=
/(\b(?:authorization|api[-_]?key|secret|password|passwd|access[-_]?token|refresh[-_]?token)\b\s*[:=]\s*["']?)([^\s"',;}{]+)/gi;
function isInternalRedlineRequest(rawUrl){
return typeof rawUrl==="string"&&rawUrl.length>0&&INTERNAL_URL_RE.test(rawUrl);
}
function redactSensitiveText(input,maxLen=320){
if(typeof input!=="string"||!input)return"";
const out=input
.replace(RE_AUTH,"$1 [redacted]")
.replace(RE_KEY,"[redacted-key]")
.replace(RE_JWT,"[redacted-jwt]")
.replace(RE_QS,"$1[redacted]")
.replace(RE_KV,"$1[redacted]")
.replace(/[\u0000-\u001f\u007f]+/g," ")
.replace(/\s{2,}/g," ")
.trim();
return maxLen>0&&out.length>maxLen?`${out.slice(0,Math.max(0,maxLen-1))}…`:out;
}
function scrubTelemetryUrl(rawUrl,baseOrigin="",maxLen=240){
if(typeof rawUrl!=="string"||!rawUrl.trim())return"";
const limit=Number.isFinite(Number(maxLen))&&Number(maxLen)>0?Number(maxLen):240;
try{
const fallback=
baseOrigin||
(typeof window!=="undefined"&&window.location&&window.location.origin
?window.location.origin
:"http://localhost");
const parsed=new URL(rawUrl,fallback);
const params=new URLSearchParams(parsed.search);
let mutated=false;
for(const key of Array.from(params.keys())){
if(SENSITIVE_QUERY_RE.test(key)){
params.set(key,"[redacted]");
mutated=true;
}
}
const qs=mutated?(params.toString()?`?${params.toString()}`:""):parsed.search;
return`${baseOrigin&&parsed.origin===baseOrigin?"":parsed.origin}${parsed.pathname}${qs}`.slice(0,limit);
}catch{
return redactSensitiveText(rawUrl,limit);
}
}
function formatConsoleArgs(args,maxLen=280){
const parts=[];
for(const item of Array.isArray(args)?args:[args]){
if(item===null||item===undefined)parts.push(String(item));
else if(item instanceof Error)parts.push(`${item.name||"Error"}: ${item.message||""}`.trim());
else if(typeof item==="object"){
try{
parts.push(JSON.stringify(item));
}catch{
parts.push(Object.prototype.toString.call(item));
}
}else{
parts.push(String(item));
}
}
return redactSensitiveText(parts.join(" "),maxLen);
}
const nowMs=()=>
typeof performance!=="undefined"&&typeof performance.now==="function"?performance.now():Date.now();
function resolveEnv(opts={}){
return{
win:opts.targetWindow!==undefined?opts.targetWindow:(typeof window!=="undefined"?window:null),
cons:opts.targetConsole!==undefined?opts.targetConsole:(typeof console!=="undefined"?console:null),
xhr:
opts.targetXhrProto!==undefined
?opts.targetXhrProto
:(typeof XMLHttpRequest!=="undefined"?XMLHttpRequest.prototype:null),
base:typeof opts.baseOrigin==="string"?opts.baseOrigin:"",
};
}
function createMethodPatch(target,prop,buildWrapper,onInstall){
let orig=null;
let wrapped=null;
let active=false;
return{
isPatched:()=>active,
ensure(){
if(active)return true;
if(!target||typeof target[prop]!=="function")return false;
if(wrapped&&orig){
active=true;
return true;
}
orig=target[prop];
wrapped=buildWrapper((ctx,args)=>orig.apply(ctx,args));
try{
target[prop]=wrapped;
active=true;
if(onInstall)onInstall();
return true;
}catch{
orig=null;
wrapped=null;
return false;
}
},
release(){
if(!active)return;
if(target&&orig&&target[prop]===wrapped){
try{
target[prop]=orig;
orig=null;
wrapped=null;
}catch{
}
}
active=false;
},
};
}
function createTelemetryBus(options={}){
const{win,cons,xhr,base}=resolveEnv(options);
const origin=()=>base||(win&&win.location&&win.location.origin?win.location.origin:"");
const subs={
windowError:new Set(),
consoleError:new Set(),
consoleWarn:new Set(),
network:new Set(),
networkDetail:new Set(),
networkSuccessApi:new Set(),
};
const counts={windowListeners:0,consoleError:0,consoleWarn:0,fetch:0,xhr:0};
const xhrMeta=new WeakMap();
let winAttached=false;
function emit(set,ev){
for(const sub of set){
try{
sub.handler(ev);
}catch{
}
}
}
function emitNet(ev,detailPromise){
if(subs.network.size===0)return;
if(!detailPromise){
emit(subs.network,ev);
return;
}
for(const sub of subs.network){
if(!sub.networkDetail){
try{
sub.handler(ev);
}catch{
}
}
}
detailPromise.then((detail)=>{
if(subs.networkDetail.size>0){
emit(subs.networkDetail,detail&&detail!==ev.detail?{...ev,detail}:ev);
}
});
}
function failNet(transport,method,rawUrl,status,message,detail,startPerf,aborted,detailPromise){
const endPerf=nowMs();
emitNet(
{
channel:"network",
transport,
method,
url:scrubTelemetryUrl(rawUrl,origin(),240),
status,
failed:true,
...(aborted?{aborted:true}:{}),
startPerf,
endPerf,
durationMs:Math.max(0,Math.round(endPerf-startPerf)),
message,
detail,
},
detailPromise
);
}
const onWinError=(ev)=>{
if(subs.windowError.size===0||!ev)return;
const message=redactSensitiveText(String(ev.message||(ev.error&&ev.error.message)||"Uncaught runtime error"),280);
const errorMessage=ev.error?formatConsoleArgs([ev.error],280):message;
const source=ev.filename
?redactSensitiveText(`${scrubTelemetryUrl(ev.filename,origin(),240)}${ev.lineno?`:${ev.lineno}`:""}`,140)
:"window.error";
emit(subs.windowError,{channel:"runtime",subtype:"error",perfNow:nowMs(),message,errorMessage,source});
};
const onRejection=(ev)=>{
if(subs.windowError.size===0||!ev)return;
const r=ev.reason;
const raw=
r instanceof Error
?`${r.name||"Error"}: ${r.message||""}`.trim()
:typeof r==="string"
?r
:r===undefined
?""
:formatConsoleArgs([r],260);
const reasonText=redactSensitiveText(String(raw||""),260);
emit(subs.windowError,{
channel:"runtime",
subtype:"unhandledrejection",
perfNow:nowMs(),
reasonText,
message:reasonText?`Unhandled rejection: ${reasonText}`:"Unhandled rejection: Promise rejected",
source:"unhandledrejection",
});
};
const makeConsolePatch=(level,set,key)=>
createMethodPatch(
cons,
level,
(callOrig)=>
function patchedRedlineConsole(...args){
if(set.size>0){
try{
const message=formatConsoleArgs(args,280);
if(message){
emit(set,{
channel:"console",
level,
perfNow:nowMs(),
message,
isInternal:message.includes("[dsh-redline]"),
source:`console.${level}`,
});
}
}catch{
}
}
return callOrig(this,args);
},
()=>{
counts[key]+=1;
}
);
const errPatch=makeConsolePatch("error",subs.consoleError,"consoleError");
const warnPatch=makeConsolePatch("warn",subs.consoleWarn,"consoleWarn");
const fetchPatch=createMethodPatch(
win,
"fetch",
(callOrig)=>
function patchedRedlineFetch(input,init){
if(subs.network.size===0)return callOrig(this,arguments);
const rawUrl=
typeof input==="string"
?input
:input&&typeof input.url==="string"
?input.url
:typeof URL!=="undefined"&&input instanceof URL
?input.href
:"";
if(isInternalRedlineRequest(rawUrl))return callOrig(this,arguments);
const method=String((init&&init.method)||(input&&typeof input==="object"&&input.method)||"GET")
.toUpperCase()
.slice(0,12);
const startPerf=nowMs();
let promise;
try{
promise=callOrig(this,arguments);
}catch(err){
const msg=redactSensitiveText(String((err&&err.message)||err||"Network request failed"),280);
failNet("fetch",method,rawUrl,0,msg,msg.slice(0,140),startPerf,false,null);
throw err;
}
if(promise&&typeof promise.then==="function"){
promise.then(
(res)=>{
if(subs.network.size===0||!res)return;
const status=Number(res.status);
const finalUrl=res.url||rawUrl;
if(Number.isFinite(status)&&status>=400){
const st=typeof res.statusText==="string"?res.statusText:"";
const baseDetail=redactSensitiveText(st,140);
let detailPromise=null;
if(subs.networkDetail.size>0&&typeof res.clone==="function"){
try{
const cloned=res.clone();
if(cloned&&typeof cloned.text==="function"){
detailPromise=cloned
.text()
.then((t)=>(t?redactSensitiveText(t,140):baseDetail))
.catch(()=>baseDetail);
}
}catch{
}
}
failNet(
"fetch",
method,
finalUrl,
status,
redactSensitiveText(`HTTP ${status}${st?` ${st}`:""}`,280),
baseDetail,
startPerf,
false,
detailPromise
);
}else if(subs.networkSuccessApi.size>0){
const url=scrubTelemetryUrl(finalUrl,origin(),240);
if(API_URL_RE.test(url)||method!=="GET"){
const endPerf=nowMs();
emit(subs.networkSuccessApi,{
channel:"network",
transport:"fetch",
method,
url,
status:Number.isFinite(status)?status:200,
failed:false,
startPerf,
endPerf,
durationMs:Math.max(0,Math.round(endPerf-startPerf)),
message:"",
detail:"",
});
}
}
},
(err)=>{
if(subs.network.size===0)return;
const msg=redactSensitiveText(String((err&&err.message)||err||"Network request failed"),280);
failNet("fetch",method,rawUrl,0,msg,msg.slice(0,140),startPerf,false,null);
}
);
}
return promise;
},
()=>{
counts.fetch+=1;
}
);
const xhrOpenPatch=createMethodPatch(xhr,"open",(callOrig)=>
function patchedRedlineXhrOpen(method,url){
if(subs.network.size>0){
xhrMeta.set(this,{method:String(method||"GET").toUpperCase().slice(0,12),url:String(url||"")});
}
return callOrig(this,arguments);
}
);
const xhrSendPatch=createMethodPatch(
xhr,
"send",
(callOrig)=>
function patchedRedlineXhrSend(){
const meta=xhrMeta.get(this);
if(subs.network.size>0&&meta&&!isInternalRedlineRequest(meta.url)&&typeof this.addEventListener==="function"){
const startPerf=nowMs();
let aborted=false;
const onAbort=()=>{
aborted=true;
};
const onLoadEnd=()=>{
if(typeof this.removeEventListener==="function"){
this.removeEventListener("loadend",onLoadEnd);
this.removeEventListener("abort",onAbort);
}
if(subs.network.size===0)return;
const status=Number.isFinite(Number(this.status))?Number(this.status):0;
if(status===0||status>=400){
const st=typeof this.statusText==="string"?this.statusText:"";
let detail=redactSensitiveText(st,140);
if(subs.networkDetail.size>0){
try{
if(typeof this.responseText==="string"&&this.responseText){
detail=redactSensitiveText(this.responseText,140);
}
}catch{
}
}
const msg=status>=400?redactSensitiveText(`HTTP ${status}${st?` ${st}`:""}`,280):"XHR network failure";
failNet("xhr",meta.method,this.responseURL||meta.url,status,msg,detail,startPerf,aborted,null);
}
};
this.addEventListener("abort",onAbort);
this.addEventListener("loadend",onLoadEnd);
}
return callOrig(this,arguments);
},
()=>{
counts.xhr+=1;
}
);
function subscribe(opts){
if(!opts||typeof opts.onEvent!=="function")return()=>{};
const wantWin=opts.windowError===true;
const wantErr=opts.consoleError===true;
const wantWarn=opts.consoleWarn===true;
const wantNet=opts.network===true;
const wantDet=wantNet&&opts.networkDetail===true;
const wantOk=wantNet&&opts.networkSuccessApi===true;
const rec={handler:opts.onEvent,networkDetail:wantDet};
if(wantWin){
subs.windowError.add(rec);
if(!winAttached&&win&&typeof win.addEventListener==="function"){
win.addEventListener("error",onWinError,true);
win.addEventListener("unhandledrejection",onRejection,true);
winAttached=true;
counts.windowListeners+=1;
}
}
if(wantErr){
subs.consoleError.add(rec);
errPatch.ensure();
}
if(wantWarn){
subs.consoleWarn.add(rec);
warnPatch.ensure();
}
if(wantNet){
subs.network.add(rec);
if(wantDet)subs.networkDetail.add(rec);
if(wantOk)subs.networkSuccessApi.add(rec);
fetchPatch.ensure();
if(xhrOpenPatch.ensure()&&!xhrSendPatch.ensure())xhrOpenPatch.release();
}
let active=true;
return function unsubscribe(){
if(!active)return;
active=false;
if(wantWin){
subs.windowError.delete(rec);
if(winAttached&&subs.windowError.size===0){
try{
win.removeEventListener("error",onWinError,true);
win.removeEventListener("unhandledrejection",onRejection,true);
}catch{
}
winAttached=false;
}
}
if(wantErr){
subs.consoleError.delete(rec);
if(subs.consoleError.size===0)errPatch.release();
}
if(wantWarn){
subs.consoleWarn.delete(rec);
if(subs.consoleWarn.size===0)warnPatch.release();
}
if(wantNet){
subs.network.delete(rec);
if(wantDet)subs.networkDetail.delete(rec);
if(wantOk)subs.networkSuccessApi.delete(rec);
if(subs.network.size===0){
fetchPatch.release();
xhrOpenPatch.release();
xhrSendPatch.release();
}
}
};
}
return{
subscribe,
matchesEnv:(cWin,cCons,cXhr,cBase)=>cWin===win&&cCons===cons&&cXhr===xhr&&(cBase||"")===base,
getStats:()=>({
subscribers:{
windowError:subs.windowError.size,
consoleError:subs.consoleError.size,
consoleWarn:subs.consoleWarn.size,
network:subs.network.size,
networkDetail:subs.networkDetail.size,
networkSuccessApi:subs.networkSuccessApi.size,
},
patched:{
windowListeners:winAttached,
consoleError:errPatch.isPatched(),
consoleWarn:warnPatch.isPatched(),
fetch:fetchPatch.isPatched(),
xhr:xhrOpenPatch.isPatched()&&xhrSendPatch.isPatched(),
},
wrapInstallCounts:{...counts},
}),
};
}
const BUS_BY_ENV=new WeakMap();
function getTelemetryBus(options={}){
if(options&&options.bus&&typeof options.bus.subscribe==="function")return options.bus;
const env=resolveEnv(options);
const key=
(env.win&&typeof env.win==="object"?env.win:null)||
(env.cons&&typeof env.cons==="object"?env.cons:null)||
(env.xhr&&typeof env.xhr==="object"?env.xhr:null);
if(!key)return createTelemetryBus(options);
let bucket=BUS_BY_ENV.get(key);
if(!bucket){
bucket=[];
BUS_BY_ENV.set(key,bucket);
}
for(const existing of bucket){
if(existing.matchesEnv(env.win,env.cons,env.xhr,env.base))return existing;
}
const bus=createTelemetryBus(options);
bucket.push(bus);
return bus;
}
exports.isInternalRedlineRequest=isInternalRedlineRequest;
exports.redactSensitiveText=redactSensitiveText;
exports.scrubTelemetryUrl=scrubTelemetryUrl;
exports.formatConsoleArgs=formatConsoleArgs;
exports.createTelemetryBus=createTelemetryBus;
exports.getTelemetryBus=getTelemetryBus;
};
__mods["core/handoff-context.js"]=function(__req,exports){
const{isOverlayNode}=__req("core/dom.js");
const{getCssomIndex,queryMatchingVarTokens}=__req("core/cssom-index.js");
const{isInternalRedlineRequest,redactSensitiveText,scrubTelemetryUrl,getTelemetryBus}=__req("core/telemetry-bus.js");
const DEFAULT_ERROR_WINDOW_MS=10_000;
const MAX_RECENT_ERRORS=8;
const MAX_BUFFER_ERRORS=32;
const SKIP_HTML_TAGS=new Set(["SCRIPT","STYLE","NOSCRIPT","TEMPLATE","IFRAME"]);
const SEMANTIC_ATTRS=[
"id",
"class",
"role",
"type",
"name",
"href",
"src",
"alt",
"placeholder",
"disabled",
"checked",
"aria-label",
"aria-labelledby",
"aria-expanded",
"aria-selected",
"aria-invalid",
"aria-current",
"data-testid",
"data-test-id",
"data-state",
"data-variant",
"data-slot",
"data-component",
];
const COMPUTED_STYLE_PROPS=[
"display",
"position",
"width",
"height",
"padding",
"margin",
"gap",
"flex-direction",
"align-items",
"justify-content",
"font-family",
"font-size",
"font-weight",
"line-height",
"color",
"background-color",
"border",
"border-radius",
"opacity",
"z-index",
];
const TOKEN_MATCH_PROPS=[
"color",
"background-color",
"border-top-color",
"font-family",
"border-top-left-radius",
];
function scrubHandoffUrl(rawUrl,baseOrigin=""){
return scrubTelemetryUrl(rawUrl,baseOrigin,240);
}
function cleanClassList(el,maxCount=12){
if(!el||!el.classList)return[];
const out=[];
for(const cls of el.classList){
if(!cls||cls.startsWith("dsh-redline-")||cls.startsWith("lr-"))continue;
out.push(cls);
if(out.length>=maxCount)break;
}
return out;
}
function escapeAttrVal(value){
return String(value).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}
function formatOpeningTag(el,{includeStyle=false}={}){
const tag=String(el.tagName||"div").toLowerCase();
const attrs=[];
for(const name of SEMANTIC_ATTRS){
if(typeof el.hasAttribute!=="function"||!el.hasAttribute(name))continue;
let raw=el.getAttribute(name);
if(raw===null)continue;
if(name==="class"){
const clean=cleanClassList(el,12);
if(clean.length===0)continue;
raw=clean.join(" ");
}else if(name==="href"||name==="src"){
if(/^\s*data:/i.test(raw)){
raw="[data-uri]";
}else{
raw=scrubHandoffUrl(raw,typeof window!=="undefined"&&window.location?window.location.origin:"");
if(raw.length>90)raw=`${raw.slice(0,89)}…`;
}
}else if(raw.length>100){
raw=`${raw.slice(0,99)}…`;
}
if(raw===""&&(name==="disabled"||name==="checked")){
attrs.push(name);
}else{
attrs.push(`${name}="${escapeAttrVal(raw)}"`);
}
}
if(includeStyle&&typeof el.getAttribute==="function"){
const inlineStyle=(el.getAttribute("style")||"").trim();
if(inlineStyle&&inlineStyle.length<=90&&!/data:/i.test(inlineStyle)){
attrs.push(`style="${escapeAttrVal(inlineStyle)}"`);
}
}
return attrs.length>0?`<${tag} ${attrs.join(" ")}>`:`<${tag}>`;
}
function serializeMinimalNode(node,depth,opts){
if(!node)return"";
if(node.nodeType===3){
const text=String(node.textContent||"").replace(/\s+/g," ").trim();
if(!text)return"";
return text.length>80?`${text.slice(0,79)}…`:text;
}
if(node.nodeType!==1)return"";
if(isOverlayNode(node))return"";
const upperTag=String(node.tagName||"").toUpperCase();
if(SKIP_HTML_TAGS.has(upperTag))return"";
const lowerTag=upperTag.toLowerCase();
const openTag=formatOpeningTag(node,{includeStyle:opts.includeInlineStyle});
if(upperTag==="SVG"){
return`${openTag}…</svg>`;
}
const voidTags=new Set(["area","base","br","col","embed","hr","img","input","link","meta","source","track","wbr"]);
if(voidTags.has(lowerTag)){
return openTag;
}
const childNodes=Array.from(node.childNodes||[]).filter((child)=>{
if(child.nodeType===3)return String(child.textContent||"").trim()!=="";
if(child.nodeType!==1)return false;
if(isOverlayNode(child))return false;
return!SKIP_HTML_TAGS.has(String(child.tagName||"").toUpperCase());
});
if(childNodes.length===0){
return`${openTag}</${lowerTag}>`;
}
if(depth>=opts.maxDepth){
const textPreview=String(node.textContent||"").replace(/\s+/g," ").trim();
const compactText=textPreview
?textPreview.length>48
?`${textPreview.slice(0,47)}…`
:textPreview
:"…";
return`${openTag}${compactText}</${lowerTag}>`;
}
const parts=[];
let shown=0;
for(const child of childNodes){
if(shown>=opts.maxChildren)break;
const chunk=serializeMinimalNode(child,depth+1,opts);
if(!chunk)continue;
parts.push(chunk);
shown+=1;
}
const omitted=childNodes.length-shown;
if(omitted>0){
parts.push(`<!-- +${omitted} more -->`);
}
return`${openTag}${parts.join("")}</${lowerTag}>`;
}
function extractMinimalHtmlSubtree(el,options={}){
if(!el||el.nodeType!==1)return{html:"",parentTag:""};
const maxDepth=Number.isFinite(Number(options.maxDepth))?Math.max(0,Math.min(4,Number(options.maxDepth))):2;
const maxChildren=Number.isFinite(Number(options.maxChildren))?Math.max(1,Math.min(16,Number(options.maxChildren))):6;
const maxChars=Number.isFinite(Number(options.maxHtmlChars))?Math.max(120,Math.min(2000,Number(options.maxHtmlChars))):560;
const includeInlineStyle=options.includeInlineStyle===true;
let html=serializeMinimalNode(el,0,{maxDepth,maxChildren,includeInlineStyle});
if(html.length>maxChars){
html=`${html.slice(0,Math.max(0,maxChars-2))}…`;
}
let parentTag="";
const parent=el.parentElement;
if(parent&&parent.nodeType===1&&!isOverlayNode(parent)){
const pTag=String(parent.tagName||"").toUpperCase();
if(pTag!=="HTML"&&pTag!=="BODY"){
parentTag=formatOpeningTag(parent,{includeStyle:false}).slice(0,140);
}
}
return{html,parentTag};
}
const REGION_ROOT_TAGS=new Set(["ARTICLE","SECTION","FORM","DIALOG","ASIDE","HEADER","FOOTER","NAV","FIELDSET"]);
const GENERIC_ROOT_IDS=new Set(["root","app","__next","__nuxt","main","page","top"]);
function elementRegionSegment(node){
const tag=String(node.tagName||"div").toLowerCase();
const id=typeof node.getAttribute==="function"?(node.getAttribute("id")||"").trim():"";
if(id&&!GENERIC_ROOT_IDS.has(id.toLowerCase())&&!id.startsWith("dsh-redline")){
return`${tag}#${id}`;
}
const testId=
typeof node.getAttribute==="function"
?(node.getAttribute("data-testid")||node.getAttribute("data-test-id")||node.getAttribute("data-component")||"").trim()
:"";
if(testId){
return`${tag}[data-testid="${testId}"]`;
}
const classes=cleanClassList(node,2);
let suffix=classes.length>0?`.${classes.join(".")}`:"";
const parent=node.parentElement;
if(parent&&parent.childNodes){
const sameTagSiblings=Array.from(parent.childNodes).filter(
(n)=>n&&n.nodeType===1&&String(n.tagName||"").toUpperCase()===String(node.tagName||"").toUpperCase()
);
if(sameTagSiblings.length>1){
const idx=sameTagSiblings.indexOf(node);
if(idx>=0)suffix+=`:nth-of-type(${idx+1})`;
}
}
return`${tag}${suffix}`;
}
function findSemanticRegionSelector(el){
if(!el||el.nodeType!==1)return"";
let cur=el.parentElement;
let fallbackIdSeg="";
let fallbackCardSeg="";
let hops=0;
while(cur&&cur.nodeType===1&&hops<12){
hops+=1;
const upper=String(cur.tagName||"").toUpperCase();
if(upper==="BODY"||upper==="HTML"||upper==="MAIN")break;
if(isOverlayNode(cur)){
cur=cur.parentElement;
continue;
}
const id=typeof cur.getAttribute==="function"?(cur.getAttribute("id")||"").trim():"";
const hasUniqueId=Boolean(id&&!GENERIC_ROOT_IDS.has(id.toLowerCase())&&!id.startsWith("dsh-redline"));
const testId=
typeof cur.getAttribute==="function"
?(cur.getAttribute("data-testid")||cur.getAttribute("data-test-id")||cur.getAttribute("data-component")||"").trim()
:"";
if(REGION_ROOT_TAGS.has(upper)){
const seg=elementRegionSegment(cur);
const grand=cur.parentElement;
if(!hasUniqueId&&!testId&&grand&&grand.nodeType===1){
const gId=typeof grand.getAttribute==="function"?(grand.getAttribute("id")||"").trim():"";
if(gId&&!GENERIC_ROOT_IDS.has(gId.toLowerCase())){
return`${String(grand.tagName||"div").toLowerCase()}#${gId} > ${seg}`;
}
}
return seg;
}
if(!fallbackIdSeg&&(hasUniqueId||testId)){
fallbackIdSeg=elementRegionSegment(cur);
}
if(!fallbackCardSeg){
const cls=cleanClassList(cur,6).join(" ");
if(/(?:^|\s|[-_])(card|panel|modal|dialog|drawer|widget|tile|banner|toolbar|sidebar|popover)(?:\s|[-_]|$)/i.test(cls)){
fallbackCardSeg=elementRegionSegment(cur);
}
}
cur=cur.parentElement;
}
return fallbackIdSeg||fallbackCardSeg||"";
}
function readRootDesignTokens(doc){
const valueToToken=new Map();
if(!doc||!doc.documentElement||typeof window==="undefined"||typeof window.getComputedStyle!=="function"){
return valueToToken;
}
const index=getCssomIndex(doc);
if(index.rootValueMap)return index.rootValueMap;
try{
const rootStyle=window.getComputedStyle(doc.documentElement);
for(const name of index.rootPropNames){
const resolved=rootStyle.getPropertyValue(name).trim();
if(resolved&&!valueToToken.has(resolved)){
valueToToken.set(resolved,name);
}
}
}catch{
}
index.rootValueMap=valueToToken;
return valueToToken;
}
function extractRelevantClassesAndTokens(el,options={}){
if(!el||el.nodeType!==1)return{classes:[],tokens:[]};
const maxClasses=Number.isFinite(Number(options.maxClasses))?Number(options.maxClasses):12;
const maxTokens=Number.isFinite(Number(options.maxTokens))?Number(options.maxTokens):10;
const classes=cleanClassList(el,maxClasses);
const tokenMap=new Map();
const canCompute=typeof window!=="undefined"&&typeof window.getComputedStyle==="function";
const computed=canCompute?window.getComputedStyle(el):null;
const recordTokenName=(name)=>{
if(!name||!name.startsWith("--")||name.startsWith("--lr-")||tokenMap.has(name))return;
if(tokenMap.size>=maxTokens)return;
const val=computed?computed.getPropertyValue(name).trim():"";
tokenMap.set(name,val||"");
};
const inlineStyle=typeof el.getAttribute==="function"?el.getAttribute("style")||"":"";
if(inlineStyle){
const varRe=/var\(\s*(--[A-Za-z0-9_-]+)/g;
let m;
while((m=varRe.exec(inlineStyle))!==null){
recordTokenName(m[1]);
}
const declRe=/(--[A-Za-z0-9_-]+)\s*:\s*([^;]+)/g;
while((m=declRe.exec(inlineStyle))!==null){
if(!m[1].startsWith("--lr-")&&tokenMap.size<maxTokens){
tokenMap.set(m[1],m[2].trim());
}
}
}
const doc=el.ownerDocument||(typeof document!=="undefined"?document:null);
if(doc&&typeof el.matches==="function"&&tokenMap.size<maxTokens){
try{
for(const name of queryMatchingVarTokens(el,doc,maxTokens)){
recordTokenName(name);
if(tokenMap.size>=maxTokens)break;
}
}catch{
}
}
if(computed&&tokenMap.size<maxTokens&&doc){
const rootTokens=readRootDesignTokens(doc);
for(const prop of TOKEN_MATCH_PROPS){
if(tokenMap.size>=maxTokens)break;
const val=computed.getPropertyValue(prop).trim();
if(!val)continue;
const matchedName=rootTokens.get(val);
if(matchedName&&!tokenMap.has(matchedName)){
tokenMap.set(matchedName,val);
}
}
}
const tokens=[];
for(const[name,val]of tokenMap.entries()){
tokens.push(val?`${name}: ${val.slice(0,64)}`:name);
}
return{classes,tokens};
}
function extractCompactComputedStyles(el){
if(!el||el.nodeType!==1||typeof window==="undefined"||typeof window.getComputedStyle!=="function"){
return null;
}
const computed=window.getComputedStyle(el);
if(!computed)return null;
const out={};
for(const prop of COMPUTED_STYLE_PROPS){
const val=computed.getPropertyValue(prop).trim();
if(!val||val==="none"||val==="normal"||val==="auto"||val==="0px"||val==="rgba(0, 0, 0, 0)"){
continue;
}
out[prop]=val.slice(0,80);
}
return Object.keys(out).length>0?out:null;
}
function extractSmartDomContext(el,options={}){
if(!el||el.nodeType!==1)return null;
const smartContextBudget=options.smartContextBudget!==false;
const{html,parentTag}=extractMinimalHtmlSubtree(el,{
maxDepth:smartContextBudget?2:3,
maxChildren:smartContextBudget?6:10,
maxHtmlChars:smartContextBudget?560:1200,
includeInlineStyle:!smartContextBudget,
});
const{classes,tokens}=extractRelevantClassesAndTokens(el,{
maxClasses:12,
maxTokens:10,
});
const regionSelector=findSemanticRegionSelector(el);
const result={
mode:smartContextBudget?"smart":"full",
html,
};
if(parentTag)result.parentTag=parentTag;
if(regionSelector)result.regionSelector=regionSelector;
if(classes.length>0)result.classes=classes;
if(tokens.length>0)result.tokens=tokens;
if(!smartContextBudget){
const computed=extractCompactComputedStyles(el);
if(computed)result.computed=computed;
}
return result;
}
function errorDedupeKey(entry){
return[
entry.kind||"",
entry.method||"",
entry.url||"",
entry.status??"",
entry.message||"",
].join("|");
}
function mergeRecentErrors(listA=[],listB=[],maxEntries=MAX_RECENT_ERRORS){
const combined=[...(Array.isArray(listA)?listA:[]),...(Array.isArray(listB)?listB:[])]
.filter((entry)=>entry&&typeof entry==="object"&&typeof entry.message==="string"&&entry.message.trim()!=="");
const byKey=new Map();
for(const item of combined){
const key=errorDedupeKey(item);
const existing=byKey.get(key);
if(!existing){
byKey.set(key,{...item});
}else{
const nextCount=(existing.count||1)+(item.count||1);
const fresher=(item.ageMs??Number.MAX_SAFE_INTEGER)<(existing.ageMs??Number.MAX_SAFE_INTEGER)?item:existing;
byKey.set(key,{...fresher,count:nextCount});
}
}
return Array.from(byKey.values())
.sort((a,b)=>(b.ageMs??0)-(a.ageMs??0))
.slice(-maxEntries);
}
function createPassiveErrorMonitor(options={}){
const windowMs=Number.isFinite(Number(options.windowMs))?Math.max(1000,Number(options.windowMs)):DEFAULT_ERROR_WINDOW_MS;
const maxEntries=Number.isFinite(Number(options.maxEntries))?Math.max(4,Number(options.maxEntries)):MAX_RECENT_ERRORS;
const bufferLimit=Number.isFinite(Number(options.bufferLimit))?Math.max(maxEntries,Number(options.bufferLimit)):MAX_BUFFER_ERRORS;
const nowFn=typeof options.now==="function"?options.now:()=>Date.now();
const win=options.targetWindow!==undefined?options.targetWindow:(typeof window!=="undefined"?window:null);
const baseOrigin=
typeof options.baseOrigin==="string"
?options.baseOrigin
:(win&&win.location&&win.location.origin?win.location.origin:"");
const entries=[];
let active=true;
function appendSanitizedItem(item){
if(!active||!item||!item.message)return;
if(item.message.includes("[dsh-redline]"))return;
entries.push(item);
if(entries.length>bufferLimit){
entries.splice(0,entries.length-bufferLimit);
}
}
function pushEntry(entry){
if(!active||!entry)return;
const cleanMsg=redactSensitiveText(String(entry.message||""),280);
if(!cleanMsg)return;
const item={
kind:entry.kind||"runtime",
at:Number.isFinite(Number(entry.at))?Number(entry.at):nowFn(),
message:cleanMsg,
};
if(entry.method)item.method=String(entry.method).toUpperCase().slice(0,12);
if(entry.url)item.url=scrubHandoffUrl(String(entry.url),baseOrigin);
if(Number.isFinite(Number(entry.status)))item.status=Number(entry.status);
if(entry.source)item.source=redactSensitiveText(String(entry.source),140);
appendSanitizedItem(item);
}
const bus=getTelemetryBus(options);
const unsubscribe=bus.subscribe({
windowError:true,
consoleError:true,
network:true,
onEvent(ev){
if(!active||!ev)return;
if(ev.channel==="console"){
if(ev.isInternal||!ev.message)return;
appendSanitizedItem({
kind:"console",
at:nowFn(),
message:ev.message,
source:ev.source||"console.error",
});
}else if(ev.channel==="runtime"){
if(!ev.message)return;
appendSanitizedItem({
kind:"runtime",
at:nowFn(),
message:ev.message,
source:ev.source||(ev.subtype==="unhandledrejection"?"unhandledrejection":"window.error"),
});
}else if(ev.channel==="network"&&ev.failed){
if(!ev.message)return;
const item={
kind:"network",
at:nowFn(),
message:ev.message,
};
if(ev.method)item.method=ev.method;
if(ev.url)item.url=ev.url;
if(Number.isFinite(Number(ev.status)))item.status=Number(ev.status);
appendSanitizedItem(item);
}
},
});
function getRecentErrors(nowTs=nowFn(),customWindowMs=windowMs){
const cutoff=nowTs-Math.max(0,Number(customWindowMs)||windowMs);
const deduped=new Map();
for(const item of entries){
if(item.at<cutoff||item.at>nowTs+1000)continue;
const ageMs=Math.max(0,Math.round(nowTs-item.at));
const key=errorDedupeKey(item);
const prev=deduped.get(key);
if(!prev){
deduped.set(key,{
kind:item.kind,
ageMs,
message:item.message,
...(item.method?{method:item.method}:{}),
...(item.url?{url:item.url}:{}),
...(item.status!==undefined?{status:item.status}:{}),
...(item.source?{source:item.source}:{}),
});
}else{
deduped.set(key,{
...prev,
ageMs:Math.min(prev.ageMs,ageMs),
count:(prev.count||1)+1,
});
}
}
return Array.from(deduped.values())
.sort((a,b)=>b.ageMs-a.ageMs)
.slice(-maxEntries);
}
function clear(){
entries.length=0;
}
function destroy(){
if(!active)return;
active=false;
unsubscribe();
}
return{
getRecentErrors,
recordError:pushEntry,
clear,
destroy,
};
}
exports.isInternalRedlineRequest=isInternalRedlineRequest;
exports.redactSensitiveText=redactSensitiveText;
exports.scrubHandoffUrl=scrubHandoffUrl;
exports.extractMinimalHtmlSubtree=extractMinimalHtmlSubtree;
exports.findSemanticRegionSelector=findSemanticRegionSelector;
exports.extractRelevantClassesAndTokens=extractRelevantClassesAndTokens;
exports.extractCompactComputedStyles=extractCompactComputedStyles;
exports.extractSmartDomContext=extractSmartDomContext;
exports.mergeRecentErrors=mergeRecentErrors;
exports.createPassiveErrorMonitor=createPassiveErrorMonitor;
exports.DEFAULT_ERROR_WINDOW_MS=DEFAULT_ERROR_WINDOW_MS;
exports.MAX_RECENT_ERRORS=MAX_RECENT_ERRORS;
exports.MAX_BUFFER_ERRORS=MAX_BUFFER_ERRORS;
};
__mods["core/geometry.js"]=function(__req,exports){
function roundPx(value){
return Math.round(Number(value)||0);
}
function clampAxis(desired,size,extent,margin=12){
const max=Math.max(margin,extent-size-margin);
return Math.max(margin,Math.min(max,desired));
}
function boxOfRect(rect){
const left=Number(rect?.left)||0;
const top=Number(rect?.top)||0;
const width=Math.max(0,Number(rect?.width)||0);
const height=Math.max(0,Number(rect?.height)||0);
return{
left,
top,
width,
height,
right:rect?.right!=null?Number(rect.right):left+width,
bottom:rect?.bottom!=null?Number(rect.bottom):top+height,
};
}
function placePopover(anchorRect,panelSize,viewport,margin=14){
const a=boxOfRect(anchorRect);
const pw=Math.max(120,Number(panelSize?.width)||340);
const ph=Math.max(100,Number(panelSize?.height)||260);
const vw=Math.max(320,Number(viewport?.width)||1280);
const vh=Math.max(320,Number(viewport?.height)||800);
const gap=14;
const spaceRight=vw-a.right-margin;
const spaceLeft=a.left-margin;
const spaceBottom=vh-a.bottom-margin;
const spaceTop=a.top-margin;
let chosen;
if(spaceRight>=pw+gap){
chosen={side:"right",x:a.right+gap,y:a.top};
}else if(spaceLeft>=pw+gap){
chosen={side:"left",x:a.left-pw-gap,y:a.top};
}else if(spaceBottom>=ph+gap){
chosen={side:"bottom",x:a.left+(a.width-pw)/2,y:a.bottom+gap};
}else if(spaceTop>=ph+gap){
chosen={side:"top",x:a.left+(a.width-pw)/2,y:a.top-ph-gap};
}else if(spaceRight>=spaceLeft){
chosen={side:"right",x:a.right+gap,y:a.top};
}else{
chosen={side:"top",x:a.left+(a.width-pw)/2,y:a.top-ph-gap};
}
return{
left:Math.round(clampAxis(chosen.x,pw,vw,margin)),
top:Math.round(clampAxis(chosen.y,ph,vh,margin)),
side:chosen.side,
};
}
function overlapCenter(start,end,otherStart,otherEnd){
const lo=Math.max(start,otherStart);
const hi=Math.min(end,otherEnd);
if(hi>lo)return(lo+hi)/2;
return(start+end)/2;
}
function makeVerticalGuide(side,x,y1,y2,extStart,extEnd){
const from=Math.min(y1,y2);
const to=Math.max(y1,y2);
const distance=roundPx(to-from);
if(distance<=0)return null;
const extensions=[];
if(extStart!==undefined&&extEnd!==undefined&&Math.abs(extEnd-extStart)>1){
extensions.push({
axis:"h",
x:Math.min(extStart,extEnd),
y:y2,
length:Math.abs(extEnd-extStart),
});
}
return{side,axis:"v",x,start:from,end:to,distance,extensions};
}
function makeHorizontalGuide(side,y,x1,x2,extStart,extEnd){
const from=Math.min(x1,x2);
const to=Math.max(x1,x2);
const distance=roundPx(to-from);
if(distance<=0)return null;
const extensions=[];
if(extStart!==undefined&&extEnd!==undefined&&Math.abs(extEnd-extStart)>1){
extensions.push({
axis:"v",
x:x2,
y:Math.min(extStart,extEnd),
length:Math.abs(extEnd-extStart),
});
}
return{side,axis:"h",y,start:from,end:to,distance,extensions};
}
function measureBetween(rectA,rectB){
const a=boxOfRect(rectA);
const b=boxOfRect(rectB);
const guides=[];
const aInsideB=a.left>=b.left&&a.right<=b.right&&a.top>=b.top&&a.bottom<=b.bottom;
const bInsideA=b.left>=a.left&&b.right<=a.right&&b.top>=a.top&&b.bottom<=a.bottom;
if(aInsideB||bInsideA){
const inner=aInsideB?a:b;
const outer=aInsideB?b:a;
const cx=inner.left+inner.width/2;
const cy=inner.top+inner.height/2;
for(const g of[
makeVerticalGuide("top",cx,outer.top,inner.top),
makeVerticalGuide("bottom",cx,inner.bottom,outer.bottom),
makeHorizontalGuide("left",cy,outer.left,inner.left),
makeHorizontalGuide("right",cy,inner.right,outer.right),
]){
if(g)guides.push(g);
}
return guides;
}
const cx=overlapCenter(a.left,a.right,b.left,b.right);
const cy=overlapCenter(a.top,a.bottom,b.top,b.bottom);
const xOverlaps=Math.min(a.right,b.right)>Math.max(a.left,b.left);
const yOverlaps=Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top);
if(b.bottom<=a.top){
const g=makeVerticalGuide("top",cx,b.bottom,a.top,xOverlaps?undefined:cx,xOverlaps?undefined:cx<b.left?b.left:b.right);
if(g)guides.push(g);
}else if(b.top>=a.bottom){
const g=makeVerticalGuide("bottom",cx,a.bottom,b.top,xOverlaps?undefined:cx,xOverlaps?undefined:cx<b.left?b.left:b.right);
if(g)guides.push(g);
}
if(b.right<=a.left){
const g=makeHorizontalGuide("left",cy,b.right,a.left,yOverlaps?undefined:cy,yOverlaps?undefined:cy<b.top?b.top:b.bottom);
if(g)guides.push(g);
}else if(b.left>=a.right){
const g=makeHorizontalGuide("right",cy,a.right,b.left,yOverlaps?undefined:cy,yOverlaps?undefined:cy<b.top?b.top:b.bottom);
if(g)guides.push(g);
}
if(guides.length===0){
const td=makeVerticalGuide("top",cx,a.top,b.top);
const ld=makeHorizontalGuide("left",cy,a.left,b.left);
if(td)guides.push(td);
if(ld)guides.push(ld);
}
return guides;
}
function toSpacing(guides,targetMeta){
if(!Array.isArray(guides)||guides.length===0)return null;
const out={
to:targetMeta?.label||"",
selector:targetMeta?.selector||"",
parent:Boolean(targetMeta?.parent),
};
for(const g of guides){
if(g&&g.side&&Number.isFinite(g.distance))out[g.side]=g.distance;
}
return out;
}
function pxNum(value){
const n=parseFloat(value);
return Number.isFinite(n)?n:0;
}
function boxModelOf(el,getStyle=typeof getComputedStyle==="function"?getComputedStyle:null){
if(!el||!getStyle)return null;
const cs=getStyle(el);
if(!cs)return null;
return{
margin:{
top:pxNum(cs.marginTop),
right:pxNum(cs.marginRight),
bottom:pxNum(cs.marginBottom),
left:pxNum(cs.marginLeft),
},
padding:{
top:pxNum(cs.paddingTop),
right:pxNum(cs.paddingRight),
bottom:pxNum(cs.paddingBottom),
left:pxNum(cs.paddingLeft),
},
border:{
top:pxNum(cs.borderTopWidth),
right:pxNum(cs.borderRightWidth),
bottom:pxNum(cs.borderBottomWidth),
left:pxNum(cs.borderLeftWidth),
},
display:cs.display||"",
flexDirection:cs.flexDirection||"row",
rowGap:pxNum(cs.rowGap),
columnGap:pxNum(cs.columnGap),
};
}
function marginBandsFor(box,model){
if(!model)return[];
const{margin:m}=model;
const bands=[];
if(m.top>0)bands.push({kind:"margin",side:"top",value:roundPx(m.top),left:box.left,top:box.top-m.top,width:box.width,height:m.top});
if(m.bottom>0)bands.push({kind:"margin",side:"bottom",value:roundPx(m.bottom),left:box.left,top:box.bottom,width:box.width,height:m.bottom});
if(m.left>0)bands.push({kind:"margin",side:"left",value:roundPx(m.left),left:box.left-m.left,top:box.top,width:m.left,height:box.height});
if(m.right>0)bands.push({kind:"margin",side:"right",value:roundPx(m.right),left:box.right,top:box.top,width:m.right,height:box.height});
return bands;
}
function paddingBandsFor(box,model){
if(!model)return[];
const{padding:p,border:b}=model;
const il=box.left+b.left;
const it=box.top+b.top;
const iw=Math.max(0,box.width-b.left-b.right);
const ih=Math.max(0,box.height-b.top-b.bottom);
const bands=[];
if(p.top>0)bands.push({kind:"padding",side:"top",value:roundPx(p.top),left:il,top:it,width:iw,height:p.top});
if(p.bottom>0)bands.push({kind:"padding",side:"bottom",value:roundPx(p.bottom),left:il,top:it+ih-p.bottom,width:iw,height:p.bottom});
if(p.left>0)bands.push({kind:"padding",side:"left",value:roundPx(p.left),left:il,top:it+p.top,width:p.left,height:Math.max(0,ih-p.top-p.bottom)});
if(p.right>0)bands.push({kind:"padding",side:"right",value:roundPx(p.right),left:il+iw-p.right,top:it+p.top,width:p.right,height:Math.max(0,ih-p.top-p.bottom)});
return bands;
}
function gapBandsFor(el,model){
if(!el||!model)return[];
if(!model.display.includes("flex")&&!model.display.includes("grid"))return[];
if(model.rowGap<=0&&model.columnGap<=0)return[];
const children=[...el.children]
.map((c)=>boxOfRect(c.getBoundingClientRect()))
.filter((r)=>r.width>0&&r.height>0);
if(children.length<2)return[];
const bands=[];
for(let i=0;i<children.length-1&&bands.length<24;i+=1){
const a=children[i];
const b=children[i+1];
const sameRow=Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top);
if(sameRow&&b.left>a.right&&model.columnGap>0){
const gapW=b.left-a.right;
if(gapW<=model.columnGap+4){
bands.push({
kind:"gap",
side:"column",
value:roundPx(gapW),
left:a.right,
top:Math.max(a.top,b.top),
width:gapW,
height:Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top),
});
}
}else if(!sameRow&&b.top>a.bottom&&model.rowGap>0){
const gapH=b.top-a.bottom;
if(gapH<=model.rowGap+4){
bands.push({
kind:"gap",
side:"row",
value:roundPx(gapH),
left:Math.min(a.left,b.left),
top:a.bottom,
width:Math.max(a.right,b.right)-Math.min(a.left,b.left),
height:gapH,
});
}
}
}
return bands;
}
function snapAngle(from,to,stepDeg=15){
const dx=to.x-from.x;
const dy=to.y-from.y;
const dist=Math.hypot(dx,dy);
if(dist<0.001)return{x:to.x,y:to.y};
const stepRad=(stepDeg*Math.PI)/180;
const snapped=Math.round(Math.atan2(dy,dx)/stepRad)*stepRad;
return{
x:from.x+Math.cos(snapped)*dist,
y:from.y+Math.sin(snapped)*dist,
};
}
function clusterEdgePins(entries,viewport,margin=20){
const clusters=[];
const vw=viewport.width||1280;
const vh=viewport.height||800;
const offscreen=[];
for(const entry of entries){
const{x,y,pin}=entry;
if(x>=0&&x<=vw&&y>=0&&y<=vh)continue;
let side="bottom";
let cx=clampAxis(x,42,vw,margin);
let cy=clampAxis(y,28,vh,margin);
if(y<0){
side="top";
cy=margin;
}else if(y>vh){
side="bottom";
cy=vh-40-margin;
}else if(x<0){
side="left";
cx=margin;
}else{
side="right";
cx=vw-48-margin;
}
offscreen.push({side,x:cx,y:cy,pins:[pin]});
}
for(const item of offscreen){
const existing=clusters.find((c)=>c.side===item.side&&Math.hypot(c.x-item.x,c.y-item.y)<46);
if(existing)existing.pins.push(item.pins[0]);
else clusters.push(item);
}
return clusters;
}
const ALL_DOCK_SLOTS=[
"bottom-center",
"bottom-left",
"bottom-right",
"top-center",
"top-left",
"top-right",
];
function computeDockRect(dockPos,dockSize,viewport,margin=16){
const vw=Math.max(320,Number(viewport?.width)||1280);
const vh=Math.max(240,Number(viewport?.height)||800);
const rawW=Math.max(120,Number(dockSize?.width)||460);
const width=Math.min(rawW,Math.max(120,vw-margin*2));
const height=Math.max(36,Number(dockSize?.height)||48);
const isTop=String(dockPos||"").startsWith("top");
const isLeft=String(dockPos||"").endsWith("left");
const isRight=String(dockPos||"").endsWith("right");
const left=isLeft
?margin
:isRight
?Math.max(margin,vw-width-margin)
:Math.max(margin,(vw-width)/2);
const top=isTop?margin:Math.max(margin,vh-height-margin);
return{
left:Math.round(left),
top:Math.round(top),
width:Math.round(width),
height:Math.round(height),
};
}
function pickBestDock(point,dockSize,viewport,currentDock="bottom-center",margin=16){
const vw=Math.max(320,Number(viewport?.width)||1280);
const vh=Math.max(240,Number(viewport?.height)||800);
const px=Number(point?.x)||0;
const py=Number(point?.y)||0;
const hysteresis=26;
let best=null;
for(const slot of ALL_DOCK_SLOTS){
const isTop=slot.startsWith("top");
const isLeft=slot.endsWith("left");
const isRight=slot.endsWith("right");
const anchorX=isLeft?vw*0.18:isRight?vw*0.82:vw*0.5;
const anchorY=isTop?vh*0.16:vh*0.84;
const anchorDist=Math.hypot(px-anchorX,py-anchorY);
const score=slot===currentDock?Math.max(0,anchorDist-hysteresis):anchorDist;
if(!best||score<best.score){
best={dock:slot,score};
}
}
const rect=computeDockRect(best.dock,dockSize,{width:vw,height:vh},margin);
const cx=rect.left+rect.width/2;
const cy=rect.top+rect.height/2;
const distance=Math.hypot(px-cx,py-cy);
const magnetRadius=260;
const magnetStrength=Math.max(0,Math.min(1,1-distance/magnetRadius));
return{
dock:best.dock,
rect,
distance:Math.round(distance),
magnetStrength:Number(magnetStrength.toFixed(3)),
};
}
function stepDockTilt(currentTilt,dx,dtMs,reducedMotion=false){
if(reducedMotion)return 0;
const REF_DT=1000/60;
const stepDt=dtMs>0?Math.min(100,Math.max(1,dtMs)):REF_DT;
const dtNorm=stepDt/REF_DT;
const targetTilt=Math.max(-2.2,Math.min(2.2,(dx/dtNorm)*0.14));
const decay=Math.pow(0.72,dtNorm);
const next=currentTilt*decay+targetTilt*(1-decay);
return Math.abs(next)<0.04?0:next;
}
exports.roundPx=roundPx;
exports.clampAxis=clampAxis;
exports.boxOfRect=boxOfRect;
exports.placePopover=placePopover;
exports.measureBetween=measureBetween;
exports.toSpacing=toSpacing;
exports.boxModelOf=boxModelOf;
exports.marginBandsFor=marginBandsFor;
exports.paddingBandsFor=paddingBandsFor;
exports.gapBandsFor=gapBandsFor;
exports.snapAngle=snapAngle;
exports.clusterEdgePins=clusterEdgePins;
exports.computeDockRect=computeDockRect;
exports.pickBestDock=pickBestDock;
exports.stepDockTilt=stepDockTilt;
};
__mods["core/color-a11y.js"]=function(__req,exports){
function parseColor(value){
if(!value||typeof value!=="string")return null;
const str=value.trim().toLowerCase();
if(str==="transparent")return{r:0,g:0,b:0,a:0};
if(str.startsWith("#")){
const hex=str.slice(1);
if(hex.length===3||hex.length===4){
const r=parseInt(hex[0]+hex[0],16);
const g=parseInt(hex[1]+hex[1],16);
const b=parseInt(hex[2]+hex[2],16);
const a=hex.length===4?parseInt(hex[3]+hex[3],16)/255:1;
if([r,g,b].every(Number.isFinite))return{r,g,b,a};
}else if(hex.length===6||hex.length===8){
const r=parseInt(hex.slice(0,2),16);
const g=parseInt(hex.slice(2,4),16);
const b=parseInt(hex.slice(4,6),16);
const a=hex.length===8?parseInt(hex.slice(6,8),16)/255:1;
if([r,g,b].every(Number.isFinite))return{r,g,b,a};
}
return null;
}
const m=/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(str);
if(m){
const r=Math.max(0,Math.min(255,Math.round(Number(m[1]))));
const g=Math.max(0,Math.min(255,Math.round(Number(m[2]))));
const b=Math.max(0,Math.min(255,Math.round(Number(m[3]))));
let a=1;
if(m[4]!==undefined){
a=m[4].endsWith("%")?parseFloat(m[4])/100:parseFloat(m[4]);
}
if([r,g,b,a].every(Number.isFinite))return{r,g,b,a:Math.max(0,Math.min(1,a))};
}
const h=/^hsla?\(\s*(-?[\d.]+)(?:deg)?\s*[,\s]\s*([\d.]+)%\s*[,\s]\s*([\d.]+)%(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(str);
if(h){
const hue=(((parseFloat(h[1])%360)+360)%360)/360;
const sat=Math.max(0,Math.min(1,parseFloat(h[2])/100));
const lig=Math.max(0,Math.min(1,parseFloat(h[3])/100));
let a=1;
if(h[4]!==undefined){
a=h[4].endsWith("%")?parseFloat(h[4])/100:parseFloat(h[4]);
}
if([hue,sat,lig,a].every(Number.isFinite)){
const q=lig<0.5?lig*(1+sat):lig+sat-lig*sat;
const p=2*lig-q;
const hue2rgb=(t)=>{
let tt=t;
if(tt<0)tt+=1;
if(tt>1)tt-=1;
if(tt<1/6)return p+(q-p)*6*tt;
if(tt<1/2)return q;
if(tt<2/3)return p+(q-p)*(2/3-tt)*6;
return p;
};
const r=Math.round((sat===0?lig:hue2rgb(hue+1/3))*255);
const g=Math.round((sat===0?lig:hue2rgb(hue))*255);
const b=Math.round((sat===0?lig:hue2rgb(hue-1/3))*255);
return{r,g,b,a:Math.max(0,Math.min(1,a))};
}
}
return null;
}
function hexOf(color){
if(!color)return"#000000";
const toHex=(n)=>Math.max(0,Math.min(255,Math.round(n))).toString(16).padStart(2,"0");
return`#${toHex(color.r)}${toHex(color.g)}${toHex(color.b)}`;
}
function colorDistanceRgb(a,b){
const c1=typeof a==="string"?parseColor(a):a;
const c2=typeof b==="string"?parseColor(b):b;
if(!c1||!c2)return Infinity;
const rMean=(c1.r+c2.r)/2;
const dr=c1.r-c2.r;
const dg=c1.g-c2.g;
const db=c1.b-c2.b;
const dist=Math.sqrt(
(2+rMean/256)*dr*dr+
4*dg*dg+
(2+(255-rMean)/256)*db*db
);
const da=Math.abs((c1.a??1)-(c2.a??1))*255;
return Math.round((dist+da)*100)/100;
}
function blendColor(base,target,amount){
const t=Math.max(0,Math.min(1,amount));
return{
r:Math.round(base.r+(target.r-base.r)*t),
g:Math.round(base.g+(target.g-base.g)*t),
b:Math.round(base.b+(target.b-base.b)*t),
a:1,
};
}
function compositeOver(fg,bg){
const a=fg.a??1;
return{
r:Math.round(fg.r*a+bg.r*(1-a)),
g:Math.round(fg.g*a+bg.g*(1-a)),
b:Math.round(fg.b*a+bg.b*(1-a)),
a:1,
};
}
function relativeLuminance(rgb){
const chan=(c)=>{
const s=c/255;
return s<=0.03928?s/12.92:Math.pow((s+0.055)/1.055,2.4);
};
return 0.2126*chan(rgb.r)+0.7152*chan(rgb.g)+0.0722*chan(rgb.b);
}
function contrastRatio(fgInput,bgInput){
const fg=typeof fgInput==="string"?parseColor(fgInput):fgInput;
const bg=typeof bgInput==="string"?parseColor(bgInput):bgInput;
if(!fg||!bg)return null;
const compFg=fg.a<1?compositeOver(fg,bg):fg;
const l1=relativeLuminance(compFg);
const l2=relativeLuminance(bg);
const ratio=(Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);
return Math.round(ratio*100)/100;
}
function proposeContrastFix(textColorStr,bgColorStr,minRatio=4.5){
const fg=parseColor(textColorStr);
const bg=parseColor(bgColorStr);
if(!fg||!bg)return null;
const beforeRatio=contrastRatio(fg,bg);
if(beforeRatio===null||beforeRatio>=minRatio)return null;
const white={r:255,g:255,b:255,a:1};
const black={r:0,g:0,b:0,a:1};
const searchToward=(extreme)=>{
if(contrastRatio(extreme,bg)<minRatio)return null;
let lo=0;
let hi=1;
let best=extreme;
for(let i=0;i<16;i+=1){
const mid=(lo+hi)/2;
const cand=blendColor(fg,extreme,mid);
const r=contrastRatio(cand,bg);
if(r>=minRatio){
best=cand;
hi=mid;
}else{
lo=mid;
}
}
return{color:best,amount:hi,ratio:contrastRatio(best,bg)};
};
const towardWhite=searchToward(white);
const towardBlack=searchToward(black);
let pick=null;
if(towardWhite&&towardBlack){
pick=towardWhite.amount<=towardBlack.amount?towardWhite:towardBlack;
}else{
pick=towardWhite||towardBlack;
}
if(!pick)return null;
return{
check:"contrast",
prop:"color",
before:hexOf(fg),
after:hexOf(pick.color),
ratioBefore:beforeRatio,
ratioAfter:pick.ratio,
};
}
function evaluateLiveContrast(fgInput,bgInput,options={}){
const rawFg=typeof fgInput==="string"?parseColor(fgInput):fgInput;
const rawBg=typeof bgInput==="string"?parseColor(bgInput):bgInput;
if(!rawFg||!rawBg)return null;
const opacity=Number.isFinite(Number(options.opacity))
?Math.max(0,Math.min(1,Number(options.opacity)))
:1;
const bg=rawBg.a<1?compositeOver(rawBg,{r:255,g:255,b:255,a:1}):rawBg;
const fgWithOpacity={
r:rawFg.r,
g:rawFg.g,
b:rawFg.b,
a:Math.max(0,Math.min(1,(rawFg.a??1)*opacity)),
};
const effectiveFg=fgWithOpacity.a<1?compositeOver(fgWithOpacity,bg):fgWithOpacity;
const ratio=contrastRatio(effectiveFg,bg);
if(ratio===null)return null;
const fontSizePx=Number.isFinite(Number(options.fontSizePx))?Number(options.fontSizePx):14;
const fontWeight=Number.isFinite(Number(options.fontWeight))?Number(options.fontWeight):400;
const isLargeText=fontSizePx>=24||(fontSizePx>=18.66&&fontWeight>=700);
const thresholdAA=isLargeText?3.0:4.5;
const thresholdAAA=isLargeText?4.5:7.0;
const aaPass=ratio>=thresholdAA;
const aaaPass=ratio>=thresholdAAA;
const grade=aaaPass?"AAA":aaPass?(isLargeText?"AA Large":"AA"):"Fail";
const fgHex=hexOf(effectiveFg);
const bgHex=hexOf(bg);
const fixAA=!aaPass?proposeContrastFix(fgHex,bgHex,thresholdAA):null;
const fixAAA=!aaaPass?proposeContrastFix(fgHex,bgHex,thresholdAAA):null;
return{
ratio,
ratioText:`${ratio.toFixed(2)}:1`,
fgHex,
bgHex,
fontSizePx,
fontWeight,
isLargeText,
thresholdAA,
thresholdAAA,
aaPass,
aaaPass,
grade,
fixAA,
fixAAA,
};
}
function effectiveBackgroundColor(
el,
getStyle=typeof getComputedStyle==="function"?getComputedStyle:null,
bgCache=null
){
const fallback={r:17,g:19,b:25,a:1};
if(!el||!getStyle)return fallback;
if(bgCache&&bgCache.has(el)){
return bgCache.get(el);
}
const chain=[];
let cur=el;
let base=null;
while(cur&&cur.nodeType===1){
if(bgCache&&bgCache.has(cur)){
base=bgCache.get(cur);
break;
}
const parsed=parseColor(getStyle(cur).backgroundColor);
chain.push({node:cur,color:parsed});
if(parsed&&parsed.a>=0.99){
base={r:255,g:255,b:255,a:1};
break;
}
cur=cur.parentElement;
}
let acc=base||{r:255,g:255,b:255,a:1};
let sawColor=Boolean(base);
for(let i=chain.length-1;i>=0;i-=1){
const entry=chain[i];
if(entry.color&&entry.color.a>0){
acc=compositeOver(entry.color,acc);
sawColor=true;
}
if(bgCache){
bgCache.set(entry.node,sawColor?acc:fallback);
}
}
return sawColor?acc:fallback;
}
function deriveAltText(descriptor){
const aria=String(descriptor?.ariaLabel||"").trim();
if(aria)return aria;
const caption=String(descriptor?.figcaption||"").trim();
if(caption)return caption;
const title=String(descriptor?.title||"").trim();
if(title)return title;
const src=String(descriptor?.src||"").trim();
if(!src||src.startsWith("data:"))return"Preview graphic";
const clean=src.split("?")[0].split("#")[0];
const base=clean.slice(clean.lastIndexOf("/")+1).replace(/\.[a-z0-9]{2,5}$/i,"");
const words=base.replace(/[-_]+/g," ").replace(/\s+/g," ").trim();
if(!words)return"Image";
return words[0].toUpperCase()+words.slice(1);
}
function imageFormatHint(src){
const s=String(src||"").trim();
if(s.startsWith("data:image/svg"))return"SVG";
if(s.startsWith("data:image/")){
const m=/^data:image\/([a-z0-9+.-]+)/i.exec(s);
return m?m[1].toUpperCase():"DATA";
}
const clean=s.split("?")[0].split("#")[0];
const m=/\.([a-z0-9]{2,5})$/i.exec(clean);
if(!m)return"";
const ext=m[1].toLowerCase();
return ext==="jpg"?"JPEG":ext.toUpperCase();
}
function imageScaleNote(natural,rendered){
if(!natural||!rendered||natural.w<=0||natural.h<=0||rendered.w<=0||rendered.h<=0)return null;
const ratioW=rendered.w/natural.w;
const ratioH=rendered.h/natural.h;
const maxRatio=Math.max(ratioW,ratioH);
const minRatio=Math.min(ratioW,ratioH);
if(maxRatio>1.25)return{kind:"upscaled",percent:Math.round((maxRatio-1)*100)};
if(minRatio<0.5)return{kind:"downscaled",percent:Math.round((1-minRatio)*100)};
return null;
}
function overflowWidth(rect,viewportOrBounds){
if(!rect)return null;
let boundsLeft=0;
let boundsRight=0;
if(typeof viewportOrBounds==="object"&&viewportOrBounds!==null){
boundsLeft=Number(viewportOrBounds.left??0);
boundsRight=Number(viewportOrBounds.right??(boundsLeft+Number(viewportOrBounds.width??0)));
}else{
boundsRight=Number(viewportOrBounds);
}
if(!Number.isFinite(boundsRight)||boundsRight<=boundsLeft)return null;
const left=Number(rect.left??0);
const right=Number(rect.right??left+rect.width);
if(!Number.isFinite(right))return null;
const rightExcess=Math.round(right-boundsRight);
const leftExcess=Math.round(boundsLeft-left);
const excess=Math.max(rightExcess,leftExcess);
return excess>1?excess:null;
}
function proposeTargetSizeFix(rect,display=""){
if(!rect)return null;
const w=Math.round(rect.width||0);
const h=Math.round(rect.height||0);
if(Math.min(w,h)>=40)return null;
const css={};
if(w<40)css["min-width"]="40px";
if(h<40)css["min-height"]="40px";
if(display==="inline"){
css.display="inline-flex";
css["align-items"]="center";
css["justify-content"]="center";
}
const targetW=Math.max(40,w);
const targetH=Math.max(40,h);
const props=Object.keys(css).filter((p)=>p==="min-width"||p==="min-height");
return{
check:"targetSize",
prop:props.join(" / ")||"min-height",
before:`${w}×${h}px`,
after:`${targetW}×${targetH}px`,
css,
summary:`Resize target ${w}×${h}px → ≥${targetW}×${targetH}px`,
};
}
function proposeOverflowFix(excess,scrollWidth=0,clientWidth=0){
if(!Number.isFinite(excess)||excess<=1)return null;
const css={
"max-width":"100%",
"box-sizing":"border-box",
};
if(scrollWidth>clientWidth+1){
css["overflow-x"]="auto";
}
return{
check:"overflow",
prop:"max-width",
before:`+${Math.round(excess)}px overflow`,
after:"max-width: 100%",
css,
summary:`Constrain +${Math.round(excess)}px overflow with max-width: 100%`,
};
}
function applyAuditFixLive(target,fix,getStyle=typeof getComputedStyle==="function"?getComputedStyle:null){
if(!target||!fix)return{changes:[],edits:{},revert:()=>{}};
const changes=[];
const edits={};
const undoSteps=[];
if(fix.removeAttr&&typeof fix.removeAttr==="string"){
const name=fix.removeAttr;
const had=typeof target.hasAttribute==="function"?target.hasAttribute(name):false;
const prev=typeof target.getAttribute==="function"?target.getAttribute(name):null;
if(typeof target.removeAttribute==="function")target.removeAttribute(name);
changes.push({prop:`[${name}]`,before:fix.before||prev||"(set)",after:"(removed)"});
undoSteps.push(()=>{
if(had&&prev!==null&&typeof target.setAttribute==="function")target.setAttribute(name,prev);
});
}else if(fix.attrs&&typeof fix.attrs==="object"){
for(const[name,rawVal]of Object.entries(fix.attrs)){
const value=String(rawVal);
const had=typeof target.hasAttribute==="function"?target.hasAttribute(name):false;
const prev=typeof target.getAttribute==="function"?target.getAttribute(name):null;
if(typeof target.setAttribute==="function")target.setAttribute(name,value);
changes.push({prop:`[${name}]`,before:prev||"(missing)",after:value});
undoSteps.push(()=>{
if(had&&prev!==null)target.setAttribute(name,prev);
else target.removeAttribute(name);
});
}
}else if(fix.attr&&typeof fix.attr.name==="string"){
const{name,value}=fix.attr;
const had=typeof target.hasAttribute==="function"?target.hasAttribute(name):false;
const prev=typeof target.getAttribute==="function"?target.getAttribute(name):null;
target.setAttribute(name,value);
changes.push({prop:`[${name}]`,before:fix.before||prev||"(missing)",after:value});
undoSteps.push(()=>{
if(had&&prev!==null)target.setAttribute(name,prev);
else target.removeAttribute(name);
});
}else if(fix.prop==="alt"||fix.prop==="aria-label"){
const name=fix.prop;
const had=typeof target.hasAttribute==="function"?target.hasAttribute(name):false;
const prev=typeof target.getAttribute==="function"?target.getAttribute(name):null;
target.setAttribute(name,fix.after);
changes.push({prop:`[${name}]`,before:fix.before||prev||"(missing)",after:fix.after});
undoSteps.push(()=>{
if(had&&prev!==null)target.setAttribute(name,prev);
else target.removeAttribute(name);
});
}
const hasAttrOnlyFix=Boolean(fix.removeAttr||fix.attrs||fix.attr||fix.prop==="alt"||fix.prop==="aria-label");
const cssMap=fix.css&&typeof fix.css==="object"
?fix.css
:(!hasAttrOnlyFix&&fix.prop?{[fix.prop]:fix.after}:null);
if(cssMap&&target.style){
const cs=getStyle?getStyle(target):null;
for(const[prop,afterVal]of Object.entries(cssMap)){
const prevInline=target.style.getPropertyValue(prop);
const prevPrio=target.style.getPropertyPriority(prop);
const computedBefore=
(prop===fix.prop&&fix.before)||
(cs&&typeof cs.getPropertyValue==="function"?cs.getPropertyValue(prop).trim():"")||
prevInline||
"auto";
target.style.setProperty(prop,String(afterVal),"important");
changes.push({prop,before:computedBefore,after:String(afterVal)});
edits[prop]=String(afterVal);
undoSteps.push(()=>{
if(prevInline)target.style.setProperty(prop,prevInline,prevPrio);
else target.style.removeProperty(prop);
});
}
}
return{
changes,
edits,
revert(){
for(let i=undoSteps.length-1;i>=0;i-=1){
undoSteps[i]();
}
},
};
}
function auditElement(el,options={}){
const getStyle=options.getStyle??(typeof getComputedStyle==="function"?getComputedStyle:null);
const rows=[];
if(!el||el.nodeType!==1||!getStyle)return rows;
const cs=options.computedStyle||getStyle(el);
const tag=el.tagName.toLowerCase();
const rect=options.rect||el.getBoundingClientRect();
const hasDirectText=[...(el.childNodes||[])].some((n)=>n.nodeType===3&&n.textContent.trim().length>0);
if(hasDirectText){
const fg=parseColor(cs.color);
const bg=effectiveBackgroundColor(el,getStyle,options.bgCache||null);
const ratio=fg?contrastRatio(fg,bg):null;
const fontSize=parseFloat(cs.fontSize)||14;
const fontWeight=parseInt(cs.fontWeight,10)||400;
const isLarge=fontSize>=24||(fontSize>=18.66&&fontWeight>=700);
const threshold=isLarge?3.0:4.5;
if(ratio!==null){
const status=ratio>=threshold?"pass":ratio>=3.0?"warn":"fail";
const fix=status!=="pass"?proposeContrastFix(cs.color,hexOf(bg),threshold):null;
if(fix){
fix.css={color:fix.after};
fix.summary=`color: ${fix.before} → ${fix.after} (${fix.ratioBefore}:1 → ${fix.ratioAfter}:1)`;
}
rows.push({check:"contrast",status,value:`${ratio}:1`,threshold,fix});
}
}
if(tag==="img"){
const hasAlt=el.hasAttribute("alt");
const altVal=el.getAttribute("alt")??"";
const suggested=deriveAltText({
src:el.currentSrc||el.getAttribute("src")||"",
ariaLabel:el.getAttribute("aria-label")||"",
title:el.getAttribute("title")||"",
figcaption:el.closest?.("figure")?.querySelector?.("figcaption")?.textContent||"",
});
rows.push({
check:"alt",
status:hasAlt?"pass":"fail",
value:hasAlt?altVal||'""':"missing",
fix:!hasAlt
?{
check:"alt",
prop:"alt",
before:"(missing)",
after:suggested,
attr:{name:"alt",value:suggested},
summary:`alt="${suggested}"`,
}
:null,
});
}
const interactive=/^(button|a|input|select|textarea|summary)$/.test(tag)||el.getAttribute("role")==="button";
if(interactive){
const labelledById=String(el.getAttribute("aria-labelledby")||"").trim();
let labelledByText="";
if(labelledById&&el.ownerDocument&&typeof el.ownerDocument.getElementById==="function"){
labelledByText=labelledById
.split(/\s+/)
.map((id)=>el.ownerDocument.getElementById(id)?.textContent||"")
.join(" ")
.trim();
}
const imgAltText=
typeof el.querySelector==="function"
?String(el.querySelector("img[alt]")?.getAttribute("alt")||el.querySelector("svg > title")?.textContent||"").trim()
:"";
const inputValue=tag==="input"&&/^(button|submit|reset)$/i.test(el.getAttribute("type")||"")
?String(el.getAttribute("value")||"")
:"";
const name=(
el.getAttribute("aria-label")||
labelledByText||
el.innerText||
imgAltText||
inputValue||
el.getAttribute("title")||
el.getAttribute("placeholder")||
""
).trim();
const rawHint=String(el.getAttribute("data-testid")||el.id||"").replace(/^qa-/,"").replace(/[-_]+/g," ").trim();
const suggestedName=rawHint
?rawHint[0].toUpperCase()+rawHint.slice(1)
:tag==="a"?"Open link":tag==="input"?"Text input":"Action button";
rows.push({
check:"name",
status:name.length>0?"pass":"fail",
value:name?name.slice(0,28):"no aria-label",
fix:name.length===0
?{
check:"name",
prop:"aria-label",
before:"(missing aria-label)",
after:suggestedName,
attr:{name:"aria-label",value:suggestedName},
summary:`aria-label="${suggestedName}"`,
}
:null,
});
const minDim=Math.min(Math.round(rect.width),Math.round(rect.height));
const targetStatus=minDim>=40?"pass":minDim>=24?"warn":"fail";
rows.push({
check:"targetSize",
status:targetStatus,
value:`${Math.round(rect.width)}×${Math.round(rect.height)}`,
fix:targetStatus!=="pass"?proposeTargetSizeFix(rect,cs.display):null,
});
}
const vpTarget=options.viewportBounds??options.viewportWidth??(typeof window!=="undefined"?window.innerWidth:0);
const excess=overflowWidth(rect,vpTarget);
if(excess!==null&&rect.width>0&&rect.height>0&&!options.overflowContained){
rows.push({
check:"overflow",
status:"fail",
value:`+${excess}px`,
fix:proposeOverflowFix(excess,el.scrollWidth||0,el.clientWidth||0),
});
}
const ovX=cs.overflowX||cs.overflow||"";
const ovY=cs.overflowY||cs.overflow||"";
const clipsY=ovY==="hidden"||ovY==="clip";
const clipsX=(ovX==="hidden"||ovX==="clip")&&cs.textOverflow!=="ellipsis";
if((clipsY||clipsX)&&rect.width>=16&&rect.height>=16&&(el.textContent||"").trim().length>0){
const clipY=clipsY?Math.round((el.scrollHeight||0)-(el.clientHeight||0)):0;
const clipX=clipsX?Math.round((el.scrollWidth||0)-(el.clientWidth||0)):0;
if(clipY>3||clipX>4){
const hasFixedH=clipsY&&clipY>3&&cs.height&&cs.height!=="auto";
rows.push({
check:"textClipping",
status:"fail",
value:clipY>3?`+${clipY}px clipped`:`+${clipX}px clipped`,
fix:{
check:"textClipping",
prop:hasFixedH?"height":"overflow",
before:hasFixedH?`${cs.height} (overflow: ${ovY})`:`overflow: ${ovY||ovX}`,
after:hasFixedH?"auto":"visible",
css:hasFixedH
?{height:"auto","min-height":cs.height,overflow:"visible"}
:{overflow:"visible"},
summary:hasFixedH
?`height: ${cs.height} → auto; overflow: visible (WCAG 1.4.4 / 1.4.12)`
:`overflow: ${ovY||ovX} → visible (WCAG 1.4.4 / 1.4.12)`,
},
});
}
}
return rows;
}
function groupAuditFindings(findings){
const order=[
"contrast",
"focusOrder",
"focusVisible",
"headingOrder",
"imageCls",
"alt",
"name",
"targetSize",
"overflow",
"textClipping",
"role",
];
const map=new Map();
for(const item of findings){
if(!item||!item.check)continue;
if(!map.has(item.check))map.set(item.check,[]);
map.get(item.check).push(item);
}
const groups=[];
for(const check of order){
const items=map.get(check);
if(items&&items.length>0)groups.push({check,items,count:items.length});
}
return groups;
}
exports.parseColor=parseColor;
exports.hexOf=hexOf;
exports.colorDistanceRgb=colorDistanceRgb;
exports.blendColor=blendColor;
exports.compositeOver=compositeOver;
exports.relativeLuminance=relativeLuminance;
exports.contrastRatio=contrastRatio;
exports.proposeContrastFix=proposeContrastFix;
exports.evaluateLiveContrast=evaluateLiveContrast;
exports.effectiveBackgroundColor=effectiveBackgroundColor;
exports.deriveAltText=deriveAltText;
exports.imageFormatHint=imageFormatHint;
exports.imageScaleNote=imageScaleNote;
exports.overflowWidth=overflowWidth;
exports.proposeTargetSizeFix=proposeTargetSizeFix;
exports.proposeOverflowFix=proposeOverflowFix;
exports.applyAuditFixLive=applyAuditFixLive;
exports.auditElement=auditElement;
exports.groupAuditFindings=groupAuditFindings;
};
__mods["core/css-patch.js"]=function(__req,exports){
function buildCssPatch(pin){
if(!pin||typeof pin!=="object")return"";
const selector=pin.selector||pin.targetSelector||"/* element */";
const lines=[];
if(Array.isArray(pin.changes)&&pin.changes.length){
for(const ch of pin.changes){
const prop=ch.prop||ch.property;
const val=ch.after??ch.to??ch.value;
if(prop&&val!=null&&String(val).trim()!==""){
lines.push(`  ${prop}: ${String(val).trim()};`);
}
}
}else if(pin.edits&&typeof pin.edits==="object"){
for(const[prop,val]of Object.entries(pin.edits)){
if(prop==="__text__")continue;
if(val!=null&&String(val).trim()!==""){
lines.push(`  ${prop}: ${String(val).trim()};`);
}
}
}
if(!lines.length)return"";
const pseudo=pin.pseudo?pin.pseudo:"";
return`${selector}${pseudo} {\n${lines.join("\n")}\n}`;
}
exports.buildCssPatch=buildCssPatch;
};
__mods["core/state-simulator-meta.js"]=function(__req,exports){
const INTERACTIVE_STATES=Object.freeze([
"hover",
"focus",
"focus-visible",
"active",
"disabled",
]);
const ZOOM_PRESETS=Object.freeze([1,1.5,2]);
const COLOR_SCHEMES=Object.freeze(["auto","light","dark"]);
const DEFAULT_ENV_SIM=Object.freeze({
colorScheme:"auto",
zoom:1,
textSpacing:false,
reducedMotion:false,
});
function normalizeEnvSim(raw){
const src=raw&&typeof raw==="object"?raw:{};
const colorScheme=COLOR_SCHEMES.includes(src.colorScheme)?src.colorScheme:"auto";
const rawZoom=Number(src.zoom);
const zoom=ZOOM_PRESETS.includes(rawZoom)
?rawZoom
:Number.isFinite(rawZoom)&&rawZoom>=1&&rawZoom<=2.5
?Math.round(rawZoom*100)/100
:1;
return{
colorScheme,
zoom,
textSpacing:Boolean(src.textSpacing),
reducedMotion:Boolean(src.reducedMotion),
};
}
function isEnvSimActive(env){
const e=normalizeEnvSim(env);
return e.colorScheme!=="auto"||e.zoom!==1||e.textSpacing||e.reducedMotion;
}
function normalizeForcedStates(list){
if(!Array.isArray(list))return[];
const out=[];
for(const item of list){
const clean=String(item||"").trim().toLowerCase().replace(/^:/,"");
if(INTERACTIVE_STATES.includes(clean)&&!out.includes(clean)){
out.push(clean);
}
}
return out;
}
function buildPinSimState({forcedStates=[],envSim=null,reflow=null}={}){
const states=normalizeForcedStates(forcedStates);
const env=normalizeEnvSim(envSim);
const envActive=isEnvSimActive(env);
if(!states.length&&!envActive)return null;
const out={};
if(states.length)out.forcedStates=states;
if(env.colorScheme!=="auto")out.colorScheme=env.colorScheme;
if(env.zoom!==1)out.zoom=env.zoom;
if(env.textSpacing)out.textSpacing=true;
if(env.reducedMotion)out.reducedMotion=true;
if(reflow&&(reflow.clippedCount>0||reflow.horizontalOverflowPx>0)){
out.reflow={
clippedCount:Number(reflow.clippedCount)||0,
horizontalOverflowPx:Number(reflow.horizontalOverflowPx)||0,
};
}
return out;
}
function serializeSimStateForTransport(simState){
if(!simState||typeof simState!=="object")return null;
const states=normalizeForcedStates(simState.forcedStates||[]);
const colorScheme=simState.colorScheme==="dark"||simState.colorScheme==="light"?simState.colorScheme:null;
const zoomNum=Number(simState.zoom);
const zoom=Number.isFinite(zoomNum)&&zoomNum>1&&zoomNum<=3?Math.round(zoomNum*100)/100:null;
const textSpacing=Boolean(simState.textSpacing);
const reducedMotion=Boolean(simState.reducedMotion);
if(!states.length&&!colorScheme&&!zoom&&!textSpacing&&!reducedMotion)return null;
const out={};
if(states.length)out.forcedStates=states;
if(colorScheme)out.colorScheme=colorScheme;
if(zoom)out.zoom=zoom;
if(textSpacing)out.textSpacing=true;
if(reducedMotion)out.reducedMotion=true;
if(simState.reflow&&typeof simState.reflow==="object"){
const cc=Number(simState.reflow.clippedCount)||0;
const ox=Number(simState.reflow.horizontalOverflowPx)||0;
if(cc>0||ox>0)out.reflow={clippedCount:cc,horizontalOverflowPx:ox};
}
return out;
}
function formatSimStateSummary(simState){
const s=serializeSimStateForTransport(simState);
if(!s)return"";
const parts=[];
if(s.forcedStates?.length){
parts.push(s.forcedStates.map((st)=>`:${st}`).join(" "));
}
if(s.colorScheme){
parts.push(s.colorScheme==="dark"?"Dark":"Light");
}
if(s.zoom){
parts.push(`Zoom ${Math.round(s.zoom*100)}%`);
}
if(s.textSpacing){
parts.push("WCAG 1.4.12 Spacing");
}
if(s.reducedMotion){
parts.push("Reduced Motion");
}
return parts.join(" · ");
}
exports.normalizeEnvSim=normalizeEnvSim;
exports.isEnvSimActive=isEnvSimActive;
exports.normalizeForcedStates=normalizeForcedStates;
exports.buildPinSimState=buildPinSimState;
exports.serializeSimStateForTransport=serializeSimStateForTransport;
exports.formatSimStateSummary=formatSimStateSummary;
exports.INTERACTIVE_STATES=INTERACTIVE_STATES;
exports.ZOOM_PRESETS=ZOOM_PRESETS;
exports.COLOR_SCHEMES=COLOR_SCHEMES;
exports.DEFAULT_ENV_SIM=DEFAULT_ENV_SIM;
};
__mods["core/native-capture.js"]=function(__req,exports){
const{OVERLAY_HOST_ID}=__req("core/dom.js");
const BRIDGE_NEGATIVE_TTL_MS=15_000;
const BRIDGE_CLIENT_BACKOFF_MS=3_000;
let bridgeUnavailableUntil=0;
let lastNativeEngine=null;
let screenStream=null;
let screenVideo=null;
let screenStreamOwned=false;
function waitFrames(count=1){
if(typeof globalThis.requestAnimationFrame!=="function"){
return Promise.resolve();
}
return new Promise((resolve)=>{
let remaining=Math.max(1,count);
const step=()=>{
remaining-=1;
if(remaining<=0)resolve();
else globalThis.requestAnimationFrame(step);
};
globalThis.requestAnimationFrame(step);
});
}
function raceBridgeTimeout(promise,ms){
let timer=null;
const budget=Math.max(400,Number(ms)||2200);
return Promise.race([
Promise.resolve(promise),
new Promise((resolve)=>{
timer=setTimeout(()=>resolve({ok:false,timedOut:true}),budget);
}),
]).finally(()=>{
if(timer)clearTimeout(timer);
});
}
function rectsOverlap(a,b){
if(!a||!b)return true;
return!(
a.right<=b.x||
a.left>=b.x+b.width||
a.bottom<=b.y||
a.top>=b.y+b.height
);
}
async function withOverlayHidden(task,{clip=null}={}){
const host=typeof globalThis.document!=="undefined"?document.getElementById(OVERLAY_HOST_ID):null;
const hiddenNodes=[];
if(host&&host.style){
const shadowRoot=host.shadowRoot||null;
const rlRoot=shadowRoot&&typeof shadowRoot.getElementById==="function"?shadowRoot.getElementById("rl-root"):null;
if(clip&&rlRoot&&rlRoot.children&&rlRoot.children.length>0){
for(const child of Array.from(rlRoot.children)){
if(!child||!child.style)continue;
const cls=typeof child.className==="string"?child.className:"";
const alwaysHide=cls.includes("rl-reticle-layer")||cls.includes("rl-pins-layer");
let shouldHide=alwaysHide;
if(!shouldHide&&typeof child.getBoundingClientRect==="function"){
const r=child.getBoundingClientRect();
if(r&&r.width>0&&r.height>0&&rectsOverlap(r,clip)){
shouldHide=true;
}
}
if(shouldHide&&child.style.visibility!=="hidden"){
hiddenNodes.push({node:child,prev:child.style.visibility});
child.style.visibility="hidden";
}
}
}else if(host.style.visibility!=="hidden"){
hiddenNodes.push({node:host,prev:host.style.visibility});
host.style.visibility="hidden";
}
}
try{
if(hiddenNodes.length>0){
await waitFrames(1);
}
return await task();
}finally{
for(const entry of hiddenNodes){
if(entry.node&&entry.node.style){
entry.node.style.visibility=entry.prev||"";
}
}
}
}
function clampViewportClipRect(rect,viewport={}){
if(!rect||typeof rect!=="object")return null;
const vw=Math.max(1,Math.round(Number(viewport.width??viewport.w)||(typeof globalThis.window!=="undefined"?window.innerWidth:1280)));
const vh=Math.max(1,Math.round(Number(viewport.height??viewport.h)||(typeof globalThis.window!=="undefined"?window.innerHeight:800)));
const rx=Number(rect.x??rect.left);
const ry=Number(rect.y??rect.top);
const rw=Number(rect.width??rect.w);
const rh=Number(rect.height??rect.h);
if(!Number.isFinite(rx)||!Number.isFinite(ry)||!Number.isFinite(rw)||!Number.isFinite(rh))return null;
if(rw<=0||rh<=0)return null;
const x0=Math.max(0,Math.min(vw-1,Math.floor(rx)));
const y0=Math.max(0,Math.min(vh-1,Math.floor(ry)));
const x1=Math.max(x0+1,Math.min(vw,Math.ceil(rx+rw)));
const y1=Math.max(y0+1,Math.min(vh,Math.ceil(ry+rh)));
const width=x1-x0;
const height=y1-y0;
if(width<4||height<4)return null;
return{x:x0,y:y0,width,height};
}
function isScreenCaptureSupported(){
return(
typeof globalThis.navigator!=="undefined"&&
Boolean(navigator.mediaDevices)&&
typeof navigator.mediaDevices.getDisplayMedia==="function"
);
}
function getActiveVideoTrack(stream){
if(!stream||typeof stream.getVideoTracks!=="function")return null;
const tracks=stream.getVideoTracks();
return tracks.find((tr)=>tr&&tr.readyState==="live")||null;
}
function hasActiveScreenCapture(){
const external=typeof globalThis.window!=="undefined"?window.__LR_NATIVE_CAPTURE_STREAM__:null;
if(getActiveVideoTrack(external))return true;
return Boolean(getActiveVideoTrack(screenStream));
}
function stopScreenCapture(){
if(screenStream&&screenStreamOwned){
try{
for(const tr of screenStream.getTracks())tr.stop();
}catch{
}
}
screenStream=null;
screenStreamOwned=false;
if(screenVideo){
try{
screenVideo.pause();
screenVideo.srcObject=null;
}catch{
}
screenVideo=null;
}
}
async function attachScreenCaptureStream(stream,{owned=false}={}){
const track=getActiveVideoTrack(stream);
if(!track)return false;
if(screenStream&&screenStream!==stream){
stopScreenCapture();
}
screenStream=stream;
screenStreamOwned=Boolean(owned);
track.addEventListener(
"ended",
()=>{
if(screenStream===stream){
screenStream=null;
screenStreamOwned=false;
if(screenVideo){
try{
screenVideo.srcObject=null;
}catch{
}
screenVideo=null;
}
}
},
{once:true}
);
if(typeof globalThis.document!=="undefined"&&typeof document.createElement==="function"){
const video=document.createElement("video");
video.muted=true;
video.playsInline=true;
video.srcObject=stream;
try{
await video.play();
}catch{
}
screenVideo=video;
}
return true;
}
async function enableScreenCapture(){
if(hasActiveScreenCapture())return true;
if(!isScreenCaptureSupported())return false;
try{
const stream=await navigator.mediaDevices.getDisplayMedia({
video:{displaySurface:"browser"},
audio:false,
preferCurrentTab:true,
selfBrowserSurface:"include",
});
return await attachScreenCaptureStream(stream,{owned:true});
}catch{
return false;
}
}
async function grabFromScreenCapture({rect=null,viewport={},quality=0.84,maxEdge=0}={}){
const external=typeof globalThis.window!=="undefined"?window.__LR_NATIVE_CAPTURE_STREAM__:null;
const activeStream=getActiveVideoTrack(external)?external:getActiveVideoTrack(screenStream)?screenStream:null;
if(!activeStream)return null;
const track=getActiveVideoTrack(activeStream);
if(!track)return null;
if(typeof globalThis.document==="undefined")return null;
return withOverlayHidden(async()=>{
let source=null;
let srcW=0;
let srcH=0;
let closeBitmap=null;
if(typeof globalThis.ImageCapture==="function"){
try{
const ic=new globalThis.ImageCapture(track);
if(typeof ic.grabFrame==="function"){
const bmp=await ic.grabFrame();
if(bmp&&bmp.width>0&&bmp.height>0){
source=bmp;
srcW=bmp.width;
srcH=bmp.height;
closeBitmap=()=>{
try{
bmp.close?.();
}catch{
}
};
}
}
}catch{
source=null;
}
}
if(!source){
if(activeStream!==screenStream||!screenVideo){
await attachScreenCaptureStream(activeStream,{owned:false});
}
if(screenVideo&&screenVideo.videoWidth>0&&screenVideo.videoHeight>0){
if(typeof screenVideo.requestVideoFrameCallback==="function"){
await new Promise((resolve)=>{
const t=setTimeout(resolve,120);
screenVideo.requestVideoFrameCallback(()=>{
clearTimeout(t);
resolve();
});
});
}
source=screenVideo;
srcW=screenVideo.videoWidth;
srcH=screenVideo.videoHeight;
}
}
if(!source||srcW<=0||srcH<=0)return null;
try{
const vw=Math.max(1,Number(viewport.width??viewport.w)||(typeof globalThis.window!=="undefined"?window.innerWidth:srcW));
const vh=Math.max(1,Number(viewport.height??viewport.h)||(typeof globalThis.window!=="undefined"?window.innerHeight:srcH));
const clip=clampViewportClipRect(rect,{width:vw,height:vh});
let sx=0;
let sy=0;
let sw=srcW;
let sh=srcH;
if(clip){
const scaleX=srcW/vw;
const scaleY=srcH/vh;
sx=Math.max(0,Math.floor(clip.x*scaleX));
sy=Math.max(0,Math.floor(clip.y*scaleY));
sw=Math.max(1,Math.min(srcW-sx,Math.ceil(clip.width*scaleX)));
sh=Math.max(1,Math.min(srcH-sy,Math.ceil(clip.height*scaleY)));
}
const limit=Number(maxEdge)>0?Number(maxEdge):0;
const longest=Math.max(sw,sh);
const downscale=limit>0&&longest>limit?limit/longest:1;
const dw=Math.max(1,Math.round(sw*downscale));
const dh=Math.max(1,Math.round(sh*downscale));
const canvas=document.createElement("canvas");
canvas.width=dw;
canvas.height=dh;
const ctx=canvas.getContext("2d");
if(!ctx)return null;
if(downscale<1){
ctx.imageSmoothingEnabled=true;
ctx.imageSmoothingQuality="high";
}
ctx.drawImage(source,sx,sy,sw,sh,0,0,dw,dh);
let dataUrl=canvas.toDataURL("image/webp",quality);
if(typeof dataUrl!=="string"||(!dataUrl.startsWith("data:image/webp;")&&!dataUrl.startsWith("data:image/jpeg;"))){
dataUrl=canvas.toDataURL("image/jpeg",quality);
}
lastNativeEngine="screen-capture";
return{
dataUrl,
engine:"screen-capture",
clipped:Boolean(clip),
width:downscale<1?dw:clip?clip.width:vw,
height:downscale<1?dh:clip?clip.height:vh,
};
}finally{
if(closeBitmap)closeBitmap();
}
});
}
async function grabFromBridge({rect=null,viewport={},quality=0.84,timeoutMs=2200,pageUrl=""}={}){
const bridge=typeof globalThis.window!=="undefined"?window.__LR_BRIDGE__:null;
if(!bridge||typeof bridge.send!=="function")return null;
const now=Date.now();
if(bridgeUnavailableUntil>now)return null;
const vw=Math.max(1,Number(viewport.width??viewport.w)||(typeof globalThis.window!=="undefined"?window.innerWidth:1280));
const vh=Math.max(1,Number(viewport.height??viewport.h)||(typeof globalThis.window!=="undefined"?window.innerHeight:800));
const dpr=Number(viewport.dpr)||(typeof globalThis.window!=="undefined"?window.devicePixelRatio||1:1);
const clip=clampViewportClipRect(rect,{width:vw,height:vh});
const jpegQ=Math.max(40,Math.min(98,Math.round((Number(quality)||0.84)*100)));
const url=pageUrl||(typeof globalThis.window!=="undefined"?window.__LR__?.pageUrl||window.location?.href||"":"");
const effectiveTimeoutMs=Math.max(500,Math.min(4000,Number(timeoutMs)||2200));
const clientManagedVisibility=bridge.mode==="client";
const sendCapture=async()=>{
try{
const response=await raceBridgeTimeout(
bridge.send("capture.viewport",{
pageUrl:url,
rect:clip?{...clip,scale:Math.min(2,dpr)}:null,
viewport:{width:vw,height:vh,dpr},
quality:jpegQ,
timeoutMs:effectiveTimeoutMs,
hostManagesVisibility:clientManagedVisibility,
}),
effectiveTimeoutMs+250
);
if(
response&&
response.ok===true&&
typeof response.dataUrl==="string"&&
response.dataUrl.startsWith("data:image/")
){
bridgeUnavailableUntil=0;
const engine=typeof response.engine==="string"&&response.engine!==""?response.engine:"bridge";
lastNativeEngine=engine;
return{
dataUrl:response.dataUrl,
engine,
clipped:Boolean(response.clipped),
width:Number(response.width)||(response.clipped&&clip?clip.width:vw),
height:Number(response.height)||(response.clipped&&clip?clip.height:vh),
};
}
const ttl=bridge.mode==="client"?BRIDGE_CLIENT_BACKOFF_MS:BRIDGE_NEGATIVE_TTL_MS;
bridgeUnavailableUntil=Date.now()+ttl;
return null;
}catch{
const ttl=bridge.mode==="client"?BRIDGE_CLIENT_BACKOFF_MS:BRIDGE_NEGATIVE_TTL_MS;
bridgeUnavailableUntil=Date.now()+ttl;
return null;
}
};
if(clientManagedVisibility){
return sendCapture();
}
return withOverlayHidden(sendCapture,{clip});
}
async function captureNativeFrame(options={}){
const viaBridge=await grabFromBridge(options);
if(viaBridge&&viaBridge.dataUrl){
return viaBridge;
}
if(hasActiveScreenCapture()){
const viaScreen=await grabFromScreenCapture(options);
if(viaScreen&&viaScreen.dataUrl){
return viaScreen;
}
}
return null;
}
function getNativeCaptureInfo(){
return{
lastEngine:lastNativeEngine,
screenCaptureActive:hasActiveScreenCapture(),
screenCaptureSupported:isScreenCaptureSupported(),
};
}
function resetNativeCaptureState(){
bridgeUnavailableUntil=0;
lastNativeEngine=null;
stopScreenCapture();
}
exports.clampViewportClipRect=clampViewportClipRect;
exports.isScreenCaptureSupported=isScreenCaptureSupported;
exports.hasActiveScreenCapture=hasActiveScreenCapture;
exports.stopScreenCapture=stopScreenCapture;
exports.attachScreenCaptureStream=attachScreenCaptureStream;
exports.enableScreenCapture=enableScreenCapture;
exports.captureNativeFrame=captureNativeFrame;
exports.getNativeCaptureInfo=getNativeCaptureInfo;
exports.resetNativeCaptureState=resetNativeCaptureState;
};
__mods["core/capture.js"]=function(__req,exports){
const{isOverlayNode}=__req("core/dom.js");
const{captureNativeFrame,clampViewportClipRect}=__req("core/native-capture.js");
function resolveRedactionPainter(options){
if(typeof options?.applyRedactions==="function")return options.applyRedactions;
const rt=globalThis.__LR_RUNTIME__;
if(rt&&typeof rt.hasModule==="function"&&rt.hasModule("core/draw-snap.js")){
const mod=rt.req("core/draw-snap.js");
if(typeof mod?.applyRedactionsToCanvas==="function")return mod.applyRedactionsToCanvas;
}
return null;
}
const CAPTURE_PRESETS=Object.freeze({
fast:{name:"fast",scale:1,quality:0.72,maxEdge:900},
balanced:{name:"balanced",scale:1.5,quality:0.84,maxEdge:1280},
crisp:{name:"crisp",scale:2,quality:0.92,maxEdge:1680},
});
const SHOT_THUMB_EDGE=420;
function capturePresetOf(name){
return CAPTURE_PRESETS[name]||CAPTURE_PRESETS.balanced;
}
function shrinkScale(w,h,maxEdge){
if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)return 1;
if(!Number.isFinite(maxEdge)||maxEdge<=0)return 1;
const longest=Math.max(w,h);
return longest>maxEdge?maxEdge/longest:1;
}
function bufferToBase64(buf){
const bytes=buf instanceof Uint8Array?buf:new Uint8Array(buf);
let binary="";
const chunk=0x8000;
for(let i=0;i<bytes.length;i+=chunk){
binary+=String.fromCharCode.apply(null,bytes.subarray(i,i+chunk));
}
if(typeof globalThis.btoa==="function"){
return globalThis.btoa(binary);
}
return Buffer.from(bytes).toString("base64");
}
const PREFERRED_LOSSY_MIME="image/webp";
const FALLBACK_LOSSY_MIME="image/jpeg";
const PASTE_WORKER_IDLE_MS=30000;
const PASTE_WORKER_TIMEOUT_MS=8000;
let cachedPreferredMime=null;
let pasteWorker=null;
let pasteWorkerDisabled=false;
let pasteWorkerSeq=0;
let pasteWorkerIdleTimer=null;
const pasteWorkerPending=new Map();
function getPreferredImageMime(){
return cachedPreferredMime||PREFERRED_LOSSY_MIME;
}
function resetPreferredImageMime(){
cachedPreferredMime=null;
}
function terminatePasteWorker(){
if(pasteWorkerIdleTimer){
clearTimeout(pasteWorkerIdleTimer);
pasteWorkerIdleTimer=null;
}
if(pasteWorker){
try{
pasteWorker.terminate();
}catch{
}
pasteWorker=null;
}
if(pasteWorkerPending.size>0){
for(const entry of pasteWorkerPending.values()){
if(entry.timer)clearTimeout(entry.timer);
entry.reject(new Error("Paste worker terminated"));
}
pasteWorkerPending.clear();
}
}
function resetCaptureEncoderState(){
cachedPreferredMime=null;
pasteWorkerDisabled=false;
pasteWorkerSeq=0;
terminatePasteWorker();
}
function encodeCanvasToDataUrl(canvas,quality=0.84,preferredMime=null){
if(!canvas||typeof canvas.toDataURL!=="function"){
return{dataUrl:"",mime:FALLBACK_LOSSY_MIME};
}
const want=preferredMime||cachedPreferredMime||PREFERRED_LOSSY_MIME;
if(want===PREFERRED_LOSSY_MIME){
try{
const out=canvas.toDataURL(PREFERRED_LOSSY_MIME,quality);
if(typeof out==="string"&&out.startsWith("data:image/webp;")){
if(!preferredMime)cachedPreferredMime=PREFERRED_LOSSY_MIME;
return{dataUrl:out,mime:PREFERRED_LOSSY_MIME};
}
if(typeof out==="string"&&out.startsWith("data:image/jpeg;")){
return{dataUrl:out,mime:FALLBACK_LOSSY_MIME};
}
}catch{
}
if(!preferredMime)cachedPreferredMime=FALLBACK_LOSSY_MIME;
const jpegUrl=canvas.toDataURL(FALLBACK_LOSSY_MIME,quality);
return{dataUrl:jpegUrl,mime:FALLBACK_LOSSY_MIME};
}
const out=canvas.toDataURL(want,quality);
return{dataUrl:out,mime:want};
}
function drawResizedCanvas(source,srcW,srcH,maxEdge,cropRect=null){
if(!source||typeof globalThis.document==="undefined")return null;
const effW=cropRect?cropRect.sw:srcW;
const effH=cropRect?cropRect.sh:srcH;
if(effW<=0||effH<=0)return null;
const scale=maxEdge>0?shrinkScale(effW,effH,maxEdge):1;
const dw=Math.max(1,Math.round(effW*scale));
const dh=Math.max(1,Math.round(effH*scale));
if(!cropRect&&typeof source.toDataURL==="function"&&dw===srcW&&dh===srcH){
return source;
}
const canvas=document.createElement("canvas");
canvas.width=dw;
canvas.height=dh;
const ctx=canvas.getContext("2d");
if(!ctx)return null;
ctx.imageSmoothingEnabled=true;
ctx.imageSmoothingQuality="high";
if(cropRect){
ctx.drawImage(source,cropRect.sx,cropRect.sy,cropRect.sw,cropRect.sh,0,0,dw,dh);
}else{
ctx.drawImage(source,0,0,dw,dh);
}
return canvas;
}
function encodeCanvasSingle(sourceCanvas,{maxEdge=0,quality=0.84,mime=null}={}){
if(!sourceCanvas)return{dataUrl:"",width:0,height:0,mime:FALLBACK_LOSSY_MIME};
const srcW=Number(sourceCanvas.width)||0;
const srcH=Number(sourceCanvas.height)||0;
const targetCanvas=
srcW>0&&srcH>0&&maxEdge>0&&shrinkScale(srcW,srcH,maxEdge)<1
?drawResizedCanvas(sourceCanvas,srcW,srcH,maxEdge)||sourceCanvas
:sourceCanvas;
const encoded=encodeCanvasToDataUrl(targetCanvas,quality,mime);
return{
dataUrl:encoded.dataUrl,
width:Number(targetCanvas.width)||srcW,
height:Number(targetCanvas.height)||srcH,
mime:encoded.mime,
};
}
function encodeCanvasPair(
sourceCanvas,
{
maxEdge=0,
quality=0.84,
thumbEdge=SHOT_THUMB_EDGE,
thumbQuality=0.78,
mime=null,
}={}
){
if(!sourceCanvas){
return{dataUrl:"",thumbUrl:"",width:0,height:0,mime:FALLBACK_LOSSY_MIME};
}
const srcW=Number(sourceCanvas.width)||0;
const srcH=Number(sourceCanvas.height)||0;
const fullCanvas=
srcW>0&&srcH>0&&maxEdge>0&&shrinkScale(srcW,srcH,maxEdge)<1
?drawResizedCanvas(sourceCanvas,srcW,srcH,maxEdge)||sourceCanvas
:sourceCanvas;
const full=encodeCanvasToDataUrl(fullCanvas,quality,mime);
const fw=Number(fullCanvas.width)||srcW;
const fh=Number(fullCanvas.height)||srcH;
let thumbUrl=full.dataUrl;
if(thumbEdge>0&&Math.max(fw,fh)>thumbEdge){
const thumbCanvas=drawResizedCanvas(fullCanvas,fw,fh,thumbEdge);
if(thumbCanvas){
thumbUrl=encodeCanvasToDataUrl(thumbCanvas,thumbQuality,full.mime).dataUrl;
}
}
return{
dataUrl:full.dataUrl,
thumbUrl,
width:fw,
height:fh,
mime:full.mime,
};
}
function encodeImageSourcePair(
source,
srcW,
srcH,
{
maxEdge=0,
quality=0.84,
thumbEdge=SHOT_THUMB_EDGE,
thumbQuality=0.78,
cropRect=null,
mime=null,
}={}
){
const fullCanvas=drawResizedCanvas(source,srcW,srcH,maxEdge,cropRect);
if(!fullCanvas)return null;
return encodeCanvasPair(fullCanvas,{
maxEdge:0,
quality,
thumbEdge,
thumbQuality,
mime,
});
}
function pasteWorkerSource(){
return`
const encodeOffscreen = async (canvas, preferredMime, quality) => {
  const q = quality || 0.84;
  const want = preferredMime || "image/webp";
  if (want === "image/webp") {
    try {
      const webp = await canvas.convertToBlob({ type: "image/webp", quality: q });
      if (webp && webp.type === "image/webp") return { blob: webp, mime: "image/webp" };
    } catch {}
  }
  const fallbackMime = want === "image/webp" ? "image/jpeg" : want;
  const out = await canvas.convertToBlob({ type: fallbackMime, quality: q });
  return { blob: out, mime: (out && out.type) || fallbackMime };
};
self.onmessage = async (ev) => {
  const msg = ev.data || {};
  const id = msg.id;
  let bmp = null;
  try {
    const { blob, maxEdge, quality, thumbEdge, thumbQuality, preferredMime } = msg;
    bmp = await createImageBitmap(blob);
    const longest = Math.max(bmp.width, bmp.height);
    const scale = maxEdge > 0 && longest > maxEdge ? maxEdge / longest : 1;
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const fullCanvas = new OffscreenCanvas(w, h);
    const fullCtx = fullCanvas.getContext("2d");
    fullCtx.imageSmoothingEnabled = true;
    fullCtx.imageSmoothingQuality = "high";
    fullCtx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    bmp = null;
    const full = await encodeOffscreen(fullCanvas, preferredMime, quality || 0.84);
    const fullBuf = await full.blob.arrayBuffer();
    const tEdge = Number(thumbEdge) || 0;
    if (tEdge > 0 && Math.max(w, h) > tEdge) {
      const tScale = tEdge / Math.max(w, h);
      const tw = Math.max(1, Math.round(w * tScale));
      const th = Math.max(1, Math.round(h * tScale));
      const thumbCanvas = new OffscreenCanvas(tw, th);
      const thumbCtx = thumbCanvas.getContext("2d");
      thumbCtx.imageSmoothingEnabled = true;
      thumbCtx.imageSmoothingQuality = "high";
      thumbCtx.drawImage(fullCanvas, 0, 0, tw, th);
      const thumb = await encodeOffscreen(thumbCanvas, full.mime, thumbQuality || 0.78);
      const thumbBuf = await thumb.blob.arrayBuffer();
      self.postMessage(
        { id, ok: true, width: w, height: h, mime: full.mime, buffer: fullBuf, thumbBuffer: thumbBuf, sameAsFull: false },
        [fullBuf, thumbBuf]
      );
    } else {
      self.postMessage(
        { id, ok: true, width: w, height: h, mime: full.mime, buffer: fullBuf, sameAsFull: true },
        [fullBuf]
      );
    }
  } catch (err) {
    if (bmp && typeof bmp.close === "function") {
      try { bmp.close(); } catch {}
    }
    self.postMessage({ id, ok: false, error: String(err && err.message || err) });
  }
};
`;
}
function canUsePasteWorker(){
return(
!pasteWorkerDisabled&&
typeof globalThis.Worker==="function"&&
typeof globalThis.OffscreenCanvas==="function"&&
typeof globalThis.createImageBitmap==="function"&&
typeof globalThis.Blob==="function"&&
typeof globalThis.URL!=="undefined"&&
typeof globalThis.URL.createObjectURL==="function"
);
}
function schedulePasteWorkerIdleTeardown(){
if(pasteWorkerIdleTimer){
clearTimeout(pasteWorkerIdleTimer);
pasteWorkerIdleTimer=null;
}
if(!pasteWorker||pasteWorkerPending.size>0)return;
pasteWorkerIdleTimer=setTimeout(()=>{
pasteWorkerIdleTimer=null;
if(pasteWorkerPending.size===0){
terminatePasteWorker();
}
},PASTE_WORKER_IDLE_MS);
if(pasteWorkerIdleTimer&&typeof pasteWorkerIdleTimer.unref==="function"){
pasteWorkerIdleTimer.unref();
}
}
function ensurePasteWorker(){
if(pasteWorker)return pasteWorker;
if(!canUsePasteWorker())return null;
let blobUrl="";
try{
const blob=new Blob([pasteWorkerSource()],{type:"application/javascript"});
blobUrl=URL.createObjectURL(blob);
const worker=new Worker(blobUrl);
if(typeof URL.revokeObjectURL==="function"){
try{
URL.revokeObjectURL(blobUrl);
}catch{
}
blobUrl="";
}
worker.onmessage=(ev)=>{
const data=ev&&ev.data?ev.data:{};
const entry=pasteWorkerPending.get(data.id);
if(!entry)return;
pasteWorkerPending.delete(data.id);
if(entry.timer)clearTimeout(entry.timer);
if(data.ok){
entry.resolve(data);
}else{
entry.reject(new Error(data.error||"Worker image decode failed"));
}
schedulePasteWorkerIdleTeardown();
};
worker.onerror=(err)=>{
pasteWorkerDisabled=true;
const reason=new Error(String((err&&err.message)||"Paste worker runtime error"));
for(const entry of pasteWorkerPending.values()){
if(entry.timer)clearTimeout(entry.timer);
entry.reject(reason);
}
pasteWorkerPending.clear();
terminatePasteWorker();
};
pasteWorker=worker;
return worker;
}catch{
if(blobUrl&&typeof URL.revokeObjectURL==="function"){
try{
URL.revokeObjectURL(blobUrl);
}catch{
}
}
pasteWorkerDisabled=true;
return null;
}
}
async function decodePastedImageInWorker(
blob,
{
maxEdge=1280,
quality=0.84,
thumbEdge=SHOT_THUMB_EDGE,
thumbQuality=0.78,
timeoutMs=PASTE_WORKER_TIMEOUT_MS,
}={}
){
const worker=ensurePasteWorker();
if(!worker)return null;
if(pasteWorkerIdleTimer){
clearTimeout(pasteWorkerIdleTimer);
pasteWorkerIdleTimer=null;
}
const id=++pasteWorkerSeq;
const res=await new Promise((resolve,reject)=>{
const timer=
Number.isFinite(timeoutMs)&&timeoutMs>0
?setTimeout(()=>{
pasteWorkerPending.delete(id);
terminatePasteWorker();
reject(new Error("Paste worker timeout"));
},timeoutMs)
:null;
pasteWorkerPending.set(id,{resolve,reject,timer});
try{
worker.postMessage({
id,
blob,
maxEdge,
quality,
thumbEdge,
thumbQuality,
preferredMime:getPreferredImageMime(),
});
}catch(err){
pasteWorkerPending.delete(id);
if(timer)clearTimeout(timer);
reject(err);
}
});
const mime=res.mime||FALLBACK_LOSSY_MIME;
if(mime===PREFERRED_LOSSY_MIME||mime===FALLBACK_LOSSY_MIME){
cachedPreferredMime=mime;
}
const dataUrl=`data:${mime};base64,${bufferToBase64(res.buffer)}`;
const thumbUrl=
res.sameAsFull||!res.thumbBuffer
?dataUrl
:`data:${mime};base64,${bufferToBase64(res.thumbBuffer)}`;
return{
dataUrl,
thumbUrl,
width:res.width,
height:res.height,
mime,
};
}
async function raceWithTimeout(promise,ms=4500){
let timer=null;
try{
const timeoutPromise=new Promise((resolve)=>{
timer=setTimeout(()=>resolve({status:"timeout",value:null}),ms);
});
const workPromise=Promise.resolve(promise)
.then((value)=>({status:"ok",value}))
.catch((error)=>({status:"error",value:null,error}));
return await Promise.race([workPromise,timeoutPromise]);
}finally{
if(timer)clearTimeout(timer);
}
}
function readBlobAsDataUrl(blob){
return new Promise((resolve,reject)=>{
const reader=new FileReader();
reader.onload=()=>resolve(String(reader.result||""));
reader.onerror=()=>reject(reader.error||new Error("FileReader failed"));
reader.readAsDataURL(blob);
});
}
function loadImageElement(src){
return new Promise((resolve,reject)=>{
const img=new Image();
img.onload=()=>resolve(img);
img.onerror=()=>reject(new Error("Image decode failed"));
img.src=src;
});
}
async function shrinkShot(dataUrl,maxEdge=SHOT_THUMB_EDGE,quality=0.82){
if(!dataUrl||typeof globalThis.document==="undefined")return dataUrl||"";
try{
const img=await loadImageElement(dataUrl);
const natW=img.naturalWidth||img.width;
const natH=img.naturalHeight||img.height;
const canvas=drawResizedCanvas(img,natW,natH,maxEdge);
if(!canvas)return dataUrl;
return encodeCanvasToDataUrl(canvas,quality).dataUrl||dataUrl;
}catch{
return dataUrl;
}
}
function dataUrlToBlob(dataUrl){
if(typeof dataUrl!=="string"||typeof globalThis.Blob!=="function")return null;
const comma=dataUrl.indexOf(",");
if(comma===-1)return null;
const header=dataUrl.slice(0,comma);
if(!header.includes(";base64"))return null;
const mimeMatch=/^data:([^;]+);base64$/i.exec(header);
const mime=mimeMatch?mimeMatch[1]:"image/jpeg";
const b64=dataUrl.slice(comma+1);
try{
const binary=
typeof globalThis.atob==="function"
?globalThis.atob(b64)
:Buffer.from(b64,"base64").toString("binary");
const len=binary.length;
const bytes=new Uint8Array(len);
for(let i=0;i<len;i+=1){
bytes[i]=binary.charCodeAt(i);
}
return new Blob([bytes],{type:mime});
}catch{
return null;
}
}
async function downscaleDataUrlToThumb(
dataUrl,
{maxEdge=360,quality=0.58,timeoutMs=450}={}
){
if(typeof dataUrl!=="string"||!dataUrl.startsWith("data:image/"))return"";
if(canUsePasteWorker()){
const blob=dataUrlToBlob(dataUrl);
if(blob){
try{
const res=await decodePastedImageInWorker(blob,{
maxEdge,
quality,
thumbEdge:0,
timeoutMs,
});
if(res&&typeof res.dataUrl==="string"&&res.dataUrl.startsWith("data:image/")){
return res.dataUrl;
}
}catch{
}
}
}
return shrinkShot(dataUrl,maxEdge,quality);
}
async function decodePastedImage(fileOrBlob,maxEdge=1280,quality=0.84){
if(!fileOrBlob)return null;
const isSvg=typeof fileOrBlob.type==="string"&&fileOrBlob.type.toLowerCase().includes("svg");
if(!isSvg&&canUsePasteWorker()){
try{
const workerResult=await decodePastedImageInWorker(fileOrBlob,{
maxEdge,
quality,
thumbEdge:SHOT_THUMB_EDGE,
thumbQuality:0.78,
});
if(workerResult&&workerResult.dataUrl)return workerResult;
}catch{
}
}
if(!isSvg&&typeof globalThis.document!=="undefined"&&typeof globalThis.createImageBitmap==="function"){
let bmp=null;
try{
bmp=await createImageBitmap(fileOrBlob);
const encoded=encodeImageSourcePair(bmp,bmp.width,bmp.height,{
maxEdge,
quality,
thumbEdge:SHOT_THUMB_EDGE,
thumbQuality:0.78,
});
if(encoded&&encoded.dataUrl)return encoded;
}catch{
}finally{
if(bmp&&typeof bmp.close==="function"){
try{
bmp.close();
}catch{
}
}
}
}
const rawDataUrl=await readBlobAsDataUrl(fileOrBlob);
if(typeof globalThis.document==="undefined"){
return{dataUrl:rawDataUrl,thumbUrl:rawDataUrl,width:0,height:0,mime:fileOrBlob.type||"image/png"};
}
const img=await loadImageElement(rawDataUrl);
const w0=img.naturalWidth||img.width;
const h0=img.naturalHeight||img.height;
const encoded=encodeImageSourcePair(img,w0,h0,{
maxEdge,
quality,
thumbEdge:SHOT_THUMB_EDGE,
thumbQuality:0.78,
});
if(!encoded||!encoded.dataUrl){
return{dataUrl:rawDataUrl,thumbUrl:rawDataUrl,width:w0,height:h0,mime:fileOrBlob.type||"image/png"};
}
return encoded;
}
function releasePinShots(pins){
if(!Array.isArray(pins)||typeof URL==="undefined"||typeof URL.revokeObjectURL!=="function")return;
for(const pin of pins){
for(const key of["screenshot","afterShot","pastedShot","thumb","attachment"]){
const val=pin?.[key];
if(typeof val==="string"&&val.startsWith("blob:")){
try{
URL.revokeObjectURL(val);
}catch{
}
}
}
}
}
let h2cLoader=null;
function loadHtml2Canvas(apiBase=""){
if(typeof globalThis.window==="undefined")return Promise.resolve(null);
if(typeof globalThis.window.html2canvas==="function"){
return Promise.resolve(globalThis.window.html2canvas);
}
if(h2cLoader)return h2cLoader;
h2cLoader=(async()=>{
const bridge=globalThis.window.__LR_BRIDGE__;
if(bridge&&bridge.mode==="client"&&typeof bridge.send==="function"){
try{
const res=await bridge.send("chunk.load",{name:"html2canvas"});
if(res&&res.ok!==false&&typeof globalThis.window.html2canvas==="function"){
return globalThis.window.html2canvas;
}
}catch{
}
}
return await new Promise((resolve)=>{
const base=String(apiBase||"").replace(/\/+$/,"");
const script=document.createElement("script");
script.src=`${base}/.lr/vendor/html2canvas.min.js`;
script.async=true;
script.onload=()=>{
if(script.parentNode){
try{
script.parentNode.removeChild(script);
}catch{}
}
resolve(typeof window.html2canvas==="function"?window.html2canvas:null);
};
script.onerror=()=>{
if(script.parentNode){
try{
script.parentNode.removeChild(script);
}catch{}
}
h2cLoader=null;
resolve(null);
};
(document.head||document.documentElement).appendChild(script);
});
})();
return h2cLoader;
}
function computeElementGroupRect(targets){
const list=Array.isArray(targets)?targets:targets?[targets]:[];
let minLeft=Infinity;
let minTop=Infinity;
let maxRight=-Infinity;
let maxBottom=-Infinity;
let validCount=0;
for(const node of list){
if(!node||typeof node.getBoundingClientRect!=="function")continue;
const r=node.getBoundingClientRect();
if(!r||!Number.isFinite(r.left)||!Number.isFinite(r.top))continue;
const w=Number.isFinite(r.width)?r.width:0;
const h=Number.isFinite(r.height)?r.height:0;
if(w<=0&&h<=0)continue;
minLeft=Math.min(minLeft,r.left);
minTop=Math.min(minTop,r.top);
maxRight=Math.max(maxRight,r.right??r.left+w);
maxBottom=Math.max(maxBottom,r.bottom??r.top+h);
validCount+=1;
}
if(validCount===0||!Number.isFinite(minLeft)||!Number.isFinite(minTop))return null;
const width=Math.max(1,maxRight-minLeft);
const height=Math.max(1,maxBottom-minTop);
return{
left:minLeft,
top:minTop,
right:minLeft+width,
bottom:minTop+height,
width,
height,
};
}
function computeCropBounds(rect,viewport={},options={}){
if(!rect||!Number.isFinite(rect.left)||!Number.isFinite(rect.top))return null;
const vw=Math.max(1,Number(viewport.width)||1280);
const vh=Math.max(1,Number(viewport.height)||800);
const scrollX=Number.isFinite(Number(viewport.scrollX))?Number(viewport.scrollX):0;
const scrollY=Number.isFinite(Number(viewport.scrollY))?Number(viewport.scrollY):0;
const docW=Math.max(vw,Number(viewport.docWidth)||vw+scrollX);
const docH=Math.max(vh,Number(viewport.docHeight)||vh+scrollY);
const padding=Number.isFinite(Number(options.padding))?Math.max(0,Math.min(240,Math.round(Number(options.padding)))):72;
const match=options.matchBaseline&&typeof options.matchBaseline==="object"?options.matchBaseline:null;
const elDocLeft=rect.left+scrollX;
const elDocTop=rect.top+scrollY;
const elWidth=Math.max(1,Math.round(Number(rect.width)||1));
const elHeight=Math.max(1,Math.round(Number(rect.height)||1));
let cropX;
let cropY;
let cropW;
let cropH;
if(match&&Number.isFinite(match.width)&&Number.isFinite(match.height)&&match.width>=24&&match.height>=24){
const offX=Number.isFinite(match.offsetX)?match.offsetX:padding;
const offY=Number.isFinite(match.offsetY)?match.offsetY:padding;
cropX=Math.max(0,Math.floor(elDocLeft-offX));
cropY=Math.max(0,Math.floor(elDocTop-offY));
cropW=Math.max(24,Math.min(vw,Math.ceil(match.width)));
cropH=Math.max(24,Math.min(vh,Math.ceil(match.height)));
}else{
cropX=Math.max(0,Math.floor(elDocLeft-padding));
cropY=Math.max(0,Math.floor(elDocTop-padding));
const desiredRight=Math.min(docW,Math.ceil(elDocLeft+elWidth+padding));
const desiredBottom=Math.min(docH,Math.ceil(elDocTop+elHeight+padding));
cropW=Math.max(24,Math.min(vw,Math.max(desiredRight-cropX,elWidth)));
cropH=Math.max(24,Math.min(vh,Math.max(desiredBottom-cropY,elHeight)));
}
if(cropX+cropW>docW)cropX=Math.max(0,docW-cropW);
if(cropY+cropH>docH)cropY=Math.max(0,docH-cropH);
return{
cropX,
cropY,
cropW,
cropH,
offsetX:Math.round(elDocLeft-cropX),
offsetY:Math.round(elDocTop-cropY),
elWidth,
elHeight,
padding,
viewportRect:{
x:Math.round(rect.left),
y:Math.round(rect.top),
w:elWidth,
h:elHeight,
padding,
},
};
}
const UNSUPPORTED_H2C_COLOR_RE=/\b(?:oklch|oklab|lch|lab|color-mix|light-dark|color)\s*\(/i;
let colorNormCtx=null;
function normalizeCssColorToRgba(value){
if(typeof value!=="string"||!value.trim())return"";
if(!UNSUPPORTED_H2C_COLOR_RE.test(value))return value;
if(typeof globalThis.document==="undefined")return"rgb(128, 128, 128)";
try{
if(!colorNormCtx){
const c=document.createElement("canvas");
c.width=1;
c.height=1;
colorNormCtx=c.getContext("2d",{willReadFrequently:true});
}
if(!colorNormCtx)return"rgb(128, 128, 128)";
colorNormCtx.clearRect(0,0,1,1);
colorNormCtx.fillStyle="rgba(0, 0, 0, 0)";
colorNormCtx.fillStyle=value;
colorNormCtx.fillRect(0,0,1,1);
const data=colorNormCtx.getImageData(0,0,1,1).data;
const alpha=Math.round((data[3]/255)*1000)/1000;
return alpha>=1?`rgb(${data[0]}, ${data[1]}, ${data[2]})`:`rgba(${data[0]}, ${data[1]}, ${data[2]}, ${alpha})`;
}catch{
return"rgb(128, 128, 128)";
}
}
function sanitizeCssTextForHtml2Canvas(cssText){
if(typeof cssText!=="string"||!UNSUPPORTED_H2C_COLOR_RE.test(cssText))return cssText;
let out="";
let i=0;
const len=cssText.length;
while(i<len){
const slice=cssText.slice(i);
const match=/\b(?:oklch|oklab|lch|lab|color-mix|light-dark|color)\s*\(/i.exec(slice);
if(!match){
out+=slice;
break;
}
out+=slice.slice(0,match.index);
const fnStart=i+match.index;
let cursor=fnStart+match[0].length;
let depth=1;
while(cursor<len&&depth>0){
const ch=cssText[cursor];
if(ch==="(")depth+=1;
else if(ch===")")depth-=1;
cursor+=1;
}
const rawFn=cssText.slice(fnStart,cursor);
out+=normalizeCssColorToRgba(rawFn)||"rgba(0, 0, 0, 0)";
i=cursor;
}
return out;
}
function sanitizeClonedDocumentForHtml2Canvas(clonedDoc){
if(!clonedDoc)return;
try{
const styles=clonedDoc.querySelectorAll("style");
for(const styleEl of styles){
if(styleEl.textContent&&UNSUPPORTED_H2C_COLOR_RE.test(styleEl.textContent)){
styleEl.textContent=sanitizeCssTextForHtml2Canvas(styleEl.textContent);
}
}
const styledEls=clonedDoc.querySelectorAll("[style]");
for(const node of styledEls){
const raw=node.getAttribute("style");
if(raw&&UNSUPPORTED_H2C_COLOR_RE.test(raw)){
node.setAttribute("style",sanitizeCssTextForHtml2Canvas(raw));
}
}
}catch{
}
}
function resolvePageBackgroundColor(){
try{
const bodyBg=window.getComputedStyle(document.body)?.backgroundColor;
if(bodyBg&&bodyBg!=="rgba(0, 0, 0, 0)"&&bodyBg!=="transparent"){
return UNSUPPORTED_H2C_COLOR_RE.test(bodyBg)?normalizeCssColorToRgba(bodyBg):bodyBg;
}
const docBg=window.getComputedStyle(document.documentElement)?.backgroundColor;
if(docBg&&docBg!=="rgba(0, 0, 0, 0)"&&docBg!=="transparent"){
return UNSUPPORTED_H2C_COLOR_RE.test(docBg)?normalizeCssColorToRgba(docBg):docBg;
}
}catch{
}
return"#ffffff";
}
function runRenderTask(renderTask,timeoutMs){
if(Number.isFinite(timeoutMs)&&timeoutMs>0){
return raceWithTimeout(renderTask,timeoutMs);
}
return Promise.resolve(renderTask)
.then((value)=>({status:"ok",value}))
.catch((error)=>({status:"error",value:null,error}));
}
function resolveUnstuckLayoutPosition(el){
let left=0;
let top=0;
let cur=el;
let guard=0;
while(cur&&guard<40){
left+=Number(cur.offsetLeft)||0;
top+=Number(cur.offsetTop)||0;
cur=cur.offsetParent;
guard+=1;
}
return{left,top};
}
function resolveHtml2CanvasTargetRect(elOrElements,rawRect,scrollX=0,scrollY=0){
if(!rawRect)return null;
const primary=Array.isArray(elOrElements)?elOrElements[0]:elOrElements;
if(!primary||typeof globalThis.window==="undefined"||typeof window.getComputedStyle!=="function"){
return{left:rawRect.left,top:rawRect.top,width:rawRect.width,height:rawRect.height,scrollX,scrollY};
}
let cur=primary;
let guard=0;
while(cur&&cur!==document.documentElement&&guard<25){
let pos="";
try{
pos=window.getComputedStyle(cur)?.position||"";
}catch{
pos="";
}
if(pos==="fixed"){
return{left:rawRect.left,top:rawRect.top,width:rawRect.width,height:rawRect.height,scrollX:0,scrollY:0};
}
if(pos==="sticky"){
const unstuck=resolveUnstuckLayoutPosition(primary);
return{
left:unstuck.left,
top:unstuck.top,
width:rawRect.width,
height:rawRect.height,
scrollX:0,
scrollY:0,
};
}
cur=cur.parentElement;
guard+=1;
}
return{left:rawRect.left,top:rawRect.top,width:rawRect.width,height:rawRect.height,scrollX,scrollY};
}
async function encodeDataUrlPair(dataUrl,{maxEdge,quality,thumbEdge=SHOT_THUMB_EDGE,thumbQuality=0.78}={}){
if(!dataUrl||typeof globalThis.document==="undefined")return null;
const img=await loadImageElement(dataUrl);
const natW=img.naturalWidth||img.width;
const natH=img.naturalHeight||img.height;
if(natW<=0||natH<=0)return null;
return encodeImageSourcePair(img,natW,natH,{
maxEdge,
quality,
thumbEdge,
thumbQuality,
});
}
async function cropNativeImageToViewportRect(dataUrl,clipRect,viewport,preset){
if(!dataUrl||typeof globalThis.document==="undefined")return null;
const img=await loadImageElement(dataUrl);
const natW=img.naturalWidth||img.width;
const natH=img.naturalHeight||img.height;
if(natW<=0||natH<=0)return null;
const vw=Math.max(1,Number(viewport?.width)||natW);
const vh=Math.max(1,Number(viewport?.height)||natH);
const scaleX=natW/vw;
const scaleY=natH/vh;
const sx=Math.max(0,Math.min(natW-1,Math.floor(clipRect.x*scaleX)));
const sy=Math.max(0,Math.min(natH-1,Math.floor(clipRect.y*scaleY)));
const sw=Math.max(1,Math.min(natW-sx,Math.ceil(clipRect.width*scaleX)));
const sh=Math.max(1,Math.min(natH-sy,Math.ceil(clipRect.height*scaleY)));
return encodeImageSourcePair(img,natW,natH,{
maxEdge:preset.maxEdge,
quality:preset.quality,
thumbEdge:SHOT_THUMB_EDGE,
thumbQuality:0.78,
cropRect:{sx,sy,sw,sh},
});
}
async function renderDataUrlToCanvas(dataUrl,maxEdge=0){
if(!dataUrl||typeof globalThis.document==="undefined")return null;
const img=await loadImageElement(dataUrl);
const natW=img.naturalWidth||img.width;
const natH=img.naturalHeight||img.height;
if(natW<=0||natH<=0)return null;
return drawResizedCanvas(img,natW,natH,maxEdge);
}
async function captureElementCrop(elOrElements,options={}){
if(!elOrElements||typeof globalThis.window==="undefined"||typeof globalThis.document==="undefined")return null;
const preset=capturePresetOf(options.preset||"balanced");
const apiBase=options.apiBase||"";
const padding=Number.isFinite(options.padding)?options.padding:72;
const timeoutMs=Number.isFinite(options.timeoutMs)?options.timeoutMs:12000;
const rawRect=computeElementGroupRect(elOrElements);
if(!rawRect)return null;
const docEl=document.documentElement;
const body=document.body;
const rawScrollX=window.scrollX||0;
const rawScrollY=window.scrollY||0;
const adjusted=resolveHtml2CanvasTargetRect(elOrElements,rawRect,rawScrollX,rawScrollY);
const viewport={
width:window.innerWidth||1280,
height:window.innerHeight||800,
scrollX:adjusted.scrollX,
scrollY:adjusted.scrollY,
docWidth:Math.max(window.innerWidth||0,docEl?.scrollWidth||0,body?.scrollWidth||0),
docHeight:Math.max(window.innerHeight||0,docEl?.scrollHeight||0,body?.scrollHeight||0),
};
const bounds=computeCropBounds(
{
left:adjusted.left,
top:adjusted.top,
width:adjusted.width,
height:adjusted.height,
},
viewport,
{
padding,
matchBaseline:options.matchBaseline,
}
);
if(!bounds)return null;
bounds.viewportRect={
x:Math.round(rawRect.left),
y:Math.round(rawRect.top),
w:Math.max(1,Math.round(rawRect.width)),
h:Math.max(1,Math.round(rawRect.height)),
padding:bounds.padding,
};
const intersectsViewport=
rawRect.right>0&&
rawRect.left<viewport.width&&
rawRect.bottom>0&&
rawRect.top<viewport.height;
if(intersectsViewport&&!options.forceHtml2Canvas){
const baseClip=
options.matchBaseline&&
Number.isFinite(options.matchBaseline.offsetX)&&
Number.isFinite(options.matchBaseline.offsetY)&&
Number.isFinite(options.matchBaseline.width)&&
Number.isFinite(options.matchBaseline.height)
?{
x:rawRect.left-options.matchBaseline.offsetX,
y:rawRect.top-options.matchBaseline.offsetY,
width:options.matchBaseline.width,
height:options.matchBaseline.height,
}
:{
x:rawRect.left-bounds.padding,
y:rawRect.top-bounds.padding,
width:rawRect.width+bounds.padding*2,
height:rawRect.height+bounds.padding*2,
};
const nativeClip=clampViewportClipRect(baseClip,{
width:viewport.width,
height:viewport.height,
});
if(nativeClip){
const nativeBudget=timeoutMs>0?Math.min(timeoutMs,2200):2200;
const native=await captureNativeFrame({
rect:nativeClip,
viewport:{
width:viewport.width,
height:viewport.height,
dpr:Math.min(preset.scale,window.devicePixelRatio||1.5),
},
quality:preset.quality,
timeoutMs:nativeBudget,
});
if(native&&native.dataUrl){
try{
const encoded=native.clipped
?await encodeDataUrlPair(native.dataUrl,{
maxEdge:preset.maxEdge,
quality:preset.quality,
thumbEdge:SHOT_THUMB_EDGE,
thumbQuality:0.78,
})
:await cropNativeImageToViewportRect(
native.dataUrl,
nativeClip,
viewport,
preset
);
const dataUrl=encoded?.dataUrl||"";
const thumbUrl=encoded?.thumbUrl||"";
if(dataUrl){
return{
dataUrl,
thumbUrl,
width:nativeClip.width,
height:nativeClip.height,
offsetX:Math.max(0,Math.round(rawRect.left-nativeClip.x)),
offsetY:Math.max(0,Math.round(rawRect.top-nativeClip.y)),
elWidth:Math.max(1,Math.round(rawRect.width)),
elHeight:Math.max(1,Math.round(rawRect.height)),
padding:bounds.padding,
viewportRect:bounds.viewportRect,
engine:native.engine,
};
}
}catch{
}
}
}
}
if(options.nativeOnly)return null;
const h2c=await loadHtml2Canvas(apiBase);
if(!h2c)return null;
const resolvedBg=resolvePageBackgroundColor();
const rootTarget=docEl||body;
const renderTask=h2c(rootTarget,{
x:bounds.cropX,
y:bounds.cropY,
width:bounds.cropW,
height:bounds.cropH,
windowWidth:viewport.width,
windowHeight:viewport.height,
scrollX:0,
scrollY:0,
scale:Math.min(preset.scale,window.devicePixelRatio||1.5),
useCORS:true,
allowTaint:false,
logging:false,
backgroundColor:resolvedBg,
onclone:sanitizeClonedDocumentForHtml2Canvas,
ignoreElements:(node)=>isOverlayNode(node),
});
const outcome=await runRenderTask(renderTask,timeoutMs);
if(outcome.status!=="ok"||!outcome.value)return null;
try{
const canvas=outcome.value;
const{dataUrl,thumbUrl}=encodeCanvasPair(canvas,{
maxEdge:preset.maxEdge,
quality:preset.quality,
thumbEdge:SHOT_THUMB_EDGE,
thumbQuality:0.78,
});
return{
dataUrl,
thumbUrl,
width:bounds.cropW,
height:bounds.cropH,
offsetX:bounds.offsetX,
offsetY:bounds.offsetY,
elWidth:bounds.elWidth,
elHeight:bounds.elHeight,
padding:bounds.padding,
viewportRect:bounds.viewportRect,
engine:"html2canvas",
};
}catch{
return null;
}
}
function isDrawAnnotation(pin){
if(!pin||typeof pin!=="object")return false;
return pin.kind==="draw"||pin.selector==="canvas:drawing"||pin.tag==="canvas";
}
function resolveViewportShotForPins(pins,{shotsEnabled=true,explicitViewportShot=null}={}){
if(!shotsEnabled||!Array.isArray(pins)||pins.length===0)return null;
let hasDraw=false;
let latestDrawShot=null;
for(let i=pins.length-1;i>=0;i-=1){
const pin=pins[i];
if(!isDrawAnnotation(pin))continue;
hasDraw=true;
const candidate=
typeof pin.screenshot==="string"&&pin.screenshot!==""
?pin.screenshot
:typeof pin.shot==="string"&&pin.shot!==""
?pin.shot
:null;
if(candidate){
latestDrawShot=candidate;
break;
}
}
if(!hasDraw)return null;
if(typeof explicitViewportShot==="string"&&explicitViewportShot!==""){
return explicitViewportShot;
}
return latestDrawShot;
}
async function captureViewportShot(options={}){
if(typeof globalThis.window==="undefined"||typeof globalThis.document==="undefined")return null;
const preset=capturePresetOf(options.preset||"balanced");
const apiBase=options.apiBase||"";
const timeoutMs=Number.isFinite(options.timeoutMs)?options.timeoutMs:12000;
const width=window.innerWidth;
const height=window.innerHeight;
const scrollX=window.scrollX||0;
const scrollY=window.scrollY||0;
if(width<=0||height<=0)return null;
if(!options.forceHtml2Canvas){
const native=await captureNativeFrame({
rect:null,
viewport:{
width,
height,
dpr:Math.min(preset.scale,window.devicePixelRatio||1.5),
},
quality:preset.quality,
timeoutMs:Math.min(timeoutMs,5000),
});
if(native&&native.dataUrl){
try{
let encoded=null;
if(Array.isArray(options.redactions)&&options.redactions.length>0){
const canvas=await renderDataUrlToCanvas(native.dataUrl,preset.maxEdge);
const paintRedactions=resolveRedactionPainter(options);
if(canvas){
if(paintRedactions){
paintRedactions(canvas,options.redactions,canvas.width/width);
}
encoded=encodeCanvasPair(canvas,{
maxEdge:0,
quality:preset.quality,
thumbEdge:SHOT_THUMB_EDGE,
thumbQuality:0.78,
});
}
}else{
encoded=await encodeDataUrlPair(native.dataUrl,{
maxEdge:preset.maxEdge,
quality:preset.quality,
thumbEdge:SHOT_THUMB_EDGE,
thumbQuality:0.78,
});
}
if(encoded&&encoded.dataUrl){
return{dataUrl:encoded.dataUrl,thumbUrl:encoded.thumbUrl,width,height,engine:native.engine};
}
}catch{
}
}
}
const h2c=await loadHtml2Canvas(apiBase);
if(!h2c)return null;
const rootTarget=document.documentElement||document.body;
const renderTask=h2c(rootTarget,{
x:scrollX,
y:scrollY,
width,
height,
windowWidth:width,
windowHeight:height,
scrollX:0,
scrollY:0,
scale:Math.min(preset.scale,window.devicePixelRatio||1.5),
useCORS:true,
allowTaint:false,
logging:false,
backgroundColor:resolvePageBackgroundColor(),
onclone:sanitizeClonedDocumentForHtml2Canvas,
ignoreElements:(node)=>isOverlayNode(node),
});
const outcome=await runRenderTask(renderTask,timeoutMs);
if(outcome.status!=="ok"||!outcome.value)return null;
try{
const canvas=outcome.value;
if(Array.isArray(options.redactions)&&options.redactions.length>0&&width>0){
const paintRedactions=resolveRedactionPainter(options);
if(paintRedactions)paintRedactions(canvas,options.redactions,canvas.width/width);
}
const{dataUrl,thumbUrl}=encodeCanvasPair(canvas,{
maxEdge:preset.maxEdge,
quality:preset.quality,
thumbEdge:SHOT_THUMB_EDGE,
thumbQuality:0.78,
});
return{dataUrl,thumbUrl,width,height,engine:"html2canvas"};
}catch{
return null;
}
}
async function captureViewportWithSketch(sketchDataUrl,options={}){
if(typeof globalThis.window==="undefined"||typeof globalThis.document==="undefined")return null;
const preset=capturePresetOf(options.preset||"balanced");
const apiBase=options.apiBase||"";
const timeoutMs=Number.isFinite(options.timeoutMs)?options.timeoutMs:12000;
const width=window.innerWidth;
const height=window.innerHeight;
const scrollX=window.scrollX||0;
const scrollY=window.scrollY||0;
if(width<=0||height<=0)return null;
const compositeSketchAndExport=async(canvas,engine)=>{
if(Array.isArray(options.redactions)&&options.redactions.length>0&&width>0){
const paintRedactions=resolveRedactionPainter(options);
if(paintRedactions)paintRedactions(canvas,options.redactions,canvas.width/width);
}
if(typeof sketchDataUrl==="string"&&sketchDataUrl!==""){
const sketch=await loadImageElement(sketchDataUrl);
const sketchWidth=sketch.naturalWidth||sketch.width;
const sketchHeight=sketch.naturalHeight||sketch.height;
if(sketchWidth>0&&sketchHeight>0){
const dscale=canvas.width/sketchWidth;
canvas.getContext("2d").drawImage(sketch,0,0,sketchWidth*dscale,sketchHeight*dscale);
}
}
const{dataUrl,thumbUrl}=encodeCanvasPair(canvas,{
maxEdge:preset.maxEdge,
quality:preset.quality,
thumbEdge:SHOT_THUMB_EDGE,
thumbQuality:0.78,
});
return{dataUrl,thumbUrl,width,height,engine};
};
if(!options.forceHtml2Canvas){
const native=await captureNativeFrame({
rect:null,
viewport:{
width,
height,
dpr:Math.min(preset.scale,window.devicePixelRatio||1.5),
},
quality:preset.quality,
timeoutMs:timeoutMs>0?Math.min(timeoutMs,2500):2500,
});
if(native&&native.dataUrl){
try{
const canvas=await renderDataUrlToCanvas(native.dataUrl,preset.maxEdge);
if(canvas){
return await compositeSketchAndExport(canvas,native.engine);
}
}catch{
}
}
}
const h2c=await loadHtml2Canvas(apiBase);
if(!h2c)return null;
const rootTarget=document.documentElement||document.body;
const renderTask=h2c(rootTarget,{
x:scrollX,
y:scrollY,
width,
height,
windowWidth:width,
windowHeight:height,
scrollX:0,
scrollY:0,
scale:Math.min(preset.scale,window.devicePixelRatio||1.5),
useCORS:true,
allowTaint:false,
logging:false,
backgroundColor:resolvePageBackgroundColor(),
onclone:sanitizeClonedDocumentForHtml2Canvas,
ignoreElements:(node)=>isOverlayNode(node),
});
const outcome=await runRenderTask(renderTask,timeoutMs);
if(outcome.status!=="ok"||!outcome.value)return null;
try{
return await compositeSketchAndExport(outcome.value,"html2canvas");
}catch{
return null;
}
}
async function captureViewportBackdrop(options={}){
if(typeof globalThis.window==="undefined"||typeof globalThis.document==="undefined")return null;
const apiBase=options.apiBase||"";
const timeoutMs=Number.isFinite(options.timeoutMs)?options.timeoutMs:2500;
const width=window.innerWidth;
const height=window.innerHeight;
const scrollX=window.scrollX||0;
const scrollY=window.scrollY||0;
if(width<=0||height<=0)return null;
const targetScale=Number.isFinite(options.scale)?options.scale:0.35;
if(!options.forceHtml2Canvas){
const native=await captureNativeFrame({
rect:null,
viewport:{width,height,dpr:1},
quality:0.78,
timeoutMs:timeoutMs>0?Math.min(timeoutMs,1800):1800,
});
if(native&&native.dataUrl){
try{
const img=await loadImageElement(native.dataUrl);
const canvas=document.createElement("canvas");
canvas.width=Math.max(1,Math.round(width*targetScale));
canvas.height=Math.max(1,Math.round(height*targetScale));
const ctx=canvas.getContext("2d");
if(ctx){
ctx.drawImage(img,0,0,canvas.width,canvas.height);
return{
canvas,
scrollX,
scrollY,
width,
height,
scale:canvas.width/width,
engine:native.engine,
};
}
}catch{
}
}
}
const h2c=await loadHtml2Canvas(apiBase);
if(!h2c)return null;
const resolvedBg=(()=>{
try{
const bodyBg=window.getComputedStyle(document.body)?.backgroundColor;
if(bodyBg&&bodyBg!=="rgba(0, 0, 0, 0)"&&bodyBg!=="transparent")return bodyBg;
const docBg=window.getComputedStyle(document.documentElement)?.backgroundColor;
if(docBg&&docBg!=="rgba(0, 0, 0, 0)"&&docBg!=="transparent")return docBg;
}catch{
}
return"#ffffff";
})();
const renderTask=h2c(document.body,{
x:scrollX,
y:scrollY,
width,
height,
windowWidth:width,
windowHeight:height,
scrollX:0,
scrollY:0,
scale:targetScale,
useCORS:true,
allowTaint:false,
logging:false,
backgroundColor:resolvedBg,
ignoreElements:(node)=>isOverlayNode(node),
});
const outcome=await raceWithTimeout(renderTask,timeoutMs);
if(outcome.status!=="ok"||!outcome.value)return null;
const canvas=outcome.value;
return{
canvas,
scrollX,
scrollY,
width,
height,
scale:canvas.width/width,
engine:"html2canvas",
};
}
function pickPointAt(x,y,doc=globalThis.document){
if(!doc||typeof doc.elementsFromPoint!=="function")return null;
const list=doc.elementsFromPoint(x,y);
for(const el of list){
if(!el||el===doc.documentElement||el===doc.body)continue;
if(isOverlayNode(el))continue;
return el;
}
return null;
}
exports.capturePresetOf=capturePresetOf;
exports.shrinkScale=shrinkScale;
exports.bufferToBase64=bufferToBase64;
exports.getPreferredImageMime=getPreferredImageMime;
exports.resetPreferredImageMime=resetPreferredImageMime;
exports.terminatePasteWorker=terminatePasteWorker;
exports.resetCaptureEncoderState=resetCaptureEncoderState;
exports.encodeCanvasToDataUrl=encodeCanvasToDataUrl;
exports.encodeCanvasSingle=encodeCanvasSingle;
exports.encodeCanvasPair=encodeCanvasPair;
exports.pasteWorkerSource=pasteWorkerSource;
exports.decodePastedImageInWorker=decodePastedImageInWorker;
exports.raceWithTimeout=raceWithTimeout;
exports.loadImageElement=loadImageElement;
exports.shrinkShot=shrinkShot;
exports.downscaleDataUrlToThumb=downscaleDataUrlToThumb;
exports.decodePastedImage=decodePastedImage;
exports.releasePinShots=releasePinShots;
exports.loadHtml2Canvas=loadHtml2Canvas;
exports.computeElementGroupRect=computeElementGroupRect;
exports.computeCropBounds=computeCropBounds;
exports.normalizeCssColorToRgba=normalizeCssColorToRgba;
exports.sanitizeCssTextForHtml2Canvas=sanitizeCssTextForHtml2Canvas;
exports.resolveHtml2CanvasTargetRect=resolveHtml2CanvasTargetRect;
exports.captureElementCrop=captureElementCrop;
exports.isDrawAnnotation=isDrawAnnotation;
exports.resolveViewportShotForPins=resolveViewportShotForPins;
exports.captureViewportShot=captureViewportShot;
exports.captureViewportWithSketch=captureViewportWithSketch;
exports.captureViewportBackdrop=captureViewportBackdrop;
exports.pickPointAt=pickPointAt;
exports.CAPTURE_PRESETS=CAPTURE_PRESETS;
exports.SHOT_THUMB_EDGE=SHOT_THUMB_EDGE;
};
__mods["core/media-sync.js"]=function(__req,exports){
const MEDIA_ID_RE=/^[A-Za-z0-9_-]{8,80}$/;
const MAX_HASH_CACHE=96;
const DEFAULT_MAX_CONFIRMED=400;
const hashCache=new Map();
function isDataMediaUrl(value){
return(
typeof value==="string"&&
value.length>24&&
(value.startsWith("data:image/")||value.startsWith("data:video/"))
);
}
function isValidMediaId(value){
return typeof value==="string"&&MEDIA_ID_RE.test(value);
}
function mix32(v){
let h=v|0;
h^=h>>>16;
h=Math.imul(h,0x85ebca6b);
h^=h>>>13;
h=Math.imul(h,0xc2b2ae35);
h^=h>>>16;
return h>>>0;
}
function computeMediaId(dataUrl){
if(!isDataMediaUrl(dataUrl))return null;
const cached=hashCache.get(dataUrl);
if(cached!==undefined){
hashCache.delete(dataUrl);
hashCache.set(dataUrl,cached);
return cached;
}
let h1=0x811c9dc5;
let h2=0x9e3779b9;
const len=dataUrl.length;
for(let i=0;i<len;i+=1){
const ch=dataUrl.charCodeAt(i);
h1^=ch;
h1=Math.imul(h1,0x01000193);
h2=Math.imul(h2^(ch+(i&0xff)),0x5bd1e995);
h2^=h2>>>13;
}
const hi=mix32(h1^len).toString(16).padStart(8,"0");
const lo=mix32(h2^Math.imul(len,0x27d4eb2d)).toString(16).padStart(8,"0");
const id=`m_${len}_${hi}${lo}`;
if(hashCache.size>=MAX_HASH_CACHE){
hashCache.delete(hashCache.keys().next().value);
}
hashCache.set(dataUrl,id);
return id;
}
function clearMediaHashCache(){
hashCache.clear();
}
function touchLru(set,value,maxSize){
if(set.has(value)){
set.delete(value);
set.add(value);
return;
}
if(set.size>=maxSize){
set.delete(set.values().next().value);
}
set.add(value);
}
function stripKeyframeThumbs(keyframes){
if(!Array.isArray(keyframes)||keyframes.length===0)return keyframes;
return keyframes.map((kf)=>{
if(!kf||typeof kf!=="object")return kf;
if(typeof kf.thumbUrl!=="string")return kf;
const{thumbUrl:_omitted,...rest}=kf;
return rest;
});
}
function createMediaSyncState({maxConfirmed=DEFAULT_MAX_CONFIRMED}={}){
const cap=Number.isInteger(maxConfirmed)&&maxConfirmed>0?maxConfirmed:DEFAULT_MAX_CONFIRMED;
const confirmedIds=new Set();
let mediaEpoch=null;
let hostSupportsDelta=false;
function applyMediaField(target,dataField,idField,rawValue,stats,sentInPayload){
const id=computeMediaId(rawValue);
if(!id)return;
target[idField]=id;
stats.mediaIds.push(id);
const alreadyConfirmed=confirmedIds.has(id);
const dedupedInBatch=hostSupportsDelta&&sentInPayload.has(id);
if(alreadyConfirmed||dedupedInBatch){
delete target[dataField];
if(alreadyConfirmed)touchLru(confirmedIds,id,cap);
stats.sentRefs+=1;
stats.bytesSaved+=rawValue.length;
}else{
target[dataField]=rawValue;
sentInPayload.add(id);
stats.sentFull+=1;
}
}
function encodePayload(payload){
const stats={
sentFull:0,
sentRefs:0,
bytesSaved:0,
mediaIds:[],
};
if(!payload||typeof payload!=="object"){
return{payload,stats};
}
const sentInPayload=new Set();
const next={...payload};
if(typeof next.screenshot==="string"&&next.screenshot!==""){
applyMediaField(next,"screenshot","screenshotId",next.screenshot,stats,sentInPayload);
}
const listKey=Array.isArray(next.annotations)
?"annotations"
:Array.isArray(next.pins)
?"pins"
:null;
if(listKey!==null){
next[listKey]=next[listKey].map((rawPin)=>{
if(!rawPin||typeof rawPin!=="object")return rawPin;
const pin={...rawPin};
if(typeof pin.shot==="string"&&pin.shot!==""){
applyMediaField(pin,"shot","shotId",pin.shot,stats,sentInPayload);
}
if(typeof pin.afterShot==="string"&&pin.afterShot!==""){
applyMediaField(pin,"afterShot","afterShotId",pin.afterShot,stats,sentInPayload);
}
if(typeof pin.pastedShot==="string"&&pin.pastedShot!==""){
applyMediaField(pin,"pastedShot","pastedShotId",pin.pastedShot,stats,sentInPayload);
}
if(pin.repro&&typeof pin.repro==="object"){
let nextRepro=pin.repro;
if(nextRepro.clip&&typeof nextRepro.clip==="object"&&typeof nextRepro.clip.dataUrl==="string"&&nextRepro.clip.dataUrl!==""){
const clip={...nextRepro.clip};
applyMediaField(clip,"dataUrl","clipId",clip.dataUrl,stats,sentInPayload);
nextRepro={...nextRepro,clip};
}
if(Array.isArray(nextRepro.keyframes)&&nextRepro.keyframes.some((kf)=>kf&&typeof kf.thumbUrl==="string")){
let strippedBytes=0;
for(const kf of nextRepro.keyframes){
if(kf&&typeof kf.thumbUrl==="string")strippedBytes+=kf.thumbUrl.length;
}
nextRepro={...nextRepro,keyframes:stripKeyframeThumbs(nextRepro.keyframes)};
stats.bytesSaved+=strippedBytes;
}
pin.repro=nextRepro;
}
return pin;
});
}
return{payload:next,stats};
}
function reconcileResponse(res){
if(!res||typeof res!=="object"){
return{needsRetry:false,missingIds:[],epochChanged:false};
}
let epochChanged=false;
if(typeof res.mediaEpoch==="string"&&res.mediaEpoch!==""){
hostSupportsDelta=true;
if(mediaEpoch!==null&&mediaEpoch!==res.mediaEpoch){
epochChanged=true;
confirmedIds.clear();
}
mediaEpoch=res.mediaEpoch;
}
if(Array.isArray(res.ackMediaIds)){
hostSupportsDelta=true;
for(const id of res.ackMediaIds){
if(isValidMediaId(id)){
touchLru(confirmedIds,id,cap);
}
}
}
const missingIds=[];
if(Array.isArray(res.missingMediaIds)){
for(const id of res.missingMediaIds){
if(isValidMediaId(id)){
confirmedIds.delete(id);
missingIds.push(id);
}
}
}
return{
needsRetry:missingIds.length>0,
missingIds,
epochChanged,
};
}
return{
encodePayload,
reconcileResponse,
hasConfirmed(id){
return confirmedIds.has(id);
},
getConfirmedCount(){
return confirmedIds.size;
},
getEpoch(){
return mediaEpoch;
},
isDeltaEnabled(){
return hostSupportsDelta;
},
reset(){
confirmedIds.clear();
mediaEpoch=null;
hostSupportsDelta=false;
},
};
}
exports.isDataMediaUrl=isDataMediaUrl;
exports.isValidMediaId=isValidMediaId;
exports.computeMediaId=computeMediaId;
exports.clearMediaHashCache=clearMediaHashCache;
exports.createMediaSyncState=createMediaSyncState;
exports.MEDIA_ID_RE=MEDIA_ID_RE;
};
__mods["core/repro-meta.js"]=function(__req,exports){
const MIN_REPRO_MS=3000;
const MAX_REPRO_MS=8000;
const DEFAULT_REPRO_MS=5000;
const REPRO_DURATION_PRESETS=Object.freeze([3000,5000,8000]);
const MAX_REPRO_EVENTS=120;
const MAX_REPRO_KEYFRAMES=6;
const MAX_CLIP_BYTES=1_200_000;
function clampReproDuration(ms){
const n=Number(ms);
if(!Number.isFinite(n))return DEFAULT_REPRO_MS;
return Math.max(MIN_REPRO_MS,Math.min(MAX_REPRO_MS,Math.round(n)));
}
function releaseReproMedia(item){
if(typeof URL==="undefined"||typeof URL.revokeObjectURL!=="function")return;
const list=Array.isArray(item)?item:[item];
for(const entry of list){
const repro=entry?.repro||entry;
const blobUrl=repro?.clip?.blobUrl;
if(typeof blobUrl==="string"&&blobUrl.startsWith("blob:")){
try{
URL.revokeObjectURL(blobUrl);
}catch{
}
}
}
}
function supportsTabVideoCapture(){
return(
typeof navigator!=="undefined"&&
Boolean(navigator.mediaDevices)&&
typeof navigator.mediaDevices.getDisplayMedia==="function"&&
typeof globalThis.MediaRecorder!=="undefined"
);
}
exports.clampReproDuration=clampReproDuration;
exports.releaseReproMedia=releaseReproMedia;
exports.supportsTabVideoCapture=supportsTabVideoCapture;
exports.MIN_REPRO_MS=MIN_REPRO_MS;
exports.MAX_REPRO_MS=MAX_REPRO_MS;
exports.DEFAULT_REPRO_MS=DEFAULT_REPRO_MS;
exports.REPRO_DURATION_PRESETS=REPRO_DURATION_PRESETS;
exports.MAX_REPRO_EVENTS=MAX_REPRO_EVENTS;
exports.MAX_REPRO_KEYFRAMES=MAX_REPRO_KEYFRAMES;
exports.MAX_CLIP_BYTES=MAX_CLIP_BYTES;
};
__mods["core/baseline-diff-meta.js"]=function(__req,exports){
const BASELINE_DB_NAME="dsh-redline-baselines";
const BASELINE_STORE_NAME="snapshots";
const BASELINE_DB_VERSION=2;
const BASELINE_LS_KEY="rl:baselines:v1";
const BASELINE_MAX_PER_PAGE=12;
const BASELINE_MAX_AGE_MS=7*24*60*60*1000;
function pageKeyOf(urlLike){
const raw=typeof urlLike==="string"?urlLike.trim():"";
if(!raw)return"/";
try{
const p=new URL(raw,"http://localhost");
return`${p.origin}${p.pathname.replace(/\/+$/,"")||"/"}`;
}catch{
return raw.split("#")[0].split("?")[0].replace(/\/+$/,"")||"/";
}
}
function isBlobLike(v){
return Boolean(v&&typeof v==="object"&&v.size>0&&((typeof Blob!=="undefined"&&v instanceof Blob)||typeof v.arrayBuffer==="function"));
}
function hasBaselineMedia(r){
return Boolean(r&&typeof r.id==="string"&&r.id&&((typeof r.dataUrl==="string"&&r.dataUrl)||isBlobLike(r.imageBlob)));
}
function dataUrlToBlob(dataUrl){
if(typeof dataUrl!=="string"||!dataUrl.startsWith("data:")||typeof Blob==="undefined")return null;
const c=dataUrl.indexOf(",");
if(c<=5)return null;
const hdr=dataUrl.slice(5,c);
const body=dataUrl.slice(c+1);
if(!body)return null;
const type=hdr.replace(/;base64$/i,"").split(";")[0].trim()||"application/octet-stream";
try{
if(/;base64$/i.test(hdr)){
if(typeof atob!=="function")return null;
const bin=atob(body.replace(/\s+/g,""));
if(!bin.length)return null;
const u8=new Uint8Array(bin.length);
for(let i=0;i<bin.length;i+=1)u8[i]=bin.charCodeAt(i);
return new Blob([u8],{type});
}
const text=decodeURIComponent(body);
return text?new Blob([text],{type}):null;
}catch{
return null;
}
}
function serializeBaselineForIdb(rec){
if(!rec||typeof rec!=="object")return null;
const{dataUrl,thumbUrl,imageBlob:curBlob,thumbBlob:curThumb,...meta}=rec;
const imageBlob=isBlobLike(curBlob)?curBlob:dataUrlToBlob(dataUrl);
if(!imageBlob)return{...meta,dataUrl:dataUrl||"",thumbUrl:thumbUrl||""};
const row={...meta,imageBlob};
if(isBlobLike(curThumb)){
row.thumbBlob=curThumb;
}else if(thumbUrl&&thumbUrl!==dataUrl){
const tb=dataUrlToBlob(thumbUrl);
if(tb)row.thumbBlob=tb;
else row.thumbUrl=thumbUrl;
}
return row;
}
function createBaselineRecord(i={}){
const now=Number.isFinite(i.capturedAt)?Number(i.capturedAt):Date.now();
const s=(v)=>(typeof v==="string"?v:"");
const r={
id:s(i.id)||`base_${now}_${Math.random().toString(36).slice(2,7)}`,
pinId:s(i.pinId),
pinIndex:Number.isFinite(i.pinIndex)?Number(i.pinIndex):null,
pageKey:pageKeyOf(i.pageKey||i.pageUrl||""),
selector:s(i.selector),
label:s(i.label),
component:s(i.component),
source:i.source&&typeof i.source==="object"?i.source:null,
comment:s(i.comment),
dataUrl:s(i.dataUrl),
thumbUrl:s(i.thumbUrl),
width:Number(i.width)||0,
height:Number(i.height)||0,
offsetX:Number.isFinite(i.offsetX)?Number(i.offsetX):28,
offsetY:Number.isFinite(i.offsetY)?Number(i.offsetY):28,
elWidth:Number(i.elWidth)||0,
elHeight:Number(i.elHeight)||0,
capturedAt:now,
viewport:i.viewport&&typeof i.viewport==="object"?i.viewport:null,
};
if(isBlobLike(i.imageBlob))r.imageBlob=i.imageBlob;
if(isBlobLike(i.thumbBlob))r.thumbBlob=i.thumbBlob;
return r;
}
function partitionPageBaselines(list,opt={}){
const cap=Number.isFinite(opt.maxPerPage)?Math.max(1,Number(opt.maxPerPage)):BASELINE_MAX_PER_PAGE;
const age=Number.isFinite(opt.maxAgeMs)?Math.max(1000,Number(opt.maxAgeMs)):BASELINE_MAX_AGE_MS;
const now=Number.isFinite(opt.now)?Number(opt.now):Date.now();
if(!Array.isArray(list)||!list.length)return{kept:[],removedIds:[]};
const removedIds=[];
const valid=[];
for(const r of list){
if(!hasBaselineMedia(r)||now-(Number(r.capturedAt)||0)>age){
if(r?.id)removedIds.push(r.id);
}else valid.push(r);
}
valid.sort((a,b)=>(Number(b.capturedAt)||0)-(Number(a.capturedAt)||0));
for(let i=cap;i<valid.length;i+=1)removedIds.push(valid[i].id);
return{kept:valid.slice(0,cap),removedIds};
}
function pruneBaselines(list,opt={}){
const cap=Number.isFinite(opt.maxPerPage)?Math.max(1,Number(opt.maxPerPage)):BASELINE_MAX_PER_PAGE;
const age=Number.isFinite(opt.maxAgeMs)?Math.max(1000,Number(opt.maxAgeMs)):BASELINE_MAX_AGE_MS;
const now=Number.isFinite(opt.now)?Number(opt.now):Date.now();
if(!Array.isArray(list)||!list.length)return[];
const counts=new Map();
const kept=[];
for(const r of list.filter((x)=>hasBaselineMedia(x)&&now-(Number(x.capturedAt)||0)<=age).sort((a,b)=>(Number(b.capturedAt)||0)-(Number(a.capturedAt)||0))){
const k=pageKeyOf(r.pageKey||"/");
const n=counts.get(k)||0;
if(n<cap){counts.set(k,n+1);kept.push(r);}
}
return kept;
}
function findBaselineForPin(list,pin){
if(!Array.isArray(list)||!list.length||!pin)return null;
return(pin.id&&list.find((b)=>b.pinId===pin.id))||(pin.selector&&list.find((b)=>b.selector===pin.selector))||null;
}
const hasIdx=(st,n)=>Boolean(st?.indexNames&&(typeof st.indexNames.contains==="function"?st.indexNames.contains(n):Array.from(st.indexNames).includes(n)));
const idbReq=(req)=>new Promise((res,rej)=>{req.onsuccess=()=>res(req.result);req.onerror=()=>rej(req.error||new Error("IDB error"));});
const txDone=(tx)=>new Promise((res,rej)=>{tx.oncomplete=()=>res();tx.onerror=tx.onabort=()=>rej(tx.error||new Error("IDB tx failed"));});
function openBaselineDb(factory){
const idb=factory||(typeof globalThis.indexedDB!=="undefined"?globalThis.indexedDB:null);
if(typeof idb?.open!=="function")return Promise.resolve(null);
return new Promise((resolve)=>{
try{
const req=idb.open(BASELINE_DB_NAME,BASELINE_DB_VERSION);
req.onupgradeneeded=()=>{
const db=req.result;
const st=db.objectStoreNames.contains(BASELINE_STORE_NAME)
?req.transaction.objectStore(BASELINE_STORE_NAME)
:db.createObjectStore(BASELINE_STORE_NAME,{keyPath:"id"});
if(!hasIdx(st,"by_pageKey"))st.createIndex("by_pageKey","pageKey",{unique:false});
if(!hasIdx(st,"by_pinId"))st.createIndex("by_pinId","pinId",{unique:false});
};
req.onsuccess=()=>resolve(req.result);
req.onerror=()=>resolve(null);
}catch{
resolve(null);
}
});
}
function createLocalStorageAdapter(s){
return{
async getAll(){
try{const p=JSON.parse(s.getItem(BASELINE_LS_KEY)||"[]");return Array.isArray(p)?p:[];}catch{return[];}
},
async putAll(recs){
const t=pruneBaselines(recs,{maxPerPage:6});
try{s.setItem(BASELINE_LS_KEY,JSON.stringify(t));}catch{try{s.setItem(BASELINE_LS_KEY,JSON.stringify(t.slice(0,2)));}catch{}}
},
};
}
function createBaselineStore(options={}){
const maxPerPage=Number.isFinite(options.maxPerPage)?Number(options.maxPerPage):BASELINE_MAX_PER_PAGE;
const maxAgeMs=Number.isFinite(options.maxAgeMs)?Number(options.maxAgeMs):BASELINE_MAX_AGE_MS;
const customAdapter=options.adapter||null;
const urlApi=options.urlApi||(typeof globalThis.URL!=="undefined"?globalThis.URL:null);
const nowFn=typeof options.now==="function"?options.now:()=>Date.now();
let dbPromise=null;
let dbInst=null;
let fb=null;
let mem=[];
const urls=new Map();
function revoke(id){
const e=urls.get(id);
if(!e)return;
urls.delete(id);
if(typeof urlApi?.revokeObjectURL!=="function")return;
try{
if(e.dataUrl)urlApi.revokeObjectURL(e.dataUrl);
if(e.thumbOwned&&e.thumbUrl&&e.thumbUrl!==e.dataUrl)urlApi.revokeObjectURL(e.thumbUrl);
}catch{}
}
function hydrate(row){
if(!row||typeof row!=="object")return null;
if(!isBlobLike(row.imageBlob)){
const{imageBlob:_a,thumbBlob:_b,...rest}=row;
const dataUrl=typeof rest.dataUrl==="string"?rest.dataUrl:"";
return{...rest,dataUrl,thumbUrl:(typeof rest.thumbUrl==="string"&&rest.thumbUrl)||dataUrl};
}
const{imageBlob,thumbBlob,...meta}=row;
if(typeof urlApi?.createObjectURL!=="function")return{...meta,dataUrl:meta.dataUrl||"",thumbUrl:meta.thumbUrl||""};
const sig=`${Number(meta.capturedAt)||0}:${imageBlob.size}:${isBlobLike(thumbBlob)?thumbBlob.size:0}`;
const prev=urls.get(meta.id);
if(prev?.sig===sig)return{...meta,dataUrl:prev.dataUrl,thumbUrl:prev.thumbUrl};
if(prev)revoke(meta.id);
const dataUrl=urlApi.createObjectURL(imageBlob);
const thumbOwned=isBlobLike(thumbBlob);
const thumbUrl=thumbOwned?urlApi.createObjectURL(thumbBlob):(meta.thumbUrl||dataUrl);
urls.set(meta.id,{dataUrl,thumbUrl,thumbOwned,sig});
return{...meta,dataUrl,thumbUrl};
}
function getFallback(){
if(fb)return fb;
if(customAdapter)return(fb=customAdapter);
try{if(globalThis.localStorage)return(fb=createLocalStorageAdapter(globalThis.localStorage));}catch{}
return(fb={async getAll(){return[...mem];},async putAll(r){mem=[...r];}});
}
const getDb=()=>(customAdapter?Promise.resolve(null):(dbPromise||=openBaselineDb(options.indexedDB).then((d)=>((dbInst=d),d))));
const pageQuery=async(st,key,keysOnly)=>
hasIdx(st,"by_pageKey")
?(await idbReq(st.index("by_pageKey")[keysOnly?"getAllKeys":"getAll"](key)))||[]
:((await idbReq(st.getAll()))||[]).filter((r)=>pageKeyOf(r.pageKey)===key).map((r)=>(keysOnly?r.id:r));
const writeFb=async(recs)=>{
const p=pruneBaselines(recs,{maxPerPage,maxAgeMs,now:nowFn()});
await getFallback().putAll(p);
return p;
};
return{
async listForPage(urlOrKey){
const key=pageKeyOf(urlOrKey);
const db=await getDb();
if(db){
try{
const rows=await pageQuery(db.transaction(BASELINE_STORE_NAME,"readonly").objectStore(BASELINE_STORE_NAME),key,false);
const{kept,removedIds}=partitionPageBaselines(rows,{maxPerPage,maxAgeMs,now:nowFn()});
if(removedIds.length){
const tx=db.transaction(BASELINE_STORE_NAME,"readwrite");
const st=tx.objectStore(BASELINE_STORE_NAME);
for(const id of removedIds)st.delete(id);
await txDone(tx);
for(const id of removedIds)revoke(id);
}
return kept.map(hydrate).filter(Boolean);
}catch{}
}
return pruneBaselines(await getFallback().getAll(),{maxPerPage,maxAgeMs,now:nowFn()}).filter((r)=>pageKeyOf(r.pageKey)===key);
},
async save(input){
const rec=createBaselineRecord(input);
if(!hasBaselineMedia(rec))return null;
const db=await getDb();
if(db){
try{
const payload=serializeBaselineForIdb(rec);
const tx=db.transaction(BASELINE_STORE_NAME,"readwrite");
const st=tx.objectStore(BASELINE_STORE_NAME);
const del=new Set();
const rem=[];
for(const row of await pageQuery(st,rec.pageKey,false)){
if(!row?.id)continue;
if(row.id===rec.id||(rec.pinId&&row.pinId===rec.pinId)||(rec.selector&&row.selector===rec.selector)){
if(row.id!==rec.id)del.add(row.id);
}else rem.push(row);
}
if(rec.pinId&&hasIdx(st,"by_pinId")){
for(const k of(await idbReq(st.index("by_pinId").getAllKeys(rec.pinId)))||[])if(k&&k!==rec.id)del.add(k);
}
const{kept,removedIds}=partitionPageBaselines([payload,...rem],{maxPerPage,maxAgeMs,now:nowFn()});
for(const rid of removedIds)if(rid&&rid!==rec.id)del.add(rid);
for(const id of del)st.delete(id);
if(kept.some((r)=>r.id===rec.id))st.put(payload);
await txDone(tx);
for(const id of del)revoke(id);
return hydrate(payload);
}catch{}
}
const next=(await getFallback().getAll()).filter(
(r)=>r.id!==rec.id&&!(rec.pinId&&r.pinId===rec.pinId)&&!(rec.selector&&pageKeyOf(r.pageKey)===rec.pageKey&&r.selector===rec.selector)
);
next.unshift(rec);
return(await writeFb(next)).find((r)=>r.id===rec.id)||rec;
},
async remove(id){
if(!id)return false;
const db=await getDb();
if(db){
try{
const tx=db.transaction(BASELINE_STORE_NAME,"readwrite");
const st=tx.objectStore(BASELINE_STORE_NAME);
const keys=new Set();
const direct=await idbReq(st.get(id));
if(direct?.id)keys.add(direct.id);
if(hasIdx(st,"by_pinId")){
for(const k of(await idbReq(st.index("by_pinId").getAllKeys(id)))||[])if(k)keys.add(k);
}else{
for(const r of(await idbReq(st.getAll()))||[])if(r&&(r.id===id||r.pinId===id))keys.add(r.id);
}
if(!keys.size)return false;
for(const k of keys)st.delete(k);
await txDone(tx);
for(const k of keys)revoke(k);
return true;
}catch{}
}
const existing=await getFallback().getAll();
const next=existing.filter((r)=>r.id!==id&&r.pinId!==id);
if(next.length===existing.length)return false;
await writeFb(next);
return true;
},
async clearPage(urlOrKey){
const key=pageKeyOf(urlOrKey);
const db=await getDb();
if(db){
try{
const tx=db.transaction(BASELINE_STORE_NAME,"readwrite");
const st=tx.objectStore(BASELINE_STORE_NAME);
const keys=await pageQuery(st,key,true);
for(const k of keys)st.delete(k);
await txDone(tx);
for(const k of keys)revoke(k);
return true;
}catch{}
}
await writeFb((await getFallback().getAll()).filter((r)=>pageKeyOf(r.pageKey)!==key));
return true;
},
dispose(){
for(const id of Array.from(urls.keys()))revoke(id);
try{dbInst?.close?.();}catch{}
dbInst=null;
dbPromise=null;
},
};
}
exports.pageKeyOf=pageKeyOf;
exports.isBlobLike=isBlobLike;
exports.hasBaselineMedia=hasBaselineMedia;
exports.dataUrlToBlob=dataUrlToBlob;
exports.serializeBaselineForIdb=serializeBaselineForIdb;
exports.createBaselineRecord=createBaselineRecord;
exports.partitionPageBaselines=partitionPageBaselines;
exports.pruneBaselines=pruneBaselines;
exports.findBaselineForPin=findBaselineForPin;
exports.createBaselineStore=createBaselineStore;
exports.BASELINE_DB_NAME=BASELINE_DB_NAME;
exports.BASELINE_STORE_NAME=BASELINE_STORE_NAME;
exports.BASELINE_DB_VERSION=BASELINE_DB_VERSION;
exports.BASELINE_LS_KEY=BASELINE_LS_KEY;
exports.BASELINE_MAX_PER_PAGE=BASELINE_MAX_PER_PAGE;
exports.BASELINE_MAX_AGE_MS=BASELINE_MAX_AGE_MS;
};
__mods["core/reference-overlay-meta.js"]=function(__req,exports){
const{pageKeyOf}=__req("core/baseline-diff-meta.js");
const REF_BLEND_MODES=Object.freeze(["normal","difference","multiply"]);
const MIN_REF_SCALE=0.1;
const MAX_REF_SCALE=3;
const DEFAULT_REF_OPACITY=0.5;
const DEFAULT_REF_SCALE=1;
const REF_DB_NAME="dsh-redline-references";
const REF_DB_VERSION=1;
const REF_STORE_NAME="references";
function clampRefOpacity(value){
const num=Number(value);
if(!Number.isFinite(num))return DEFAULT_REF_OPACITY;
return Math.max(0,Math.min(1,Math.round(num*100)/100));
}
function clampRefScale(value){
const num=Number(value);
if(!Number.isFinite(num))return DEFAULT_REF_SCALE;
return Math.max(MIN_REF_SCALE,Math.min(MAX_REF_SCALE,Math.round(num*1000)/1000));
}
function normalizeBlendMode(mode){
return REF_BLEND_MODES.includes(mode)?mode:"normal";
}
function serializeReferenceForTransport(meta){
if(!meta||typeof meta!=="object")return null;
const out={
name:String(meta.name||"reference-mockup.png").slice(0,120),
naturalWidth:Math.max(1,Math.round(Number(meta.naturalWidth)||1)),
naturalHeight:Math.max(1,Math.round(Number(meta.naturalHeight)||1)),
displayWidth:Math.max(1,Math.round(Number(meta.displayWidth)||1)),
displayHeight:Math.max(1,Math.round(Number(meta.displayHeight)||1)),
x:Math.round(Number(meta.x)||0),
y:Math.round(Number(meta.y)||0),
scale:clampRefScale(meta.scale),
opacity:clampRefOpacity(meta.opacity),
blendMode:normalizeBlendMode(meta.blendMode),
scrollAnchored:meta.scrollAnchored!==false,
};
if(meta.delta&&typeof meta.delta==="object"){
out.delta={
dx:Math.round(Number(meta.delta.dx)||0),
dy:Math.round(Number(meta.delta.dy)||0),
dw:Math.round(Number(meta.delta.dw)||0),
dh:Math.round(Number(meta.delta.dh)||0),
};
}
return out;
}
function formatReferenceDeltaSummary(meta){
if(!meta)return"";
const pct=Math.round(clampRefScale(meta.scale)*100);
const op=Math.round(clampRefOpacity(meta.opacity)*100);
const parts=[`${meta.name} (${meta.displayWidth}×${meta.displayHeight} @ ${pct}%, ${op}% ${meta.blendMode})`];
if(meta.delta){
const fmt=(n)=>(n>0?`+${n}`:`${n}`);
parts.push(`Δpos ${fmt(meta.delta.dx)}px, ${fmt(meta.delta.dy)}px · Δsize ${fmt(meta.delta.dw)}px, ${fmt(meta.delta.dh)}px`);
}
return parts.join(" · ");
}
function hasSavedReferenceForPage(pageUrl){
if(typeof indexedDB==="undefined")return Promise.resolve(false);
const key=pageKeyOf(pageUrl||"");
return new Promise((resolve)=>{
try{
const req=indexedDB.open(REF_DB_NAME,REF_DB_VERSION);
req.onupgradeneeded=()=>{
const db=req.result;
if(!db.objectStoreNames.contains(REF_STORE_NAME)){
db.createObjectStore(REF_STORE_NAME,{keyPath:"pageKey"});
}
};
req.onsuccess=()=>{
const db=req.result;
try{
const tx=db.transaction(REF_STORE_NAME,"readonly");
const getReq=tx.objectStore(REF_STORE_NAME).get(key);
getReq.onsuccess=()=>resolve(Boolean(getReq.result&&getReq.result.dataUrl));
getReq.onerror=()=>resolve(false);
}catch{
resolve(false);
}
};
req.onerror=()=>resolve(false);
}catch{
resolve(false);
}
});
}
exports.clampRefOpacity=clampRefOpacity;
exports.clampRefScale=clampRefScale;
exports.normalizeBlendMode=normalizeBlendMode;
exports.serializeReferenceForTransport=serializeReferenceForTransport;
exports.formatReferenceDeltaSummary=formatReferenceDeltaSummary;
exports.hasSavedReferenceForPage=hasSavedReferenceForPage;
exports.REF_BLEND_MODES=REF_BLEND_MODES;
exports.MIN_REF_SCALE=MIN_REF_SCALE;
exports.MAX_REF_SCALE=MAX_REF_SCALE;
exports.DEFAULT_REF_OPACITY=DEFAULT_REF_OPACITY;
exports.DEFAULT_REF_SCALE=DEFAULT_REF_SCALE;
};
__mods["core/store.js"]=function(__req,exports){
const TOOLBAR_DOCKS=Object.freeze([
"bottom-center",
"bottom-left",
"bottom-right",
"top-center",
"top-left",
"top-right",
]);
const DEFAULT_SETTINGS=Object.freeze({
theme:"dark",
lang:"auto",
dock:"bottom-center",
drawDock:"top-center",
hideToolbar:false,
screenshot:true,
cropPad:72,
captureQuality:"padrao",
captureTimeout:12,
capturePreset:"balanced",
smartContextBudget:true,
autoCaptureErrors:true,
groupByComponent:true,
viewportPresets:[390,768,1280,1440],
hotkeys:{
comment:"c",
adjust:"v",
draw:"d",
group:"g",
ruler:"r",
audit:"a",
ledger:"l",
repro:"b",
reference:"o",
states:"s",
hidePins:"h",
escape:"Escape",
},
tourSeen:false,
});
const LEGACY_DRAW_DOCK_MAP=Object.freeze({
left:"top-left",
top:"top-center",
right:"top-right",
bottom:"bottom-center",
});
function stripDockPrefix(value){
if(typeof value!=="string")return"";
return value.startsWith("dock-")?value.slice(5):value;
}
function normalizeViewportPresets(list){
const fallback=[390,768,1280,1440];
if(!Array.isArray(list))return[...fallback];
const nums=list
.map((v)=>Math.round(Number(v)))
.filter((v)=>Number.isFinite(v)&&v>=320&&v<=2560);
const unique=Array.from(new Set(nums)).sort((a,b)=>a-b);
return unique.length?unique:[...fallback];
}
function normalizeToolbarDock(dock){
const clean=stripDockPrefix(dock);
return TOOLBAR_DOCKS.includes(clean)?clean:DEFAULT_SETTINGS.dock;
}
function normalizeDrawDock(dock){
const clean=stripDockPrefix(dock);
if(TOOLBAR_DOCKS.includes(clean))return clean;
if(Object.prototype.hasOwnProperty.call(LEGACY_DRAW_DOCK_MAP,clean)){
return LEGACY_DRAW_DOCK_MAP[clean];
}
return DEFAULT_SETTINGS.drawDock;
}
function normalizeTheme(theme){
if(theme==="light"||theme==="hc"||theme==="dark")return theme;
if(theme==="high-contrast"||theme==="contrast")return"hc";
return DEFAULT_SETTINGS.theme;
}
function isOverlaySuspended(state){
if(!state)return false;
return Boolean(state.minimized||state.tourOpen);
}
function mergeNormalizedSettings(base,patch={}){
const src=patch&&typeof patch==="object"?patch:{};
const merged={
...base,
...src,
hotkeys:{
...base.hotkeys,
...(src.keys||{}),
...(src.hotkeys||{}),
},
};
merged.theme=normalizeTheme(merged.theme);
const rawDock=src.dock!==undefined?src.dock:src.toolbarDock!==undefined?src.toolbarDock:merged.dock;
merged.dock=normalizeToolbarDock(rawDock);
const rawDrawDock=src.drawDock!==undefined?src.drawDock:merged.drawDock;
merged.drawDock=normalizeDrawDock(rawDrawDock);
merged.hideToolbar=typeof merged.hideToolbar==="boolean"?merged.hideToolbar:false;
merged.screenshot=typeof merged.screenshot==="boolean"?merged.screenshot:true;
const rawPad=Number(merged.cropPad);
merged.cropPad=Number.isFinite(rawPad)?Math.max(16,Math.min(200,Math.round(rawPad))):DEFAULT_SETTINGS.cropPad;
const rawTimeout=Number(merged.captureTimeout);
merged.captureTimeout=Number.isFinite(rawTimeout)?Math.max(0,Math.min(60,Math.round(rawTimeout))):DEFAULT_SETTINGS.captureTimeout;
const qualityMap={leve:"fast",padrao:"balanced",alta:"crisp"};
const presetToQuality={fast:"leve",balanced:"padrao",crisp:"alta"};
if(typeof src.captureQuality==="string"&&Object.prototype.hasOwnProperty.call(qualityMap,src.captureQuality)){
merged.captureQuality=src.captureQuality;
if(src.capturePreset===undefined){
merged.capturePreset=qualityMap[src.captureQuality];
}
}else if(typeof src.capturePreset==="string"&&Object.prototype.hasOwnProperty.call(presetToQuality,src.capturePreset)){
merged.capturePreset=src.capturePreset;
merged.captureQuality=presetToQuality[src.capturePreset];
}else{
merged.captureQuality=Object.prototype.hasOwnProperty.call(qualityMap,merged.captureQuality)
?merged.captureQuality
:DEFAULT_SETTINGS.captureQuality;
merged.capturePreset=Object.prototype.hasOwnProperty.call(presetToQuality,merged.capturePreset)
?merged.capturePreset
:qualityMap[merged.captureQuality];
}
merged.smartContextBudget=typeof merged.smartContextBudget==="boolean"?merged.smartContextBudget:true;
merged.autoCaptureErrors=typeof merged.autoCaptureErrors==="boolean"?merged.autoCaptureErrors:true;
merged.groupByComponent=typeof merged.groupByComponent==="boolean"?merged.groupByComponent:true;
if(src.tourDone!==undefined&&src.tourSeen===undefined){
merged.tourSeen=Boolean(src.tourDone);
}
merged.viewportPresets=normalizeViewportPresets(merged.viewportPresets);
return merged;
}
function hasPreloadedSettings(cfg){
if(!cfg||typeof cfg!=="object")return false;
const s=cfg.settings;
return Boolean(s&&typeof s==="object"&&Object.keys(s).length>0);
}
function normalizeSettingsPatch(base,patch={}){
return mergeNormalizedSettings(base||DEFAULT_SETTINGS,patch);
}
function settingsEqual(a,b){
if(a===b)return true;
if(!a||!b)return false;
if(
a.theme!==b.theme||
a.lang!==b.lang||
a.dock!==b.dock||
a.drawDock!==b.drawDock||
Boolean(a.hideToolbar)!==Boolean(b.hideToolbar)||
Boolean(a.screenshot)!==Boolean(b.screenshot)||
Number(a.cropPad)!==Number(b.cropPad)||
Number(a.captureTimeout)!==Number(b.captureTimeout)||
a.captureQuality!==b.captureQuality||
a.capturePreset!==b.capturePreset||
Boolean(a.smartContextBudget)!==Boolean(b.smartContextBudget)||
Boolean(a.autoCaptureErrors)!==Boolean(b.autoCaptureErrors)||
Boolean(a.groupByComponent)!==Boolean(b.groupByComponent)||
Boolean(a.tourSeen)!==Boolean(b.tourSeen)
){
return false;
}
const ap=Array.isArray(a.viewportPresets)?a.viewportPresets:[];
const bp=Array.isArray(b.viewportPresets)?b.viewportPresets:[];
if(ap.length!==bp.length||ap.some((v,i)=>v!==bp[i]))return false;
const ah=a.hotkeys||{};
const bh=b.hotkeys||{};
const keys=new Set([...Object.keys(ah),...Object.keys(bh)]);
for(const k of keys){
if(ah[k]!==bh[k])return false;
}
return true;
}
function createStore(initial={}){
const mergedSettings=mergeNormalizedSettings(DEFAULT_SETTINGS,initial.settings||{});
const initialMinimized=
initial.minimized!==undefined?Boolean(initial.minimized):Boolean(mergedSettings.hideToolbar);
let state={
mode:"idle",
rulerOn:false,
altMeasure:false,
pinsHidden:false,
minimized:initialMinimized,
tourOpen:false,
ledgerOpen:false,
ledgerFilter:"all",
viewportMenuOpen:false,
moreMenuOpen:false,
viewportWidth:null,
spotlightPinId:null,
selectedPinId:null,
hoveredPinId:null,
auditFilter:"all",
auditMode:"single",
auditBpFilter:"all",
auditBatchCounts:null,
auditPhase:"",
auditScanning:false,
auditProgress:0,
auditFindings:[],
groupSelection:[],
pins:Array.isArray(initial.pins)?initial.pins:[],
baselines:Array.isArray(initial.baselines)?initial.baselines:[],
activeDiffId:null,
reproRecording:false,
reproDurationMs:5000,
reproElapsedMs:0,
reproCounts:{interactions:0,errors:0,failedNet:0,hasTabClip:false},
pendingRepro:null,
referenceOpen:false,
referenceActive:false,
referenceLocked:false,
referenceVisible:true,
referenceMeta:null,
envSim:{colorScheme:"auto",zoom:1,textSpacing:false,reducedMotion:false},
envSchemeRules:0,
envReflow:{horizontalOverflowPx:0,clippedCount:0,clipped:[]},
settings:mergedSettings,
toasts:[],
...initial,
minimized:initialMinimized,
settings:mergedSettings,
};
const listeners=new Set();
function emit(changedKeys){
for(const fn of listeners){
try{
fn(state,changedKeys);
}catch{
}
}
}
return{
getState:()=>state,
subscribe(fn){
listeners.add(fn);
return()=>listeners.delete(fn);
},
setState(patch){
const next=typeof patch==="function"?patch(state):patch;
if(!next||typeof next!=="object")return state;
const changed=[];
for(const key of Object.keys(next)){
if(state[key]!==next[key])changed.push(key);
}
if(!changed.length)return state;
state={...state,...next};
emit(changed);
return state;
},
updateSettings(patch){
const merged=mergeNormalizedSettings(state.settings,patch);
state={...state,settings:merged};
emit(["settings"]);
return merged;
},
upsertPin(pin){
if(!pin||typeof pin!=="object"||!pin.id)return null;
const idx=state.pins.findIndex((p)=>p.id===pin.id);
const nextPins=[...state.pins];
if(idx===-1){
nextPins.push(pin);
}else{
nextPins[idx]={...nextPins[idx],...pin};
}
state={...state,pins:nextPins};
emit(["pins"]);
return nextPins[idx===-1?nextPins.length-1:idx];
},
updatePin(id,patch){
if(!id||!patch||typeof patch!=="object")return null;
const idx=state.pins.findIndex((p)=>p.id===id);
if(idx===-1)return null;
const nextPins=[...state.pins];
nextPins[idx]={...nextPins[idx],...patch,id};
state={...state,pins:nextPins};
emit(["pins"]);
return nextPins[idx];
},
removePin(id){
const idx=state.pins.findIndex((p)=>p.id===id);
if(idx===-1)return null;
const removed=state.pins[idx];
const nextPins=state.pins.filter((p)=>p.id!==id);
const nextSelected=state.selectedPinId===id?null:state.selectedPinId;
const nextSpot=state.spotlightPinId===id?null:state.spotlightPinId;
state={...state,pins:nextPins,selectedPinId:nextSelected,spotlightPinId:nextSpot};
emit(["pins","selectedPinId","spotlightPinId"]);
return{pin:removed,index:idx};
},
restorePin(pin,index){
if(!pin||state.pins.some((p)=>p.id===pin.id))return;
const nextPins=[...state.pins];
const at=Number.isFinite(index)?Math.max(0,Math.min(nextPins.length,index)):nextPins.length;
nextPins.splice(at,0,pin);
state={...state,pins:nextPins};
emit(["pins"]);
},
setBaselines(list){
const next=Array.isArray(list)?list:[];
const activeExists=state.activeDiffId&&next.some((b)=>b.id===state.activeDiffId);
state={
...state,
baselines:next,
activeDiffId:activeExists?state.activeDiffId:null,
};
emit(["baselines","activeDiffId"]);
return next;
},
upsertBaseline(record){
if(!record||!record.id)return null;
const filtered=state.baselines.filter(
(b)=>
b.id!==record.id&&
!(record.pinId&&b.pinId===record.pinId)&&
!(record.selector&&b.selector===record.selector)
);
const next=[record,...filtered];
state={...state,baselines:next};
emit(["baselines"]);
return record;
},
removeBaseline(id){
if(!id)return false;
const next=state.baselines.filter((b)=>b.id!==id&&b.pinId!==id);
if(next.length===state.baselines.length)return false;
const nextActive=state.activeDiffId===id?null:state.activeDiffId;
state={...state,baselines:next,activeDiffId:nextActive};
emit(["baselines","activeDiffId"]);
return true;
},
resetTransient(){
state={
...state,
mode:"idle",
selectedPinId:null,
spotlightPinId:null,
activeDiffId:null,
viewportMenuOpen:false,
moreMenuOpen:false,
groupSelection:[],
};
emit(["mode","selectedPinId","spotlightPinId","activeDiffId","viewportMenuOpen","moreMenuOpen","groupSelection"]);
},
};
}
exports.normalizeViewportPresets=normalizeViewportPresets;
exports.normalizeToolbarDock=normalizeToolbarDock;
exports.normalizeDrawDock=normalizeDrawDock;
exports.normalizeTheme=normalizeTheme;
exports.isOverlaySuspended=isOverlaySuspended;
exports.hasPreloadedSettings=hasPreloadedSettings;
exports.normalizeSettingsPatch=normalizeSettingsPatch;
exports.settingsEqual=settingsEqual;
exports.createStore=createStore;
exports.TOOLBAR_DOCKS=TOOLBAR_DOCKS;
exports.DEFAULT_SETTINGS=DEFAULT_SETTINGS;
};
__mods["core/dock-layout.js"]=function(__req,exports){
const DOCK_TIERS=Object.freeze(["full","compact-desktop","tablet","mobile"]);
function estimateTextUnits(text){
const s=String(text||"");
let units=0;
for(const ch of s){
const cp=ch.codePointAt(0)||0;
units+=cp>0x2e80?1.7:1;
}
return units;
}
function nextCompactTier(tier){
const idx=DOCK_TIERS.indexOf(tier);
if(idx<0||idx>=DOCK_TIERS.length-1)return null;
return DOCK_TIERS[idx+1];
}
function resolveEffectiveViewportWidth({
innerWidth=0,
clientWidth=0,
visualViewportWidth=0,
rootWidth=0,
}={}){
const candidates=[innerWidth,clientWidth,visualViewportWidth,rootWidth]
.map((n)=>Number(n))
.filter((n)=>Number.isFinite(n)&&n>=200);
if(candidates.length===0)return 1280;
return Math.max(240,Math.floor(Math.min(...candidates)));
}
function resolveDockLayout({
viewportWidth=1280,
primaryLabels=["Comment","Style","Draw","Repro"],
hasDiff=false,
vpTag="",
isRecording=false,
edgeMargin=20,
forcedTier=null,
}={}){
const vw=Math.max(240,Math.floor(Number(viewportWidth)||1280));
const available=Math.max(220,vw-edgeMargin*2);
const labelUnits=Array.isArray(primaryLabels)
?primaryLabels.reduce((acc,lbl)=>acc+estimateTextUnits(lbl),0)
:22;
const vpTagUnits=vpTag?estimateTextUnits(vpTag):0;
const diffExtra=hasDiff?56:0;
const vpTagExtra=vpTagUnits>0?Math.round(vpTagUnits*8+20):0;
const recExtra=isRecording?32:0;
const fullRequired=Math.round(770+labelUnits*8.8+diffExtra+vpTagExtra+recExtra);
const compactRequired=Math.round(625+labelUnits*8.4+diffExtra+vpTagExtra+recExtra);
const tabletRequired=Math.round(
584+(hasDiff?48:0)+(vpTagUnits>0?Math.round(vpTagUnits*7.5+16):0)+recExtra
);
let tier="mobile";
if(forcedTier&&DOCK_TIERS.includes(forcedTier)){
tier=forcedTier;
}else if(available>=fullRequired){
tier="full";
}else if(available>=compactRequired){
tier="compact-desktop";
}else if(available>=tabletRequired){
tier="tablet";
}else{
tier="mobile";
}
return{
tier,
availableWidth:available,
showGrip:tier==="full"||tier==="compact-desktop",
showPrimaryLabels:tier==="full"||tier==="compact-desktop",
showKbd:tier==="full",
showVpTagText:tier!=="mobile"&&Boolean(vpTag),
useOverflowMenu:tier==="mobile",
centerHorizontalDock:tier==="mobile"||vw<=680,
compactMobile:vw<=380,
budgets:{
full:fullRequired,
compactDesktop:compactRequired,
tablet:tabletRequired,
},
};
}
function getOverflowActivity({
mode="idle",
rulerOn=false,
referenceOpen=false,
referenceActive=false,
pinsHidden=false,
activeDiffId=null,
baselineCount=0,
}={}){
const active=Boolean(
mode==="group"||
mode==="audit"||
mode==="reference-snap"||
rulerOn||
referenceOpen||
referenceActive||
pinsHidden||
activeDiffId
);
return{
hasActiveTool:active,
hasPendingDiff:Number(baselineCount)>0,
};
}
function computeAnchoredPopoverPosition({
anchorRect,
menuWidth,
viewportWidth,
viewportHeight,
isTop=false,
margin=10,
gap=8,
}){
const vw=Math.max(240,Number(viewportWidth)||1280);
const vh=Math.max(240,Number(viewportHeight)||800);
const clampedWidth=Math.min(Math.max(180,Number(menuWidth)||280),vw-margin*2);
const anchorCenterX=anchorRect
?(Number(anchorRect.left)||0)+(Number(anchorRect.width)||0)/2
:vw/2;
const left=Math.max(margin,Math.min(vw-clampedWidth-margin,anchorCenterX-clampedWidth/2));
const pos={
width:Math.round(clampedWidth),
left:Math.round(left),
};
if(isTop){
pos.top=Math.round(Math.max(margin,(Number(anchorRect?.bottom)||56)+gap));
}else{
pos.bottom=Math.round(Math.max(margin,vh-(Number(anchorRect?.top)||vh-56)+gap));
}
return pos;
}
exports.estimateTextUnits=estimateTextUnits;
exports.nextCompactTier=nextCompactTier;
exports.resolveEffectiveViewportWidth=resolveEffectiveViewportWidth;
exports.resolveDockLayout=resolveDockLayout;
exports.getOverflowActivity=getOverflowActivity;
exports.computeAnchoredPopoverPosition=computeAnchoredPopoverPosition;
exports.DOCK_TIERS=DOCK_TIERS;
};
__mods["core/raf.js"]=function(__req,exports){
function createFrameScheduler(fn,fps=60,deps={}){
const requestFrame=deps.requestAnimationFrame||((cb)=>requestAnimationFrame(cb));
const cancelFrame=deps.cancelAnimationFrame||((id)=>cancelAnimationFrame(id));
const minInterval=Number.isFinite(fps)&&fps>0?1000/fps-1:0;
let lastRun=null;
let pending=false;
let rafId=0;
function commit(ts){
const dt=lastRun!==null&&ts>=lastRun?ts-lastRun:0;
lastRun=ts;
fn(ts,dt);
}
function frame(ts){
rafId=0;
const throttled=minInterval>0&&lastRun!==null&&ts>=lastRun&&ts-lastRun<minInterval;
if(!throttled){
pending=false;
commit(ts);
return;
}
rafId=requestFrame(frame);
}
function schedule(){
if(pending)return;
pending=true;
rafId=requestFrame(frame);
}
function cancel(){
if(rafId)cancelFrame(rafId);
rafId=0;
pending=false;
lastRun=null;
}
return{
schedule,
flush(ts){
if(!pending)return;
if(rafId)cancelFrame(rafId);
rafId=0;
pending=false;
commit(ts!==undefined?ts:lastRun!==null?lastRun:0);
},
cancel,
isPending(){
return pending;
},
};
}
exports.createFrameScheduler=createFrameScheduler;
};
__mods["core/layout-cache.js"]=function(__req,exports){
function toTranslate3d(x,y){
const rx=Number.isFinite(x)?Math.round(x):0;
const ry=Number.isFinite(y)?Math.round(y):0;
return`translate3d(${rx}px, ${ry}px, 0)`;
}
function applyTransformPos(node,x,y,state=null){
if(!node||!node.style)return false;
const rx=Number.isFinite(x)?Math.round(x):0;
const ry=Number.isFinite(y)?Math.round(y):0;
if(state&&state.x===rx&&state.y===ry)return false;
node.style.transform=`translate3d(${rx}px, ${ry}px, 0)`;
if(state){
state.x=rx;
state.y=ry;
}
return true;
}
function applyTransformBox(node,x,y,w,h,state=null){
if(!node||!node.style)return false;
const rx=Number.isFinite(x)?Math.round(x):0;
const ry=Number.isFinite(y)?Math.round(y):0;
const rw=Number.isFinite(w)?Math.max(0,Math.round(w)):0;
const rh=Number.isFinite(h)?Math.max(0,Math.round(h)):0;
let changed=false;
if(!state||state.x!==rx||state.y!==ry){
node.style.transform=`translate3d(${rx}px, ${ry}px, 0)`;
if(state){
state.x=rx;
state.y=ry;
}
changed=true;
}
if(!state||state.w!==rw){
node.style.width=`${rw}px`;
if(state)state.w=rw;
changed=true;
}
if(!state||state.h!==rh){
node.style.height=`${rh}px`;
if(state)state.h=rh;
changed=true;
}
return changed;
}
function normalizeRect(raw){
if(!raw||typeof raw!=="object")return null;
const left=Number.isFinite(raw.left)?raw.left:Number.isFinite(raw.x)?raw.x:0;
const top=Number.isFinite(raw.top)?raw.top:Number.isFinite(raw.y)?raw.y:0;
const width=Number.isFinite(raw.width)?raw.width:0;
const height=Number.isFinite(raw.height)?raw.height:0;
return{
left,
top,
right:Number.isFinite(raw.right)?raw.right:left+width,
bottom:Number.isFinite(raw.bottom)?raw.bottom:top+height,
width,
height,
x:left,
y:top,
};
}
function createReadWriteBatcher(deps={}){
const requestFrame=
deps.requestAnimationFrame||
((cb)=>(typeof requestAnimationFrame==="function"?requestAnimationFrame(cb):setTimeout(()=>cb(Date.now()),16)));
const cancelFrame=
deps.cancelAnimationFrame||
((id)=>(typeof cancelAnimationFrame==="function"?cancelAnimationFrame(id):clearTimeout(id)));
const tasks=new Map();
let rafId=0;
let scheduled=false;
let anonymousSeq=0;
function runBatch(ts){
rafId=0;
scheduled=false;
if(tasks.size===0)return;
const batch=Array.from(tasks.values());
tasks.clear();
const results=new Array(batch.length);
for(let i=0;i<batch.length;i+=1){
const task=batch[i];
try{
results[i]=typeof task.read==="function"?task.read(ts):undefined;
}catch{
results[i]=undefined;
}
}
for(let i=0;i<batch.length;i+=1){
const task=batch[i];
if(typeof task.write!=="function")continue;
try{
task.write(results[i],ts);
}catch{}
}
}
function ensureScheduled(){
if(scheduled)return;
scheduled=true;
rafId=requestFrame(runBatch);
}
function schedule(key,readFn,writeFn){
const taskKey=key!=null?key:`__anon_${++anonymousSeq}`;
tasks.set(taskKey,{read:readFn,write:writeFn});
ensureScheduled();
}
function flush(ts=0){
if(rafId){
cancelFrame(rafId);
rafId=0;
}
scheduled=false;
runBatch(ts);
}
function cancel(key){
if(key!=null){
tasks.delete(key);
if(tasks.size===0&&rafId){
cancelFrame(rafId);
rafId=0;
scheduled=false;
}
return;
}
tasks.clear();
if(rafId){
cancelFrame(rafId);
rafId=0;
}
scheduled=false;
}
return{
schedule,
flush,
cancel,
isPending(){
return scheduled||tasks.size>0;
},
size(){
return tasks.size;
},
};
}
function createLayoutCache(options={}){
const win=options.window||(typeof window!=="undefined"?window:null);
const ResizeObsCtor=
options.ResizeObserver!==undefined
?options.ResizeObserver
:typeof ResizeObserver==="function"
?ResizeObserver
:null;
const IntersectionObsCtor=
options.IntersectionObserver!==undefined
?options.IntersectionObserver
:typeof IntersectionObserver==="function"
?IntersectionObserver
:null;
const rootMargin=typeof options.rootMargin==="string"?options.rootMargin:"140px 140px 140px 140px";
const onInvalidate=typeof options.onInvalidate==="function"?options.onInvalidate:null;
const entries=new Map();
const stats={
reads:0,
cacheHits:0,
culledOffscreen:0,
resizes:0,
intersections:0,
};
let destroyed=false;
function readViewport(){
return{
width:win&&Number.isFinite(win.innerWidth)?win.innerWidth:1280,
height:win&&Number.isFinite(win.innerHeight)?win.innerHeight:720,
scrollX:win&&Number.isFinite(win.scrollX)?win.scrollX:0,
scrollY:win&&Number.isFinite(win.scrollY)?win.scrollY:0,
};
}
function storeMeasuredRect(entry,rawRect,vp){
const r=normalizeRect(rawRect);
if(!r)return null;
entry.rect=r;
entry.docLeft=r.left+vp.scrollX;
entry.docTop=r.top+vp.scrollY;
entry.width=r.width;
entry.height=r.height;
entry.dirty=false;
return r;
}
function projectCachedRect(entry,vp){
if(!entry||entry.docLeft===null||entry.docTop===null)return null;
const left=entry.docLeft-vp.scrollX;
const top=entry.docTop-vp.scrollY;
return{
left,
top,
right:left+entry.width,
bottom:top+entry.height,
width:entry.width,
height:entry.height,
x:left,
y:top,
};
}
let resizeObserver=null;
if(ResizeObsCtor){
try{
resizeObserver=new ResizeObsCtor((obsEntries)=>{
if(destroyed||!Array.isArray(obsEntries))return;
let invalidated=false;
for(const obsEntry of obsEntries){
const target=obsEntry?.target;
const rec=target?entries.get(target):null;
if(!rec)continue;
rec.dirty=true;
stats.resizes+=1;
invalidated=true;
}
if(invalidated&&onInvalidate)onInvalidate("resize");
});
}catch{
resizeObserver=null;
}
}
let intersectionObserver=null;
if(IntersectionObsCtor){
try{
intersectionObserver=new IntersectionObsCtor(
(obsEntries)=>{
if(destroyed||!Array.isArray(obsEntries))return;
const vp=readViewport();
let changed=false;
for(const obsEntry of obsEntries){
const target=obsEntry?.target;
const rec=target?entries.get(target):null;
if(!rec)continue;
const nextIntersecting=Boolean(obsEntry.isIntersecting);
const prevIntersecting=rec.intersecting;
rec.intersecting=nextIntersecting;
stats.intersections+=1;
if(obsEntry.boundingClientRect){
storeMeasuredRect(rec,obsEntry.boundingClientRect,vp);
}else{
rec.dirty=true;
}
if(prevIntersecting!==nextIntersecting||nextIntersecting){
changed=true;
}
}
if(changed&&onInvalidate)onInvalidate("intersection");
},
{root:null,rootMargin,threshold:0}
);
}catch{
intersectionObserver=null;
}
}
function track(element){
if(destroyed||!element||typeof element!=="object")return false;
if(entries.has(element))return true;
const rec={
rect:null,
docLeft:null,
docTop:null,
width:0,
height:0,
intersecting:null,
dirty:true,
};
entries.set(element,rec);
if(resizeObserver){
try{
resizeObserver.observe(element);
}catch{}
}
if(intersectionObserver){
try{
intersectionObserver.observe(element);
}catch{}
}
return true;
}
function untrack(element){
if(!element||!entries.has(element))return false;
entries.delete(element);
if(resizeObserver){
try{
resizeObserver.unobserve(element);
}catch{}
}
if(intersectionObserver){
try{
intersectionObserver.unobserve(element);
}catch{}
}
return true;
}
function syncTracked(elements){
if(destroyed)return;
const nextSet=new Set();
if(elements){
for(const el of elements){
if(el&&el.isConnected!==false)nextSet.add(el);
}
}
for(const existing of Array.from(entries.keys())){
if(!nextSet.has(existing)||existing.isConnected===false){
untrack(existing);
}
}
for(const el of nextSet){
if(!entries.has(el))track(el);
}
}
function invalidateAll(){
for(const rec of entries.values()){
rec.dirty=true;
}
}
function invalidateElement(element){
const rec=entries.get(element);
if(rec)rec.dirty=true;
}
function invalidateWithin(container){
if(!container||typeof container.contains!=="function"){
invalidateAll();
return;
}
for(const[el,rec]of entries.entries()){
try{
if(el===container||container.contains(el)){
rec.dirty=true;
}
}catch{
rec.dirty=true;
}
}
}
function isOffscreen(element){
const rec=entries.get(element);
return Boolean(rec&&rec.intersecting===false);
}
function measureBatch(elements,opts={}){
const forceAll=Boolean(opts.forceAll);
const vp=readViewport();
const rectMap=new Map();
if(!elements)return{viewport:vp,rects:rectMap};
for(const el of elements){
if(!el||el.isConnected===false||typeof el.getBoundingClientRect!=="function"){
continue;
}
if(rectMap.has(el))continue;
let rec=entries.get(el);
if(!rec){
track(el);
rec=entries.get(el);
}
if(!forceAll&&rec&&rec.intersecting===false&&!rec.dirty&&rec.docLeft!==null){
const projected=projectCachedRect(rec,vp);
if(projected){
stats.culledOffscreen+=1;
stats.cacheHits+=1;
rectMap.set(el,{rect:projected,offscreen:true,cached:true});
continue;
}
}
stats.reads+=1;
const raw=el.getBoundingClientRect();
const measured=storeMeasuredRect(rec,raw,vp);
if(measured){
const off=rec?rec.intersecting===false:false;
rectMap.set(el,{rect:measured,offscreen:off,cached:false});
}
}
return{viewport:vp,rects:rectMap};
}
function measureOne(element,opts={}){
if(!element)return null;
const{viewport,rects}=measureBatch([element],opts);
const hit=rects.get(element);
return hit?{...hit,viewport}:null;
}
function getStats(){
return{...stats,tracked:entries.size};
}
function resetStats(){
stats.reads=0;
stats.cacheHits=0;
stats.culledOffscreen=0;
stats.resizes=0;
stats.intersections=0;
}
function destroy(){
destroyed=true;
if(resizeObserver){
try{
resizeObserver.disconnect();
}catch{}
resizeObserver=null;
}
if(intersectionObserver){
try{
intersectionObserver.disconnect();
}catch{}
intersectionObserver=null;
}
entries.clear();
}
return{
track,
untrack,
syncTracked,
invalidateAll,
invalidateElement,
invalidateWithin,
isOffscreen,
measureBatch,
measureOne,
readViewport,
getStats,
resetStats,
destroy,
};
}
exports.toTranslate3d=toTranslate3d;
exports.applyTransformPos=applyTransformPos;
exports.applyTransformBox=applyTransformBox;
exports.normalizeRect=normalizeRect;
exports.createReadWriteBatcher=createReadWriteBatcher;
exports.createLayoutCache=createLayoutCache;
};
__mods["ui/icons.js"]=function(__req,exports){
const ICONS=Object.freeze({
brand:'<path d="M5 19L19 5M14 5h5v5M5 10V5h5M19 14v5h-5"/>',
grip:'<circle cx="9" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.3" fill="currentColor" stroke="none"/>',
comment:'<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8Z"/>',
sliders:'<line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2.2"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="15" cy="17" r="2.2"/>',
draw:'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
group:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 17.5h7M17.5 14v7"/>',
ruler:'<path d="M21.3 8.7 15.3 2.7a1 1 0 0 0-1.4 0L2.7 13.9a1 1 0 0 0 0 1.4l6 6a1 1 0 0 0 1.4 0l11.2-11.2a1 1 0 0 0 0-1.4Z"/><path d="m7.5 9.5 2 2M10.5 6.5l2 2M13.5 12.5l2 2"/>',
audit:'<path d="M12 3 4 7v5c0 5 3.5 8.5 8 9.8 4.5-1.3 8-4.8 8-9.8V7l-8-4Z"/><path d="m9.5 12.2 1.8 1.8 3.7-4"/>',
ledger:'<path d="M4 6h16M4 12h10M4 18h13"/><circle cx="18.5" cy="12" r="2"/>',
viewport:'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
themeDark:'<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z"/>',
themeLight:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
themeHc:'<circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18Z" fill="currentColor" stroke="none"/>',
eye:'<path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
eyeOff:'<path d="M17.9 17.9A10.1 10.1 0 0 1 12 19c-6.2 0-10-7-10-7a18.5 18.5 0 0 1 5.1-5.9M9.9 4.2A9.1 9.1 0 0 1 12 4c6.2 0 10 7 10 7a18.5 18.5 0 0 1-2.2 3.2"/><path d="m2 2 20 20"/>',
minimize:'<path d="M5 12h14"/>',
close:'<path d="M18 6 6 18M6 6l12 12"/>',
check:'<path d="M20 6 9 17l-5-5"/>',
send:'<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
mic:'<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 19v3"/>',
undo:'<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
redo:'<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/>',
copy:'<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
trash:'<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
focus:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
duplicate:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
edit:'<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4Z"/>',
link:'<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7"/>',
unlink:'<path d="m18.8 12.2 1.7-1.7a5 5 0 0 0-7.1-7.1l-1.7 1.7M5.2 11.8l-1.7 1.7a5 5 0 0 0 7.1 7.1l1.7-1.7M2 2l20 20"/>',
eyedropper:'<path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3Z"/>',
pointer:'<path d="m4 4 7 17 2.5-7.5L21 11Z"/>',
arrow:'<path d="M5 19 19 5M10 5h9v9"/>',
line:'<path d="M5 19 19 5"/>',
rect:'<rect x="4" y="5" width="16" height="14" rx="2"/>',
ellipse:'<ellipse cx="12" cy="12" rx="9" ry="6.5"/>',
step:'<circle cx="12" cy="12" r="9"/><path d="M12 8v8M10 10l2-2"/>',
text:'<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
eraser:'<path d="m7 21-4.3-4.3a2 2 0 0 1 0-2.8l9.9-9.9a2 2 0 0 1 2.8 0l5.9 5.9a2 2 0 0 1 0 2.8L13 21Z"/><path d="M22 21H7"/>',
chevronDown:'<path d="m6 9 6 6 6-6"/>',
spark:'<path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2Z"/>',
compare:'<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="12" y1="2" x2="12" y2="22"/><path d="m9 10-2 2 2 2M15 10l2 2-2 2"/>',
layers:'<path d="m12 2 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
refresh:'<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
record:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
stop:'<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
video:'<rect x="2.5" y="6" width="14" height="12" rx="2"/><path d="m16.5 10.5 5-3v9l-5-3Z"/>',
activity:'<path d="M3 12h4l2.5-6 5 12 2.5-6H21"/>',
lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
unlock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.4-2"/>',
upload:'<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
image:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-5-5L5 20"/>',
more:'<circle cx="5.5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
redact:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 5v14M13 5v14M18 5v14M3 10h18M3 14h18" opacity="0.65"/><path d="m3 19 18-14"/>',
magnet:'<path d="M6 15V7a6 6 0 0 1 12 0v8"/><path d="M6 15a2 2 0 0 0 4 0v-4M14 11v4a2 2 0 0 0 4 0"/><path d="M6 11h4M14 11h4"/>',
stepArrow:'<circle cx="6.5" cy="17.5" r="3.5"/><path d="M9.5 14.5 19 5M13 5h6v6"/>',
});
exports.ICONS=ICONS;
};
__mods["ui/dom-builder.js"]=function(__req,exports){
const{ICONS}=__req("ui/icons.js");
const SVG_NS="http://www.w3.org/2000/svg";
function el(tag,attrs={},children=[]){
const node=document.createElement(tag);
if(attrs&&typeof attrs==="object"){
for(const[k,v]of Object.entries(attrs)){
if(v==null||v===false)continue;
if(k==="class"||k==="className"){
node.className=String(v);
}else if(k==="text"){
node.textContent=String(v);
}else if(k==="style"&&typeof v==="object"){
Object.assign(node.style,v);
}else if(k==="dataset"&&typeof v==="object"){
for(const[dk,dv]of Object.entries(v)){
if(dv!=null)node.dataset[dk]=String(dv);
}
}else if(k.startsWith("on")&&typeof v==="function"){
node.addEventListener(k.slice(2).toLowerCase(),v);
}else if(v===true){
node.setAttribute(k,"");
}else{
node.setAttribute(k,String(v));
}
}
}
const list=Array.isArray(children)?children:[children];
for(const child of list){
if(child==null||child===false)continue;
if(typeof child==="string"||typeof child==="number"){
node.appendChild(document.createTextNode(String(child)));
}else{
node.appendChild(child);
}
}
return node;
}
function clear(node){
if(!node)return;
while(node.firstChild)node.removeChild(node.firstChild);
}
function svgIcon(name,size=16){
const svg=document.createElementNS(SVG_NS,"svg");
svg.setAttribute("viewBox","0 0 24 24");
svg.setAttribute("width",String(size));
svg.setAttribute("height",String(size));
svg.setAttribute("fill","none");
svg.setAttribute("stroke","currentColor");
svg.setAttribute("stroke-width","1.8");
svg.setAttribute("stroke-linecap","round");
svg.setAttribute("stroke-linejoin","round");
svg.setAttribute("aria-hidden","true");
svg.innerHTML=ICONS[name]||ICONS.spark;
return svg;
}
function makeDraggable(card,handle,onMoved){
if(!card||!handle)return()=>{};
let dragging=false;
let startX=0;
let startY=0;
let origLeft=0;
let origTop=0;
function onDown(ev){
if(ev.button!==0)return;
if(ev.target.closest("button, input, textarea, select"))return;
dragging=true;
const rect=card.getBoundingClientRect();
startX=ev.clientX;
startY=ev.clientY;
origLeft=rect.left;
origTop=rect.top;
card.style.right="auto";
card.style.bottom="auto";
card.style.left=`${origLeft}px`;
card.style.top=`${origTop}px`;
window.addEventListener("pointermove",onMove,true);
window.addEventListener("pointerup",onUp,true);
ev.preventDefault();
}
function onMove(ev){
if(!dragging)return;
const vw=window.innerWidth;
const vh=window.innerHeight;
const w=card.offsetWidth||320;
const h=card.offsetHeight||200;
const nextLeft=Math.max(8,Math.min(vw-w-8,origLeft+(ev.clientX-startX)));
const nextTop=Math.max(8,Math.min(vh-Math.min(h,80)-8,origTop+(ev.clientY-startY)));
card.style.left=`${Math.round(nextLeft)}px`;
card.style.top=`${Math.round(nextTop)}px`;
if(onMoved)onMoved(nextLeft,nextTop);
}
function onUp(){
if(!dragging)return;
dragging=false;
window.removeEventListener("pointermove",onMove,true);
window.removeEventListener("pointerup",onUp,true);
}
handle.addEventListener("pointerdown",onDown);
return()=>{
handle.removeEventListener("pointerdown",onDown);
window.removeEventListener("pointermove",onMove,true);
window.removeEventListener("pointerup",onUp,true);
};
}
function installScrub(labelEl,getVal,setVal,step=1,onCommit){
if(!labelEl)return;
labelEl.addEventListener("pointerdown",(ev)=>{
if(ev.button!==0)return;
const startX=ev.clientX;
const startVal=Number(getVal())||0;
let changed=false;
ev.preventDefault();
const onMove=(mEv)=>{
const mult=mEv.shiftKey?10:mEv.altKey?0.1:1;
const dx=Math.round((mEv.clientX-startX)/2);
const next=Math.round((startVal+dx*step*mult)*100)/100;
changed=true;
setVal(next);
};
const onUp=()=>{
window.removeEventListener("pointermove",onMove,true);
window.removeEventListener("pointerup",onUp,true);
if(changed&&typeof onCommit==="function")onCommit();
};
window.addEventListener("pointermove",onMove,true);
window.addEventListener("pointerup",onUp,true);
});
}
function installInputScrub(inputEl,{getVal,setVal,onCommit,step=1,min=-Infinity,max=Infinity}){
if(!inputEl)return;
const DRAG_THRESHOLD=3;
inputEl.addEventListener("pointerdown",(ev)=>{
if(ev.button!==0)return;
const wasFocused=document.activeElement===inputEl||(inputEl.getRootNode&&inputEl.getRootNode().activeElement===inputEl);
if(wasFocused)return;
const startX=ev.clientX;
const startVal=Number(getVal())||0;
let scrubbing=false;
let prevCursor="";
ev.preventDefault();
const onMove=(mEv)=>{
const rawDx=mEv.clientX-startX;
if(!scrubbing&&Math.abs(rawDx)<DRAG_THRESHOLD)return;
if(!scrubbing){
scrubbing=true;
inputEl.classList.add("is-scrubbing");
prevCursor=document.body.style.cursor;
document.body.style.cursor="ew-resize";
}
const mult=mEv.shiftKey?10:mEv.altKey?0.1:1;
const dx=Math.round(rawDx/2);
const rawNext=Math.round((startVal+dx*step*mult)*100)/100;
const clamped=Math.max(min,Math.min(max,rawNext));
setVal(clamped);
};
const onUp=()=>{
window.removeEventListener("pointermove",onMove,true);
window.removeEventListener("pointerup",onUp,true);
if(scrubbing){
inputEl.classList.remove("is-scrubbing");
document.body.style.cursor=prevCursor;
if(typeof onCommit==="function")onCommit();
}else{
inputEl.focus();
if(typeof inputEl.select==="function")inputEl.select();
}
};
window.addEventListener("pointermove",onMove,true);
window.addEventListener("pointerup",onUp,true);
});
inputEl.addEventListener("keydown",(ev)=>{
if(ev.key!=="ArrowUp"&&ev.key!=="ArrowDown")return;
ev.preventDefault();
const dir=ev.key==="ArrowUp"?1:-1;
const mult=ev.shiftKey?10:ev.altKey?0.1:1;
const cur=Number(getVal())||0;
const rawNext=Math.round((cur+dir*step*mult)*100)/100;
const clamped=Math.max(min,Math.min(max,rawNext));
setVal(clamped);
if(typeof onCommit==="function")onCommit();
});
}
async function copyText(text){
const str=String(text||"");
if(!str)return false;
try{
if(navigator.clipboard&&typeof navigator.clipboard.writeText==="function"){
await navigator.clipboard.writeText(str);
return true;
}
}catch{
}
try{
const ta=document.createElement("textarea");
ta.value=str;
ta.style.position="fixed";
ta.style.opacity="0";
document.body.appendChild(ta);
ta.select();
document.execCommand("copy");
ta.remove();
return true;
}catch{
return false;
}
}
exports.el=el;
exports.clear=clear;
exports.svgIcon=svgIcon;
exports.makeDraggable=makeDraggable;
exports.installScrub=installScrub;
exports.installInputScrub=installInputScrub;
exports.copyText=copyText;
};
__mods["ui/toasts.js"]=function(__req,exports){
const{el}=__req("ui/dom-builder.js");
function createToastManager(root){
const stack=el("div",{class:"rl-toast-stack",role:"status","aria-live":"polite"});
root.appendChild(stack);
let seq=1;
const active=new Map();
function dismiss(id){
const entry=active.get(id);
if(!entry)return;
clearTimeout(entry.timer);
entry.node.remove();
active.delete(id);
}
function show(message,opts={}){
const id=seq++;
const duration=Number.isFinite(opts.duration)?opts.duration:opts.action?5200:2800;
const node=el("div",{class:"rl-toast"},[
el("span",{text:message}),
opts.action
?el("button",{
class:"rl-toast-action",
type:"button",
text:opts.actionLabel||"Undo",
onClick:()=>{
dismiss(id);
opts.action();
},
})
:null,
]);
stack.appendChild(node);
const timer=setTimeout(()=>dismiss(id),duration);
active.set(id,{node,timer});
while(active.size>3){
const oldest=active.keys().next().value;
dismiss(oldest);
}
return id;
}
return{
show,
dismiss,
destroy(){
for(const id of Array.from(active.keys()))dismiss(id);
stack.remove();
},
};
}
exports.createToastManager=createToastManager;
};
__mods["ui/reticle.js"]=function(__req,exports){
const{el,clear}=__req("ui/dom-builder.js");
const{quickLabel}=__req("core/dom.js");
const{inspectElementSource}=__req("core/component-source.js");
const{roundPx,boxModelOf,marginBandsFor,paddingBandsFor,gapBandsFor,measureBetween}=__req("core/geometry.js");
function getWorkbenchAnalyzers(){
const rt=globalThis.__LR_RUNTIME__;
if(rt&&typeof rt.hasModule==="function"&&rt.hasModule("core/workbench-engine.js")){
return rt.req("core/workbench-engine.js");
}
return null;
}
const{createLayoutCache,createReadWriteBatcher,applyTransformPos,applyTransformBox,toTranslate3d}=__req("core/layout-cache.js");
function createReticle(root){
const layer=el("div",{class:"rl-reticle-layer"});
const layoutBox=el("div",{class:"rl-layout-overlay"});
const bandsBox=el("div");
const guidesBox=el("div");
const groupBox=el("div");
const reticle=el("div",{class:"rl-reticle",style:{display:"none"}},[
el("span",{class:"rl-bracket nw"}),
el("span",{class:"rl-bracket ne"}),
el("span",{class:"rl-bracket sw"}),
el("span",{class:"rl-bracket se"}),
]);
const loupe=el("div",{class:"rl-loupe",style:{display:"none"}});
layer.appendChild(layoutBox);
layer.appendChild(bandsBox);
layer.appendChild(groupBox);
layer.appendChild(reticle);
layer.appendChild(guidesBox);
layer.appendChild(loupe);
root.appendChild(layer);
const reticleState={x:NaN,y:NaN,w:NaN,h:NaN,visible:false,isGroup:false};
const loupeState={x:NaN,y:NaN,visible:false};
let activeHoverTarget=null;
let activeHoverOpts={};
let activeLayoutTarget=null;
let activeGroupElements=[];
let viewportListenersBound=false;
let instantTimer=0;
const batcher=createReadWriteBatcher();
const layoutCache=createLayoutCache({
rootMargin:"120px 120px 120px 120px",
onInvalidate(){
scheduleTrackedRefresh(false);
},
});
function syncObservedTargets(){
const tracked=[];
if(activeHoverTarget&&activeHoverTarget.isConnected)tracked.push(activeHoverTarget);
if(activeHoverOpts?.measureRef&&activeHoverOpts.measureRef.isConnected){
tracked.push(activeHoverOpts.measureRef);
}
if(activeLayoutTarget&&activeLayoutTarget.isConnected)tracked.push(activeLayoutTarget);
for(let i=0;i<activeGroupElements.length;i+=1){
const node=activeGroupElements[i];
if(node&&node.isConnected)tracked.push(node);
}
layoutCache.syncTracked(tracked);
if(tracked.length>0)bindViewportListeners();
else unbindViewportListeners();
}
function markReticleInstant(){
reticle.classList.add("is-instant");
if(instantTimer)clearTimeout(instantTimer);
instantTimer=setTimeout(()=>{
instantTimer=0;
reticle.classList.remove("is-instant");
},120);
}
function onViewportScroll(ev){
const target=ev?.target;
if(
target&&
target!==document&&
target!==window&&
target!==document.documentElement&&
target!==document.body
){
layoutCache.invalidateWithin(target);
}
markReticleInstant();
scheduleTrackedRefresh(false);
}
function onViewportResize(){
layoutCache.invalidateAll();
markReticleInstant();
scheduleTrackedRefresh(true);
}
function bindViewportListeners(){
if(viewportListenersBound)return;
viewportListenersBound=true;
window.addEventListener("scroll",onViewportScroll,{passive:true,capture:true});
window.addEventListener("resize",onViewportResize,{passive:true});
}
function unbindViewportListeners(){
if(!viewportListenersBound)return;
viewportListenersBound=false;
window.removeEventListener("scroll",onViewportScroll,true);
window.removeEventListener("resize",onViewportResize);
}
function scheduleTrackedRefresh(forceAll=false){
if(activeLayoutTarget){
batcher.schedule(
"layout-overlay",
()=>readLayoutOverlay(activeLayoutTarget,forceAll),
(frame)=>writeLayoutOverlay(frame)
);
}
if(activeHoverTarget){
batcher.schedule(
"hover",
()=>readHoverFrame(activeHoverTarget,activeHoverOpts,forceAll),
(frame)=>writeHoverFrame(frame)
);
}
if(activeGroupElements.length>0){
batcher.schedule(
"group",
()=>readGroupSelection(activeGroupElements,forceAll),
(rects)=>writeGroupSelection(rects)
);
}
}
function readLayoutOverlay(target,forceAll=true){
if(!target||!target.isConnected||typeof target.getBoundingClientRect!=="function"){
return null;
}
const measured=layoutCache.measureOne(target,{forceAll});
if(!measured||!measured.rect||measured.offscreen)return null;
const rect=measured.rect;
if(rect.width<=0||rect.height<=0)return null;
const cs=window.getComputedStyle(target);
if(!cs)return null;
const disp=String(cs.display||"").toLowerCase();
const isGrid=disp==="grid"||disp==="inline-grid";
const isFlex=disp==="flex"||disp==="inline-flex";
if(!isGrid&&!isFlex)return null;
const styles={
gridTemplateColumns:cs.gridTemplateColumns,
gridTemplateRows:cs.gridTemplateRows,
flexDirection:cs.flexDirection,
flexWrap:cs.flexWrap,
justifyContent:cs.justifyContent,
alignItems:cs.alignItems,
gap:cs.gap,
columnGap:cs.columnGap,
rowGap:cs.rowGap,
paddingTop:cs.paddingTop,
paddingRight:cs.paddingRight,
paddingBottom:cs.paddingBottom,
paddingLeft:cs.paddingLeft,
borderTopWidth:cs.borderTopWidth,
borderRightWidth:cs.borderRightWidth,
borderBottomWidth:cs.borderBottomWidth,
borderLeftWidth:cs.borderLeftWidth,
};
const summaryTop=rect.top>28?Math.round(rect.top-24):Math.round(rect.top+4);
const summaryLeft=Math.max(8,Math.min(measured.viewport.width-260,Math.round(rect.left)));
const wb=getWorkbenchAnalyzers();
if(!wb)return null;
if(isGrid){
const data=wb.computeGridTrackOverlay(rect,styles);
if(!data)return null;
return{kind:"grid",rect,data,summaryLeft,summaryTop};
}
const childRects=[];
const children=target.children||[];
for(let i=0;i<children.length;i+=1){
const ch=children[i];
if(ch&&ch.nodeType===1&&typeof ch.getBoundingClientRect==="function"){
childRects.push(ch.getBoundingClientRect());
}
}
const data=wb.computeFlexOverlay(rect,childRects,styles);
if(!data)return null;
return{kind:"flex",rect,data,summaryLeft,summaryTop};
}
function writeLayoutOverlay(frame){
clear(layoutBox);
if(!frame)return false;
const frag=document.createDocumentFragment();
const{rect,data,summaryLeft,summaryTop}=frame;
if(frame.kind==="grid"){
frag.appendChild(
el("div",{
class:"rl-lo-frame is-grid",
style:{
transform:toTranslate3d(rect.left,rect.top),
width:`${Math.round(rect.width)}px`,
height:`${Math.round(rect.height)}px`,
},
})
);
for(const col of data.columns){
if(col.width<2||col.height<2)continue;
const badgeText=col.width>=68?`${col.index} · ${col.sizePx}px`:String(col.index);
frag.appendChild(
el(
"div",
{
class:"rl-lo-track is-col",
style:{
transform:toTranslate3d(col.left,col.top),
width:`${col.width}px`,
height:`${col.height}px`,
},
},
[col.width>=26?el("span",{class:"rl-lo-track-badge is-col",text:badgeText}):null]
)
);
}
if(data.rows.length>1){
for(const row of data.rows){
if(row.height<2||row.width<2)continue;
frag.appendChild(
el(
"div",
{
class:"rl-lo-track is-row",
style:{
transform:toTranslate3d(row.left,row.top),
width:`${row.width}px`,
height:`${row.height}px`,
},
},
[row.height>=26?el("span",{class:"rl-lo-track-badge is-row",text:`R${row.index} · ${row.sizePx}px`}):null]
)
);
}
}
for(const g of data.colGaps){
frag.appendChild(
el("div",{
class:"rl-lo-gap is-grid",
text:g.width>=16&&g.height>=16?`${g.gapPx}`:"",
style:{
transform:toTranslate3d(g.left,g.top),
width:`${g.width}px`,
height:`${g.height}px`,
},
})
);
}
for(const g of data.rowGaps){
frag.appendChild(
el("div",{
class:"rl-lo-gap is-grid",
text:g.height>=14&&g.width>=24?`${g.gapPx}`:"",
style:{
transform:toTranslate3d(g.left,g.top),
width:`${g.width}px`,
height:`${g.height}px`,
},
})
);
}
frag.appendChild(
el("div",{
class:"rl-lo-summary is-grid",
text:data.summary,
style:{transform:toTranslate3d(summaryLeft,summaryTop)},
})
);
layoutBox.appendChild(frag);
return true;
}
frag.appendChild(
el("div",{
class:"rl-lo-frame is-flex",
style:{
transform:toTranslate3d(rect.left,rect.top),
width:`${Math.round(rect.width)}px`,
height:`${Math.round(rect.height)}px`,
},
})
);
if(data.crossLine){
frag.appendChild(
el("div",{
class:`rl-lo-axis-line is-${data.crossLine.orientation}`,
style:{
transform:toTranslate3d(data.crossLine.left,data.crossLine.top),
width:`${Math.max(1,data.crossLine.width)}px`,
height:`${Math.max(1,data.crossLine.height)}px`,
},
})
);
}
for(const item of data.items){
frag.appendChild(
el("div",{
class:"rl-lo-flex-item",
style:{
transform:toTranslate3d(item.left,item.top),
width:`${item.width}px`,
height:`${item.height}px`,
},
})
);
}
for(const g of data.gaps){
const showLbl=(g.width>=14&&g.height>=12)||(g.height>=14&&g.width>=12);
frag.appendChild(
el("div",{
class:"rl-lo-gap is-flex",
text:showLbl?`${g.gapPx}`:"",
style:{
transform:toTranslate3d(g.left,g.top),
width:`${g.width}px`,
height:`${g.height}px`,
},
})
);
}
const alignTag=data.alignItems&&data.alignItems!=="normal"?` · ${data.alignItems}`:"";
frag.appendChild(
el("div",{
class:"rl-lo-summary is-flex",
text:`${data.summary}${alignTag}`,
style:{transform:toTranslate3d(summaryLeft,summaryTop)},
})
);
layoutBox.appendChild(frag);
return true;
}
function clearLayoutOverlay(){
activeLayoutTarget=null;
batcher.cancel("layout-overlay");
clear(layoutBox);
syncObservedTargets();
}
function showLayoutOverlay(target){
if(!target||!target.isConnected){
clearLayoutOverlay();
return false;
}
activeLayoutTarget=target;
syncObservedTargets();
batcher.cancel("layout-overlay");
const frame=readLayoutOverlay(target,true);
return writeLayoutOverlay(frame);
}
function refreshLayoutOverlay(){
if(!activeLayoutTarget)return false;
batcher.cancel("layout-overlay");
const frame=readLayoutOverlay(activeLayoutTarget,true);
return writeLayoutOverlay(frame);
}
function hide(){
activeHoverTarget=null;
activeHoverOpts={};
batcher.cancel("hover");
if(reticleState.visible){
reticle.style.display="none";
reticleState.visible=false;
}
if(loupeState.visible){
loupe.style.display="none";
loupeState.visible=false;
}
clear(bandsBox);
clear(guidesBox);
syncObservedTargets();
}
function readHoverFrame(target,opts={},forceAll=true){
if(!target||!target.isConnected||typeof target.getBoundingClientRect!=="function"){
return null;
}
const batchTargets=[target];
const hasMeasureRef=
opts.measureRef&&
opts.measureRef!==target&&
opts.measureRef.isConnected&&
typeof opts.measureRef.getBoundingClientRect==="function";
if(hasMeasureRef)batchTargets.push(opts.measureRef);
const{viewport,rects}=layoutCache.measureBatch(batchTargets,{forceAll});
const targetHit=rects.get(target);
if(!targetHit||!targetHit.rect)return null;
const r=targetHit.rect;
if(r.width===0&&r.height===0)return null;
const label=quickLabel(target);
const source=inspectElementSource(target);
const comp=source?.component||"";
const shortLoc=source?.shortLocation||"";
const cs=window.getComputedStyle(target);
const fontSize=cs?cs.fontSize:"";
const dims=`${roundPx(r.width)} × ${roundPx(r.height)} px`;
const loupeH=46;
const row1Chars=label.length+(comp?comp.length+5:0);
const row2Chars=
dims.length+
(fontSize?fontSize.length+3:0)+
(shortLoc?shortLoc.length+4:0)+
(source?.rsc?5:0);
const loupeW=Math.min(390,Math.max(160,Math.max(row1Chars,row2Chars)*6.9+28));
let lx=r.left;
let ly=r.top-loupeH-8;
if(ly<8)ly=r.bottom+8;
if(ly+loupeH>viewport.height-8)ly=Math.max(8,r.top+8);
if(lx+loupeW>viewport.width-8)lx=Math.max(8,viewport.width-loupeW-8);
if(lx<8)lx=8;
let bands=null;
if(opts.rulerOn||opts.mode==="adjust"){
const bm=boxModelOf(target);
if(bm){
bands={
margin:marginBandsFor(r,bm),
padding:paddingBandsFor(r,bm),
gap:gapBandsFor(target,bm),
};
}
}
let guides=null;
if(hasMeasureRef){
const refHit=rects.get(opts.measureRef);
if(refHit&&refHit.rect){
guides=measureBetween(r,refHit.rect);
}
}
return{
r,
mode:opts.mode||"",
label,
comp,
shortLoc,
rsc:Boolean(source?.rsc),
dims,
fontSize,
lx,
ly,
bands,
guides,
};
}
function createBandEl(band,cls){
if(band.width<1||band.height<1)return null;
const showVal=
band.value>=4&&
((band.width>=18&&band.height>=12)||(band.height>=18&&band.width>=12));
return el("div",{
class:`rl-band ${cls}`,
text:showVal?String(band.value):"",
style:{
transform:toTranslate3d(band.left,band.top),
width:`${Math.round(band.width)}px`,
height:`${Math.round(band.height)}px`,
},
});
}
function writeHoverFrame(frame){
if(!frame){
if(reticleState.visible){
reticle.style.display="none";
reticleState.visible=false;
}
if(loupeState.visible){
loupe.style.display="none";
loupeState.visible=false;
}
clear(bandsBox);
clear(guidesBox);
return;
}
const{r,mode,label,comp,shortLoc,rsc,dims,fontSize,lx,ly,bands,guides}=frame;
const isGroup=mode==="group";
if(reticleState.isGroup!==isGroup){
reticle.classList.toggle("is-group",isGroup);
reticleState.isGroup=isGroup;
}
applyTransformBox(reticle,r.left,r.top,r.width,r.height,reticleState);
if(!reticleState.visible){
reticle.style.display="block";
reticleState.visible=true;
}
clear(loupe);
const loupeFrag=document.createDocumentFragment();
loupeFrag.appendChild(
el("div",{class:"rl-loupe-row1"},[
el("span",{text:label}),
comp?el("span",{class:"rl-loupe-comp",text:`· <${comp}>`}):null,
])
);
loupeFrag.appendChild(
el("div",{class:"rl-loupe-row2"},[
shortLoc?el("span",{class:"rl-loupe-src",text:shortLoc}):null,
rsc?el("span",{class:"rl-loupe-rsc",text:"RSC"}):null,
el("span",{text:dims}),
fontSize?el("span",{text:`· ${fontSize}`}):null,
])
);
loupe.appendChild(loupeFrag);
applyTransformPos(loupe,lx,ly,loupeState);
if(!loupeState.visible){
loupe.style.display="flex";
loupeState.visible=true;
}
clear(bandsBox);
if(bands){
const bandFrag=document.createDocumentFragment();
for(const b of bands.margin){
const node=createBandEl(b,"rl-band-margin");
if(node)bandFrag.appendChild(node);
}
for(const b of bands.padding){
const node=createBandEl(b,"rl-band-padding");
if(node)bandFrag.appendChild(node);
}
for(const b of bands.gap){
const node=createBandEl(b,"rl-band-gap");
if(node)bandFrag.appendChild(node);
}
bandsBox.appendChild(bandFrag);
}
clear(guidesBox);
if(guides&&guides.length>0){
const guideFrag=document.createDocumentFragment();
for(const seg of guides){
if(seg.axis==="h"){
const w=Math.max(1,seg.end-seg.start);
guideFrag.appendChild(
el("div",{
class:"rl-guide",
style:{
transform:toTranslate3d(seg.start,seg.y),
width:`${Math.round(w)}px`,
height:"1.5px",
},
})
);
guideFrag.appendChild(
el("div",{
class:"rl-guide-label",
text:`${seg.distance}px`,
style:{
transform:`${toTranslate3d((seg.start+seg.end)/2,seg.y)} translate(-50%, -50%)`,
},
})
);
}else{
const h=Math.max(1,seg.end-seg.start);
guideFrag.appendChild(
el("div",{
class:"rl-guide",
style:{
transform:toTranslate3d(seg.x,seg.start),
width:"1.5px",
height:`${Math.round(h)}px`,
},
})
);
guideFrag.appendChild(
el("div",{
class:"rl-guide-label",
text:`${seg.distance}px`,
style:{
transform:`${toTranslate3d(seg.x,(seg.start+seg.end)/2)} translate(-50%, -50%)`,
},
})
);
}
}
guidesBox.appendChild(guideFrag);
}
}
function showHover(target,opts={}){
if(!target||typeof target.getBoundingClientRect!=="function"){
hide();
return;
}
activeHoverTarget=target;
activeHoverOpts=opts||{};
syncObservedTargets();
batcher.cancel("hover");
const frame=readHoverFrame(target,activeHoverOpts,true);
writeHoverFrame(frame);
}
function readGroupSelection(elements,forceAll=true){
const valid=elements.filter((node)=>node&&node.isConnected&&typeof node.getBoundingClientRect==="function");
if(valid.length===0)return[];
const{rects}=layoutCache.measureBatch(valid,{forceAll});
const out=[];
for(let i=0;i<valid.length;i+=1){
const hit=rects.get(valid[i]);
if(!hit||!hit.rect||hit.offscreen)continue;
if(hit.rect.width===0&&hit.rect.height===0)continue;
out.push({rect:hit.rect,index:i+1});
}
return out;
}
function writeGroupSelection(items){
clear(groupBox);
if(!items||items.length===0)return;
const frag=document.createDocumentFragment();
for(let i=0;i<items.length;i+=1){
const{rect,index}=items[i];
frag.appendChild(
el(
"div",
{
class:"rl-group-outline",
style:{
transform:toTranslate3d(rect.left,rect.top),
width:`${Math.round(rect.width)}px`,
height:`${Math.round(rect.height)}px`,
},
},
[el("span",{class:"rl-group-index",text:String(index)})]
)
);
}
groupBox.appendChild(frag);
}
function renderGroupSelection(elements=[]){
activeGroupElements=Array.isArray(elements)?elements.slice():[];
syncObservedTargets();
batcher.cancel("group");
const items=readGroupSelection(activeGroupElements,true);
writeGroupSelection(items);
}
function pulseElement(target,variant=""){
if(!target||typeof target.getBoundingClientRect!=="function")return;
const r=target.getBoundingClientRect();
const ring=el("div",{
class:variant==="fix"?"rl-radar-ring is-fix":"rl-radar-ring",
style:{
transform:toTranslate3d(r.left-4,r.top-4),
width:`${Math.round(r.width+8)}px`,
height:`${Math.round(r.height+8)}px`,
},
});
layer.appendChild(ring);
setTimeout(()=>ring.remove(),880);
}
return{
showHover,
hide,
showLayoutOverlay,
refreshLayoutOverlay,
clearLayoutOverlay,
renderGroupSelection,
pulseElement,
getCacheStats:()=>layoutCache.getStats(),
destroy(){
if(instantTimer){
clearTimeout(instantTimer);
instantTimer=0;
}
activeHoverTarget=null;
activeHoverOpts={};
activeLayoutTarget=null;
activeGroupElements=[];
batcher.cancel();
unbindViewportListeners();
layoutCache.destroy();
layer.remove();
},
};
}
exports.createReticle=createReticle;
};
__mods["ui/magnetic-dock.js"]=function(__req,exports){
const{el}=__req("ui/dom-builder.js");
const{TOOLBAR_DOCKS}=__req("core/store.js");
const{computeDockRect,stepDockTilt}=__req("core/geometry.js");
const{createFrameScheduler}=__req("core/raf.js");
const DOCK_LABEL_KEYS={
"top-left":["mainToolbarDockTopLeft","Top left"],
"top-center":["mainToolbarDockTopCenter","Top center"],
"top-right":["mainToolbarDockTopRight","Top right"],
"bottom-left":["mainToolbarDockBottomLeft","Bottom left"],
"bottom-center":["mainToolbarDockBottomCenter","Bottom center"],
"bottom-right":["mainToolbarDockBottomRight","Bottom right"],
};
const DOCK_HYSTERESIS=26;
const MAGNET_RADIUS=260;
const TETHER_BASE_WIDTH=1000;
const MOVE_LISTENER_OPTS={capture:true,passive:true};
const PASSIVE_LISTENER_OPTS={passive:true};
function prefersReducedMotion(){
return(
typeof window!=="undefined"&&
window.matchMedia&&
window.matchMedia("(prefers-reduced-motion: reduce)").matches
);
}
function createMagneticDockController(
root,
{
wrap,
inner,
barEl,
getDock,
setDock,
defaultDock="bottom-center",
t,
getAvoidDock=null,
onDragStart=null,
onDragEnd=null,
}
){
const dropzones=el("div",{class:"rl-dropzones","aria-hidden":"true"});
const dropScrim=el("div",{class:"rl-drop-scrim"});
dropzones.appendChild(dropScrim);
const tetherLine=el("div",{class:"rl-dock-tether-line"});
const tetherEndDot=el("div",{class:"rl-dock-tether-dot"});
dropzones.appendChild(tetherLine);
dropzones.appendChild(tetherEndDot);
const zoneMap=new Map();
for(const pos of TOOLBAR_DOCKS){
const z=el("div",{class:"rl-dropzone",dataset:{dock:pos}},[
el("span",{class:"rl-dropzone-rail"}),
]);
zoneMap.set(pos,z);
dropzones.appendChild(z);
}
const ghostLabel=el("span",{class:"rl-dock-ghost-label",text:""});
const ghostSlotLabels=new Map();
const ghostLabelStack=el("span",{class:"rl-dock-ghost-label-stack"});
for(const pos of TOOLBAR_DOCKS){
const slotSpan=el("span",{class:"rl-dock-ghost-slot-label",text:""});
ghostSlotLabels.set(pos,slotSpan);
ghostLabelStack.appendChild(slotSpan);
}
const ghost=el("div",{class:"rl-dock-ghost"},[
el("span",{class:"rl-ghost-corner is-tl"}),
el("span",{class:"rl-ghost-corner is-tr"}),
el("span",{class:"rl-ghost-corner is-bl"}),
el("span",{class:"rl-ghost-corner is-br"}),
el("div",{class:"rl-dock-ghost-wire"},[
el("span",{class:"rl-ghost-block is-brand"}),
el("span",{class:"rl-ghost-block is-track"}),
ghostLabelStack,
ghostLabel,
el("span",{class:"rl-ghost-block is-utils"}),
]),
]);
dropzones.appendChild(ghost);
root.appendChild(dropzones);
let dragging=false;
let settleTimer=null;
let landedTimer=null;
let settleEndHandler=null;
let activeDragCleanup=null;
function emitDragEvent(isDraggingNow){
if(typeof window==="undefined"||typeof window.dispatchEvent!=="function"||typeof CustomEvent!=="function"){
return;
}
try{
window.dispatchEvent(new CustomEvent("dsh-redline:drag",{detail:{dragging:isDraggingNow}}));
}catch{
}
}
function dockLabelText(pos){
const pair=DOCK_LABEL_KEYS[pos];
if(!pair)return pos;
return t(pair[0],pair[1]);
}
function buildDockTable(barSize,vpWidth,vpHeight){
const vw=Math.max(320,Number(vpWidth)||1280);
const vh=Math.max(240,Number(vpHeight)||800);
const vp={width:vw,height:vh};
const avoid=typeof getAvoidDock==="function"?getAvoidDock():null;
const avoidIsTop=avoid?avoid.startsWith("top-"):null;
return TOOLBAR_DOCKS.map((slot)=>{
const isTop=slot.startsWith("top");
const isLeft=slot.endsWith("left");
const isRight=slot.endsWith("right");
const baseRect=computeDockRect(slot,barSize,vp);
const rect=
avoid&&isTop===avoidIsTop
?{
...baseRect,
top:isTop
?Math.min(vh-barSize.height-16,baseRect.top+92)
:Math.max(16,baseRect.top-92),
}
:baseRect;
const label=dockLabelText(slot);
const ghostSlotLabel=ghostSlotLabels.get(slot)||null;
if(ghostSlotLabel&&ghostSlotLabel.textContent!==label){
ghostSlotLabel.textContent=label;
}
return{
dock:slot,
anchorX:isLeft?vw*0.18:isRight?vw*0.82:vw*0.5,
anchorY:isTop?vh*0.16:vh*0.84,
baseCx:baseRect.left+baseRect.width/2,
baseCy:baseRect.top+baseRect.height/2,
rect,
targetCx:rect.left+rect.width/2,
targetCy:rect.top+rect.height/2,
label,
zoneNode:zoneMap.get(slot)||null,
ghostSlotLabel,
};
});
}
function cancelSettleTimers(){
if(settleEndHandler){
inner.removeEventListener("transitionend",settleEndHandler);
settleEndHandler=null;
}
if(settleTimer){
clearTimeout(settleTimer);
settleTimer=null;
}
if(landedTimer){
clearTimeout(landedTimer);
landedTimer=null;
}
}
function triggerLandedPulse(){
barEl.classList.remove("is-landed");
void barEl.offsetWidth;
barEl.classList.add("is-landed");
landedTimer=setTimeout(()=>{
barEl.classList.remove("is-landed");
landedTimer=null;
},320);
}
function playFlipSettle(fromRect,targetDock,{fromScale=1.02,pulse=true}={}){
cancelSettleTimers();
inner.style.transition="none";
inner.style.transform="";
wrap.classList.remove("is-dragging-dock","is-settling-dock");
barEl.classList.remove("is-landed");
if(getDock()!==targetDock){
setDock(targetDock);
}else{
wrap.dataset.dock=targetDock;
}
if(prefersReducedMotion()||!fromRect){
return;
}
const toRect=barEl.getBoundingClientRect();
const fromCx=fromRect.left+fromRect.width/2;
const fromCy=fromRect.top+fromRect.height/2;
const toCx=toRect.left+toRect.width/2;
const toCy=toRect.top+toRect.height/2;
const dx=Math.round(fromCx-toCx);
const dy=Math.round(fromCy-toCy);
const dist=Math.hypot(dx,dy);
if(dist<1.5&&Math.abs(fromScale-1)<0.005){
if(pulse)triggerLandedPulse();
return;
}
const duration=Math.round(Math.max(240,Math.min(350,220+dist*0.14)));
wrap.classList.add("is-settling-dock");
inner.style.transition="none";
inner.style.transform=`translate3d(${dx}px, ${dy}px, 0) scale(${fromScale})`;
void inner.offsetHeight;
inner.style.transition=`transform ${duration}ms cubic-bezier(0.22, 1, 0.36, 1)`;
inner.style.transform="translate3d(0, 0, 0) scale(1)";
let finished=false;
let thisSettleTimer=null;
const finish=()=>{
if(finished)return;
finished=true;
inner.removeEventListener("transitionend",onEnd);
if(settleEndHandler===onEnd)settleEndHandler=null;
if(settleTimer===thisSettleTimer){
clearTimeout(thisSettleTimer);
settleTimer=null;
}
inner.style.transition="";
inner.style.transform="";
wrap.classList.remove("is-settling-dock");
if(pulse)triggerLandedPulse();
};
const onEnd=(ev)=>{
if(ev.target===inner&&ev.propertyName==="transform")finish();
};
inner.addEventListener("transitionend",onEnd);
settleEndHandler=onEnd;
thisSettleTimer=setTimeout(finish,duration+60);
settleTimer=thisSettleTimer;
}
function animateDockTo(targetDock=defaultDock){
if(dragging)return;
const cur=getDock();
if(cur===targetDock){
triggerLandedPulse();
return;
}
const fromRect=barEl.getBoundingClientRect();
playFlipSettle(fromRect,targetDock,{fromScale:1,pulse:true});
}
function startDrag(ev,{immediate=false}={}){
if(ev.button!==0||dragging)return;
if(!immediate&&ev.target.closest("button, input, a, select"))return;
const startX=ev.clientX;
const startY=ev.clientY;
const activePointerId=typeof ev.pointerId==="number"?ev.pointerId:null;
const startDock=getDock();
const startRect=barEl.getBoundingClientRect();
const barSize={width:Math.round(startRect.width),height:Math.round(startRect.height)};
const halfBarW=barSize.width/2;
const halfBarH=barSize.height/2;
const threshold=immediate?3:5;
const reducedMotion=prefersReducedMotion();
const dragScale=reducedMotion?1:1.02;
const dragScaleStr=dragScale.toFixed(3);
let vpWidth=window.innerWidth;
let vpHeight=window.innerHeight;
let maxLeft=Math.max(8,vpWidth-barSize.width-8);
let maxTop=Math.max(8,vpHeight-barSize.height-8);
let dockTable=buildDockTable(barSize,vpWidth,vpHeight);
let bestEntry=dockTable.find((entry)=>entry.dock===startDock)||dockTable[0];
let engaged=false;
let pointerCaptured=false;
let pointerX=startX;
let pointerY=startY;
let prevPointerX=startX;
let tiltDeg=0;
const dragScheduler=createFrameScheduler(renderDragFrame,0);
let lastInnerTransform="";
let lastGhostWidth="";
let lastGhostHeight="";
let lastGhostDock="";
let lastGhostTransform="";
let activeGhostSlotLabel=null;
let ghostInstantState=0;
let lastTetherAlpha="";
let lastTetherLineTransform="";
let lastTetherDotTransform="";
function positionGhost(entry,instant=false){
const{rect,dock:dockPos,label,ghostSlotLabel}=entry;
const w=`${rect.width}px`;
const h=`${rect.height}px`;
if(w!==lastGhostWidth){
lastGhostWidth=w;
ghost.style.width=w;
}
if(h!==lastGhostHeight){
lastGhostHeight=h;
ghost.style.height=h;
}
if(dockPos!==lastGhostDock){
lastGhostDock=dockPos;
if(activeGhostSlotLabel)activeGhostSlotLabel.classList.remove("is-active");
if(ghostSlotLabel)ghostSlotLabel.classList.add("is-active");
activeGhostSlotLabel=ghostSlotLabel;
ghostLabel.textContent=label;
}
const nextTransform=`translate3d(${rect.left}px, ${rect.top}px, 0)`;
if(instant){
ghost.classList.add("is-instant");
ghostInstantState=1;
}
if(nextTransform!==lastGhostTransform){
lastGhostTransform=nextTransform;
ghost.style.transform=nextTransform;
}
}
function updateTether(fromCx,fromCy,toCx,toCy){
const dx=toCx-fromCx;
const dy=toCy-fromCy;
const dist=Math.hypot(dx,dy);
const alpha=Math.max(0,Math.min(0.68,(dist-36)/140));
const opacity=alpha.toFixed(2);
if(opacity!==lastTetherAlpha){
lastTetherAlpha=opacity;
tetherLine.style.opacity=opacity;
tetherEndDot.style.opacity=opacity;
}
if(alpha<=0.01)return;
const lineTransform=`translate3d(${fromCx.toFixed(1)}px, ${fromCy.toFixed(1)}px, 0) rotate(${Math.atan2(dy,dx).toFixed(4)}rad) scaleX(${(dist/TETHER_BASE_WIDTH).toFixed(4)})`;
if(lineTransform!==lastTetherLineTransform){
lastTetherLineTransform=lineTransform;
tetherLine.style.transform=lineTransform;
}
const dotTransform=`translate3d(${(toCx-3.5).toFixed(1)}px, ${(toCy-3.5).toFixed(1)}px, 0)`;
if(dotTransform!==lastTetherDotTransform){
lastTetherDotTransform=dotTransform;
tetherEndDot.style.transform=dotTransform;
}
}
function syncViewportMetrics(){
vpWidth=window.innerWidth;
vpHeight=window.innerHeight;
maxLeft=Math.max(8,vpWidth-barSize.width-8);
maxTop=Math.max(8,vpHeight-barSize.height-8);
dockTable=buildDockTable(barSize,vpWidth,vpHeight);
bestEntry=dockTable.find((entry)=>entry.dock===bestEntry.dock)||dockTable[0];
}
function engageDrag(){
engaged=true;
dragging=true;
cancelSettleTimers();
barEl.classList.remove("is-landed");
if(onDragStart)onDragStart();
emitDragEvent(true);
wrap.classList.remove("is-settling-dock");
wrap.classList.add("is-dragging-dock");
inner.style.transition="none";
syncViewportMetrics();
bestEntry=dockTable.find((entry)=>entry.dock===startDock)||dockTable[0];
for(const slotSpan of ghostSlotLabels.values()){
slotSpan.classList.remove("is-active");
}
positionGhost(bestEntry,true);
for(const[pos,node]of zoneMap.entries()){
node.classList.toggle("is-hot",pos===bestEntry.dock);
}
dropzones.classList.add("is-dragging");
if(activePointerId!==null&&typeof dropScrim.setPointerCapture==="function"){
try{
dropScrim.setPointerCapture(activePointerId);
pointerCaptured=true;
}catch{
pointerCaptured=false;
}
}
dragScheduler.schedule();
}
function renderDragFrame(_ts,dt){
if(!engaged)return;
if(ghostInstantState===1){
ghostInstantState=2;
}else if(ghostInstantState===2){
ghostInstantState=0;
ghost.classList.remove("is-instant");
}
const desiredLeft=startRect.left+(pointerX-startX);
const desiredTop=startRect.top+(pointerY-startY);
const clampedLeft=desiredLeft<8?8:desiredLeft>maxLeft?maxLeft:desiredLeft;
const clampedTop=desiredTop<8?8:desiredTop>maxTop?maxTop:desiredTop;
const centerX=clampedLeft+halfBarW;
const centerY=clampedTop+halfBarH;
let chosen=dockTable[0];
let bestScore=Infinity;
const currentDock=bestEntry.dock;
for(let i=0;i<dockTable.length;i+=1){
const entry=dockTable[i];
const anchorDist=Math.hypot(pointerX-entry.anchorX,pointerY-entry.anchorY);
const score=entry.dock===currentDock?Math.max(0,anchorDist-DOCK_HYSTERESIS):anchorDist;
if(score<bestScore){
bestScore=score;
chosen=entry;
}
}
if(chosen!==bestEntry){
if(bestEntry.zoneNode)bestEntry.zoneNode.classList.remove("is-hot");
if(chosen.zoneNode)chosen.zoneNode.classList.add("is-hot");
bestEntry=chosen;
positionGhost(bestEntry,false);
}
const distToBase=Math.hypot(pointerX-bestEntry.baseCx,pointerY-bestEntry.baseCy);
const magnetStrength=Math.max(0,Math.min(1,1-distToBase/MAGNET_RADIUS));
const pullFactor=magnetStrength>0.3?(magnetStrength-0.3)*0.22:0;
const pulledLeft=clampedLeft+(bestEntry.targetCx-centerX)*pullFactor;
const pulledTop=clampedTop+(bestEntry.targetCy-centerY)*pullFactor;
const tx=pulledLeft-startRect.left;
const ty=pulledTop-startRect.top;
tiltDeg=stepDockTilt(tiltDeg,pointerX-prevPointerX,dt,reducedMotion);
prevPointerX=pointerX;
const nextInnerTransform=`translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${dragScaleStr}) rotate(${tiltDeg.toFixed(2)}deg)`;
if(nextInnerTransform!==lastInnerTransform){
lastInnerTransform=nextInnerTransform;
inner.style.transform=nextInnerTransform;
}
updateTether(pulledLeft+halfBarW,pulledTop+halfBarH,bestEntry.targetCx,bestEntry.targetCy);
if(Math.abs(tiltDeg)>0.05){
dragScheduler.schedule();
}
}
function teardown(commit){
window.removeEventListener("pointermove",onMove,MOVE_LISTENER_OPTS);
window.removeEventListener("pointerup",onUp,true);
window.removeEventListener("pointercancel",onCancel,true);
window.removeEventListener("keydown",onKeyDown,true);
window.removeEventListener("blur",onCancel);
window.removeEventListener("resize",onResize,PASSIVE_LISTENER_OPTS);
activeDragCleanup=null;
if(pointerCaptured&&activePointerId!==null&&typeof dropScrim.releasePointerCapture==="function"){
try{
dropScrim.releasePointerCapture(activePointerId);
}catch{
}
pointerCaptured=false;
}
if(!engaged){
dragScheduler.cancel();
return;
}
if(commit)dragScheduler.flush();
const dropRect=barEl.getBoundingClientRect();
dragScheduler.cancel();
engaged=false;
dragging=false;
emitDragEvent(false);
ghost.classList.remove("is-instant");
dropzones.classList.remove("is-dragging");
tetherLine.style.opacity="0";
tetherEndDot.style.opacity="0";
if(bestEntry?.zoneNode)bestEntry.zoneNode.classList.remove("is-hot");
const finalDock=commit?bestEntry.dock:startDock;
playFlipSettle(dropRect,finalDock,{fromScale:dragScale,pulse:commit});
if(onDragEnd)onDragEnd(finalDock,commit);
}
const onMove=(mEv)=>{
pointerX=mEv.clientX;
pointerY=mEv.clientY;
if(!engaged){
if(Math.hypot(pointerX-startX,pointerY-startY)<threshold)return;
engageDrag();
}
dragScheduler.schedule();
};
const onResize=()=>{
if(!engaged)return;
syncViewportMetrics();
positionGhost(bestEntry,true);
dragScheduler.schedule();
};
const onUp=()=>teardown(true);
const onCancel=()=>teardown(false);
const onKeyDown=(kEv)=>{
if(kEv.key==="Escape"){
kEv.preventDefault();
kEv.stopPropagation();
teardown(false);
}
};
activeDragCleanup=()=>teardown(false);
window.addEventListener("pointermove",onMove,MOVE_LISTENER_OPTS);
window.addEventListener("pointerup",onUp,true);
window.addEventListener("pointercancel",onCancel,true);
window.addEventListener("keydown",onKeyDown,true);
window.addEventListener("blur",onCancel);
window.addEventListener("resize",onResize,PASSIVE_LISTENER_OPTS);
}
return{
startDrag,
animateDockTo,
triggerLandedPulse,
isDragging:()=>dragging,
destroy(){
if(activeDragCleanup)activeDragCleanup();
cancelSettleTimers();
dropzones.remove();
},
};
}
exports.createMagneticDockController=createMagneticDockController;
};
__mods["ui/dock.js"]=function(__req,exports){
const{el,clear,svgIcon}=__req("ui/dom-builder.js");
const{formatHotkey}=__req("core/hotkeys.js");
const{createMagneticDockController}=__req("ui/magnetic-dock.js");
const{createFrameScheduler}=__req("core/raf.js");
const{resolveDockLayout,nextCompactTier,resolveEffectiveViewportWidth,getOverflowActivity,computeAnchoredPopoverPosition}=__req("core/dock-layout.js");
const{REPRO_DURATION_PRESETS,supportsTabVideoCapture}=__req("core/repro-meta.js");
const{ZOOM_PRESETS,isEnvSimActive,formatSimStateSummary}=__req("core/state-simulator-meta.js");
function createDock(root,{store,t,actions}){
const wrap=el("div",{class:"rl-dock-wrap"});
const inner=el("div",{class:"rl-dock-inner"});
const ribbonSlot=el("div",{class:"rl-ribbon-slot"});
const dockEl=el("div",{
class:"rl-dock",
role:"toolbar",
"aria-label":t("toolbarAria","Redline Atelier Toolbar"),
});
inner.appendChild(ribbonSlot);
inner.appendChild(dockEl);
wrap.appendChild(inner);
root.appendChild(wrap);
const puck=el("button",{
class:"rl-puck",
type:"button",
style:{display:"none"},
onClick:()=>actions.setMinimized(false),
});
root.appendChild(puck);
let vpMenu=null;
let vpAnchorBtn=null;
let moreMenu=null;
let moreAnchorBtn=null;
let hudRefs=null;
let dockRecTimerEl=null;
let lastDockRenderKey="";
let lastResolvedTier="";
let lastLayoutVw=0;
let destroyed=false;
function getViewportWidth(){
if(typeof window==="undefined")return 1280;
const vv=window.visualViewport;
const rootRect=typeof root?.getBoundingClientRect==="function"?root.getBoundingClientRect():null;
return resolveEffectiveViewportWidth({
innerWidth:window.innerWidth,
clientWidth:document.documentElement?.clientWidth,
visualViewportWidth:vv?.width,
rootWidth:rootRect?.width,
});
}
function closeVpMenu(){
if(vpMenu){
vpMenu.remove();
vpMenu=null;
}
}
function closeMoreMenu(){
if(moreMenu){
moreMenu.remove();
moreMenu=null;
}
}
function closeMenus(){
closeVpMenu();
closeMoreMenu();
}
const magnetic=createMagneticDockController(root,{
wrap,
inner,
barEl:dockEl,
getDock:()=>store.getState().settings.dock,
setDock:(nextDock)=>actions.setDock(nextDock),
defaultDock:"bottom-center",
t,
onDragStart:()=>{
closeMenus();
const st=store.getState();
if(st.viewportMenuOpen||st.moreMenuOpen){
store.setState({viewportMenuOpen:false,moreMenuOpen:false});
}
},
});
dockEl.addEventListener("pointerdown",(ev)=>{
if(ev.target===dockEl||ev.target.closest(".rl-brand-mark")){
magnetic.startDrag(ev,{immediate:false});
}
});
function updateReproHudInPlace(state){
if(!hudRefs)return;
const durMs=Math.max(3000,Number(state.reproDurationMs)||5000);
const elapsedMs=Math.max(0,Math.min(durMs,Number(state.reproElapsedMs)||0));
const pct=Math.min(100,Math.round((elapsedMs/durMs)*100));
const counts=state.reproCounts||{interactions:0,errors:0,failedNet:0,hasTabClip:false};
hudRefs.timerEl.textContent=`${(elapsedMs/1000).toFixed(1)}s / ${Math.round(durMs/1000)}s`;
hudRefs.progressFill.style.width=`${pct}%`;
for(const item of hudRefs.presetBtns){
item.btn.classList.toggle("is-active",durMs===item.ms);
}
hudRefs.actCountEl.textContent=t("reproLiveAct","{n} act",{n:counts.interactions||0});
if(counts.errors>0){
hudRefs.errCountEl.textContent=`· ${counts.errors} err`;
hudRefs.errCountEl.style.display="";
}else{
hudRefs.errCountEl.style.display="none";
}
if(counts.failedNet>0){
hudRefs.netCountEl.textContent=`· ${counts.failedNet} net`;
hudRefs.netCountEl.style.display="";
}else{
hudRefs.netCountEl.style.display="none";
}
if(hudRefs.clipBtn&&hudRefs.clipLabelEl){
hudRefs.clipBtn.classList.toggle("is-clip-on",Boolean(counts.hasTabClip));
hudRefs.clipLabelEl.textContent=counts.hasTabClip
?t("reproClipOn","Clip ON")
:t("reproAddClip","+ Clip");
}
if(dockRecTimerEl){
dockRecTimerEl.textContent=`${(elapsedMs/1000).toFixed(1)}s`;
}
}
function renderRibbon(state){
const{
mode,
rulerOn,
groupSelection,
viewportWidth,
reproRecording,
}=state;
if(reproRecording){
if(hudRefs&&hudRefs.rootEl.isConnected){
updateReproHudInPlace(state);
return;
}
clear(ribbonSlot);
const presetBtns=REPRO_DURATION_PRESETS.map((ms)=>{
const btn=el("button",{
class:"rl-repro-preset",
type:"button",
text:`${Math.round(ms/1000)}s`,
onClick:()=>actions.setReproDuration(ms),
});
return{ms,btn};
});
const presetWrap=el(
"div",
{class:"rl-repro-presets",role:"group","aria-label":t("reproDurationAria","Clip duration")},
presetBtns.map((p)=>p.btn)
);
const timerEl=el("span",{class:"rl-repro-timer rl-mono"});
const actCountEl=el("span");
const errCountEl=el("span",{class:"is-danger",style:{display:"none"}});
const netCountEl=el("span",{class:"is-danger",style:{display:"none"}});
const progressFill=el("div",{class:"rl-repro-progress-fill"});
const canTabClip=supportsTabVideoCapture();
const clipLabelEl=canTabClip?el("span"):null;
const clipBtn=canTabClip
?el(
"button",
{
class:"rl-ribbon-action",
type:"button",
title:t("reproTabClipTitle","Optionally record browser tab video clip"),
onClick:()=>actions.enableReproTabClip(),
},
[svgIcon("video",12),clipLabelEl]
)
:null;
const hud=el("div",{class:"rl-ribbon rl-repro-hud",role:"status","aria-live":"polite"},[
el("div",{class:"rl-repro-hud-row"},[
el("span",{class:"rl-rec-indicator"},[
el("span",{class:"rl-rec-dot"}),
el("span",{text:"REC"}),
]),
timerEl,
presetWrap,
el("span",{class:"rl-repro-live-counts rl-mono"},[actCountEl,errCountEl,netCountEl]),
clipBtn,
el(
"button",
{
class:"rl-ribbon-action is-primary",
type:"button",
onClick:()=>actions.stopReproRecording(),
},
[svgIcon("stop",11),el("span",{text:t("reproStopAttach","Stop & Attach")})]
),
el("button",{
class:"rl-ribbon-action",
type:"button",
title:t("cancel","Cancel"),
text:"Esc",
onClick:()=>actions.cancelReproRecording(),
}),
]),
el("div",{class:"rl-repro-progress-track"},[progressFill]),
]);
hudRefs={
rootEl:hud,
timerEl,
presetBtns,
actCountEl,
errCountEl,
netCountEl,
clipBtn,
clipLabelEl,
progressFill,
};
ribbonSlot.appendChild(hud);
updateReproHudInPlace(state);
return;
}
hudRefs=null;
clear(ribbonSlot);
if(state.viewportMenuOpen||state.moreMenuOpen)return;
let tag="";
let hint="";
let extraBtn=null;
if(mode==="repro-pick"){
tag=t("modeReproPick","Attach Repro");
hint=t("hintReproPick","Click any element to attach the captured micro-repro · Esc cancels");
}else if(mode==="reference-snap"){
tag=t("modeRefSnap","Align Mockup");
hint=t("hintRefSnap","Click any element to align the reference overlay over it · Esc cancels");
}else if(mode==="comment"){
tag=t("modeComment","Comment");
hint=t("hintComment","Click any element to drop a pin · Hold Alt to measure");
}else if(mode==="adjust"){
tag=t("modeAdjust","Style Workbench");
hint=t("hintAdjust","Click an element to inspect Box Model, Tokens & CSS");
}else if(mode==="group"){
tag=`${t("modeGroup","Group")} (${groupSelection.length})`;
hint=t("hintGroup","Select multiple elements, then annotate them together");
if(groupSelection.length>=2){
extraBtn=el("button",{
class:"rl-ribbon-action is-primary",
type:"button",
text:t("groupConfirm","Comment on {n}",{n:groupSelection.length}),
onClick:()=>actions.confirmGroup(),
});
}
}else if(mode==="draw"){
tag=t("modeDraw","Draw Studio");
hint=t("hintDraw","Sketch callouts · Hold Shift for 15° snap · Esc to exit");
}else if(mode==="audit"){
tag=t("modeAudit","A11y Audit");
hint=t("hintAudit","Review contrast, alt text, tap targets & overflow");
}else if(rulerOn){
tag=t("ruler","Optical Ruler");
hint=t("hintRuler","Hover elements to inspect Margin, Padding & Flex Gaps");
}else if(isEnvSimActive(state.envSim)||viewportWidth){
const simSummary=formatSimStateSummary(state.envSim);
const parts=[];
if(viewportWidth)parts.push(`${viewportWidth}px`);
if(simSummary)parts.push(simSummary);
const reflow=state.envReflow||{clippedCount:0,horizontalOverflowPx:0};
if(reflow.clippedCount>0){
parts.push(t("simClippedShort","{n} clipped",{n:reflow.clippedCount}));
}
tag=t("simRibbonTag","State Sim");
hint=parts.join(" · ");
extraBtn=el("button",{
class:"rl-ribbon-action",
type:"button",
text:t("reset","Reset"),
onClick:()=>actions.resetAllSimulations(),
});
}else{
return;
}
const bar=el("div",{class:"rl-ribbon"},[
el("span",{class:"rl-ribbon-tag",text:tag}),
el("span",{class:"rl-ribbon-sep",text:"·"}),
el("span",{class:"rl-ribbon-hint",text:hint}),
extraBtn,
mode!=="idle"||rulerOn
?el("button",{
class:"rl-ribbon-action",
type:"button",
text:"Esc",
onClick:()=>actions.exitMode(),
})
:null,
]);
ribbonSlot.appendChild(bar);
}
function renderVpMenu(state){
closeVpMenu();
if(!state.viewportMenuOpen||!vpAnchorBtn||magnetic.isDragging())return;
const rect=vpAnchorBtn.getBoundingClientRect();
const isTop=state.settings.dock.startsWith("top");
const env=state.envSim||{colorScheme:"auto",zoom:1,textSpacing:false,reducedMotion:false};
const reflow=state.envReflow||{horizontalOverflowPx:0,clippedCount:0,clipped:[]};
const anySimActive=Boolean(state.viewportWidth||isEnvSimActive(env));
const menu=el("div",{
class:"rl-vp-menu is-env-studio",
role:"dialog",
"aria-label":t("simStudioTitle","States & WCAG Simulator"),
});
menu.appendChild(
el("div",{class:"rl-env-head"},[
el("span",{class:"rl-env-title",text:t("simStudioTitle","States & WCAG Simulator")}),
anySimActive
?el("button",{
class:"rl-env-reset-btn",
type:"button",
text:t("reset","Reset"),
onClick:()=>actions.resetAllSimulations(),
})
:null,
])
);
const schemeRow=el("div",{class:"rl-env-seg",role:"group","aria-label":t("simColorSchemeLabel","Page color scheme")});
for(const sc of[
{id:"auto",label:t("simSchemeAutoOpt","Auto")},
{id:"light",label:t("simSchemeLight","Light")},
{id:"dark",label:t("simSchemeDark","Dark")},
]){
schemeRow.appendChild(
el("button",{
class:`rl-env-seg-btn${env.colorScheme===sc.id?" is-active":""}`,
type:"button",
"aria-pressed":String(env.colorScheme===sc.id),
text:sc.label,
onClick:()=>actions.updateEnvSim({colorScheme:sc.id}),
})
);
}
const schemeMeta=
env.colorScheme!=="auto"
?state.envSchemeRules>0
?t("simSchemeRulesApplied","{n} native @media rule(s) active",{n:state.envSchemeRules})
:t("simSchemeTokenApplied","color-scheme & root theme active")
:"";
menu.appendChild(
el("div",{class:"rl-env-group"},[
el("div",{class:"rl-env-label-row"},[
el("span",{class:"rl-env-label",text:t("simColorSchemeLabel","Page Color Scheme")}),
schemeMeta?el("span",{class:"rl-env-meta",text:schemeMeta}):null,
]),
schemeRow,
])
);
const zoomRow=el("div",{class:"rl-env-seg",role:"group","aria-label":t("simZoomLabel","Page Zoom (WCAG 1.4.4)")});
for(const z of ZOOM_PRESETS){
zoomRow.appendChild(
el("button",{
class:`rl-env-seg-btn rl-mono${env.zoom===z?" is-active":""}`,
type:"button",
"aria-pressed":String(env.zoom===z),
text:`${Math.round(z*100)}%`,
onClick:()=>actions.updateEnvSim({zoom:z}),
})
);
}
menu.appendChild(
el("div",{class:"rl-env-group"},[
el("div",{class:"rl-env-label-row"},[
el("span",{class:"rl-env-label",text:t("simZoomLabel","Zoom / Reflow")}),
el("span",{class:"rl-env-meta rl-mono",text:"WCAG 1.4.4"}),
]),
zoomRow,
])
);
menu.appendChild(
el("div",{class:"rl-env-group"},[
el("button",{
class:`rl-env-toggle-row${env.textSpacing?" is-active":""}`,
type:"button",
"aria-pressed":String(Boolean(env.textSpacing)),
onClick:()=>actions.updateEnvSim({textSpacing:!env.textSpacing}),
},[
el("div",{class:"rl-env-toggle-copy"},[
el("span",{class:"rl-env-toggle-title",text:t("simTextSpacingTitle","Text Spacing (WCAG 1.4.12)")}),
el("span",{class:"rl-env-toggle-sub rl-mono",text:"1.5× line · 0.12em · 0.16em word"}),
]),
el("span",{class:"rl-env-switch",text:env.textSpacing?t("toggleOn","On"):t("toggleOff","Off")}),
]),
el("button",{
class:`rl-env-toggle-row${env.reducedMotion?" is-active":""}`,
type:"button",
"aria-pressed":String(Boolean(env.reducedMotion)),
onClick:()=>actions.updateEnvSim({reducedMotion:!env.reducedMotion}),
},[
el("div",{class:"rl-env-toggle-copy"},[
el("span",{class:"rl-env-toggle-title",text:t("simReducedMotionTitle","Reduced Motion")}),
el("span",{class:"rl-env-toggle-sub rl-mono",text:"prefers-reduced-motion: reduce"}),
]),
el("span",{class:"rl-env-switch",text:env.reducedMotion?t("toggleOn","On"):t("toggleOff","Off")}),
]),
])
);
if(env.zoom>1||env.textSpacing||state.viewportWidth){
const hasIssues=reflow.clippedCount>0||reflow.horizontalOverflowPx>0;
const diagChildren=[
el("div",{class:"rl-env-diag-head"},[
el("span",{
class:`rl-env-diag-status${hasIssues?" is-warn":" is-ok"}`,
text:hasIssues
?t("simReflowIssues","{c} clipped · {x}px horiz. overflow",{
c:reflow.clippedCount,
x:reflow.horizontalOverflowPx,
})
:t("simReflowClean","Clean reflow · 0 clipped"),
}),
el("button",{
class:"rl-env-link-btn",
type:"button",
text:t("simOpenAudit","A11y Audit"),
onPointerenter:()=>actions.prefetchChunk?.("audit"),
onFocus:()=>actions.prefetchChunk?.("audit"),
onClick:()=>{
store.setState({viewportMenuOpen:false});
actions.toggleMode("audit");
},
}),
]),
];
if(Array.isArray(reflow.clipped)&&reflow.clipped.length>0){
const list=el("div",{class:"rl-env-clipped-list"});
for(const item of reflow.clipped.slice(0,3)){
list.appendChild(
el("button",{
class:"rl-env-clipped-item",
type:"button",
title:item.selector,
onMouseenter:()=>item.element&&actions.highlightElement(item.element),
onMouseleave:()=>actions.clearHighlight(),
onClick:()=>{
store.setState({viewportMenuOpen:false});
if(item.element){
item.element.scrollIntoView({behavior:"smooth",block:"center"});
actions.pulseElement(item.element);
actions.openStyleWorkbench(item.element);
}
},
},[
el("span",{class:"rl-env-clipped-lbl rl-mono",text:item.label}),
el("span",{
class:"rl-env-clipped-ov rl-mono",
text:item.overflowY>0?`+${item.overflowY}px Y`:`+${item.overflowX}px X`,
}),
])
);
}
diagChildren.push(list);
}
menu.appendChild(el("div",{class:"rl-env-diag"},diagChildren));
}
const vpSeg=el("div",{class:"rl-env-vp-grid",role:"group","aria-label":t("viewportLabel","Preview width")});
const presets=[
{label:"100%",width:null},
...state.settings.viewportPresets.map((w)=>({label:`${w}`,width:w})),
];
for(const p of presets){
const selected=state.viewportWidth===p.width;
vpSeg.appendChild(
el("button",{
class:`rl-env-seg-btn rl-mono${selected?" is-active":""}`,
type:"button",
"aria-pressed":String(selected),
text:p.label,
onClick:()=>actions.setViewport(p.width),
})
);
}
menu.appendChild(
el("div",{class:"rl-env-group"},[
el("div",{class:"rl-env-label-row"},[
el("span",{class:"rl-env-label",text:t("viewportLabel","Preview Width")}),
el("span",{class:"rl-env-meta rl-mono",text:state.viewportWidth?`${state.viewportWidth}px`:"100%"}),
]),
vpSeg,
])
);
const vw=getViewportWidth();
const dockRect=dockEl.getBoundingClientRect();
const useDockAnchor=vw<=540&&dockRect.width>0;
const pos=computeAnchoredPopoverPosition({
anchorRect:useDockAnchor?dockRect:rect,
menuWidth:useDockAnchor?Math.min(360,Math.max(300,Math.round(dockRect.width))):324,
viewportWidth:vw,
viewportHeight:window.innerHeight||800,
isTop,
});
menu.style.width=`${pos.width}px`;
menu.style.left=`${pos.left}px`;
if(isTop){
menu.style.top=`${pos.top}px`;
}else{
menu.style.bottom=`${pos.bottom}px`;
}
vpMenu=menu;
root.appendChild(menu);
}
function renderMoreMenu(state,layout){
closeMoreMenu();
if(!state.moreMenuOpen||!layout?.useOverflowMenu||!moreAnchorBtn||magnetic.isDragging()){
return;
}
const rect=moreAnchorBtn.getBoundingClientRect();
const isTop=state.settings.dock.startsWith("top");
const hk=state.settings.hotkeys;
const baselineCount=Array.isArray(state.baselines)?state.baselines.length:0;
const menu=el("div",{
class:"rl-dock-more-menu",
role:"dialog",
"aria-label":t("dockMoreToolsTitle","More Tools"),
});
menu.appendChild(
el("div",{class:"rl-more-head"},[
el("span",{class:"rl-env-title",text:t("dockMoreToolsTitle","More Tools")}),
el("button",{
class:"rl-icon-btn",
type:"button",
"aria-label":t("close","Close"),
onClick:()=>store.setState({moreMenuOpen:false}),
},[svgIcon("close",13)]),
])
);
const grid=el("div",{class:"rl-more-grid"});
const makeTile=({icon,label,sub,active,passive,badge,prefetch,onClick,keepOpen=false})=>
el(
"button",
{
class:`rl-more-tile${active?" is-active":passive?" is-passive":""}`,
type:"button",
"aria-pressed":String(Boolean(active||passive)),
onPointerenter:prefetch?()=>actions.prefetchChunk?.(prefetch):undefined,
onFocus:prefetch?()=>actions.prefetchChunk?.(prefetch):undefined,
onClick:()=>{
if(!keepOpen)store.setState({moreMenuOpen:false});
onClick();
},
},
[
el("span",{class:"rl-more-tile-ico"},[svgIcon(icon,15)]),
el("span",{class:"rl-more-tile-copy"},[
el("span",{class:"rl-more-tile-label",text:label}),
sub?el("span",{class:"rl-more-tile-sub rl-mono",text:sub}):null,
]),
badge?el("span",{class:"rl-more-tile-badge rl-mono",text:badge}):null,
]
);
grid.appendChild(
makeTile({
icon:"group",
label:t("modeGroup","Group"),
sub:formatHotkey(hk.group),
active:state.mode==="group",
onClick:()=>actions.toggleMode("group"),
})
);
grid.appendChild(
makeTile({
icon:"ruler",
label:t("ruler","Ruler"),
sub:formatHotkey(hk.ruler),
passive:state.rulerOn,
onClick:()=>actions.toggleRuler(),
})
);
grid.appendChild(
makeTile({
icon:"audit",
label:t("modeAudit","A11y Audit"),
sub:formatHotkey(hk.audit),
active:state.mode==="audit",
prefetch:"audit",
onClick:()=>actions.toggleMode("audit"),
})
);
grid.appendChild(
makeTile({
icon:"layers",
label:t("refTitle","Reference"),
sub:formatHotkey(hk.reference||"o"),
active:Boolean(state.referenceOpen||state.mode==="reference-snap"),
passive:Boolean(!state.referenceOpen&&state.referenceActive),
prefetch:"reference",
onClick:()=>actions.toggleReferenceOverlay(),
})
);
if(baselineCount>0){
grid.appendChild(
makeTile({
icon:"compare",
label:t("diffShort","Diff"),
active:Boolean(state.activeDiffId),
badge:String(baselineCount),
prefetch:"diff",
onClick:()=>actions.toggleVisualDiff(),
})
);
}
const themeIcon=
state.settings.theme==="light"?"themeLight":state.settings.theme==="hc"?"themeHc":"themeDark";
grid.appendChild(
makeTile({
icon:themeIcon,
label:t("theme","Theme"),
sub:themeDisplayName(state.settings.theme),
keepOpen:true,
onClick:()=>actions.cycleTheme(),
})
);
grid.appendChild(
makeTile({
icon:state.pinsHidden?"eyeOff":"eye",
label:t("eyeTitle","Show/hide pins"),
sub:formatHotkey(hk.hidePins),
passive:state.pinsHidden,
onClick:()=>actions.togglePinsHidden(),
})
);
menu.appendChild(grid);
const vw=getViewportWidth();
const dockRect=dockEl.getBoundingClientRect();
const anchor=dockRect.width>0?dockRect:rect;
const pos=computeAnchoredPopoverPosition({
anchorRect:anchor,
menuWidth:dockRect.width>0?Math.min(360,Math.max(296,Math.round(dockRect.width))):320,
viewportWidth:vw,
viewportHeight:window.innerHeight||800,
isTop,
});
menu.style.width=`${pos.width}px`;
menu.style.left=`${pos.left}px`;
if(isTop){
menu.style.top=`${pos.top}px`;
}else{
menu.style.bottom=`${pos.bottom}px`;
}
moreMenu=menu;
root.appendChild(menu);
}
function themeDisplayName(theme){
if(theme==="light")return t("themeLight","Light");
if(theme==="hc")return t("themeContrast","High contrast");
return t("themeDark","Dark");
}
function applyDockLayoutAttrs(layout){
wrap.dataset.tier=layout.tier;
wrap.dataset.centerMobile=layout.centerHorizontalDock?"1":"0";
wrap.dataset.compactMobile=layout.compactMobile?"1":"0";
dockEl.dataset.tier=layout.tier;
}
function measureDockOverflow(maxAllowed){
const rectW=typeof dockEl.getBoundingClientRect==="function"?dockEl.getBoundingClientRect().width:0;
const scrollW=dockEl.scrollWidth||0;
const offsetW=dockEl.offsetWidth||0;
const clientW=dockEl.clientWidth||0;
const effectiveW=Math.ceil(Math.max(rectW,scrollW,offsetW));
return effectiveW>maxAllowed||(clientW>0&&scrollW>clientW+1);
}
function populateDockContents(state,layout,{openCount,baselineCount,envActive,vpShortTag}){
const{settings,mode,rulerOn,pinsHidden,activeDiffId,ledgerOpen,viewportWidth}=state;
dockRecTimerEl=null;
moreAnchorBtn=null;
clear(dockEl);
const grip=el(
"button",
{
class:"rl-grip",
type:"button",
title:t("dragDock","Drag to move toolbar · Double-click to recenter"),
"aria-label":t("toolbarMoveAria","Move toolbar"),
},
[svgIcon("grip",14)]
);
grip.addEventListener("pointerdown",(ev)=>{
ev.preventDefault();
magnetic.startDrag(ev,{immediate:true});
});
grip.addEventListener("dblclick",(ev)=>{
ev.preventDefault();
magnetic.animateDockTo("bottom-center");
});
const brand=el(
"div",
{
class:"rl-brand-mark",
title:t("dragDockBrand","Redline Atelier · Drag to move"),
},
[svgIcon("brand",14)]
);
const hk=settings.hotkeys;
const showRecText=Boolean(state.reproRecording||layout.showPrimaryLabels);
const recBtnText=showRecText
?el("span",{
class:"rl-btn-text",
text:state.reproRecording
?`${((state.reproElapsedMs||0)/1000).toFixed(1)}s`
:t("reproTool","Repro"),
})
:null;
if(state.reproRecording&&recBtnText){
dockRecTimerEl=recBtnText;
}
const primaryTrack=el(
"div",
{class:"rl-seg-track",role:"group","aria-label":t("primaryToolsAria","Primary Tools")},
[
toolBtn({
icon:"comment",
iconOnly:!layout.showPrimaryLabels,
label:layout.showPrimaryLabels?t("commentTool","Comment"):"",
kbd:layout.showKbd?formatHotkey(hk.comment):"",
active:mode==="comment",
title:`${t("commentTool","Comment")} (${formatHotkey(hk.comment)})`,
onClick:()=>actions.toggleMode("comment"),
}),
toolBtn({
icon:"sliders",
iconOnly:!layout.showPrimaryLabels,
label:layout.showPrimaryLabels?t("adjustTool","Style"):"",
kbd:layout.showKbd?formatHotkey(hk.adjust):"",
active:mode==="adjust",
title:`${t("modeAdjust","Style Workbench")} (${formatHotkey(hk.adjust)})`,
prefetch:"style",
onClick:()=>actions.toggleMode("adjust"),
}),
toolBtn({
icon:"draw",
iconOnly:!layout.showPrimaryLabels,
label:layout.showPrimaryLabels?t("drawTool","Draw"):"",
kbd:layout.showKbd?formatHotkey(hk.draw):"",
active:mode==="draw",
title:`${t("modeDraw","Draw Studio")} (${formatHotkey(hk.draw)})`,
prefetch:"draw",
onClick:()=>actions.toggleMode("draw"),
}),
el(
"button",
{
class:`rl-tool-btn rl-rec-btn${!showRecText?" is-icon":""}${state.reproRecording?" is-recording":mode==="repro-pick"?" is-active":""}`,
type:"button",
title:state.reproRecording
?`${t("reproStopAttach","Stop & Attach")} (${formatHotkey(hk.repro||"b")})`
:`${t("toolReproTitle","Record Bug Micro-Repro (3–8s + Trace)")} (${formatHotkey(hk.repro||"b")})`,
"aria-label":state.reproRecording
?t("reproStopAttach","Stop & Attach")
:t("toolReproTitle","Record Bug Micro-Repro (3–8s + Trace)"),
"aria-pressed":String(Boolean(state.reproRecording||mode==="repro-pick")),
onPointerenter:()=>actions.prefetchChunk?.("repro"),
onFocus:()=>actions.prefetchChunk?.("repro"),
onClick:()=>{
if(state.reproRecording){
actions.stopReproRecording();
}else{
actions.startReproRecording();
}
},
},
[
state.reproRecording
?el("span",{class:"rl-rec-dot"})
:svgIcon("record",15),
recBtnText,
!state.reproRecording&&layout.showKbd
?el("span",{class:"rl-kbd",text:formatHotkey(hk.repro||"b")})
:null,
]
),
]
);
const ledgerBtn=el(
"button",
{
class:`rl-tool-btn has-count${ledgerOpen?" is-passive":""}`,
type:"button",
title:`${t("toolLedger","Pin Ledger")} (${formatHotkey(hk.ledger)})`,
"aria-label":`${t("toolLedger","Pin Ledger")} (${openCount})`,
"aria-pressed":String(Boolean(ledgerOpen)),
onClick:()=>actions.toggleLedger(),
},
[svgIcon("ledger",15),el("span",{class:"rl-count",text:String(openCount)})]
);
vpAnchorBtn=toolBtn({
icon:"viewport",
iconOnly:!layout.showVpTagText,
label:layout.showVpTagText?vpShortTag:"",
passive:Boolean(viewportWidth||envActive||state.viewportMenuOpen),
title:`${t("simStudioTitle","States & WCAG Simulator")} (${formatHotkey(hk.states||"s")})`,
onClick:()=>actions.toggleEnvMenu(),
});
if(!layout.showVpTagText&&(viewportWidth||envActive)){
vpAnchorBtn.appendChild(el("span",{class:"rl-tool-dot","aria-hidden":"true"}));
}
const minBtn=toolBtn({
icon:"minimize",
iconOnly:true,
title:t("toolbarHideTitle","Hide toolbar"),
onClick:()=>actions.setMinimized(true),
});
if(layout.showGrip){
dockEl.appendChild(grip);
}
dockEl.appendChild(brand);
dockEl.appendChild(primaryTrack);
if(!layout.useOverflowMenu){
const groupBtn=toolBtn({
icon:"group",
iconOnly:true,
active:mode==="group",
title:`${t("toolGroup","Multi-element group")} (${formatHotkey(hk.group)})`,
onClick:()=>actions.toggleMode("group"),
});
const rulerBtn=toolBtn({
icon:"ruler",
iconOnly:true,
passive:rulerOn,
title:`${t("toolRuler","Optical Box-Model Ruler")} (${formatHotkey(hk.ruler)})`,
onClick:()=>actions.toggleRuler(),
});
const auditBtn=toolBtn({
icon:"audit",
iconOnly:true,
active:mode==="audit",
title:`${t("toolAudit","Page A11y & Overflow Audit")} (${formatHotkey(hk.audit)})`,
prefetch:"audit",
onClick:()=>actions.toggleMode("audit"),
});
const refBtn=toolBtn({
icon:"layers",
iconOnly:true,
active:Boolean(state.referenceOpen||mode==="reference-snap"),
passive:Boolean(!state.referenceOpen&&state.referenceActive),
title:`${t("toolReference","Figma / Reference Overlay (Onion-Skin)")} (${formatHotkey(hk.reference||"o")})`,
prefetch:"reference",
onClick:()=>actions.toggleReferenceOverlay(),
});
if(state.referenceActive){
refBtn.classList.add("has-ref-active");
}
const diffBtn=
baselineCount>0
?el(
"button",
{
class:`rl-tool-btn has-count has-diff-ready${activeDiffId?" is-active":""}`,
type:"button",
title:t("toolVisualDiff","Before / After Visual Diff ({n} baseline)",{n:baselineCount}),
"aria-label":t("toolVisualDiff","Before / After Visual Diff ({n} baseline)",{n:baselineCount}),
"aria-pressed":String(Boolean(activeDiffId)),
onPointerenter:()=>actions.prefetchChunk?.("diff"),
onFocus:()=>actions.prefetchChunk?.("diff"),
onClick:()=>actions.toggleVisualDiff(),
},
[svgIcon("compare",15),el("span",{class:"rl-count is-diff",text:String(baselineCount)})]
)
:null;
const themeIcon=
settings.theme==="light"?"themeLight":settings.theme==="hc"?"themeHc":"themeDark";
const themeBtn=toolBtn({
icon:themeIcon,
iconOnly:true,
title:t("toolThemeCycle","Theme: {theme} (click to cycle)",{
theme:themeDisplayName(settings.theme),
}),
onClick:()=>actions.cycleTheme(),
});
const hideBtn=toolBtn({
icon:pinsHidden?"eyeOff":"eye",
iconOnly:true,
passive:pinsHidden,
title:`${t("eyeTitle","Show/hide pins")} (${formatHotkey(hk.hidePins)})`,
onClick:()=>actions.togglePinsHidden(),
});
dockEl.appendChild(el("span",{class:"rl-divider"}));
dockEl.appendChild(groupBtn);
dockEl.appendChild(rulerBtn);
dockEl.appendChild(auditBtn);
dockEl.appendChild(refBtn);
dockEl.appendChild(ledgerBtn);
if(diffBtn)dockEl.appendChild(diffBtn);
dockEl.appendChild(el("span",{class:"rl-divider"}));
dockEl.appendChild(vpAnchorBtn);
dockEl.appendChild(themeBtn);
dockEl.appendChild(hideBtn);
dockEl.appendChild(minBtn);
}else{
const overflowAct=getOverflowActivity({
mode,
rulerOn,
referenceOpen:state.referenceOpen,
referenceActive:state.referenceActive,
pinsHidden,
activeDiffId,
baselineCount,
});
moreAnchorBtn=el(
"button",
{
class:`rl-tool-btn is-icon rl-more-btn${state.moreMenuOpen||overflowAct.hasActiveTool?" is-passive":""}`,
type:"button",
title:t("dockMoreToolsTitle","More Tools"),
"aria-label":t("dockMoreToolsTitle","More Tools"),
"aria-expanded":String(Boolean(state.moreMenuOpen)),
onClick:()=>actions.toggleMoreMenu(),
},
[
svgIcon("more",15),
overflowAct.hasActiveTool||overflowAct.hasPendingDiff
?el("span",{
class:`rl-tool-dot${!overflowAct.hasActiveTool&&overflowAct.hasPendingDiff?" is-diff":""}`,
"aria-hidden":"true",
})
:null,
]
);
dockEl.appendChild(ledgerBtn);
dockEl.appendChild(vpAnchorBtn);
dockEl.appendChild(moreAnchorBtn);
dockEl.appendChild(minBtn);
}
}
function render(){
if(destroyed||magnetic.isDragging())return;
const state=store.getState();
const{settings,mode,rulerOn,pinsHidden,minimized,pins,baselines,activeDiffId,ledgerOpen,viewportWidth}=state;
const openCount=pins.filter((p)=>!p.resolved&&p.kind!=="draw").length;
const baselineCount=Array.isArray(baselines)?baselines.length:0;
dockEl.setAttribute("aria-label",t("toolbarAria","Redline Atelier Toolbar"));
if(minimized){
hudRefs=null;
dockRecTimerEl=null;
lastDockRenderKey="";
lastResolvedTier="";
lastLayoutVw=0;
wrap.style.display="none";
closeMenus();
clear(puck);
puck.style.display="flex";
puck.setAttribute("title",t("toolbarHiddenTitle","Show toolbar"));
puck.appendChild(el("span",{class:"rl-brand-mark"},[svgIcon("brand",13)]));
puck.appendChild(el("span",{text:"Redline"}));
if(openCount>0){
puck.appendChild(el("span",{class:"rl-count",text:String(openCount)}));
}
return;
}
puck.style.display="none";
wrap.style.display="flex";
wrap.dataset.dock=settings.dock;
const envActive=isEnvSimActive(state.envSim);
const vpShortTag=state.envSim?.zoom>1
?`${Math.round(state.envSim.zoom*100)}%`
:state.envSim?.textSpacing
?"1.4.12"
:state.envSim?.colorScheme&&state.envSim.colorScheme!=="auto"
?state.envSim.colorScheme==="dark"?t("simSchemeDark","Dark"):t("simSchemeLight","Light")
:viewportWidth
?`${viewportWidth}`
:"";
const primaryLabels=[
t("commentTool","Comment"),
t("adjustTool","Style"),
t("drawTool","Draw"),
t("reproTool","Repro"),
];
const vw=getViewportWidth();
const layoutArgs={
viewportWidth:vw,
primaryLabels,
hasDiff:baselineCount>0,
vpTag:vpShortTag,
isRecording:Boolean(state.reproRecording),
edgeMargin:vw<=680?12:20,
};
const nominalLayout=resolveDockLayout(layoutArgs);
const isCornerDocked=
!nominalLayout.centerHorizontalDock&&
(settings.dock.endsWith("-left")||settings.dock.endsWith("-right"));
const maxAllowed=Math.max(240,vw-(isCornerDocked?32:20));
const dockKey=JSON.stringify([
nominalLayout.tier,
nominalLayout.compactMobile,
nominalLayout.centerHorizontalDock,
settings.dock,
settings.theme,
settings.lang,
t.getLang(),
t.hasLocale(t.getLang()),
primaryLabels,
settings.hotkeys,
mode,
rulerOn,
pinsHidden,
openCount,
baselineCount,
activeDiffId,
ledgerOpen,
viewportWidth,
state.viewportMenuOpen,
state.moreMenuOpen,
state.reproRecording,
state.referenceOpen,
state.referenceActive,
state.referenceLocked,
state.envSim,
state.envSchemeRules,
state.envReflow?.clippedCount||0,
state.envReflow?.horizontalOverflowPx||0,
]);
const cacheStillValid=
dockKey===lastDockRenderKey&&
dockEl.childElementCount>0&&
!measureDockOverflow(maxAllowed)&&
(lastResolvedTier===nominalLayout.tier||vw<=lastLayoutVw);
if(cacheStillValid){
renderRibbon(state);
if(state.reproRecording&&dockRecTimerEl){
dockRecTimerEl.textContent=`${((state.reproElapsedMs||0)/1000).toFixed(1)}s`;
}
const activeLayout=
lastResolvedTier&&lastResolvedTier!==nominalLayout.tier
?resolveDockLayout({...layoutArgs,forcedTier:lastResolvedTier})
:nominalLayout;
if(!activeLayout.useOverflowMenu&&state.moreMenuOpen){
closeMoreMenu();
store.setState({moreMenuOpen:false});
return;
}
if(state.viewportMenuOpen)renderVpMenu(state);
if(state.moreMenuOpen)renderMoreMenu(state,activeLayout);
return;
}
let layout=nominalLayout;
applyDockLayoutAttrs(layout);
populateDockContents(state,layout,{openCount,baselineCount,envActive,vpShortTag});
for(let guard=0;guard<4;guard+=1){
const corner=
!layout.centerHorizontalDock&&
(settings.dock.endsWith("-left")||settings.dock.endsWith("-right"));
const allowed=Math.max(240,vw-(corner?32:20));
if(!measureDockOverflow(allowed))break;
const steppedTier=nextCompactTier(layout.tier);
if(steppedTier){
layout=resolveDockLayout({...layoutArgs,forcedTier:steppedTier});
applyDockLayoutAttrs(layout);
populateDockContents(state,layout,{openCount,baselineCount,envActive,vpShortTag});
}else if(!layout.compactMobile){
layout={...layout,compactMobile:true,centerHorizontalDock:true};
applyDockLayoutAttrs(layout);
break;
}else{
break;
}
}
lastDockRenderKey=dockKey;
lastResolvedTier=layout.tier;
lastLayoutVw=vw;
if(!layout.useOverflowMenu&&state.moreMenuOpen){
closeMoreMenu();
store.setState({moreMenuOpen:false});
return;
}
renderRibbon(state);
renderVpMenu(state);
renderMoreMenu(state,layout);
}
function toolBtn({icon,label,kbd,iconOnly,active,passive,title,prefetch,onClick}){
const classes=["rl-tool-btn"];
if(iconOnly)classes.push("is-icon");
if(active)classes.push("is-active");
else if(passive)classes.push("is-passive");
return el(
"button",
{
class:classes.join(" "),
type:"button",
title:title||label||"",
"aria-label":title||label||icon,
"aria-pressed":String(Boolean(active||passive)),
onPointerenter:prefetch?()=>actions.prefetchChunk?.(prefetch):undefined,
onFocus:prefetch?()=>actions.prefetchChunk?.(prefetch):undefined,
onClick,
},
[
svgIcon(icon,15),
!iconOnly&&label?el("span",{class:"rl-btn-text",text:label}):null,
!iconOnly&&kbd?el("span",{class:"rl-kbd",text:kbd}):null,
]
);
}
const resizeScheduler=createFrameScheduler(()=>{
render();
});
const onViewportResize=()=>{
if(!destroyed)resizeScheduler.schedule();
};
let resizeObserver=null;
if(typeof window!=="undefined"){
window.addEventListener("resize",onViewportResize,{passive:true});
window.visualViewport?.addEventListener?.("resize",onViewportResize,{passive:true});
if(typeof ResizeObserver!=="undefined"){
resizeObserver=new ResizeObserver(onViewportResize);
if(root instanceof Element)resizeObserver.observe(root);
if(document.documentElement)resizeObserver.observe(document.documentElement);
}
if(document.fonts?.ready&&typeof document.fonts.ready.then==="function"){
document.fonts.ready.then(onViewportResize).catch(()=>{});
}
}
const unsub=store.subscribe(render);
render();
return{
render,
closeVpMenu:closeMenus,
animateDockTo:(target)=>magnetic.animateDockTo(target),
isDragging:()=>magnetic.isDragging(),
destroy(){
destroyed=true;
resizeScheduler.cancel();
if(resizeObserver){
resizeObserver.disconnect();
resizeObserver=null;
}
if(typeof window!=="undefined"){
window.removeEventListener("resize",onViewportResize);
window.visualViewport?.removeEventListener?.("resize",onViewportResize);
}
magnetic.destroy();
unsub();
closeMenus();
wrap.remove();
puck.remove();
},
};
}
exports.createDock=createDock;
};
__mods["ui/pins.js"]=function(__req,exports){
const{el,clear}=__req("ui/dom-builder.js");
const{locate,quickLabel,cssPath}=__req("core/dom.js");
const{pickPointAt}=__req("core/capture.js");
const{clusterEdgePins}=__req("core/geometry.js");
const{createLayoutCache,createReadWriteBatcher,applyTransformPos,applyTransformBox,toTranslate3d}=__req("core/layout-cache.js");
function createPinsLayer(root,{store,t,actions}){
const tr=typeof t==="function"?t:(_k,fb)=>fb||_k;
const layer=el("div",{class:"rl-pins-layer"});
const spotlightEl=el("div",{class:"rl-spotlight",style:{display:"none"}});
const pinsWrap=el("div");
const compassWrap=el("div");
const previewCard=el("div",{class:"rl-pin-preview",style:{display:"none"}});
layer.appendChild(spotlightEl);
layer.appendChild(pinsWrap);
layer.appendChild(compassWrap);
layer.appendChild(previewCard);
root.appendChild(layer);
const targetCache=new Map();
const pinNodes=new Map();
const compassNodes=[];
const spotlightState={x:NaN,y:NaN,w:NaN,h:NaN,visible:false};
const previewState={x:NaN,y:NaN,visible:false};
let activeDragPinId=null;
let pendingForceMeasure=false;
let scrollInstantTimer=0;
const batcher=createReadWriteBatcher();
const layoutCache=createLayoutCache({
rootMargin:"140px 140px 140px 140px",
onInvalidate(){
scheduleUpdate(false);
},
});
function registerTarget(pinId,selector,element){
if(!pinId)return;
if(element&&element.nodeType===1&&element.isConnected!==false){
targetCache.set(pinId,{
selector:typeof selector==="string"?selector:"",
el:element,
});
}else if(typeof selector==="string"&&selector!==""){
const existing=targetCache.get(pinId);
if(existing&&existing.selector!==selector){
targetCache.delete(pinId);
}
}
}
function resolvePinTarget(pin){
if(!pin)return null;
const cached=targetCache.get(pin.id);
if(cached&&cached.el&&cached.el.isConnected){
if(!pin.selector||!cached.selector||cached.selector===pin.selector){
return cached.el;
}
}
if(!pin.selector)return null;
const found=locate(pin.selector);
if(found){
targetCache.set(pin.id,{selector:pin.selector,el:found});
return found;
}
targetCache.delete(pin.id);
return null;
}
function showPreview(pin,x,y){
if(!pin)return;
clear(previewCard);
const title=pin.label||pin.selector||`#${pin.index||""}`;
const body=
pin.comment||
(Array.isArray(pin.changes)&&pin.changes.length
?tr("cssChangesCount","{n} CSS change(s)",{n:pin.changes.length})
:pin.kind==="group"
?tr("groupedElementsCount","{n} elements grouped",{n:(pin.selectors||[]).length})
:tr("annotationPinLabel","Annotation pin"));
previewCard.appendChild(el("div",{class:"rl-pin-preview-title",text:title}));
previewCard.appendChild(el("div",{class:"rl-pin-preview-body",text:body}));
if(pin.repro){
const rs=pin.repro.summary||{};
const dur=((pin.repro.durationMs||0)/1000).toFixed(1);
previewCard.appendChild(
el("div",{
class:"rl-pin-preview-repro",
text:`REC ${dur}s · ${rs.interactions||0} act${rs.consoleErrors?` · ${rs.consoleErrors} err`:""}${rs.failedRequests?` · ${rs.failedRequests} 4xx/5xx`:""}`,
})
);
}
const vp=layoutCache.readViewport();
const pw=230;
const left=Math.max(10,Math.min(vp.width-pw-10,x+16));
const top=Math.max(10,Math.min(vp.height-76,y-42));
applyTransformPos(previewCard,left,top,previewState);
if(!previewState.visible){
previewCard.style.display="block";
previewState.visible=true;
}
}
function hidePreview(){
if(!previewState.visible)return;
previewCard.style.display="none";
previewState.visible=false;
}
function startPinDrag(ev,rec){
if(ev.button!==0)return;
const startX=ev.clientX;
const startY=ev.clientY;
let moved=false;
const onMove=(mEv)=>{
if(!moved&&Math.hypot(mEv.clientX-startX,mEv.clientY-startY)<6)return;
if(!moved){
moved=true;
activeDragPinId=rec.pinRef.id;
hidePreview();
}
rec.x=mEv.clientX;
rec.y=mEv.clientY;
applyTransformPos(rec.btn,mEv.clientX,mEv.clientY,rec.posState);
};
const onUp=(uEv)=>{
window.removeEventListener("pointermove",onMove,true);
window.removeEventListener("pointerup",onUp,true);
activeDragPinId=null;
if(!moved){
actions.selectPin(rec.pinRef.id);
return;
}
const nextTarget=pickPointAt(uEv.clientX,uEv.clientY);
if(nextTarget){
const r=nextTarget.getBoundingClientRect();
const relX=r.width>0?Math.max(0.05,Math.min(0.98,(uEv.clientX-r.left)/r.width)):0.5;
const relY=r.height>0?Math.max(0.05,Math.min(0.95,(uEv.clientY-r.top)/r.height)):0.5;
const nextSelector=cssPath(nextTarget);
targetCache.set(rec.pinRef.id,{selector:nextSelector,el:nextTarget});
actions.reanchorPin(rec.pinRef.id,{
tag:nextTarget.tagName?nextTarget.tagName.toLowerCase():rec.pinRef.tag||"",
selector:nextSelector,
selectors:[nextSelector],
label:quickLabel(nextTarget),
target:nextTarget,
relX,
relY,
pageX:Math.round(uEv.clientX+(window.scrollX||0)),
pageY:Math.round(uEv.clientY+(window.scrollY||0)),
});
}else{
scheduleUpdate(true);
}
};
window.addEventListener("pointermove",onMove,true);
window.addEventListener("pointerup",onUp,true);
}
function createPinNode(pin){
const numEl=el("span",{class:"rl-pin-num",text:""});
const headEl=el("span",{class:"rl-pin-head"},[numEl]);
const motionEl=el("span",{class:"rl-pin-motion"},[headEl]);
const btn=el("button",{class:"rl-pin",type:"button"},[motionEl]);
const rec={
btn,
numEl,
posState:{x:NaN,y:NaN},
className:"rl-pin",
ariaLabel:"",
numText:"",
visible:true,
pinRef:pin,
x:0,
y:0,
};
btn.addEventListener("mouseenter",()=>{
if(activeDragPinId!==null)return;
showPreview(rec.pinRef,rec.x,rec.y);
});
btn.addEventListener("mouseleave",hidePreview);
btn.addEventListener("pointerdown",(ev)=>startPinDrag(ev,rec));
return rec;
}
function pinClassName(pin,selectedPinId){
let cls="rl-pin";
if(pin.kind==="style")cls+=" is-style";
if(pin.kind==="group")cls+=" is-group";
if(pin.resolved)cls+=" is-resolved";
if(pin.repro)cls+=" has-repro";
if(selectedPinId===pin.id)cls+=" is-selected";
return cls;
}
function readLayoutFrame(forceAll=false){
const state=store.getState();
if(state.pinsHidden||state.minimized){
layoutCache.syncTracked([]);
return{hidden:true};
}
const activePins=[];
const targets=[];
const targetByPin=new Map();
const activeIds=new Set();
for(let i=0;i<state.pins.length;i+=1){
const pin=state.pins[i];
if(!pin||pin.kind==="draw")continue;
activeIds.add(pin.id);
const target=resolvePinTarget(pin);
if(target){
targets.push(target);
targetByPin.set(pin.id,target);
}
activePins.push({pin,num:pin.index||i+1,target});
}
for(const id of Array.from(targetCache.keys())){
if(!activeIds.has(id))targetCache.delete(id);
}
layoutCache.syncTracked(targets);
const useForce=forceAll||pendingForceMeasure;
pendingForceMeasure=false;
const{viewport,rects}=layoutCache.measureBatch(targets,{forceAll:useForce});
const vw=viewport.width;
const vh=viewport.height;
const sx=viewport.scrollX;
const sy=viewport.scrollY;
let spotlightRect=null;
if(state.spotlightPinId){
const spTarget=targetByPin.get(state.spotlightPinId)||null;
const spHit=spTarget?rects.get(spTarget):null;
if(spHit&&spHit.rect){
spotlightRect=spHit.rect;
}
}
const items=[];
const offscreen=[];
for(let i=0;i<activePins.length;i+=1){
const{pin,num,target}=activePins[i];
const measured=target?rects.get(target):null;
let x;
let y;
let offscreenByObserver=false;
if(measured&&measured.rect){
const r=measured.rect;
const rx=Number.isFinite(pin.relX)?pin.relX:0.92;
const ry=Number.isFinite(pin.relY)?pin.relY:0.12;
x=r.left+r.width*rx;
y=r.top+r.height*ry;
offscreenByObserver=measured.offscreen===true;
}else{
x=(pin.pageX??100)-sx;
y=(pin.pageY??100)-sy;
}
const inView=!offscreenByObserver&&x>=8&&x<=vw-8&&y>=4&&y<=vh-8;
if(!inView){
offscreen.push({pin,num,x,y});
}
const clampedX=inView?Math.max(18,Math.min(vw-18,x)):x;
const clampedY=inView?Math.max(36,Math.min(vh-8,y)):y;
items.push({pin,num,x:clampedX,y:clampedY,inView});
}
const clusters=clusterEdgePins(offscreen,{width:vw,height:vh});
return{
hidden:false,
selectedPinId:state.selectedPinId,
spotlightRect,
items,
clusters,
activeIds,
};
}
function writeLayoutFrame(frame){
if(!frame)return;
if(frame.hidden){
hidePreview();
if(spotlightState.visible){
spotlightEl.style.display="none";
spotlightState.visible=false;
}
for(const rec of pinNodes.values()){
if(rec.visible){
rec.btn.style.display="none";
rec.visible=false;
}
}
for(const entry of compassNodes){
if(entry.visible){
entry.btn.style.display="none";
entry.visible=false;
}
}
return;
}
if(frame.spotlightRect){
const r=frame.spotlightRect;
applyTransformBox(spotlightEl,r.left-6,r.top-6,r.width+12,r.height+12,spotlightState);
if(!spotlightState.visible){
spotlightEl.style.display="block";
spotlightState.visible=true;
}
}else if(spotlightState.visible){
spotlightEl.style.display="none";
spotlightState.visible=false;
}
for(const[id,rec]of Array.from(pinNodes.entries())){
if(!frame.activeIds.has(id)){
rec.btn.remove();
pinNodes.delete(id);
}
}
const newFragment=document.createDocumentFragment();
let hasNewNodes=false;
for(let i=0;i<frame.items.length;i+=1){
const{pin,num,x,y,inView}=frame.items[i];
const existing=pinNodes.get(pin.id);
if(!inView){
if(existing&&existing.visible){
existing.btn.style.display="none";
existing.visible=false;
}
continue;
}
let rec=existing;
if(!rec){
rec=createPinNode(pin);
pinNodes.set(pin.id,rec);
newFragment.appendChild(rec.btn);
hasNewNodes=true;
}
rec.pinRef=pin;
const nextCls=pinClassName(pin,frame.selectedPinId);
if(rec.className!==nextCls){
rec.btn.className=nextCls;
rec.className=nextCls;
}
const nextNumText=String(num);
if(rec.numText!==nextNumText){
rec.numEl.textContent=nextNumText;
rec.numText=nextNumText;
}
const nextAria=tr("pinAriaLabel","Pin {n}: {label}",{n:num,label:pin.label||pin.selector||""});
if(rec.ariaLabel!==nextAria){
rec.btn.setAttribute("aria-label",nextAria);
rec.ariaLabel=nextAria;
}
if(!rec.visible){
rec.btn.style.display="";
rec.visible=true;
}
if(activeDragPinId!==pin.id){
rec.x=x;
rec.y=y;
applyTransformPos(rec.btn,x,y,rec.posState);
}
}
if(hasNewNodes){
pinsWrap.appendChild(newFragment);
}
const clusters=frame.clusters;
const compassFrag=document.createDocumentFragment();
let hasNewCompass=false;
for(let i=0;i<clusters.length;i+=1){
const cluster=clusters[i];
const arrow=
cluster.side==="top"
?"↑"
:cluster.side==="bottom"
?"↓"
:cluster.side==="left"
?"←"
:"→";
const firstPin=cluster.pins[0];
const label=
cluster.pins.length===1
?`${arrow} #${firstPin.index||1}`
:`${arrow} ${tr("pinsCount","{n} pins",{n:cluster.pins.length})}`;
let entry=compassNodes[i];
if(!entry){
const btn=el("button",{class:"rl-compass",type:"button",text:label});
entry={btn,posState:{x:NaN,y:NaN},label,targetPinId:firstPin.id,visible:true};
btn.addEventListener("click",()=>{
if(entry.targetPinId)actions.jumpToPin(entry.targetPinId);
});
compassNodes.push(entry);
compassFrag.appendChild(btn);
hasNewCompass=true;
}
entry.targetPinId=firstPin.id;
if(entry.label!==label){
entry.btn.textContent=label;
entry.label=label;
}
if(!entry.visible){
entry.btn.style.display="";
entry.visible=true;
}
applyTransformPos(entry.btn,cluster.x,cluster.y,entry.posState);
}
if(hasNewCompass){
compassWrap.appendChild(compassFrag);
}
for(let i=clusters.length;i<compassNodes.length;i+=1){
const entry=compassNodes[i];
if(entry.visible){
entry.btn.style.display="none";
entry.visible=false;
}
}
}
function renderNow(forceAll=true){
batcher.cancel("pins");
const frame=readLayoutFrame(forceAll);
writeLayoutFrame(frame);
}
function scheduleUpdate(forceAll=false){
const state=store.getState();
if(state.pinsHidden||state.minimized||!state.pins.some((p)=>p.kind!=="draw"))return;
if(forceAll)pendingForceMeasure=true;
batcher.schedule(
"pins",
()=>readLayoutFrame(false),
(frame)=>writeLayoutFrame(frame)
);
}
function markSpotlightInstant(){
if(!spotlightState.visible)return;
spotlightEl.classList.add("is-instant");
if(scrollInstantTimer)clearTimeout(scrollInstantTimer);
scrollInstantTimer=setTimeout(()=>{
scrollInstantTimer=0;
spotlightEl.classList.remove("is-instant");
},120);
}
function onScroll(ev){
const target=ev?.target;
if(
target&&
target!==document&&
target!==window&&
target!==document.documentElement&&
target!==document.body
){
layoutCache.invalidateWithin(target);
}
hidePreview();
markSpotlightInstant();
scheduleUpdate(false);
}
function onResize(){
layoutCache.invalidateAll();
hidePreview();
markSpotlightInstant();
scheduleUpdate(true);
}
window.addEventListener("scroll",onScroll,{passive:true,capture:true});
window.addEventListener("resize",onResize,{passive:true});
const unsub=store.subscribe(()=>{
hidePreview();
layoutCache.invalidateAll();
renderNow(true);
});
renderNow(true);
return{
render:()=>renderNow(true),
registerTarget,
getCacheStats:()=>layoutCache.getStats(),
destroy(){
unsub();
if(scrollInstantTimer){
clearTimeout(scrollInstantTimer);
scrollInstantTimer=0;
}
batcher.cancel();
layoutCache.destroy();
targetCache.clear();
pinNodes.clear();
compassNodes.length=0;
window.removeEventListener("scroll",onScroll,{capture:true});
window.removeEventListener("resize",onResize);
layer.remove();
},
};
}
exports.createPinsLayer=createPinsLayer;
};
__mods["ui/composer.js"]=function(__req,exports){
const{el,clear,svgIcon,makeDraggable}=__req("ui/dom-builder.js");
const{quickLabel,cssPath,detectPseudos}=__req("core/dom.js");
const{inspectElementSource,frameworkDisplayName,formatSourceSummary}=__req("core/component-source.js");
const{placePopover,boxModelOf,roundPx}=__req("core/geometry.js");
const{decodePastedImage}=__req("core/capture.js");
const{dictateLocale}=__req("core/i18n.js");
const{releaseReproMedia}=__req("core/repro-meta.js");
const{formatReferenceDeltaSummary}=__req("core/reference-overlay-meta.js");
const{formatSimStateSummary}=__req("core/state-simulator-meta.js");
const MAX_CHARS=300;
const QUICK_TEMPLATE_DEFS=[
{id:"spacing",labelKey:"tmplSpacingLabel",fallbackLabel:"Tighten spacing",textKey:"tmplSpacingText",fallbackText:"Tighten padding and alignment here to match surrounding rhythm."},
{id:"contrast",labelKey:"tmplContrastLabel",fallbackLabel:"Fix contrast",textKey:"tmplContrastText",fallbackText:"Increase text contrast to pass WCAG AA (4.5:1+)."},
{id:"copy",labelKey:"tmplCopyLabel",fallbackLabel:"Refine copy",textKey:"tmplCopyText",fallbackText:"Shorten and clarify this copy for quicker scannability."},
{id:"responsive",labelKey:"tmplMobileLabel",fallbackLabel:"Mobile wrap",textKey:"tmplMobileText",fallbackText:"Check mobile wrapping and prevent horizontal overflow."},
];
function createComposer(root,{t,lang,getSimState,mountReproCard,onSubmit,onCancel,onRecordRepro,onCopyTrace,onHighlightSelector,onClearHighlight}){
let card=null;
let cleanupDrag=null;
let recognition=null;
let dictating=false;
function close(){
stopDictation();
if(cleanupDrag){
cleanupDrag();
cleanupDrag=null;
}
if(card){
card.remove();
card=null;
}
}
function stopDictation(){
if(recognition){
try{
recognition.stop();
}catch{
}
recognition=null;
}
dictating=false;
}
function open({target,groupElements=[],clickPoint,repro=null,reference=null,draftComment=""}){
close();
const isGroup=groupElements.length>=2;
const anchorEl=isGroup?groupElements[0]:target;
if(!anchorEl)return;
const label=isGroup
?t("groupedElementsCount","{n} elements grouped",{n:groupElements.length})
:quickLabel(anchorEl);
const source=isGroup?null:inspectElementSource(anchorEl,{fresh:true});
const comp=source?.component||null;
const sourceSummary=formatSourceSummary(source);
const pseudos=isGroup?{before:false,after:false}:detectPseudos(anchorEl);
const bm=boxModelOf(anchorEl);
const fmtBox=(b)=>b?`${roundPx(b.top)}/${roundPx(b.right)}/${roundPx(b.bottom)}/${roundPx(b.left)}px`:"0px";
const spacingText=bm?`M ${fmtBox(bm.margin)} · P ${fmtBox(bm.padding)}`:"M 0px · P 0px";
let selectedPseudo="";
let includeSpacing=false;
let attachment=null;
let attachedRepro=repro||null;
let attachedReference=reference||null;
let attachedSimState=typeof getSimState==="function"?getSimState():null;
card=el("section",{class:"rl-card",role:"dialog","aria-label":t("composerTitle","New Redline Note")});
const head=el("div",{class:"rl-pop-head"},[
el("div",{class:"rl-pop-title-wrap"},[
el("div",{class:"rl-pop-title",text:isGroup?t("groupNoteTitle","Group Feedback"):t("commentTitle","Redline Note")}),
el("div",{
class:"rl-pop-sub",
title:source?.location||label,
text:sourceSummary?`${label} · ${sourceSummary}`:label,
}),
]),
el("div",{class:"rl-pop-actions"},[
el("button",{
class:"rl-icon-btn",
type:"button",
title:t("close","Close"),
onClick:()=>{
close();
if(onCancel)onCancel();
},
},[svgIcon("close",15)]),
]),
]);
const body=el("div",{class:"rl-pop-body"});
if(source&&(source.location||source.component||source.testId)){
const fwText=frameworkDisplayName(source.framework,source.rsc);
body.appendChild(
el("div",{class:"rl-source-strip"},[
el("div",{class:"rl-source-ident"},[
fwText?el("span",{class:`rl-source-fw is-${source.framework}`,text:fwText}):null,
source.component?el("span",{class:"rl-source-comp",text:`<${source.component}>`}):null,
]),
source.location
?el("div",{class:"rl-source-loc",title:source.location,text:source.location})
:source.testId
?el("div",{class:"rl-source-meta",text:`${source.testIdAttr}="${source.testId}"`})
:null,
])
);
}
const scopeRow=el("div",{class:"rl-scope-row"});
if(!isGroup&&(pseudos.before||pseudos.after)){
const seg=el("div",{class:"rl-seg-sm"});
const opts=[
{val:"",label:t("pseudoElement","Element")},
...(pseudos.before?[{val:"::before",label:"::before"}]:[]),
...(pseudos.after?[{val:"::after",label:"::after"}]:[]),
];
const btns=[];
for(const opt of opts){
const b=el("button",{
class:`rl-seg-btn${opt.val===""?" is-active":""}`,
type:"button",
text:opt.label,
onClick:()=>{
selectedPseudo=opt.val;
btns.forEach((x)=>x.classList.toggle("is-active",x===b));
},
});
btns.push(b);
seg.appendChild(b);
}
scopeRow.appendChild(seg);
}
const spacingBtn=el("button",{
class:"rl-btn is-sm",
type:"button",
title:spacingText,
text:`+ ${t("attachSpacing","Box spacing")}`,
onClick:()=>{
includeSpacing=!includeSpacing;
spacingBtn.classList.toggle("is-primary",includeSpacing);
},
});
scopeRow.appendChild(spacingBtn);
if(typeof onRecordRepro==="function"){
const reproBtn=el(
"button",
{
class:`rl-btn is-sm${attachedRepro?" is-primary":""}`,
type:"button",
title:t("toolReproTitle","Record Bug Micro-Repro (3–8s + Trace)"),
onClick:()=>{
const currentDraft=textarea.value;
close();
onRecordRepro({
target:anchorEl,
groupElements:isGroup?[...groupElements]:[],
clickPoint,
draftComment:currentDraft,
});
},
},
[
svgIcon("record",12),
el("span",{
text:attachedRepro?t("reproRerecord","Record again"):t("reproAttachBtn","Record Repro"),
}),
]
);
scopeRow.appendChild(reproBtn);
}
body.appendChild(scopeRow);
const tmplRow=el("div",{class:"rl-templates"});
for(const tmpl of QUICK_TEMPLATE_DEFS){
const tmplText=t(tmpl.textKey,tmpl.fallbackText);
tmplRow.appendChild(
el("button",{
class:"rl-tmpl-btn",
type:"button",
text:t(tmpl.labelKey,tmpl.fallbackLabel),
onClick:()=>{
textarea.value=textarea.value?`${textarea.value.trim()} ${tmplText}`:tmplText;
updateCharMeter();
textarea.focus();
},
})
);
}
body.appendChild(tmplRow);
const textarea=el("textarea",{
class:"rl-textarea",
placeholder:t("composerPlaceholder","Describe the change for your agent… (Ctrl/⌘+Enter to send, paste screenshot)"),
rows:"3",
});
const charBar=el("div",{class:"rl-char-bar"});
const charCount=el("span",{class:"rl-mono",style:{fontSize:"11px",color:"var(--rl-text-muted)"},text:`0/${MAX_CHARS}`});
const taShell=el("div",{class:"rl-textarea-shell"},[
textarea,
el("div",{class:"rl-char-track"},[charBar]),
]);
body.appendChild(taShell);
const attachSlot=el("div");
body.appendChild(attachSlot);
const refSlot=el("div");
body.appendChild(refSlot);
const simSlot=el("div");
body.appendChild(simSlot);
const reproSlot=el("div");
body.appendChild(reproSlot);
function renderSimStrip(){
clear(simSlot);
const summary=formatSimStateSummary(attachedSimState);
if(!summary)return;
simSlot.appendChild(
el("div",{class:"rl-sim-pin-strip"},[
el("div",{class:"rl-sim-pin-strip-head"},[
svgIcon("viewport",12),
el("span",{text:t("simPinContextLabel","Simulated State")}),
]),
el("div",{
class:"rl-sim-pin-strip-meta rl-mono",
text:summary,
}),
])
);
}
function renderReferenceStrip(){
clear(refSlot);
if(!attachedReference)return;
refSlot.appendChild(
el("div",{class:"rl-ref-pin-strip"},[
el("div",{class:"rl-ref-pin-strip-head"},[
el("span",{class:"rl-ref-pin-strip-title"},[
svgIcon("layers",12),
el("span",{text:t("refContextLabel","Figma / Reference Alignment")}),
]),
el(
"button",
{
class:"rl-icon-btn",
type:"button",
title:t("refDetachContext","Detach reference context"),
"aria-label":t("refDetachContext","Detach reference context"),
onClick:()=>{
attachedReference=null;
renderReferenceStrip();
},
},
[svgIcon("close",12)]
),
]),
el("div",{
class:"rl-ref-pin-strip-meta rl-mono",
text:formatReferenceDeltaSummary(attachedReference),
}),
])
);
}
function renderRepro(){
clear(reproSlot);
if(!attachedRepro||typeof mountReproCard!=="function")return;
mountReproCard(reproSlot,attachedRepro,{
t,
compact:true,
onCopy:()=>{
if(typeof onCopyTrace==="function")onCopyTrace();
},
onRemove:()=>{
releaseReproMedia(attachedRepro);
attachedRepro=null;
renderRepro();
},
onRerecord:
typeof onRecordRepro==="function"
?()=>{
const currentDraft=textarea.value;
releaseReproMedia(attachedRepro);
close();
onRecordRepro({
target:anchorEl,
groupElements:isGroup?[...groupElements]:[],
clickPoint,
draftComment:currentDraft,
});
}
:null,
onHighlightSelector,
onClearHighlight,
});
}
function renderAttachment(){
clear(attachSlot);
if(!attachment)return;
attachSlot.appendChild(
el("div",{class:"rl-attach-preview"},[
el("img",{src:attachment.thumbUrl||attachment.dataUrl,alt:t("pastedReferenceAlt","Pasted reference")}),
el("button",{
class:"rl-attach-remove",
type:"button",
title:t("removeImage","Remove image"),
onClick:()=>{
attachment=null;
renderAttachment();
},
},[svgIcon("close",13)]),
])
);
}
function updateCharMeter(){
const len=textarea.value.length;
const pct=Math.min(100,Math.round((len/MAX_CHARS)*100));
charBar.style.width=`${pct}%`;
charBar.classList.toggle("is-warn",len>=MAX_CHARS*0.8&&len<=MAX_CHARS);
charBar.classList.toggle("is-over",len>MAX_CHARS);
charCount.textContent=`${len}/${MAX_CHARS}`;
charCount.style.color=len>MAX_CHARS?"var(--rl-danger)":"var(--rl-text-muted)";
}
textarea.addEventListener("input",updateCharMeter);
textarea.addEventListener("paste",async(ev)=>{
const items=ev.clipboardData?.items;
if(!items)return;
for(const item of Array.from(items)){
if(item.type&&item.type.startsWith("image/")){
const blob=item.getAsFile();
if(!blob)continue;
ev.preventDefault();
const decoded=await decodePastedImage(blob);
if(decoded){
attachment=decoded;
renderAttachment();
}
break;
}
}
});
textarea.addEventListener("keydown",(ev)=>{
if((ev.metaKey||ev.ctrlKey)&&ev.key==="Enter"){
ev.preventDefault();
submit();
}
});
const SpeechRec=window.SpeechRecognition||window.webkitSpeechRecognition;
const micBtn=SpeechRec
?el("button",{
class:"rl-icon-btn",
type:"button",
title:t("dictate","Voice dictation"),
onClick:()=>{
if(dictating){
stopDictation();
micBtn.classList.remove("is-active");
return;
}
try{
recognition=new SpeechRec();
recognition.lang=dictateLocale(lang?lang():"en");
recognition.interimResults=false;
recognition.onresult=(resEv)=>{
const text=resEv.results?.[0]?.[0]?.transcript||"";
if(text){
textarea.value=textarea.value?`${textarea.value.trim()} ${text}`:text;
updateCharMeter();
}
};
recognition.onend=()=>{
dictating=false;
micBtn.classList.remove("is-active");
};
recognition.onerror=()=>{
dictating=false;
micBtn.classList.remove("is-active");
};
dictating=true;
micBtn.classList.add("is-active");
recognition.start();
}catch{
dictating=false;
}
},
},[svgIcon("mic",15)])
:null;
function submit(){
let comment=textarea.value.trim();
if(!comment&&!attachment&&!attachedRepro&&!attachedReference){
textarea.focus();
return;
}
if(!comment&&attachedRepro){
const s=attachedRepro.summary||{};
const dur=((attachedRepro.durationMs||0)/1000).toFixed(1);
comment=t("reproAutoComment","Bug micro-repro ({s}s · {act} actions, {err} errors, {net} 4xx/5xx)",{
s:dur,
act:s.interactions||0,
err:s.consoleErrors||0,
net:s.failedRequests||0,
});
}else if(!comment&&attachedReference){
comment=t("refAutoComment","Alignment divergence vs {name}: {summary}",{
name:attachedReference.name,
summary:formatReferenceDeltaSummary(attachedReference),
});
}
const rect=anchorEl.getBoundingClientRect();
const relX=
clickPoint&&rect.width>0
?Math.max(0.05,Math.min(0.96,(clickPoint.x-rect.left)/rect.width))
:0.92;
const relY=
clickPoint&&rect.height>0
?Math.max(0.05,Math.min(0.95,(clickPoint.y-rect.top)/rect.height))
:0.14;
const payload={
kind:isGroup?"group":"comment",
tag:anchorEl?.tagName?anchorEl.tagName.toLowerCase():"",
target:anchorEl,
groupElements:isGroup?[...groupElements]:[],
selector:cssPath(anchorEl),
selectors:isGroup?groupElements.map((n)=>cssPath(n)):[cssPath(anchorEl)],
label,
component:comp,
source:isGroup?inspectElementSource(anchorEl,{fresh:true}):source,
sources:isGroup?groupElements.map((n)=>inspectElementSource(n,{fresh:true})):undefined,
pseudo:selectedPseudo,
comment:includeSpacing?`${comment}\n[Box: ${spacingText}]`:comment,
pastedShot:attachment?attachment.dataUrl:null,
pastedThumb:attachment?attachment.thumbUrl:null,
attachment:attachment?attachment.dataUrl:null,
thumb:attachment?attachment.thumbUrl:null,
repro:attachedRepro||null,
reference:attachedReference||null,
simState:attachedSimState||null,
relX,
relY,
pageX:Math.round((clickPoint?.x??rect.right)+(window.scrollX||0)),
pageY:Math.round((clickPoint?.y??rect.top)+(window.scrollY||0)),
};
close();
if(onSubmit)onSubmit(payload);
}
const foot=el("div",{class:"rl-pop-foot"},[
el("div",{style:{display:"flex",alignItems:"center",gap:"8px"}},[
micBtn,
charCount,
]),
el("div",{style:{display:"flex",alignItems:"center",gap:"6px"}},[
el("button",{
class:"rl-btn is-ghost is-sm",
type:"button",
text:t("cancel","Cancel"),
onClick:()=>{
close();
if(onCancel)onCancel();
},
}),
el("button",{
class:"rl-btn is-primary is-sm",
type:"button",
onClick:submit,
},[svgIcon("send",13),el("span",{text:t("sendPin","Send Pin")})]),
]),
]);
card.appendChild(head);
card.appendChild(body);
card.appendChild(foot);
root.appendChild(card);
if(draftComment){
textarea.value=draftComment;
updateCharMeter();
}
renderReferenceStrip();
renderSimStrip();
renderRepro();
const hasExtraStrip=Boolean(attachedReference||attachedSimState);
const cardW=attachedRepro?396:356;
const cardMaxH=Math.min(
attachedRepro?536:hasExtraStrip?476:380,
Math.max(300,window.innerHeight-118)
);
const pos=placePopover(
anchorEl.getBoundingClientRect(),
{width:cardW,height:cardMaxH},
{width:window.innerWidth,height:Math.max(320,window.innerHeight-98)}
);
if(attachedRepro)card.classList.add("is-wide");
card.style.maxHeight=`${Math.round(cardMaxH)}px`;
card.style.left=`${Math.round(pos.left)}px`;
card.style.top=`${Math.round(Math.max(12,Math.min(pos.top,window.innerHeight-96-cardMaxH)))}px`;
cleanupDrag=makeDraggable(card,head);
setTimeout(()=>textarea.focus(),20);
}
return{
open,
close,
isOpen:()=>Boolean(card),
};
}
exports.createComposer=createComposer;
};
__mods["index.js"]=function(__req,exports){
const{OVERLAY_HOST_ID,isOverlayNode,locate,cssPath,quickLabel,captureViewport}=__req("core/dom.js");
const{inspectElementSource}=__req("core/component-source.js");
const{disposeCssomIndex}=__req("core/cssom-index.js");
const{DEFAULT_ERROR_WINDOW_MS,extractSmartDomContext,createPassiveErrorMonitor,mergeRecentErrors}=__req("core/handoff-context.js");
const{hotkeyMatches,isEditableEventTarget}=__req("core/hotkeys.js");
const{createTranslator,resolveUiLanguage}=__req("core/i18n.js");
const{captureElementCrop,captureViewportWithSketch,computeElementGroupRect,pickPointAt,releasePinShots,resolveViewportShotForPins}=__req("core/capture.js");
const{createMediaSyncState}=__req("core/media-sync.js");
const{createBaselineStore,pageKeyOf,findBaselineForPin}=__req("core/baseline-diff-meta.js");
const{applyAuditFixLive}=__req("core/color-a11y.js");
const{createChunkLoader}=__req("core/chunk-loader.js");
const{releaseReproMedia,DEFAULT_REPRO_MS,clampReproDuration}=__req("core/repro-meta.js");
const{createStore,isOverlaySuspended,hasPreloadedSettings,normalizeSettingsPatch,settingsEqual}=__req("core/store.js");
const{createFrameScheduler}=__req("core/raf.js");
const{createToastManager}=__req("ui/toasts.js");
const{createReticle}=__req("ui/reticle.js");
const{createDock}=__req("ui/dock.js");
const{createPinsLayer}=__req("ui/pins.js");
const{createComposer}=__req("ui/composer.js");
const{hasSavedReferenceForPage,serializeReferenceForTransport}=__req("core/reference-overlay-meta.js");
const{DEFAULT_ENV_SIM,normalizeEnvSim,buildPinSimState,serializeSimStateForTransport,isEnvSimActive}=__req("core/state-simulator-meta.js");
const THEMES=["dark","light","hc"];
function createBridgeClient(){
return{
get mode(){
return window.__LR_BRIDGE__&&window.__LR_BRIDGE__.mode==="client"?"client":"direct";
},
async send(type,payload){
try{
if(window.__LR_BRIDGE__&&typeof window.__LR_BRIDGE__.send==="function"){
return await window.__LR_BRIDGE__.send(type,payload);
}
}catch{
}
return null;
},
};
}
function bootRedlineOverlay({cssText="",locales={}}={}){
if(typeof window==="undefined"||typeof document==="undefined")return null;
if(window.__LR_LOADED__)return null;
window.__LR_LOADED__=true;
const cfg=window.__LR__||{};
const bridge=createBridgeClient();
let destroyed=false;
const initialLang=resolveUiLanguage(cfg.settings?.lang||"auto",navigator.language);
const t=createTranslator(locales,initialLang);
let onLocaleRegistered=null;
const chunkLoader=createChunkLoader({
apiBase:cfg.apiBase||"",
bridge,
onLocaleLoaded:(lang,dict)=>{
t.registerLocale(lang,dict);
if(!destroyed&&t.getLang()===lang&&onLocaleRegistered){
onLocaleRegistered();
}
},
});
if(initialLang!=="en"&&!t.hasLocale(initialLang)){
void chunkLoader.loadLocale(initialLang);
}
const store=createStore({
settings:cfg.settings||{},
pins:[],
});
let host=document.getElementById(OVERLAY_HOST_ID);
if(!host){
host=document.createElement("div");
host.id=OVERLAY_HOST_ID;
document.documentElement.appendChild(host);
}
const shadow=host.shadowRoot||host.attachShadow({mode:"open"});
const styleEl=document.createElement("style");
styleEl.setAttribute("data-rl-chunk-css","core");
styleEl.textContent=cssText;
shadow.appendChild(styleEl);
const chunkStyleEls=new Map();
let lastStyleAnchor=styleEl;
function injectChunkCss(chunkName,chunkCss){
if(destroyed||!chunkName||!chunkCss)return;
let el=chunkStyleEls.get(chunkName);
if(!el){
el=document.createElement("style");
el.setAttribute("data-rl-chunk-css",chunkName);
if(lastStyleAnchor&&lastStyleAnchor.parentNode===shadow){
lastStyleAnchor.after(el);
}else{
shadow.insertBefore(el,shadow.firstChild);
}
lastStyleAnchor=el;
chunkStyleEls.set(chunkName,el);
}
if(el.textContent!==chunkCss){
el.textContent=chunkCss;
}
}
const overlayRuntime=globalThis.__LR_RUNTIME__;
const unsubChunkStyles=
overlayRuntime&&typeof overlayRuntime.onStyle==="function"
?overlayRuntime.onStyle(injectChunkCss)
:()=>{};
const root=document.createElement("div");
root.id="rl-root";
root.dataset.theme=store.getState().settings.theme;
const preloadedSettings=hasPreloadedSettings(cfg);
let revealTimer=0;
function revealRoot(){
if(revealTimer){
clearTimeout(revealTimer);
revealTimer=0;
}
if(root.style.visibility==="hidden"){
root.style.visibility="";
}
}
if(!preloadedSettings&&window.__LR_BRIDGE__){
root.style.visibility="hidden";
revealTimer=window.setTimeout(revealRoot,180);
}
shadow.appendChild(root);
let pinSeq=1;
let lastHoverEl=null;
let lockedRefEl=null;
const hoverScheduler=createFrameScheduler(updateHover,60);
let lastPointer={x:0,y:0};
const currentPageKey=pageKeyOf(cfg.pageUrl||window.location.href);
const baselineStore=createBaselineStore();
let pendingStyleBaselinePromise=null;
let pendingStyleBaselineTarget=null;
let baselineSavedInSession=false;
const inFlightPinIds=new Set();
const syncedPinIds=new Set();
const mediaSync=createMediaSyncState();
let persistSeq=0;
let reproRecorderInst=null;
let reproRecorderPromise=null;
let reproCancelledWhileLoading=false;
let reproDurationPref=DEFAULT_REPRO_MS;
function mountReproRecorder(mod){
if(!mod||destroyed)return null;
if(!reproRecorderInst){
reproRecorderInst=mod.createReproRecorder();
reproRecorderInst.setDuration(reproDurationPref);
}
return reproRecorderInst;
}
function ensureReproRecorderSync(){
if(reproRecorderInst)return reproRecorderInst;
if(chunkLoader.hasModule("core/repro-recorder.js")){
return mountReproRecorder(chunkLoader.requireModule("core/repro-recorder.js"));
}
return null;
}
async function ensureReproRecorder(){
const ready=ensureReproRecorderSync();
if(ready)return ready;
if(reproRecorderPromise)return reproRecorderPromise;
reproRecorderPromise=chunkLoader
.loadModule("repro","core/repro-recorder.js")
.then((mod)=>mountReproRecorder(mod))
.finally(()=>{
reproRecorderPromise=null;
});
return reproRecorderPromise;
}
const reproRecorder={
isRecording:()=>Boolean(reproRecorderInst&&reproRecorderInst.isRecording()),
setDuration(ms){
reproDurationPref=clampReproDuration(ms);
if(reproRecorderInst)return reproRecorderInst.setDuration(reproDurationPref);
return reproDurationPref;
},
async start(opts){
reproCancelledWhileLoading=false;
const inst=await ensureReproRecorder();
if(!inst||reproCancelledWhileLoading||destroyed){
if(opts&&typeof opts.onStop==="function")opts.onStop(null,{cancelled:true});
return false;
}
return await inst.start(opts);
},
async stop(){
if(!reproRecorderInst)return null;
return await reproRecorderInst.stop();
},
async cancel(){
reproCancelledWhileLoading=true;
if(reproRecorderInst)await reproRecorderInst.cancel();
},
async enableTabClip(){
if(!reproRecorderInst)return false;
return await reproRecorderInst.enableTabClip();
},
destroy(){
reproCancelledWhileLoading=true;
if(reproRecorderInst){
reproRecorderInst.destroy();
reproRecorderInst=null;
}
},
};
function serializeReproIfLoaded(repro){
if(!repro)return null;
if(chunkLoader.hasModule("core/repro-recorder.js")){
const mod=chunkLoader.requireModule("core/repro-recorder.js");
if(mod&&typeof mod.serializeReproForTransport==="function"){
return mod.serializeReproForTransport(repro);
}
}
return repro;
}
function mountReproCard(slot,repro,opts){
if(!slot||!repro)return;
const renderInto=(mod)=>{
if(!mod||!slot.isConnected||destroyed)return;
slot.replaceChildren(mod.buildReproCard(repro,opts));
};
if(chunkLoader.hasModule("ui/repro-card.js")){
renderInto(chunkLoader.requireModule("ui/repro-card.js"));
return;
}
void chunkLoader.loadModule("repro","ui/repro-card.js").then(renderInto);
}
let pageEnvInst=null;
let pageEnvPromise=null;
let desiredEnv={...DEFAULT_ENV_SIM};
let lastSchemeRulesMatched=0;
function mountPageEnv(mod){
if(!mod||destroyed)return null;
if(!pageEnvInst){
pageEnvInst=mod.createPageEnvController(document);
}
return pageEnvInst;
}
function ensurePageEnvSync(){
if(pageEnvInst)return pageEnvInst;
if(chunkLoader.hasModule("core/state-simulator.js")){
return mountPageEnv(chunkLoader.requireModule("core/state-simulator.js"));
}
return null;
}
function ensurePageEnv(){
const ready=ensurePageEnvSync();
if(ready)return Promise.resolve(ready);
if(pageEnvPromise)return pageEnvPromise;
pageEnvPromise=chunkLoader
.loadModule("style","core/state-simulator.js")
.then((mod)=>mountPageEnv(mod))
.finally(()=>{
pageEnvPromise=null;
});
return pageEnvPromise;
}
const pageEnv={
apply(nextEnv){
desiredEnv=normalizeEnvSim(nextEnv);
const ready=ensurePageEnvSync();
if(ready){
const res=ready.apply(desiredEnv);
lastSchemeRulesMatched=res.schemeRulesMatched;
return res;
}
if(!isEnvSimActive(desiredEnv)){
lastSchemeRulesMatched=0;
return{env:{...desiredEnv},schemeRulesMatched:0};
}
void ensurePageEnv().then((inst)=>{
if(!inst||destroyed)return;
const res=inst.apply(desiredEnv);
lastSchemeRulesMatched=res.schemeRulesMatched;
store.setState({
envSim:res.env,
envSchemeRules:res.schemeRulesMatched,
});
scheduleReflowScan();
});
return{env:{...desiredEnv},schemeRulesMatched:lastSchemeRulesMatched};
},
getState(){
return pageEnvInst?pageEnvInst.getState():{...desiredEnv};
},
getSchemeRulesMatched(){
return pageEnvInst?pageEnvInst.getSchemeRulesMatched():lastSchemeRulesMatched;
},
scanReflow(){
const ready=ensurePageEnvSync();
if(ready)return ready.scanReflow();
if(isEnvSimActive(desiredEnv)||store.getState().viewportWidth){
void ensurePageEnv().then((inst)=>{
if(!inst||destroyed)return;
const st=store.getState();
if(isEnvSimActive(st.envSim)||st.viewportWidth){
store.setState({envReflow:inst.scanReflow()});
}
});
}
return{horizontalOverflowPx:0,clippedCount:0,clipped:[]};
},
reset(){
return this.apply(DEFAULT_ENV_SIM);
},
destroy(){
desiredEnv={...DEFAULT_ENV_SIM};
lastSchemeRulesMatched=0;
if(pageEnvInst){
pageEnvInst.destroy();
pageEnvInst=null;
}
},
};
const errorMonitor=createPassiveErrorMonitor({windowMs:DEFAULT_ERROR_WINDOW_MS});
let pendingClickErrors=null;
let reflowScanRaf=0;
let pendingReproContext=null;
function snapshotClickErrors(){
pendingClickErrors=
store.getState().settings.autoCaptureErrors!==false
?errorMonitor.getRecentErrors()
:[];
}
const toasts=createToastManager(root);
const reticle=createReticle(root);
function syncTheme(){
root.dataset.theme=store.getState().settings.theme;
}
function persistSettings(patch){
const next=store.updateSettings(patch);
syncTheme();
bridge.send("settings.update",{
...next,
toolbarDock:`dock-${next.dock}`,
drawDock:`dock-${next.drawDock}`,
theme:next.theme==="hc"?"contrast":next.theme,
tourDone:Boolean(next.tourSeen),
});
}
function getCaptureOptions(overrides={}){
const st=store.getState().settings;
const timeoutSec=Number.isFinite(Number(st.captureTimeout))?Number(st.captureTimeout):12;
return{
apiBase:cfg.apiBase||"",
preset:st.capturePreset||"balanced",
padding:Number.isFinite(Number(st.cropPad))?Number(st.cropPad):72,
timeoutMs:timeoutSec>0?timeoutSec*1000:0,
...overrides,
};
}
function extractTargetTag(target,fallbackLabel=""){
if(target&&typeof target.tagName==="string"&&target.tagName.trim()!==""){
return target.tagName.trim().toLowerCase();
}
const raw=typeof fallbackLabel==="string"?fallbackLabel.trim():"";
const match=/^<?([a-zA-Z][a-zA-Z0-9-]*)/.exec(raw);
return match?match[1].toLowerCase():"";
}
function buildPinViewportRect(targets,padding){
const r=computeElementGroupRect(targets);
if(!r)return null;
return{
x:Math.round(r.left),
y:Math.round(r.top),
w:Math.max(1,Math.round(r.width)),
h:Math.max(1,Math.round(r.height)),
padding:Number.isFinite(Number(padding))?Math.round(Number(padding)):72,
};
}
async function persistAnnotations(pinsOverride,{cleared=false,viewportShot=null,deferShotEnrich=false,_isDeltaRetry=false}={}){
const seq=++persistSeq;
const pins=pinsOverride||store.getState().pins;
const shotsEnabled=store.getState().settings.screenshot!==false;
const activeViewportShot=resolveViewportShotForPins(pins,{
shotsEnabled,
explicitViewportShot:viewportShot,
});
const sentIds=[];
const rawPayload={
pageUrl:cfg.pageUrl||window.location.href,
pageTitle:typeof document.title==="string"?document.title:"",
screenshot:activeViewportShot,
viewport:captureViewport(),
cleared:cleared&&pins.length===0,
deferShotEnrich:Boolean(deferShotEnrich),
annotations:pins.map((p)=>{
if(p&&p.id)sentIds.push(p.id);
const shotData=p.screenshot||null;
const pastedData=p.pastedShot||(p.attachment&&p.attachment!==shotData?p.attachment:null);
const safeSelector=typeof p.selector==="string"?p.selector:"";
return{
id:p.id,
index:p.index,
kind:p.kind,
tag:typeof p.tag==="string"?p.tag:"",
selector:safeSelector,
selectors:Array.isArray(p.selectors)&&p.selectors.length?p.selectors:safeSelector?[safeSelector]:[],
label:p.label,
component:p.component,
source:p.source||null,
sources:Array.isArray(p.sources)?p.sources:undefined,
pseudo:p.pseudo,
comment:p.comment,
changes:p.changes,
fixes:Array.isArray(p.fixes)&&p.fixes.length?p.fixes:undefined,
edits:p.edits,
resolved:Boolean(p.resolved),
relX:p.relX,
relY:p.relY,
pageX:p.pageX,
pageY:p.pageY,
rect:p.rect||null,
shot:shotData,
afterShot:p.afterShot||null,
pastedShot:pastedData,
repro:p.repro?serializeReproIfLoaded(p.repro):null,
reference:p.reference?serializeReferenceForTransport(p.reference):null,
simState:p.simState?serializeSimStateForTransport(p.simState):null,
viewportWidth:Number.isFinite(Number(p.viewportWidth))&&Number(p.viewportWidth)>0?Math.round(Number(p.viewportWidth)):null,
responsive:p.responsive||null,
utilityDiff:p.utilityDiff||null,
domContext:p.domContext||null,
recentErrors:Array.isArray(p.recentErrors)&&p.recentErrors.length?p.recentErrors:undefined,
stepNotes:Array.isArray(p.stepNotes)&&p.stepNotes.length?p.stepNotes:undefined,
redactionCount:p.redactionCount>0?p.redactionCount:undefined,
createdAt:p.createdAt,
};
}),
};
const{payload}=mediaSync.encodePayload(rawPayload);
const res=await bridge.send("annotations.submit",payload);
if(res&&res.ok!==false){
const syncOutcome=mediaSync.reconcileResponse(res);
if(syncOutcome.needsRetry&&!_isDeltaRetry&&seq===persistSeq&&!destroyed){
return persistAnnotations(pinsOverride,{
cleared,
viewportShot,
deferShotEnrich,
_isDeltaRetry:true,
});
}
for(const id of sentIds)syncedPinIds.add(id);
}
return res;
}
function nextPinIndex(){
let max=0;
for(const p of store.getState().pins){
if(p.kind==="draw")continue;
max=Math.max(max,p.index||0);
}
return max+1;
}
async function saveBaselineSnapshot(target,meta,shot){
if(!shot||!shot.dataUrl)return null;
const selector=meta?.selector||(target?cssPath(target):"");
if(!selector||selector==="canvas:drawing")return null;
baselineSavedInSession=true;
const record=await baselineStore.save({
pinId:meta?.pinId||meta?.id||"",
pinIndex:Number.isFinite(meta?.pinIndex??meta?.index)?Number(meta?.pinIndex??meta?.index):null,
pageKey:currentPageKey,
selector,
label:meta?.label||(target?quickLabel(target):selector),
component:meta?.component||meta?.source?.component||"",
source:meta?.source||null,
comment:meta?.comment||"",
dataUrl:shot.dataUrl,
thumbUrl:shot.thumbUrl||shot.dataUrl,
width:shot.width,
height:shot.height,
offsetX:shot.offsetX,
offsetY:shot.offsetY,
elWidth:shot.elWidth,
elHeight:shot.elHeight,
viewport:captureViewport(),
});
if(record){
store.upsertBaseline(record);
}
return record;
}
function primePreEditBaseline(target){
pendingStyleBaselineTarget=target||null;
if(!target||store.getState().settings.screenshot===false){
pendingStyleBaselinePromise=null;
return;
}
pendingStyleBaselinePromise=captureElementCrop(
target,
getCaptureOptions({timeoutMs:1400,nativeOnly:true})
).catch(()=>null);
}
async function addPinFromDraft(draft){
const id=`pin_${Date.now()}_${pinSeq++}`;
const index=nextPinIndex();
const shotsEnabled=store.getState().settings.screenshot!==false;
const capOpts=getCaptureOptions();
const captureTargets=
Array.isArray(draft.groupElements)&&draft.groupElements.length>0
?draft.groupElements
:draft.target
?[draft.target]
:[];
const pinRect=captureTargets.length>0?buildPinViewportRect(captureTargets,capOpts.padding):null;
const resolvedSelector=
typeof draft.selector==="string"&&draft.selector.trim()!==""
?draft.selector.trim()
:draft.target
?cssPath(draft.target)
:"";
const resolvedLabel=
typeof draft.label==="string"&&draft.label.trim()!==""
?draft.label.trim()
:draft.target
?quickLabel(draft.target)
:resolvedSelector;
const resolvedTag=
typeof draft.tag==="string"&&draft.tag.trim()!==""
?draft.tag.trim().toLowerCase()
:extractTargetTag(draft.target,resolvedLabel||resolvedSelector);
const resolvedSource=
draft.source!==undefined
?draft.source
:draft.target
?inspectElementSource(draft.target,{fresh:true})
:null;
const initialPastedShot=
draft.pastedShot||(draft.kind!=="draw"?draft.attachment||null:null);
const initialDrawShot=
draft.kind==="draw"?(draft.screenshot||draft.attachment||null):(draft.screenshot||null);
const initialBaselineUrl=
draft.kind!=="draw"&&draft.baselineShot&&draft.baselineShot.dataUrl
?draft.baselineShot.dataUrl
:null;
const stSettings=store.getState().settings;
const smartBudgetOn=stSettings.smartContextBudget!==false;
const autoErrorsOn=stSettings.autoCaptureErrors!==false;
const resolvedDomContext=
draft.domContext!==undefined
?draft.domContext
:draft.kind!=="draw"&&draft.target&&draft.target.nodeType===1
?extractSmartDomContext(draft.target,{smartContextBudget:smartBudgetOn})
:null;
const resolvedRecentErrors=Array.isArray(draft.recentErrors)
?draft.recentErrors
:autoErrorsOn
?mergeRecentErrors(pendingClickErrors||[],errorMonitor.getRecentErrors())
:[];
pendingClickErrors=null;
const pin={
id,
index,
kind:draft.kind||"comment",
tag:resolvedTag,
selector:resolvedSelector,
selectors:
Array.isArray(draft.selectors)&&draft.selectors.length>0
?draft.selectors.filter((s)=>typeof s==="string"&&s!=="")
:resolvedSelector
?[resolvedSelector]
:[],
label:resolvedLabel,
component:draft.component||resolvedSource?.component||null,
source:resolvedSource||null,
sources:Array.isArray(draft.sources)?draft.sources:undefined,
pseudo:draft.pseudo||"",
comment:draft.comment||"",
changes:draft.changes||[],
fixes:Array.isArray(draft.fixes)?draft.fixes:[],
edits:draft.edits||{},
attachment:initialPastedShot||initialDrawShot||null,
pastedShot:initialPastedShot||null,
thumb:draft.thumb||draft.pastedThumb||draft.baselineShot?.thumbUrl||null,
screenshot:initialDrawShot||initialBaselineUrl||null,
afterShot:draft.afterShot||null,
rect:pinRect,
repro:draft.repro||null,
reference:draft.reference||null,
domContext:resolvedDomContext,
recentErrors:resolvedRecentErrors,
stepNotes:Array.isArray(draft.stepNotes)?draft.stepNotes:[],
redactionCount:Number.isFinite(draft.redactionCount)?draft.redactionCount:0,
simState:
draft.simState!==undefined
?draft.simState
:buildPinSimState({
envSim:store.getState().envSim,
reflow:store.getState().envReflow,
}),
viewportWidth:
Number.isFinite(Number(draft.viewportWidth))&&Number(draft.viewportWidth)>0
?Math.round(Number(draft.viewportWidth))
:Number.isFinite(Number(store.getState().viewportWidth))&&Number(store.getState().viewportWidth)>0
?Math.round(Number(store.getState().viewportWidth))
:null,
responsive:draft.responsive||null,
utilityDiff:draft.utilityDiff||null,
resolved:false,
relX:draft.relX??0.92,
relY:draft.relY??0.14,
pageX:draft.pageX??0,
pageY:draft.pageY??0,
createdAt:new Date().toISOString(),
};
inFlightPinIds.add(id);
try{
if(draft.target&&draft.target.nodeType===1){
pinsLayer.registerTarget(id,resolvedSelector,draft.target);
}
store.upsertPin(pin);
ensureDeliveredPoll();
if(!draft.silentToast){
toasts.show(t("pinSaved","Pin #{n} sent to agent",{n:index}));
}
const needsAsyncCrop=shotsEnabled&&pin.kind!=="draw"&&captureTargets.length>0;
if(!needsAsyncCrop){
await persistAnnotations(undefined,{
viewportShot:pin.kind==="draw"&&initialDrawShot?initialDrawShot:null,
});
return store.getState().pins.find((p)=>p.id===id)||pin;
}
const initialSyncPromise=persistAnnotations(undefined,{deferShotEnrich:true}).catch(()=>null);
const capturedShot=await captureElementCrop(captureTargets,capOpts).catch(()=>null);
await initialSyncPromise;
const stillPresent=store.getState().pins.some((p)=>p.id===id);
if(stillPresent&&capturedShot&&capturedShot.dataUrl){
const hasBaselineBefore=Boolean(draft.baselineShot&&draft.baselineShot.dataUrl);
const shotPatch=hasBaselineBefore
?{
screenshot:draft.baselineShot.dataUrl,
afterShot:capturedShot.dataUrl,
thumb:capturedShot.thumbUrl||draft.baselineShot.thumbUrl||pin.thumb,
rect:capturedShot.viewportRect||pinRect,
}
:{
screenshot:capturedShot.dataUrl,
thumb:capturedShot.thumbUrl||pin.thumb,
rect:capturedShot.viewportRect||pinRect,
};
store.updatePin(id,shotPatch);
}
const baselineShot=draft.baselineShot||capturedShot;
if(baselineShot&&draft.target){
void saveBaselineSnapshot(draft.target,pin,baselineShot);
}
if(store.getState().pins.some((p)=>p.id===id)){
await persistAnnotations(undefined,{viewportShot:null});
}
return store.getState().pins.find((p)=>p.id===id)||pin;
}finally{
inFlightPinIds.delete(id);
}
}
function scheduleReflowScan(){
if(reflowScanRaf)cancelAnimationFrame(reflowScanRaf);
reflowScanRaf=requestAnimationFrame(()=>{
reflowScanRaf=0;
const st=store.getState();
if(isEnvSimActive(st.envSim)||st.viewportWidth){
store.setState({envReflow:pageEnv.scanReflow()});
}else if(st.envReflow.clippedCount>0||st.envReflow.horizontalOverflowPx>0){
store.setState({envReflow:{horizontalOverflowPx:0,clippedCount:0,clipped:[]}});
}
});
}
function applyEnvSim(patch){
const prev=store.getState().envSim||DEFAULT_ENV_SIM;
const next={...prev,...(patch&&typeof patch==="object"?patch:{})};
const result=pageEnv.apply(next);
store.setState({
envSim:result.env,
envSchemeRules:result.schemeRulesMatched,
});
scheduleReflowScan();
return result;
}
function applyViewportWidth(width){
store.setState({viewportWidth:width});
if(width){
host.setAttribute("data-lr-viewport",String(width));
document.documentElement.style.maxWidth=`${width}px`;
document.documentElement.style.marginInline="auto";
document.documentElement.style.boxShadow="0 0 0 1px rgba(225, 29, 46, 0.35)";
}else{
host.removeAttribute("data-lr-viewport");
document.documentElement.style.maxWidth="";
document.documentElement.style.marginInline="";
document.documentElement.style.boxShadow="";
}
scheduleReflowScan();
if(styleInspectorInst&&typeof styleInspectorInst.refreshContext==="function"){
styleInspectorInst.refreshContext();
}
}
const composer=createComposer(root,{
t,
lang:()=>t.getLang(),
mountReproCard,
getSimState:()=>
buildPinSimState({
envSim:store.getState().envSim,
reflow:store.getState().envReflow,
}),
onSubmit:async(payload)=>{
store.setState({mode:"idle",groupSelection:[],pendingRepro:null});
reticle.renderGroupSelection([]);
reticle.hide();
await addPinFromDraft(payload);
},
onCancel:()=>{
pendingClickErrors=null;
reticle.hide();
},
onRecordRepro:(ctx)=>{
void actions.startReproRecording({composerContext:ctx,anchorTarget:ctx?.target||null});
},
onCopyTrace:()=>{
toasts.show(t("reproCopied","Micro-repro timeline copied"));
},
onHighlightSelector:(sel)=>{
const node=locate(sel);
if(node)reticle.showHover(node,{rulerOn:true});
},
onClearHighlight:()=>{
reticle.hide();
},
});
let styleInspectorInst=null;
let styleInspectorPromise=null;
let styleInspectorPendingTarget=null;
function mountStyleInspector(mod){
if(!mod||destroyed)return null;
if(!styleInspectorInst){
styleInspectorInst=mod.createStyleInspector(root,{
t,
onToast:(msg)=>toasts.show(msg),
getEnvSim:()=>store.getState().envSim,
getViewportWidth:()=>store.getState().viewportWidth,
onUpdateEnvSim:(patch)=>applyEnvSim(patch),
onLayoutOverlay:(target,enabled)=>{
if(enabled&&target){
return reticle.showLayoutOverlay(target);
}
reticle.clearLayoutOverlay();
return false;
},
onConfirm:async(payload)=>{
store.setState({mode:"idle"});
reticle.clearLayoutOverlay();
reticle.hide();
let baselineShot=null;
if(pendingStyleBaselineTarget===payload.target&&pendingStyleBaselinePromise){
baselineShot=await Promise.race([
pendingStyleBaselinePromise,
new Promise((resolve)=>setTimeout(()=>resolve(null),350)),
]);
}
pendingStyleBaselinePromise=null;
pendingStyleBaselineTarget=null;
await addPinFromDraft({...payload,baselineShot});
},
onCancel:()=>{
pendingClickErrors=null;
pendingStyleBaselinePromise=null;
pendingStyleBaselineTarget=null;
reticle.clearLayoutOverlay();
reticle.hide();
},
});
}
return styleInspectorInst;
}
function ensureStyleInspectorSync(){
if(styleInspectorInst)return styleInspectorInst;
if(chunkLoader.hasModule("ui/style-inspector.js")){
return mountStyleInspector(chunkLoader.requireModule("ui/style-inspector.js"));
}
return null;
}
function ensureStyleInspector(){
const ready=ensureStyleInspectorSync();
if(ready)return Promise.resolve(ready);
if(styleInspectorPromise)return styleInspectorPromise;
styleInspectorPromise=chunkLoader
.loadModule("style","ui/style-inspector.js")
.then((mod)=>mountStyleInspector(mod))
.finally(()=>{
styleInspectorPromise=null;
});
return styleInspectorPromise;
}
const styleInspector={
preload(){
void ensureStyleInspector();
},
open(target){
if(!target)return;
const ready=ensureStyleInspectorSync();
if(ready){
ready.open(target);
return;
}
styleInspectorPendingTarget=target;
void ensureStyleInspector().then((inst)=>{
const pending=styleInspectorPendingTarget;
styleInspectorPendingTarget=null;
if(!inst||destroyed)return;
if(pending&&pending.isConnected&&store.getState().mode==="adjust"&&!store.getState().minimized){
inst.open(pending);
}
});
},
close(revert){
styleInspectorPendingTarget=null;
if(styleInspectorInst)styleInspectorInst.close(revert);
},
isOpen:()=>Boolean(styleInspectorInst&&styleInspectorInst.isOpen()),
};
const liveFixReverts=new Map();
function previewAuditFix(target,finding){
if(!target||!finding||!finding.fix)return()=>{};
return applyAuditFixLive(target,finding.fix).revert;
}
async function commitAuditFix(target,finding){
if(!target||!finding||!finding.fix)return null;
const preFixShot=
store.getState().settings.screenshot!==false
?await captureElementCrop(target,getCaptureOptions()).catch(()=>null)
:null;
const applied=applyAuditFixLive(target,finding.fix);
const{prop,after,summary}=finding.fix;
reticle.hide();
if(typeof target.scrollIntoView==="function"){
target.scrollIntoView({behavior:"smooth",block:"center"});
}
reticle.pulseElement(target,"fix");
setTimeout(()=>reticle.pulseElement(target,"fix"),300);
const rect=target.getBoundingClientRect();
const fixSource=inspectElementSource(target,{fresh:true});
const pin=await addPinFromDraft({
kind:"style",
tag:extractTargetTag(target,quickLabel(target)),
target,
selector:cssPath(target),
label:quickLabel(target),
component:fixSource?.component||null,
source:fixSource,
comment:t("auditLiveFixComment","A11y live fix ({check}): {detail}",{
check:finding.check||prop,
detail:summary||`${prop} → ${after}`,
}),
changes:applied.changes,
fixes:[
{
check:String(finding.check||prop||"a11y"),
prop:typeof prop==="string"?prop:"",
before:String(applied.changes?.[0]?.before??""),
after:String(after??""),
},
],
edits:applied.edits,
baselineShot:preFixShot,
silentToast:true,
relX:0.92,
relY:0.14,
pageX:Math.round(rect.right+(window.scrollX||0)),
pageY:Math.round(rect.top+(window.scrollY||0)),
});
if(pin&&pin.id){
liveFixReverts.set(pin.id,{target,fix:finding.fix,revert:applied.revert});
toasts.show(t("liveFixApplied","Live fix applied ({prop}) · Pin #{n}",{prop,n:pin.index}),{
actionLabel:t("undo","Undo"),
action:()=>{
applied.revert();
liveFixReverts.delete(pin.id);
store.removePin(pin.id);
persistAnnotations(undefined,{cleared:true});
if(store.getState().mode==="audit")auditDrawer.runScan();
},
});
}
return pin;
}
const actions={
toggleMode(nextMode){
composer.close();
styleInspector.close(true);
pinInspector.close();
visualDiff.close();
const cur=store.getState().mode;
const mode=cur===nextMode?"idle":nextMode;
if(mode==="audit"){
ensureAuditDrawerSync();
}else if(mode==="draw"){
ensureDrawStudioSync();
}
store.setState({
mode,
selectedPinId:null,
spotlightPinId:null,
activeDiffId:null,
viewportMenuOpen:false,
moreMenuOpen:false,
ledgerOpen:mode==="audit"?false:store.getState().ledgerOpen,
groupSelection:[],
});
reticle.renderGroupSelection([]);
reticle.hide();
if(mode==="adjust"){
styleInspector.preload();
}
},
exitMode(){
if(reproRecorder.isRecording()){
void actions.cancelReproRecording();
return;
}
const prevPending=store.getState().pendingRepro;
if(prevPending)releaseReproMedia(prevPending);
composer.close();
styleInspector.close(true);
pinInspector.close();
visualDiff.close();
store.setState({
mode:"idle",
rulerOn:false,
selectedPinId:null,
spotlightPinId:null,
activeDiffId:null,
viewportMenuOpen:false,
moreMenuOpen:false,
groupSelection:[],
pendingRepro:null,
});
reticle.renderGroupSelection([]);
reticle.hide();
},
async startReproRecording(options={}){
if(reproRecorder.isRecording())return false;
composer.close();
styleInspector.close(true);
pinInspector.close();
visualDiff.close();
reticle.hide();
const prevPending=store.getState().pendingRepro;
if(prevPending)releaseReproMedia(prevPending);
const durationMs=clampReproDuration(options.maxDurationMs??store.getState().reproDurationMs??DEFAULT_REPRO_MS);
pendingReproContext={
pinId:options.pinId||null,
composerContext:options.composerContext||null,
};
store.setState({
mode:"idle",
rulerOn:false,
selectedPinId:null,
spotlightPinId:null,
activeDiffId:null,
viewportMenuOpen:false,
moreMenuOpen:false,
ledgerOpen:false,
pendingRepro:null,
reproRecording:true,
reproDurationMs:durationMs,
reproElapsedMs:0,
reproCounts:{interactions:0,errors:0,failedNet:0,hasTabClip:false},
});
await reproRecorder.start({
maxDurationMs:durationMs,
apiBase:cfg.apiBase||"",
captureTabClip:Boolean(options.captureTabClip),
anchorTarget:options.anchorTarget||null,
onTick:(live)=>{
store.setState({
reproElapsedMs:live.elapsedMs,
reproDurationMs:live.maxDurationMs,
reproCounts:{
interactions:live.interactions,
errors:live.errors,
failedNet:live.failedNet,
hasTabClip:live.hasTabClip,
},
});
},
onStop:(repro,meta={})=>{
const ctx=pendingReproContext;
pendingReproContext=null;
store.setState({
reproRecording:false,
reproElapsedMs:0,
});
if(meta.cancelled||!repro)return;
const durSec=((repro.durationMs||0)/1000).toFixed(1);
const s=repro.summary||{};
const summaryMsg=t("reproCapturedToast","Captured {s}s repro · {act} actions, {err} err, {net} 4xx/5xx",{
s:durSec,
act:s.interactions||0,
err:s.consoleErrors||0,
net:s.failedRequests||0,
});
if(ctx&&ctx.pinId){
const existing=store.getState().pins.find((p)=>p.id===ctx.pinId);
if(existing){
if(existing.repro)releaseReproMedia(existing.repro);
store.updatePin(ctx.pinId,{repro});
void persistAnnotations();
toasts.show(summaryMsg);
actions.selectPin(ctx.pinId);
return;
}
}
if(ctx&&ctx.composerContext&&ctx.composerContext.target&&ctx.composerContext.target.isConnected){
toasts.show(summaryMsg);
composer.open({
target:ctx.composerContext.target,
groupElements:ctx.composerContext.groupElements||[],
clickPoint:ctx.composerContext.clickPoint,
draftComment:ctx.composerContext.draftComment||"",
repro,
});
return;
}
const inferredTarget=
meta.targetElement&&meta.targetElement.isConnected
?meta.targetElement
:repro.summary?.primaryTarget?.selector
?locate(repro.summary.primaryTarget.selector)
:null;
if(inferredTarget&&inferredTarget.isConnected){
toasts.show(summaryMsg);
reticle.pulseElement(inferredTarget);
composer.open({target:inferredTarget,repro});
}else{
store.setState({mode:"repro-pick",pendingRepro:repro});
toasts.show(t("reproPickTargetToast","{summary} — click any element to attach",{summary:summaryMsg}));
}
},
});
return true;
},
async stopReproRecording(){
if(!reproRecorder.isRecording())return null;
return await reproRecorder.stop();
},
async cancelReproRecording(){
pendingReproContext=null;
if(reproRecorder.isRecording()){
await reproRecorder.cancel();
}
store.setState({
reproRecording:false,
reproElapsedMs:0,
});
toasts.show(t("reproCancelledToast","Micro-repro cancelled"));
},
setReproDuration(ms){
const next=reproRecorder.setDuration(ms);
store.setState({reproDurationMs:next});
return next;
},
async enableReproTabClip(){
if(!reproRecorder.isRecording())return false;
const ok=await reproRecorder.enableTabClip();
if(ok){
toasts.show(t("reproClipStartedToast","Tab video clip recording active"));
}else{
toasts.show(t("reproClipFallbackToast","Tab video skipped · capturing interaction trace & keyframes"));
}
return ok;
},
removePinRepro(id){
const existing=store.getState().pins.find((p)=>p.id===id);
if(!existing||!existing.repro)return;
releaseReproMedia(existing.repro);
store.updatePin(id,{repro:null});
void persistAnnotations();
},
toggleRuler(){
const next=!store.getState().rulerOn;
store.setState({rulerOn:next});
if(!next)reticle.hide();
},
toggleLedger(){
const st=store.getState();
const next=!st.ledgerOpen;
store.setState({
ledgerOpen:next,
mode:next&&st.mode==="audit"?"idle":st.mode,
});
},
togglePinsHidden(){
store.setState({pinsHidden:!store.getState().pinsHidden});
},
setMinimized(val){
if(val){
composer.close();
styleInspector.close(true);
pinInspector.close();
visualDiff.close();
reticle.hide();
}
store.setState({
minimized:Boolean(val),
viewportMenuOpen:false,
moreMenuOpen:false,
activeDiffId:val?null:store.getState().activeDiffId,
});
},
setDock(dock){
persistSettings({dock});
},
setDrawDock(drawDock){
persistSettings({drawDock});
},
setViewport(width){
applyViewportWidth(width);
},
toggleEnvMenu(){
const next=!store.getState().viewportMenuOpen;
store.setState({viewportMenuOpen:next,moreMenuOpen:false});
if(next)scheduleReflowScan();
},
toggleMoreMenu(){
const next=!store.getState().moreMenuOpen;
store.setState({moreMenuOpen:next,viewportMenuOpen:false});
},
updateEnvSim(patch){
applyEnvSim(patch);
},
resetAllSimulations(){
applyViewportWidth(null);
applyEnvSim(DEFAULT_ENV_SIM);
toasts.show(t("simResetToast","Page state simulations reset"));
},
cycleTheme(){
const cur=store.getState().settings.theme;
const next=THEMES[(THEMES.indexOf(cur)+1)%THEMES.length];
persistSettings({theme:next});
const names={
dark:t("themeNameDark","Obsidian Studio"),
light:t("themeNameLight","Alabaster Paper"),
hc:t("themeNameHc","High Contrast AAA"),
};
toasts.show(t("themeChanged","Theme: {name}",{name:names[next]}));
},
confirmGroup(){
const list=store.getState().groupSelection;
if(list.length<2)return;
snapshotClickErrors();
composer.open({target:list[0],groupElements:list});
},
selectPin(id){
composer.close();
styleInspector.close(true);
store.setState({selectedPinId:id});
pinInspector.open(id);
},
jumpToPin(id){
const pin=store.getState().pins.find((p)=>p.id===id);
if(!pin)return;
const target=pin.selector?locate(pin.selector):null;
if(target){
target.scrollIntoView({behavior:"smooth",block:"center"});
reticle.pulseElement(target);
}
actions.selectPin(id);
},
reanchorPin(id,patch){
if(!patch||typeof patch!=="object")return;
const{target,...cleanPatch}=patch;
if(target&&target.nodeType===1){
pinsLayer.registerTarget(id,cleanPatch.selector||"",target);
}
store.updatePin(id,cleanPatch);
persistAnnotations();
},
updatePinComment(id,comment){
store.updatePin(id,{comment});
persistAnnotations();
},
toggleResolvePin(id){
const pin=store.getState().pins.find((p)=>p.id===id);
if(!pin)return;
store.updatePin(id,{resolved:!pin.resolved});
persistAnnotations();
},
toggleSpotlight(id){
const cur=store.getState().spotlightPinId;
store.setState({spotlightPinId:cur===id?null:id});
},
duplicatePin(id){
const orig=store.getState().pins.find((p)=>p.id===id);
if(!orig)return;
const nextIndex=nextPinIndex();
const copy={
...JSON.parse(JSON.stringify(orig)),
id:`pin_${Date.now()}_${pinSeq++}`,
index:nextIndex,
relX:Math.min(0.96,(orig.relX??0.9)+0.04),
relY:Math.min(0.94,(orig.relY??0.14)+0.04),
createdAt:new Date().toISOString(),
};
store.upsertPin(copy);
persistAnnotations();
toasts.show(t("duplicatedPinToast","Duplicated as Pin #{n}",{n:nextIndex}));
},
deletePin(id){
const removed=store.removePin(id);
if(!removed)return;
const liveEntry=liveFixReverts.get(id);
if(liveEntry){
liveEntry.revert();
liveFixReverts.delete(id);
if(store.getState().mode==="audit")auditDrawer.runScan();
}
persistAnnotations(undefined,{cleared:true});
toasts.show(t("deletedPinToast","Deleted Pin #{n}",{n:removed.pin.index||""}),{
actionLabel:t("undo","Undo"),
action:()=>{
if(liveEntry&&liveEntry.target&&liveEntry.fix){
const reapplied=applyAuditFixLive(liveEntry.target,liveEntry.fix);
liveFixReverts.set(id,{target:liveEntry.target,fix:liveEntry.fix,revert:reapplied.revert});
}
store.restorePin(removed.pin,removed.index);
persistAnnotations();
if(store.getState().mode==="audit")auditDrawer.runScan();
},
});
},
openStyleWorkbench(target){
composer.close();
pinInspector.close();
visualDiff.close();
reticle.hide();
store.setState({mode:"adjust",selectedPinId:null,activeDiffId:null});
snapshotClickErrors();
primePreEditBaseline(target);
styleInspector.open(target);
},
openComposerForTarget(target){
if(!target)return;
styleInspector.close(true);
pinInspector.close();
visualDiff.close();
reticle.hide();
store.setState({mode:"comment",selectedPinId:null,activeDiffId:null});
snapshotClickErrors();
composer.open({target});
},
openVisualDiff(idOrBaseline,options={}){
const st=store.getState();
const list=st.baselines||[];
let baseline=null;
if(idOrBaseline&&typeof idOrBaseline==="object"&&idOrBaseline.dataUrl){
baseline=idOrBaseline;
}else if(typeof idOrBaseline==="string"&&idOrBaseline){
baseline=
list.find((b)=>b.id===idOrBaseline||b.pinId===idOrBaseline||b.selector===idOrBaseline)||
null;
}else{
baseline=list.find((b)=>b.selector&&locate(b.selector))||list[0]||null;
}
if(!baseline){
toasts.show(t("diffNoBaselines","No saved baselines on this page yet"));
return false;
}
composer.close();
styleInspector.close(true);
pinInspector.close();
reticle.hide();
const opened=visualDiff.open(baseline,options);
store.setState({
mode:"idle",
selectedPinId:null,
spotlightPinId:null,
activeDiffId:opened?baseline.id:null,
});
return opened;
},
closeVisualDiff(){
visualDiff.close();
store.setState({activeDiffId:null});
},
toggleVisualDiff(){
const st=store.getState();
if(visualDiff.isOpen()){
actions.closeVisualDiff();
return;
}
const list=st.baselines||[];
if(list.length===0){
toasts.show(t("diffNoBaselines","No saved baselines on this page yet"));
return;
}
const match=list.find((b)=>b.selector&&locate(b.selector))||list[0];
actions.openVisualDiff(match.id);
},
async acceptBaseline(id){
const st=store.getState();
const baseline=(st.baselines||[]).find((b)=>b.id===id||b.pinId===id);
if(!baseline)return false;
visualDiff.close();
store.removeBaseline(baseline.id);
await baselineStore.remove(baseline.id);
if(baseline.pinId){
const pin=store.getState().pins.find((p)=>p.id===baseline.pinId);
if(pin&&!pin.resolved){
store.updatePin(pin.id,{resolved:true});
void persistAnnotations();
}
}
toasts.show(t("diffAcceptedToast","Fix verified · baseline cleared"));
return true;
},
async deleteBaseline(id){
if(!id)return false;
if(store.getState().activeDiffId===id){
visualDiff.close();
}
store.removeBaseline(id);
await baselineStore.remove(id);
return true;
},
async captureBaseline(target,meta={}){
if(!target)return null;
const shot=await captureElementCrop(target,getCaptureOptions());
if(!shot)return null;
const src=inspectElementSource(target,{fresh:true});
const rec=await saveBaselineSnapshot(
target,
{
selector:cssPath(target),
label:quickLabel(target),
component:src?.component||"",
source:src,
...meta,
},
shot
);
if(rec){
toasts.show(t("baselineCapturedToast","Baseline snapshot saved"));
}
return rec;
},
toggleReferenceOverlay(){
referenceOverlay.toggle();
},
openReferenceOverlay(){
referenceOverlay.open();
},
loadReferenceDataUrl(dataUrl,options={}){
return referenceOverlay.loadFromDataUrl(dataUrl,options);
},
startReferenceSnapPick(){
composer.close();
styleInspector.close(true);
pinInspector.close();
visualDiff.close();
reticle.hide();
store.setState({mode:"reference-snap",selectedPinId:null,activeDiffId:null});
toasts.show(t("hintRefSnap","Click any element to align the reference overlay over it · Esc cancels"));
},
startReferenceDivergencePin(){
composer.close();
styleInspector.close(true);
pinInspector.close();
visualDiff.close();
reticle.hide();
store.setState({mode:"comment",selectedPinId:null,activeDiffId:null});
toasts.show(t("refAnnotateHint","Reference locked · Click any misaligned element to drop a pin"));
},
findBaselineForPin:(pin)=>findBaselineForPin(store.getState().baselines,pin),
highlightElement(target){
if(target)reticle.showHover(target,{rulerOn:true});
},
clearHighlight(){
reticle.hide();
},
pulseElement(target){
reticle.pulseElement(target);
},
previewAuditFix,
commitAuditFix,
mountReproCard,
prefetchChunk:(name)=>{
if(typeof name==="string"&&name){
void chunkLoader.prefetch(name);
}
},
toast:(msg,opts)=>toasts.show(msg,opts),
};
let pinInspectorInst=null;
let pinInspectorPromise=null;
let pendingPinOpenId=null;
function mountPinInspector(mod){
if(!mod||destroyed)return null;
if(!pinInspectorInst){
pinInspectorInst=mod.createPinInspector(root,{store,t,actions});
}
return pinInspectorInst;
}
function ensurePinInspectorSync(){
if(pinInspectorInst)return pinInspectorInst;
if(chunkLoader.hasModule("ui/pin-inspector.js")){
return mountPinInspector(chunkLoader.requireModule("ui/pin-inspector.js"));
}
return null;
}
function ensurePinInspector(){
const ready=ensurePinInspectorSync();
if(ready)return Promise.resolve(ready);
if(pinInspectorPromise)return pinInspectorPromise;
pinInspectorPromise=chunkLoader
.loadModule("pins","ui/pin-inspector.js")
.then((mod)=>mountPinInspector(mod))
.finally(()=>{
pinInspectorPromise=null;
});
return pinInspectorPromise;
}
const pinInspector={
open(pinId){
const ready=ensurePinInspectorSync();
if(ready){
pendingPinOpenId=null;
ready.open(pinId);
return;
}
pendingPinOpenId=pinId;
void ensurePinInspector().then((inst)=>{
if(!inst||destroyed)return;
const targetId=pendingPinOpenId;
pendingPinOpenId=null;
if(targetId&&store.getState().selectedPinId===targetId){
inst.open(targetId);
}
});
},
close(){
pendingPinOpenId=null;
if(pinInspectorInst)pinInspectorInst.close();
},
refresh(){
if(pinInspectorInst)pinInspectorInst.refresh();
},
isOpen(){
return Boolean(pinInspectorInst?.isOpen()||pendingPinOpenId);
},
};
const dock=createDock(root,{store,t,actions});
const pinsLayer=createPinsLayer(root,{store,t,actions});
let pinLedgerInst=null;
let pinLedgerPromise=null;
function mountPinLedger(mod){
if(!mod||destroyed)return null;
if(!pinLedgerInst){
pinLedgerInst=mod.createPinLedger(root,{store,t,actions});
}
return pinLedgerInst;
}
function ensurePinLedgerSync(){
if(pinLedgerInst)return pinLedgerInst;
if(chunkLoader.hasModule("ui/pin-ledger.js")){
return mountPinLedger(chunkLoader.requireModule("ui/pin-ledger.js"));
}
return null;
}
function ensurePinLedger(){
const ready=ensurePinLedgerSync();
if(ready)return Promise.resolve(ready);
if(pinLedgerPromise)return pinLedgerPromise;
pinLedgerPromise=chunkLoader
.loadModule("pins","ui/pin-ledger.js")
.then((mod)=>mountPinLedger(mod))
.finally(()=>{
pinLedgerPromise=null;
});
return pinLedgerPromise;
}
const unsubPinLedgerLazy=store.subscribe((st,changed)=>{
if(pinLedgerInst)return;
if((changed.includes("ledgerOpen")||changed.includes("minimized"))&&st.ledgerOpen&&!st.minimized){
void ensurePinLedger().then((inst)=>{
if(!inst||destroyed)return;
const cur=store.getState();
if(cur.ledgerOpen&&!cur.minimized){
inst.render();
}
});
}
});
const pinLedger={
render(){
const ready=ensurePinLedgerSync();
if(ready){
ready.render();
return;
}
const st=store.getState();
if(st.ledgerOpen&&!st.minimized){
void ensurePinLedger().then((inst)=>{
if(inst&&!destroyed)inst.render();
});
}
},
close(){
if(pinLedgerInst)pinLedgerInst.close();
},
destroy(){
unsubPinLedgerLazy();
if(pinLedgerInst){
pinLedgerInst.destroy();
pinLedgerInst=null;
}
},
};
let auditDrawerInst=null;
let auditDrawerPromise=null;
function mountAuditDrawer(mod){
if(!mod||destroyed)return null;
if(!auditDrawerInst){
auditDrawerInst=mod.createAuditDrawer(root,{store,t,actions});
}
return auditDrawerInst;
}
function ensureAuditDrawerSync(){
if(auditDrawerInst)return auditDrawerInst;
if(chunkLoader.hasModule("ui/audit-drawer.js")){
return mountAuditDrawer(chunkLoader.requireModule("ui/audit-drawer.js"));
}
return null;
}
function ensureAuditDrawer(){
const ready=ensureAuditDrawerSync();
if(ready)return Promise.resolve(ready);
if(auditDrawerPromise)return auditDrawerPromise;
auditDrawerPromise=chunkLoader
.loadModule("audit","ui/audit-drawer.js")
.then((mod)=>mountAuditDrawer(mod))
.finally(()=>{
auditDrawerPromise=null;
});
return auditDrawerPromise;
}
const unsubAuditLazy=store.subscribe((st,changed)=>{
if(auditDrawerInst)return;
if((changed.includes("mode")||changed.includes("minimized"))&&st.mode==="audit"&&!st.minimized){
void ensureAuditDrawer().then((inst)=>{
if(destroyed)return;
if(!inst){
if(store.getState().mode==="audit")store.setState({mode:"idle"});
return;
}
const cur=store.getState();
if(cur.mode==="audit"&&!cur.minimized){
inst.render();
inst.runScan();
}
});
}
});
const auditDrawer={
render(){
if(auditDrawerInst)auditDrawerInst.render();
},
runScan(){
if(auditDrawerInst){
auditDrawerInst.runScan();
return;
}
void ensureAuditDrawer().then((inst)=>{
if(!inst||destroyed)return;
if(store.getState().mode==="audit"&&!store.getState().minimized){
inst.render();
inst.runScan();
}
});
},
runBatchScan(){
if(auditDrawerInst){
auditDrawerInst.runBatchScan();
return;
}
void ensureAuditDrawer().then((inst)=>{
if(!inst||destroyed)return;
if(store.getState().mode==="audit"&&!store.getState().minimized){
inst.render();
inst.runBatchScan();
}
});
},
close(){
if(auditDrawerInst)auditDrawerInst.close();
},
destroy(){
unsubAuditLazy();
if(auditDrawerInst){
auditDrawerInst.destroy();
auditDrawerInst=null;
}
},
};
let visualDiffInst=null;
let visualDiffPromise=null;
let pendingDiffOpen=null;
function mountVisualDiff(mod){
if(!mod||destroyed)return null;
if(!visualDiffInst){
visualDiffInst=mod.createVisualDiff(root,{store,t,actions,apiBase:cfg.apiBase||""});
}
return visualDiffInst;
}
function ensureVisualDiffSync(){
if(visualDiffInst)return visualDiffInst;
if(chunkLoader.hasModule("ui/visual-diff.js")){
return mountVisualDiff(chunkLoader.requireModule("ui/visual-diff.js"));
}
return null;
}
function ensureVisualDiff(){
const ready=ensureVisualDiffSync();
if(ready)return Promise.resolve(ready);
if(visualDiffPromise)return visualDiffPromise;
visualDiffPromise=chunkLoader
.loadModule("diff","ui/visual-diff.js")
.then((mod)=>mountVisualDiff(mod))
.finally(()=>{
visualDiffPromise=null;
});
return visualDiffPromise;
}
const visualDiff={
open(baseline,options){
const ready=ensureVisualDiffSync();
if(ready)return ready.open(baseline,options);
pendingDiffOpen={baseline,options};
void ensureVisualDiff().then((inst)=>{
const req=pendingDiffOpen;
pendingDiffOpen=null;
if(destroyed||!req)return;
if(!inst){
store.setState({activeDiffId:null});
return;
}
const opened=inst.open(req.baseline,req.options);
if(!opened)store.setState({activeDiffId:null});
});
return true;
},
close(){
pendingDiffOpen=null;
if(visualDiffInst)visualDiffInst.close();
},
refresh(){
if(visualDiffInst)visualDiffInst.refresh();
},
isOpen:()=>Boolean((visualDiffInst&&visualDiffInst.isOpen())||pendingDiffOpen!==null),
destroy(){
pendingDiffOpen=null;
if(visualDiffInst){
visualDiffInst.destroy();
visualDiffInst=null;
}
},
};
let referenceOverlayInst=null;
let referenceOverlayPromise=null;
function mountReferenceOverlay(mod){
if(!mod||destroyed)return null;
if(!referenceOverlayInst){
referenceOverlayInst=mod.createReferenceOverlay(root,{
store,
t,
actions,
toasts,
pageUrl:()=>cfg.pageUrl||window.location.href,
});
}
return referenceOverlayInst;
}
function ensureReferenceOverlaySync(){
if(referenceOverlayInst)return referenceOverlayInst;
if(chunkLoader.hasModule("ui/reference-overlay.js")){
return mountReferenceOverlay(chunkLoader.requireModule("ui/reference-overlay.js"));
}
return null;
}
function ensureReferenceOverlay(){
const ready=ensureReferenceOverlaySync();
if(ready)return Promise.resolve(ready);
if(referenceOverlayPromise)return referenceOverlayPromise;
referenceOverlayPromise=chunkLoader
.loadModule("reference","ui/reference-overlay.js")
.then((mod)=>mountReferenceOverlay(mod))
.finally(()=>{
referenceOverlayPromise=null;
});
return referenceOverlayPromise;
}
const referenceOverlay={
async hydrate(){
try{
const hasSaved=await hasSavedReferenceForPage(cfg.pageUrl||window.location.href);
if(!hasSaved||destroyed)return;
const inst=await ensureReferenceOverlay();
if(inst&&!destroyed)await inst.hydrate();
}catch{
}
},
open(){
const ready=ensureReferenceOverlaySync();
if(ready){
ready.open();
return;
}
store.setState({referenceOpen:true});
void ensureReferenceOverlay().then((inst)=>{
if(destroyed)return;
if(!inst){
if(store.getState().referenceOpen)store.setState({referenceOpen:false});
return;
}
if(store.getState().referenceOpen)inst.open();
});
},
close(){
store.setState({referenceOpen:false});
if(referenceOverlayInst)referenceOverlayInst.close();
},
toggle(){
const ready=ensureReferenceOverlaySync();
if(ready){
ready.toggle();
return;
}
const next=!store.getState().referenceOpen;
store.setState({referenceOpen:next});
if(next){
void ensureReferenceOverlay().then((inst)=>{
if(destroyed)return;
if(!inst){
if(store.getState().referenceOpen)store.setState({referenceOpen:false});
return;
}
if(store.getState().referenceOpen)inst.open();
});
}
},
isOpen:()=>Boolean(referenceOverlayInst&&referenceOverlayInst.isOpen()),
hasReference:()=>Boolean(referenceOverlayInst&&referenceOverlayInst.hasReference()),
getReference:()=>(referenceOverlayInst?referenceOverlayInst.getReference():null),
getAnnotationMetaForElement:(targetEl)=>
referenceOverlayInst?referenceOverlayInst.getAnnotationMetaForElement(targetEl):null,
async loadFromFile(file){
const inst=await ensureReferenceOverlay();
return inst?inst.loadFromFile(file):null;
},
async loadFromDataUrl(dataUrl,options){
const inst=await ensureReferenceOverlay();
return inst?inst.loadFromDataUrl(dataUrl,options):null;
},
alignToElement(target,selector,mode){
if(referenceOverlayInst){
referenceOverlayInst.alignToElement(target,selector,mode);
return;
}
void ensureReferenceOverlay().then((inst)=>{
if(inst&&!destroyed)inst.alignToElement(target,selector,mode);
});
},
setLocked(locked){
if(referenceOverlayInst)referenceOverlayInst.setLocked(locked);
},
refresh(){
if(referenceOverlayInst)referenceOverlayInst.refresh();
},
destroy(){
if(referenceOverlayInst){
referenceOverlayInst.destroy();
referenceOverlayInst=null;
}
},
};
async function submitSketchAsAnnotation(sketch){
const redactions=Array.isArray(sketch.redactions)?sketch.redactions:[];
const stepNotes=Array.isArray(sketch.stepNotes)?sketch.stepNotes:[];
const redactionCount=Number.isFinite(sketch.redactionCount)?sketch.redactionCount:redactions.length;
const immediateShot=sketch.fallbackDataUrl||sketch.dataUrl||null;
const pin=await addPinFromDraft({
kind:"draw",
tag:"canvas",
label:t("drawTool","Draw"),
selector:"canvas:drawing",
component:"canvas",
comment:sketch.comment||"",
stepNotes,
redactionCount,
changes:[],
edits:{},
screenshot:immediateShot,
attachment:immediateShot,
thumb:null,
silentToast:true,
relX:0.92,
relY:0.14,
pageX:Math.round((sketch.width||window.innerWidth)*0.92),
pageY:Math.round((sketch.height||window.innerHeight)*0.14),
});
if(pin&&pin.id&&store.getState().settings.screenshot!==false){
inFlightPinIds.add(pin.id);
setTimeout(()=>{
captureViewportWithSketch(sketch.dataUrl,getCaptureOptions({redactions}))
.then(async(shot)=>{
if(!shot||!shot.dataUrl)return;
const updated=store.updatePin(pin.id,{
screenshot:shot.dataUrl,
attachment:shot.dataUrl,
thumb:shot.thumbUrl||null,
});
if(updated){
await persistAnnotations(undefined,{viewportShot:shot.dataUrl}).catch(()=>{});
}
})
.catch(()=>{})
.finally(()=>{
inFlightPinIds.delete(pin.id);
});
},60);
}
}
let drawStudioInst=null;
let drawStudioPromise=null;
function mountDrawStudio(mod){
if(!mod||destroyed)return null;
if(!drawStudioInst){
drawStudioInst=mod.createDrawStudio(root,{
store,
t,
actions,
apiBase:cfg.apiBase||"",
onSend:async(sketch)=>{
try{
const itemsCopy=Array.isArray(sketch.items)?sketch.items.slice():[];
const stepNotesCopy=Array.isArray(sketch.stepNotes)?sketch.stepNotes.slice():[];
const redactionCount=Number.isFinite(sketch.redactionCount)?sketch.redactionCount:0;
drawStudioInst.getDocument().clear();
actions.exitMode();
toasts.show(t("sketchSent","Sketch sent to agent"));
await submitSketchAsAnnotation(sketch);
void bridge
.send("drawings.save",{
pageUrl:cfg.pageUrl||window.location.href,
viewport:captureViewport(),
items:itemsCopy,
stepNotes:stepNotesCopy,
redactionCount,
image:sketch.fallbackDataUrl||sketch.dataUrl,
})
.catch(()=>{});
}catch(error){
toasts.show(`${t("saveFailed","Failed to save: ")}${String(error?.message??error).slice(0,80)}`);
}
},
onClose:()=>actions.exitMode(),
});
}
return drawStudioInst;
}
function ensureDrawStudioSync(){
if(drawStudioInst)return drawStudioInst;
if(chunkLoader.hasModule("ui/draw-studio.js")){
return mountDrawStudio(chunkLoader.requireModule("ui/draw-studio.js"));
}
return null;
}
function ensureDrawStudio(){
const ready=ensureDrawStudioSync();
if(ready)return Promise.resolve(ready);
if(drawStudioPromise)return drawStudioPromise;
drawStudioPromise=chunkLoader
.loadModule("draw","ui/draw-studio.js")
.then((mod)=>mountDrawStudio(mod))
.finally(()=>{
drawStudioPromise=null;
});
return drawStudioPromise;
}
const unsubDrawLazy=store.subscribe((st,changed)=>{
if(drawStudioInst)return;
if((changed.includes("mode")||changed.includes("minimized"))&&st.mode==="draw"&&!st.minimized){
void ensureDrawStudio().then((inst)=>{
if(destroyed)return;
if(!inst){
if(store.getState().mode==="draw")store.setState({mode:"idle"});
return;
}
const cur=store.getState();
if(cur.mode==="draw"&&!cur.minimized){
inst.open();
}
});
}
});
const drawStudio={
open(){
if(drawStudioInst){
drawStudioInst.open();
return;
}
void ensureDrawStudio().then((inst)=>{
if(destroyed)return;
if(!inst){
if(store.getState().mode==="draw")store.setState({mode:"idle"});
return;
}
if(store.getState().mode==="draw"&&!store.getState().minimized){
inst.open();
}
});
},
close(){
if(drawStudioInst)drawStudioInst.close();
},
isTyping:()=>Boolean(drawStudioInst&&drawStudioInst.isTyping()),
getDocument:()=>(drawStudioInst?drawStudioInst.getDocument():null),
getRenderStats:()=>(drawStudioInst&&typeof drawStudioInst.getRenderStats==="function"?drawStudioInst.getRenderStats():null),
animateDrawDockTo:(target)=>(drawStudioInst?drawStudioInst.animateDrawDockTo(target):undefined),
setTool:(tool)=>{
if(drawStudioInst){
drawStudioInst.setTool(tool);
return;
}
void ensureDrawStudio().then((inst)=>{
if(inst&&!destroyed)inst.setTool(tool);
});
},
destroy(){
unsubDrawLazy();
if(drawStudioInst){
drawStudioInst.destroy();
drawStudioInst=null;
}
},
};
let tourInst=null;
let tourPromise=null;
let tourPendingOp=null;
function mountTour(mod){
if(!mod||destroyed)return null;
if(!tourInst){
tourInst=mod.createTour(root,{
t,
actions,
onFinish:()=>{
store.setState({tourOpen:false});
persistSettings({tourSeen:true});
},
});
}
return tourInst;
}
function ensureTourSync(){
if(tourInst)return tourInst;
if(chunkLoader.hasModule("ui/tour.js")){
return mountTour(chunkLoader.requireModule("ui/tour.js"));
}
return null;
}
function ensureTour(){
const ready=ensureTourSync();
if(ready)return Promise.resolve(ready);
if(tourPromise)return tourPromise;
tourPromise=chunkLoader
.loadModule("tour","ui/tour.js")
.then((mod)=>mountTour(mod))
.finally(()=>{
tourPromise=null;
});
return tourPromise;
}
const tour={
open(startIdx=0){
const ready=ensureTourSync();
if(ready){
ready.open(startIdx);
return;
}
tourPendingOp={type:"open",idx:startIdx};
void ensureTour().then((inst)=>{
const op=tourPendingOp;
tourPendingOp=null;
if(destroyed||!op)return;
if(!inst){
store.setState({tourOpen:false});
return;
}
if(op.type==="seek")inst.seek(op.idx,op.frame);
else inst.open(op.idx);
});
},
close(){
const hadPending=tourPendingOp!==null;
tourPendingOp=null;
if(tourInst){
tourInst.close();
}else if(hadPending){
store.setState({tourOpen:false});
}
},
seek(idx,frame){
const ready=ensureTourSync();
if(ready){
ready.seek(idx,frame);
return;
}
tourPendingOp={type:"seek",idx,frame};
void ensureTour().then((inst)=>{
const op=tourPendingOp;
tourPendingOp=null;
if(destroyed||!op)return;
if(!inst){
store.setState({tourOpen:false});
return;
}
if(op.type==="seek")inst.seek(op.idx,op.frame);
else inst.open(op.idx);
});
},
refresh(){
if(tourInst)tourInst.refresh();
},
setChapter(idx,opts){
if(tourInst)tourInst.setChapter(idx,opts);
},
isOpen:()=>Boolean((tourInst&&tourInst.isOpen())||tourPendingOp!==null),
};
function shouldTrackHover(state){
return(
!dock.isDragging()&&
!isOverlaySuspended(state)&&
!state.reproRecording&&
!composer.isOpen()&&
!styleInspector.isOpen()&&
!visualDiff.isOpen()&&
state.mode!=="draw"&&
(state.mode==="comment"||
state.mode==="repro-pick"||
state.mode==="reference-snap"||
state.mode==="adjust"||
state.mode==="group"||
state.rulerOn)
);
}
function updateHover(){
const state=store.getState();
if(!shouldTrackHover(state))return;
const target=pickPointAt(lastPointer.x,lastPointer.y);
lastHoverEl=target;
if(!target){
reticle.hide();
return;
}
reticle.showHover(target,{
mode:state.mode,
rulerOn:state.rulerOn,
measureRef:state.altMeasure?lockedRefEl||target.parentElement:null,
});
}
function onMouseMove(ev){
if(dock.isDragging())return;
lastPointer.x=ev.clientX;
lastPointer.y=ev.clientY;
if(!shouldTrackHover(store.getState()))return;
hoverScheduler.schedule();
}
function onClickCapture(ev){
const state=store.getState();
if(isOverlaySuspended(state)||state.mode==="draw"||visualDiff.isOpen())return;
if(isOverlayNode(ev.target))return;
if(state.viewportMenuOpen||state.moreMenuOpen){
store.setState({viewportMenuOpen:false,moreMenuOpen:false});
}
if(state.mode==="reference-snap"){
ev.preventDefault();
ev.stopPropagation();
const target=pickPointAt(ev.clientX,ev.clientY);
if(!target)return;
reticle.hide();
referenceOverlay.alignToElement(target,cssPath(target),"match-width");
store.setState({mode:"idle"});
}else if(state.mode==="repro-pick"){
ev.preventDefault();
ev.stopPropagation();
const target=pickPointAt(ev.clientX,ev.clientY);
if(!target)return;
const repro=state.pendingRepro;
store.setState({mode:"idle",pendingRepro:null});
lockedRefEl=target;
composer.open({
target,
clickPoint:{x:ev.clientX,y:ev.clientY},
repro,
reference:referenceOverlay.getAnnotationMetaForElement(target),
});
}else if(state.mode==="comment"){
ev.preventDefault();
ev.stopPropagation();
const target=pickPointAt(ev.clientX,ev.clientY);
if(!target)return;
lockedRefEl=target;
snapshotClickErrors();
composer.open({
target,
clickPoint:{x:ev.clientX,y:ev.clientY},
reference:referenceOverlay.getAnnotationMetaForElement(target),
});
}else if(state.mode==="adjust"){
ev.preventDefault();
ev.stopPropagation();
const target=pickPointAt(ev.clientX,ev.clientY);
if(!target)return;
lockedRefEl=target;
snapshotClickErrors();
primePreEditBaseline(target);
styleInspector.open(target);
}else if(state.mode==="group"){
ev.preventDefault();
ev.stopPropagation();
const target=pickPointAt(ev.clientX,ev.clientY);
if(!target)return;
const cur=state.groupSelection||[];
const exists=cur.includes(target);
const next=exists?cur.filter((x)=>x!==target):[...cur,target];
store.setState({groupSelection:next});
reticle.renderGroupSelection(next);
}
}
function onKeyDown(ev){
if(drawStudio.isTyping()||visualDiff.isOpen())return;
const state=store.getState();
if(ev.key==="Alt"){
if(!state.altMeasure){
store.setState({altMeasure:true});
if(lastHoverEl)updateHover();
}
return;
}
if(ev.key==="Escape"){
if(state.reproRecording){
ev.preventDefault();
void actions.cancelReproRecording();
return;
}
if(tour.isOpen()){
tour.close();
return;
}
if(
composer.isOpen()||
styleInspector.isOpen()||
pinInspector.isOpen()||
visualDiff.isOpen()||
state.mode!=="idle"||
state.rulerOn||
state.viewportMenuOpen||
state.moreMenuOpen
){
ev.preventDefault();
actions.exitMode();
}else if(state.referenceOpen){
ev.preventDefault();
store.setState({referenceOpen:false});
}else if(state.ledgerOpen){
store.setState({ledgerOpen:false});
}
return;
}
if(isEditableEventTarget(ev))return;
if(state.minimized||tour.isOpen())return;
if(ev.metaKey||ev.ctrlKey||ev.altKey)return;
const hk=state.settings.hotkeys;
if(hotkeyMatches(ev,hk.repro||"b")){
ev.preventDefault();
if(state.reproRecording){
void actions.stopReproRecording();
}else{
void actions.startReproRecording();
}
}else if(hotkeyMatches(ev,hk.reference||"o")){
ev.preventDefault();
actions.toggleReferenceOverlay();
}else if(hotkeyMatches(ev,hk.states||"s")){
ev.preventDefault();
actions.toggleEnvMenu();
}else if(hotkeyMatches(ev,hk.comment)){
ev.preventDefault();
actions.toggleMode("comment");
}else if(hotkeyMatches(ev,hk.adjust)){
ev.preventDefault();
actions.toggleMode("adjust");
}else if(hotkeyMatches(ev,hk.draw)){
ev.preventDefault();
actions.toggleMode("draw");
}else if(hotkeyMatches(ev,hk.group)){
ev.preventDefault();
actions.toggleMode("group");
}else if(hotkeyMatches(ev,hk.ruler)){
ev.preventDefault();
actions.toggleRuler();
}else if(hotkeyMatches(ev,hk.audit)){
ev.preventDefault();
actions.toggleMode("audit");
}else if(hotkeyMatches(ev,hk.ledger)){
ev.preventDefault();
actions.toggleLedger();
}else if(hotkeyMatches(ev,hk.hidePins)){
ev.preventDefault();
actions.togglePinsHidden();
}
}
function onKeyUp(ev){
if(ev.key==="Alt"&&store.getState().altMeasure){
store.setState({altMeasure:false});
if(lastHoverEl)updateHover();
}
}
function refreshAllUi(){
dock.render();
pinsLayer.render();
pinLedger.render();
auditDrawer.render();
pinInspector.refresh();
visualDiff.refresh();
referenceOverlay.refresh();
tour.refresh();
}
onLocaleRegistered=refreshAllUi;
function applyExternalSettings(rawSettings){
if(!rawSettings||typeof rawSettings!=="object")return false;
const prevState=store.getState();
const prevSettings=prevState.settings;
const prevLang=t.getLang();
const candidate=normalizeSettingsPatch(prevSettings,rawSettings);
const nextLang=resolveUiLanguage(candidate.lang,navigator.language);
const langChanged=nextLang!==prevLang;
const settingsChanged=!settingsEqual(prevSettings,candidate);
const hideChanged=
typeof rawSettings.hideToolbar==="boolean"&&
rawSettings.hideToolbar!==prevSettings.hideToolbar;
if(!langChanged&&!settingsChanged&&!hideChanged)return false;
if(langChanged){
t.setLang(nextLang);
if(!t.hasLocale(nextLang)){
void chunkLoader.loadLocale(nextLang);
}
}
store.updateSettings(rawSettings);
if(hideChanged){
store.setState({minimized:Boolean(rawSettings.hideToolbar)});
}
syncTheme();
refreshAllUi();
return true;
}
let syncInFlight=false;
async function syncStateFromBridge({hydratePins=false}={}){
if(syncInFlight)return null;
syncInFlight=true;
try{
const res=await bridge.send("state.get",{pageUrl:cfg.pageUrl||window.location.href});
if(!res||typeof res!=="object")return res;
const incoming=
res.settings&&typeof res.settings==="object"
?{...res.settings}
:typeof res.lang==="string"
?{lang:res.lang}
:null;
if(incoming){
if(typeof res.lang==="string"&&incoming.lang===undefined){
incoming.lang=res.lang;
}
applyExternalSettings(incoming);
}
if(hydratePins){
const existing=Array.isArray(res.annotations)?res.annotations:[];
if(existing.length){
let maxIdx=0;
const hydrated=existing.map((a,i)=>{
const index=Number.isFinite(a.index)?a.index:i+1;
const hid=a.id||`pin_init_${i+1}`;
maxIdx=Math.max(maxIdx,index);
syncedPinIds.add(hid);
return{...a,id:hid,index};
});
pinSeq=maxIdx+1;
store.setState({pins:hydrated});
}
}
return res;
}finally{
syncInFlight=false;
revealRoot();
}
}
function onWindowMessage(ev){
const data=ev.data;
if(!data||data.source!=="dsh-redline")return;
if(data.type==="locate"&&typeof data.selector==="string"){
const target=locate(data.selector);
if(target){
target.scrollIntoView({behavior:"smooth",block:"center"});
reticle.pulseElement(target);
}
}else if(data.type==="settings.sync"&&data.settings&&typeof data.settings==="object"){
applyExternalSettings(data.settings);
}
}
const onWindowFocus=()=>{
void syncStateFromBridge();
};
const onVisibilityChange=()=>{
if(!document.hidden)void syncStateFromBridge();
};
window.addEventListener("mousemove",onMouseMove,{passive:true});
document.addEventListener("click",onClickCapture,true);
window.addEventListener("keydown",onKeyDown,true);
window.addEventListener("keyup",onKeyUp,true);
window.addEventListener("message",onWindowMessage);
window.addEventListener("focus",onWindowFocus);
document.addEventListener("visibilitychange",onVisibilityChange);
let deliveredPollTimer=null;
function stopDeliveredPoll(){
if(deliveredPollTimer===null)return;
clearInterval(deliveredPollTimer);
deliveredPollTimer=null;
}
function ensureDeliveredPoll(){
if(deliveredPollTimer!==null)return;
deliveredPollTimer=setInterval(()=>{
void pollDelivered();
},2500);
}
async function pollDelivered(){
const pins=store.getState().pins;
if(pins.length===0){
stopDeliveredPoll();
return;
}
const res=await bridge.send("state.get",{pageUrl:cfg.pageUrl||window.location.href});
if(!res||typeof res!=="object")return;
const delivered=new Set(Array.isArray(res.deliveredIds)?res.deliveredIds:[]);
const pending=new Set(Array.isArray(res.pendingIds)?res.pendingIds:[]);
let removed=0;
for(const pin of pins){
if(pin.resolved===true)continue;
if(inFlightPinIds.has(pin.id))continue;
const isDelivered=delivered.has(pin.id);
if(!isDelivered){
if(!syncedPinIds.has(pin.id))continue;
if(pending.has(pin.id))continue;
if(Date.now()-(pin.createdAt?Date.parse(pin.createdAt):0)<12000)continue;
}
if(store.removePin(pin.id)){
syncedPinIds.delete(pin.id);
removed+=1;
}
}
if(removed===0)return;
toasts.show(t("deliveredToast","Annotations delivered to the agent with your message"));
if(store.getState().pins.length===0)stopDeliveredPoll();
}
async function hydrateBaselinesOnBoot(){
try{
const saved=await baselineStore.listForPage(currentPageKey);
if(!saved.length)return;
store.setBaselines(saved);
if(baselineSavedInSession||store.getState().minimized)return;
const firstMatch=saved.find((b)=>b.selector&&locate(b.selector));
if(!firstMatch)return;
toasts.show(t("baselinesReadyToast","{n} baseline snapshot(s) ready to compare",{n:saved.length}),{
actionLabel:t("diffCompare","Compare"),
action:()=>actions.openVisualDiff(firstMatch.id),
timeout:6500,
});
}catch{
}
}
const IDLE_WARM_CHUNKS=["pins","audit","reference","style","repro","draw","diff"];
let idleWarmTimer=null;
let idleWarmHandle=null;
function cancelIdleChunkWarm(){
if(idleWarmTimer!==null){
clearTimeout(idleWarmTimer);
idleWarmTimer=null;
}
if(idleWarmHandle!==null&&typeof cancelIdleCallback==="function"){
try{
cancelIdleCallback(idleWarmHandle);
}catch{
}
idleWarmHandle=null;
}
}
function scheduleIdleChunkWarm(){
cancelIdleChunkWarm();
idleWarmTimer=setTimeout(()=>{
idleWarmTimer=null;
if(destroyed)return;
const runWarm=()=>{
idleWarmHandle=null;
if(destroyed)return;
void chunkLoader.prefetch(IDLE_WARM_CHUNKS,{batchSize:2,batchDelayMs:40});
};
if(typeof requestIdleCallback==="function"){
idleWarmHandle=requestIdleCallback(runWarm,{timeout:900});
}else{
runWarm();
}
},180);
}
void hydrateBaselinesOnBoot();
void referenceOverlay.hydrate();
void syncStateFromBridge({hydratePins:true}).then((res)=>{
if(!res||typeof res!=="object")return;
if(Array.isArray(res.annotations)&&res.annotations.length>0){
ensureDeliveredPoll();
}
});
scheduleIdleChunkWarm();
const api={
store,
actions,
chunkLoader,
drawStudio,
tour,
visualDiff,
reproRecorder,
referenceOverlay,
pageEnv,
errorMonitor,
getRecentErrors:()=>errorMonitor.getRecentErrors(),
applySettings:applyExternalSettings,
syncSettings:()=>syncStateFromBridge(),
openTour:(chapterIdx=0)=>{
store.setState({tourOpen:true});
tour.open(chapterIdx);
},
destroy(){
destroyed=true;
unsubChunkStyles();
chunkStyleEls.clear();
cancelIdleChunkWarm();
if(reflowScanRaf){
cancelAnimationFrame(reflowScanRaf);
reflowScanRaf=0;
}
errorMonitor.destroy();
pageEnv.destroy();
reproRecorder.destroy();
referenceOverlay.destroy();
stopDeliveredPoll();
revealRoot();
window.removeEventListener("mousemove",onMouseMove);
hoverScheduler.cancel();
document.removeEventListener("click",onClickCapture,true);
window.removeEventListener("keydown",onKeyDown,true);
window.removeEventListener("keyup",onKeyUp,true);
window.removeEventListener("message",onWindowMessage);
window.removeEventListener("focus",onWindowFocus);
document.removeEventListener("visibilitychange",onVisibilityChange);
releasePinShots(store.getState().pins);
releaseReproMedia(store.getState().pins);
releaseReproMedia(store.getState().pendingRepro);
baselineStore.dispose();
disposeCssomIndex(document);
applyViewportWidth(null);
dock.destroy();
pinsLayer.destroy();
pinLedger.destroy();
auditDrawer.destroy();
drawStudio.destroy();
visualDiff.destroy();
reticle.destroy();
tour.close();
toasts.destroy();
composer.close();
pinInspector.close();
styleInspector.close(true);
host.remove();
window.__LR_LOADED__=false;
},
};
window.__LR_OVERLAY__=api;
return api;
}
exports.bootRedlineOverlay=bootRedlineOverlay;
};
const REDLINE_CSS="@import url(\"https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;600;700&family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700&family=JetBrains+Mono:wght@400;500;600&display=swap\");:host{all:initial;position:fixed;inset:0;z-index:2147483640;pointer-events:none;font-family:\"DM Sans\",system-ui,-apple-system,sans-serif;font-size:13px;line-height:1.45;-webkit-text-size-adjust:100%;text-size-adjust:100%;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}#rl-root{--rl-font-display:\"Bricolage Grotesque\",\"DM Sans\",system-ui,sans-serif;--rl-font-sans:\"DM Sans\",system-ui,-apple-system,sans-serif;--rl-font-mono:\"JetBrains Mono\",ui-monospace,SFMono-Regular,Menlo,monospace;--rl-bg:rgba(16,18,23,0.94);--rl-bg-solid:#13151b;--rl-surface:#1b1e26;--rl-surface-hover:#242834;--rl-recessed:#0e1015;--rl-border:rgba(255,255,255,0.1);--rl-border-strong:rgba(255,255,255,0.18);--rl-specular:inset 0 1px 0 rgba(255,255,255,0.08);--rl-text:#f3f2ee;--rl-text-dim:#9ba1ae;--rl-text-muted:#6d7382;--rl-ink:#e11d2e;--rl-ink-hover:#f02e3f;--rl-ink-soft:rgba(225,29,46,0.16);--rl-ink-fg:#ffffff;--rl-amber:#f59e0b;--rl-amber-soft:rgba(245,158,11,0.18);--rl-emerald:#22c55e;--rl-emerald-soft:rgba(34,197,94,0.16);--rl-sky:#38bdf8;--rl-sky-soft:rgba(56,189,248,0.16);--rl-danger:#f43f5e;--rl-shadow-island:0 20px 50px -12px rgba(0,0,0,0.68),0 4px 16px -4px rgba(0,0,0,0.45),0 0 0 1px rgba(255,255,255,0.06);--rl-shadow-card:0 24px 60px -14px rgba(0,0,0,0.72),0 6px 20px -6px rgba(0,0,0,0.48);--rl-radius-island:16px;--rl-radius-card:14px;--rl-radius-ctrl:9px;--rl-ease:cubic-bezier(0.22,1,0.36,1);--rl-spring:cubic-bezier(0.34,1.4,0.64,1);position:fixed;inset:0;pointer-events:none;color:var(--rl-text);font-family:var(--rl-font-sans);font-size:13px;line-height:1.45}#rl-root[data-theme=\"light\"]{--rl-bg:rgba(250,249,246,0.96);--rl-bg-solid:#faf9f6;--rl-surface:#ffffff;--rl-surface-hover:#f1efe9;--rl-recessed:#edeae2;--rl-border:rgba(21,23,28,0.11);--rl-border-strong:rgba(21,23,28,0.22);--rl-specular:inset 0 1px 0 rgba(255,255,255,0.85);--rl-text:#15171c;--rl-text-dim:#545a68;--rl-text-muted:#767d8c;--rl-ink:#c81424;--rl-ink-hover:#a60e1c;--rl-ink-soft:rgba(200,20,36,0.12);--rl-ink-fg:#ffffff;--rl-amber:#d97706;--rl-amber-soft:rgba(217,119,6,0.15);--rl-emerald:#15803d;--rl-emerald-soft:rgba(21,128,61,0.13);--rl-sky:#0284c7;--rl-sky-soft:rgba(2,132,199,0.14);--rl-danger:#be123c;--rl-shadow-island:0 18px 44px -10px rgba(17,20,28,0.18),0 4px 14px -4px rgba(17,20,28,0.1),0 0 0 1px rgba(21,23,28,0.08);--rl-shadow-card:0 24px 56px -12px rgba(17,20,28,0.22),0 6px 18px -6px rgba(17,20,28,0.12)}#rl-root[data-theme=\"hc\"]{--rl-bg:#000000;--rl-bg-solid:#000000;--rl-surface:#0c0d10;--rl-surface-hover:#1c1e26;--rl-recessed:#000000;--rl-border:#ffffff;--rl-border-strong:#ffffff;--rl-specular:none;--rl-text:#ffffff;--rl-text-dim:#e5e7eb;--rl-text-muted:#d1d5db;--rl-ink:#ff3b4a;--rl-ink-hover:#ff616e;--rl-ink-soft:rgba(255,59,74,0.28);--rl-ink-fg:#000000;--rl-amber:#ffd166;--rl-amber-soft:rgba(255,209,102,0.25);--rl-emerald:#4ade80;--rl-emerald-soft:rgba(74,222,128,0.25);--rl-sky:#7dd3fc;--rl-sky-soft:rgba(125,211,252,0.25);--rl-danger:#ff6b81;--rl-shadow-island:0 0 0 2px #ffffff,0 18px 40px rgba(0,0,0,0.9);--rl-shadow-card:0 0 0 2px #ffffff,0 20px 44px rgba(0,0,0,0.92)}:where(#rl-root *,#rl-root *::before,#rl-root *::after){box-sizing:border-box}#rl-root svg{width:16px;height:16px;flex-shrink:0;display:block}:where(#rl-root button,#rl-root input,#rl-root textarea,#rl-root select){font-family:inherit;color:inherit}:where(#rl-root button){cursor:pointer;border:0;background:transparent;padding:0}#rl-root :focus-visible{outline:2px solid var(--rl-ink);outline-offset:2px}.rl-mono{font-family:var(--rl-font-mono);font-variant-numeric:tabular-nums}.rl-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}@keyframes rl-enter-up{from{opacity:0;transform:translateY(10px) scale(0.97)}to{opacity:1;transform:translateY(0) scale(1)}}@keyframes rl-enter-right{from{opacity:0;transform:translateX(20px)}to{opacity:1;transform:translateX(0)}}@keyframes rl-pin-pop{0%{opacity:0;transform:scale(0.45)}70%{opacity:1;transform:scale(1.08)}100%{opacity:1;transform:scale(1)}}@keyframes rl-preview-fade{from{opacity:0}to{opacity:1}}@keyframes rl-radar{0%{opacity:0.9;scale:0.92}100%{opacity:0;scale:1.38}}@keyframes rl-ribbon-in{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}.rl-dropzones{position:fixed;inset:0;pointer-events:none;z-index:64;opacity:0;visibility:hidden;contain:strict;transition:opacity 180ms var(--rl-ease),visibility 0s linear 180ms}.rl-dropzones.is-dragging{opacity:1;visibility:visible;transition:none}.rl-drop-scrim{position:fixed;inset:0;background:rgba(9,11,15,0.1);opacity:0;will-change:opacity;contain:strict;transition:opacity 160ms var(--rl-ease)}#rl-root[data-theme=\"light\"] .rl-drop-scrim{background:rgba(21,23,28,0.05)}.rl-dropzones.is-dragging .rl-drop-scrim{opacity:1;pointer-events:auto;touch-action:none;user-select:none;-webkit-user-select:none;cursor:grabbing;transition:none}.rl-dock-tether-line{position:fixed;top:0;left:0;width:1000px;height:1.5px;transform-origin:0 50%;background:color-mix(in srgb,var(--rl-ink) 64%,transparent);opacity:0;contain:strict;visibility:hidden;will-change:transform,opacity;pointer-events:none}.rl-dock-wrap.is-dragging-dock~.rl-dropzones .rl-dock-tether-line,.rl-dropzones.is-dragging .rl-dock-tether-line{visibility:visible}.rl-dock-tether-dot{position:fixed;top:0;left:0;width:7px;height:7px;border-radius:50%;background:var(--rl-ink);opacity:0;contain:strict;will-change:transform,opacity;pointer-events:none}.rl-dropzone{position:fixed;display:flex;align-items:center;justify-content:center;width:96px;height:14px;opacity:0;contain:layout style;transition:opacity 200ms var(--rl-ease),transform 200ms var(--rl-ease)}.rl-dropzone-rail{width:60px;height:5px;border-radius:999px;background:rgba(16,18,23,0.34);border:1px solid rgba(255,255,255,0.38);box-shadow:0 2px 10px rgba(0,0,0,0.22);transition:width 200ms var(--rl-ease),background 180ms var(--rl-ease),opacity 180ms var(--rl-ease),transform 200ms var(--rl-ease)}.rl-dropzones.is-dragging .rl-dropzone{opacity:0.85;transition:none;will-change:opacity}.rl-dropzone.is-hot{opacity:0 !important}.rl-dropzone[data-dock=\"bottom-center\"]{bottom:26px;left:50%;transform:translateX(-50%)}.rl-dropzone[data-dock=\"bottom-left\"]{bottom:26px;left:32px;justify-content:flex-start}.rl-dropzone[data-dock=\"bottom-right\"]{bottom:26px;right:32px;justify-content:flex-end}.rl-dropzone[data-dock=\"top-center\"]{top:26px;left:50%;transform:translateX(-50%)}.rl-dropzone[data-dock=\"top-left\"]{top:26px;left:32px;justify-content:flex-start}.rl-dropzone[data-dock=\"top-right\"]{top:26px;right:32px;justify-content:flex-end}.rl-dock-ghost{position:fixed;top:0;left:0;border-radius:var(--rl-radius-island);border:1.5px dashed color-mix(in srgb,var(--rl-ink) 84%,transparent);background:linear-gradient(180deg,rgba(225,29,46,0.14) 0%,rgba(19,21,27,0.34) 100%);backdrop-filter:blur(10px) saturate(140%);box-shadow:0 0 0 1px color-mix(in srgb,var(--rl-ink) 34%,transparent),0 14px 36px -10px color-mix(in srgb,var(--rl-ink) 38%,transparent),inset 0 1px 0 rgba(255,255,255,0.18);opacity:0;contain:layout style;will-change:transform,opacity;transition:transform 240ms cubic-bezier(0.22,1,0.36,1),opacity 180ms var(--rl-ease)}#rl-root[data-theme=\"light\"] .rl-dock-ghost{background:linear-gradient(180deg,rgba(200,20,36,0.1) 0%,rgba(255,255,255,0.56) 100%)}#rl-root[data-theme=\"hc\"] .rl-dock-ghost{background:rgba(0,0,0,0.78);border:2px dashed var(--rl-ink)}.rl-dropzones.is-dragging .rl-dock-ghost{opacity:1;backdrop-filter:none;-webkit-backdrop-filter:none;box-shadow:0 8px 20px rgba(0,0,0,0.18);transition:transform 240ms cubic-bezier(0.22,1,0.36,1)}.rl-dock-ghost.is-instant{transition:none !important}.rl-ghost-corner{position:absolute;width:9px;height:9px;border-color:var(--rl-ink);border-style:solid;border-width:0;pointer-events:none;opacity:0.92}.rl-ghost-corner.is-tl{top:-2px;left:-2px;border-top-width:2px;border-left-width:2px;border-top-left-radius:6px}.rl-ghost-corner.is-tr{top:-2px;right:-2px;border-top-width:2px;border-right-width:2px;border-top-right-radius:6px}.rl-ghost-corner.is-bl{bottom:-2px;left:-2px;border-bottom-width:2px;border-left-width:2px;border-bottom-left-radius:6px}.rl-ghost-corner.is-br{bottom:-2px;right:-2px;border-bottom-width:2px;border-right-width:2px;border-bottom-right-radius:6px}.rl-dock-ghost-wire{width:100%;height:100%;padding:0 12px;display:flex;align-items:center;justify-content:space-between;gap:10px}.rl-ghost-block{height:22px;border-radius:7px;background:color-mix(in srgb,var(--rl-ink) 14%,transparent);border:1px solid color-mix(in srgb,var(--rl-ink) 18%,transparent);flex-shrink:0}.rl-ghost-block.is-brand{width:24px;border-radius:7px}.rl-ghost-block.is-track{flex:1;max-width:140px;opacity:0.65}.rl-ghost-block.is-utils{flex:1;max-width:120px;opacity:0.55}.rl-dock-ghost-label-stack{position:relative;width:122px;height:22px;flex-shrink:0;contain:layout style}.rl-dock-ghost-slot-label{position:absolute;inset:0;display:inline-flex;align-items:center;justify-content:center;font-family:var(--rl-font-mono);font-size:11px;font-weight:600;letter-spacing:0.04em;color:var(--rl-text);background:var(--rl-bg-solid);border:1px solid color-mix(in srgb,var(--rl-ink) 45%,var(--rl-border));border-radius:7px;padding:0 9px;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.24);opacity:0;will-change:opacity;pointer-events:none}.rl-dock-ghost-slot-label.is-active{opacity:1}#rl-root[data-theme=\"light\"] .rl-dock-ghost-slot-label{box-shadow:0 4px 12px rgba(21,23,28,0.12)}.rl-dock-ghost-label{display:none}.rl-dock-wrap{position:fixed;z-index:60;display:flex;flex-direction:column;align-items:center;max-width:calc(100% - 16px);width:max-content;pointer-events:none}.rl-dock-inner{display:flex;flex-direction:inherit;align-items:inherit;gap:7px;max-width:100%;min-width:0;pointer-events:none;contain:layout style;will-change:transform}.rl-dock-wrap[data-dock=\"bottom-center\"]{bottom:max(16px,calc(10px + env(safe-area-inset-bottom,0px)));left:50%;transform:translateX(-50%)}.rl-dock-wrap[data-dock=\"bottom-left\"]{bottom:max(16px,calc(10px + env(safe-area-inset-bottom,0px)));left:16px;align-items:flex-start}.rl-dock-wrap[data-dock=\"bottom-right\"]{bottom:max(16px,calc(10px + env(safe-area-inset-bottom,0px)));right:16px;align-items:flex-end}.rl-dock-wrap[data-dock=\"top-center\"]{top:max(16px,calc(10px + env(safe-area-inset-top,0px)));left:50%;transform:translateX(-50%);flex-direction:column-reverse}.rl-dock-wrap[data-dock=\"top-left\"]{top:max(16px,calc(10px + env(safe-area-inset-top,0px)));left:16px;align-items:flex-start;flex-direction:column-reverse}.rl-dock-wrap[data-dock=\"top-right\"]{top:max(16px,calc(10px + env(safe-area-inset-top,0px)));right:16px;align-items:flex-end;flex-direction:column-reverse}.rl-dock-wrap[data-center-mobile=\"1\"][data-dock^=\"bottom-\"]{bottom:max(10px,calc(6px + env(safe-area-inset-bottom,0px)));left:50%;right:auto;transform:translateX(-50%);align-items:center}.rl-dock-wrap[data-center-mobile=\"1\"][data-dock^=\"top-\"]{top:max(10px,calc(6px + env(safe-area-inset-top,0px)));left:50%;right:auto;transform:translateX(-50%);align-items:center}.rl-ribbon-slot{display:flex;justify-content:inherit;min-width:0;max-width:100%;transition:opacity 150ms var(--rl-ease),transform 180ms var(--rl-ease)}.rl-dock-wrap.is-dragging-dock .rl-ribbon-slot{opacity:0;transform:scale(0.96);pointer-events:none;transition:none}.rl-dock-wrap.is-dragging-dock .rl-ribbon{backdrop-filter:none;-webkit-backdrop-filter:none}.rl-ribbon{pointer-events:auto;display:flex;align-items:center;gap:10px;padding:5px 10px 5px 12px;border-radius:10px;background:var(--rl-bg);backdrop-filter:blur(18px) saturate(150%);border:1px solid var(--rl-border);box-shadow:var(--rl-shadow-island),var(--rl-specular);font-size:12px;color:var(--rl-text-dim);animation:rl-ribbon-in 180ms var(--rl-ease);max-width:min(92vw,560px)}.rl-ribbon-tag{font-family:var(--rl-font-mono);font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em;color:var(--rl-ink);white-space:nowrap}.rl-ribbon-sep{color:var(--rl-text-muted)}.rl-ribbon-hint{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-ribbon-action{margin-left:4px;padding:3px 8px;border-radius:6px;background:var(--rl-surface);border:1px solid var(--rl-border);color:var(--rl-text);font-size:11px;font-weight:600;white-space:nowrap;transition:background 140ms var(--rl-ease),border-color 140ms var(--rl-ease)}.rl-ribbon-action:hover{background:var(--rl-surface-hover);border-color:var(--rl-border-strong)}.rl-ribbon-action.is-primary{background:var(--rl-ink);border-color:transparent;color:var(--rl-ink-fg)}.rl-dock{pointer-events:auto;display:flex;align-items:center;gap:6px;max-width:100%;padding:6px 8px;border-radius:var(--rl-radius-island);background:var(--rl-bg);backdrop-filter:blur(22px) saturate(165%);border:1px solid var(--rl-border);box-shadow:var(--rl-shadow-island),var(--rl-specular);user-select:none;animation:rl-enter-up 240ms var(--rl-ease);transition:box-shadow 200ms var(--rl-ease),border-color 200ms var(--rl-ease),opacity 180ms var(--rl-ease)}.rl-dock-wrap.is-dragging-dock{z-index:75}.rl-dock-wrap.is-dragging-dock .rl-dock,.rl-dock-wrap.is-dragging-dock .rl-dock *,.rl-draw-wrap.is-dragging-dock .rl-draw-bar,.rl-draw-wrap.is-dragging-dock .rl-draw-bar *{pointer-events:none}.rl-dock-wrap.is-dragging-dock .rl-dock{cursor:grabbing;background:var(--rl-bg-solid);backdrop-filter:none;-webkit-backdrop-filter:none;border-color:color-mix(in srgb,var(--rl-ink) 55%,var(--rl-border-strong));box-shadow:0 8px 20px rgba(0,0,0,0.18);animation:none;transition:none}#rl-root[data-theme=\"light\"] .rl-dock-wrap.is-dragging-dock .rl-dock{box-shadow:0 8px 20px rgba(0,0,0,0.18)}.rl-dock-wrap.is-dragging-dock .rl-grip{cursor:grabbing;color:var(--rl-ink);background:var(--rl-ink-soft);transition:none}.rl-dock.is-landed{animation:rl-dock-land 300ms var(--rl-ease)}@keyframes rl-dock-land{0%{box-shadow:0 0 0 3px color-mix(in srgb,var(--rl-ink) 45%,transparent),var(--rl-shadow-island),var(--rl-specular);border-color:var(--rl-ink)}100%{box-shadow:var(--rl-shadow-island),var(--rl-specular);border-color:var(--rl-border)}}.rl-grip{width:22px;height:34px;display:grid;place-items:center;color:var(--rl-text-muted);cursor:grab;touch-action:none;border-radius:7px;transition:color 140ms var(--rl-ease),background 140ms var(--rl-ease),transform 140ms var(--rl-ease)}.rl-grip:hover{color:var(--rl-text);background:var(--rl-surface)}.rl-grip:active{cursor:grabbing}.rl-brand-mark{cursor:grab;touch-action:none;width:26px;height:26px;border-radius:8px;background:linear-gradient(135deg,var(--rl-ink),#c73221);color:#ffffff;display:grid;place-items:center;flex-shrink:0;box-shadow:0 4px 12px rgba(225,29,46,0.35),inset 0 1px 0 rgba(255,255,255,0.25)}.rl-brand-mark svg{width:14px;height:14px}.rl-seg-track{display:flex;align-items:center;gap:2px;padding:3px;border-radius:11px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-tool-btn{position:relative;height:32px;padding:0 10px;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:12.5px;font-weight:500;color:var(--rl-text-dim);white-space:nowrap;transition:background 150ms var(--rl-ease),color 150ms var(--rl-ease),box-shadow 150ms var(--rl-ease),transform 120ms var(--rl-ease)}.rl-tool-btn:hover{background:var(--rl-surface-hover);color:var(--rl-text)}.rl-tool-btn:active{transform:scale(0.97)}.rl-tool-btn.is-icon{width:32px;padding:0}.rl-tool-btn.is-active{background:var(--rl-ink);color:var(--rl-ink-fg);box-shadow:0 4px 14px rgba(225,29,46,0.36),inset 0 1px 0 rgba(255,255,255,0.22)}.rl-tool-btn.is-active:hover{background:var(--rl-ink-hover);color:var(--rl-ink-fg)}.rl-tool-btn.is-passive{background:var(--rl-surface);color:var(--rl-text);box-shadow:inset 0 0 0 1px var(--rl-border-strong)}.rl-tool-btn .rl-kbd{font-family:var(--rl-font-mono);font-size:10px;opacity:0.65;padding:1px 4px;border-radius:4px;background:rgba(255,255,255,0.07)}#rl-root[data-theme=\"light\"] .rl-tool-btn .rl-kbd{background:rgba(21,23,28,0.07)}.rl-tool-btn.is-active .rl-kbd{background:rgba(0,0,0,0.22);color:var(--rl-ink-fg);opacity:0.9}.rl-count{font-family:var(--rl-font-mono);font-variant-numeric:tabular-nums;font-size:11px;font-weight:600;color:var(--rl-ink);min-width:14px;text-align:center}.rl-tool-btn.is-active .rl-count{color:var(--rl-ink-fg)}.rl-divider{width:1px;height:20px;background:var(--rl-border);margin:0 2px;flex-shrink:0}.rl-vp-menu{position:fixed;z-index:70;pointer-events:auto;width:210px;padding:6px;border-radius:12px;background:var(--rl-bg);backdrop-filter:blur(20px);border:1px solid var(--rl-border);box-shadow:var(--rl-shadow-card),var(--rl-specular);display:flex;flex-direction:column;gap:2px;animation:rl-enter-up 150ms var(--rl-ease)}.rl-vp-item{width:100%;padding:7px 10px;border-radius:8px;display:flex;align-items:center;justify-content:space-between;font-size:12.5px;color:var(--rl-text-dim);transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease)}.rl-vp-item:hover{background:var(--rl-surface-hover);color:var(--rl-text)}.rl-vp-item.is-selected{background:var(--rl-ink-soft);color:var(--rl-ink);font-weight:600}.rl-puck{position:fixed;bottom:18px;right:18px;z-index:65;pointer-events:auto;height:40px;padding:0 14px 0 10px;border-radius:12px;display:flex;align-items:center;gap:8px;background:var(--rl-bg);backdrop-filter:blur(18px);border:1px solid var(--rl-border);box-shadow:var(--rl-shadow-island),var(--rl-specular);color:var(--rl-text);font-size:12.5px;font-weight:600;animation:rl-enter-up 180ms var(--rl-ease);transition:transform 150ms var(--rl-ease),border-color 150ms var(--rl-ease)}.rl-puck:hover{transform:translateY(-2px);border-color:var(--rl-ink)}.rl-reticle-layer{position:fixed;inset:0;pointer-events:none;z-index:20}.rl-reticle{position:fixed;top:0;left:0;border:1px solid var(--rl-ink);background:rgba(225,29,46,0.06);pointer-events:none;will-change:transform;transition:transform 70ms linear,width 70ms linear,height 70ms linear}.rl-reticle.is-instant{transition:none}.rl-reticle.is-group{border-color:var(--rl-sky);background:rgba(56,189,248,0.08)}.rl-bracket{position:absolute;width:9px;height:9px;border-color:var(--rl-ink);border-style:solid;border-width:0}.rl-reticle.is-group .rl-bracket{border-color:var(--rl-sky)}.rl-bracket.nw{top:-2px;left:-2px;border-top-width:2.5px;border-left-width:2.5px}.rl-bracket.ne{top:-2px;right:-2px;border-top-width:2.5px;border-right-width:2.5px}.rl-bracket.sw{bottom:-2px;left:-2px;border-bottom-width:2.5px;border-left-width:2.5px}.rl-bracket.se{bottom:-2px;right:-2px;border-bottom-width:2.5px;border-right-width:2.5px}.rl-loupe{position:fixed;top:0;left:0;padding:5px 9px;border-radius:8px;background:var(--rl-bg-solid);border:1px solid var(--rl-border-strong);box-shadow:0 10px 26px rgba(0,0,0,0.45);display:flex;flex-direction:column;gap:1px;max-width:390px;pointer-events:none;will-change:transform}.rl-loupe-row1{display:flex;align-items:center;gap:6px;font-family:var(--rl-font-mono);font-size:11px;font-weight:600;color:var(--rl-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-loupe-comp{color:var(--rl-sky);font-weight:500}.rl-loupe-src{color:var(--rl-emerald);font-weight:600;padding:0 5px;border-radius:4px;background:rgba(34,197,94,0.14);overflow:hidden;text-overflow:ellipsis;max-width:220px}.rl-loupe-rsc{color:var(--rl-amber);font-weight:700;font-size:9.5px;padding:0 4px;border-radius:4px;background:rgba(245,158,11,0.14)}.rl-loupe-row2{display:flex;align-items:center;gap:8px;font-family:var(--rl-font-mono);font-size:10.5px;color:var(--rl-text-dim)}.rl-band{position:fixed;top:0;left:0;pointer-events:none;display:grid;place-items:center;font-family:var(--rl-font-mono);font-size:9.5px;font-weight:600}.rl-band-margin{background:rgba(245,158,11,0.22);color:#fbbf24}.rl-band-padding{background:rgba(34,197,94,0.2);color:#4ade80}.rl-band-gap{background:repeating-linear-gradient(-45deg,rgba(168,85,247,0.22),rgba(168,85,247,0.22) 4px,rgba(168,85,247,0.08) 4px,rgba(168,85,247,0.08) 8px);color:#d8b4fe}.rl-guide{position:fixed;top:0;left:0;background:var(--rl-ink);pointer-events:none}.rl-guide-ext{position:fixed;top:0;left:0;border-color:rgba(225,29,46,0.45);pointer-events:none}.rl-guide-label{position:fixed;top:0;left:0;padding:2px 5px;border-radius:4px;background:var(--rl-ink);color:#ffffff;font-family:var(--rl-font-mono);font-size:10px;font-weight:600;pointer-events:none;white-space:nowrap}.rl-radar-ring{position:fixed;top:0;left:0;border:2px solid var(--rl-ink);border-radius:8px;pointer-events:none;transform-origin:center center;animation:rl-radar 750ms var(--rl-ease) forwards}.rl-radar-ring.is-fix{border-color:var(--rl-emerald);background:rgba(34,197,94,0.12);box-shadow:0 0 0 4px rgba(34,197,94,0.2)}.rl-group-outline{position:fixed;top:0;left:0;border:1.5px solid var(--rl-sky);background:rgba(56,189,248,0.1);border-radius:4px;pointer-events:none}.rl-group-index{position:absolute;top:-10px;left:-10px;width:20px;height:20px;border-radius:6px;background:var(--rl-sky);color:#09131d;font-family:var(--rl-font-mono);font-size:10.5px;font-weight:700;display:grid;place-items:center}.rl-pins-layer{position:fixed;inset:0;pointer-events:none;z-index:35;will-change:transform}.rl-spotlight{position:fixed;top:0;left:0;border-radius:8px;box-shadow:0 0 0 9999px rgba(7,9,13,0.62),0 0 0 2px var(--rl-ink);pointer-events:none;z-index:25;will-change:transform;transition:transform 140ms var(--rl-ease),width 140ms var(--rl-ease),height 140ms var(--rl-ease)}.rl-spotlight.is-instant{transition:none}.rl-pin{position:fixed;top:0;left:0;margin-left:-14px;margin-top:-32px;pointer-events:auto;width:28px;height:32px;display:grid;place-items:start center;cursor:pointer;will-change:transform;contain:layout style}.rl-pin-motion{display:grid;place-items:start center;transform-origin:50% 100%;animation:rl-pin-pop 280ms var(--rl-spring);transition:transform 150ms var(--rl-ease),filter 150ms var(--rl-ease)}.rl-pin:hover{z-index:5}.rl-pin:hover .rl-pin-motion{transform:translateY(-2px) scale(1.08)}.rl-pin-head{width:26px;height:26px;border-radius:9px 9px 9px 2px;transform:rotate(-45deg);background:var(--rl-ink);border:2px solid #ffffff;box-shadow:0 6px 16px rgba(0,0,0,0.45),0 0 0 1px rgba(0,0,0,0.25);display:grid;place-items:center;transition:background 150ms var(--rl-ease),box-shadow 150ms var(--rl-ease)}.rl-pin-num{transform:rotate(45deg);font-family:var(--rl-font-mono);font-size:11px;font-weight:700;color:#ffffff;line-height:1}.rl-pin.is-style .rl-pin-head{background:var(--rl-amber)}.rl-pin.is-style .rl-pin-num{color:#151208}.rl-pin.is-group .rl-pin-head{background:var(--rl-sky)}.rl-pin.is-group .rl-pin-num{color:#071724}.rl-pin.is-resolved .rl-pin-head{background:var(--rl-emerald);opacity:0.72}.rl-pin.is-selected .rl-pin-head{box-shadow:0 0 0 4px rgba(225,29,46,0.35),0 8px 20px rgba(0,0,0,0.55)}.rl-pin-preview{position:fixed;top:0;left:0;z-index:55;pointer-events:none;max-width:250px;padding:8px 11px;border-radius:10px;background:var(--rl-bg-solid);border:1px solid var(--rl-border-strong);box-shadow:var(--rl-shadow-card);will-change:transform;animation:rl-preview-fade 120ms var(--rl-ease)}.rl-pin-preview-title{font-family:var(--rl-font-mono);font-size:11px;color:var(--rl-ink);font-weight:600;margin-bottom:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-pin-preview-body{font-size:12px;color:var(--rl-text);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.rl-compass{position:fixed;top:0;left:0;z-index:42;pointer-events:auto;padding:5px 10px;border-radius:9px;background:var(--rl-bg);backdrop-filter:blur(16px);border:1px solid var(--rl-border-strong);box-shadow:var(--rl-shadow-island);display:flex;align-items:center;gap:6px;font-family:var(--rl-font-mono);font-size:11px;font-weight:600;color:var(--rl-text);will-change:transform;transition:border-color 140ms var(--rl-ease),scale 140ms var(--rl-ease)}.rl-compass:hover{border-color:var(--rl-ink);scale:1.04}.rl-card{position:fixed;z-index:65;pointer-events:auto;width:356px;max-width:calc(100vw - 24px);max-height:calc(100vh - 118px);display:flex;flex-direction:column;border-radius:var(--rl-radius-card);background:var(--rl-bg);backdrop-filter:blur(24px) saturate(165%);border:1px solid var(--rl-border);box-shadow:var(--rl-shadow-card),var(--rl-specular);overflow:hidden;contain:layout style;animation:rl-enter-up 200ms var(--rl-ease)}.rl-card.is-workbench{width:392px;max-height:min(560px,calc(100vh - 124px))}.rl-pop-head{flex-shrink:0;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:11px 12px 10px 14px;border-bottom:1px solid var(--rl-border);background:rgba(255,255,255,0.02);cursor:move;user-select:none}.rl-pop-title-wrap{min-width:0;display:flex;flex-direction:column;gap:2px}.rl-pop-title{font-family:var(--rl-font-display);font-size:14px;font-weight:600;color:var(--rl-text);letter-spacing:-0.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-pop-sub{font-family:var(--rl-font-mono);font-size:11px;color:var(--rl-text-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-pop-actions{display:flex;align-items:center;gap:4px;flex-shrink:0}.rl-icon-btn{width:28px;height:28px;border-radius:7px;display:grid;place-items:center;color:var(--rl-text-dim);transition:background 130ms var(--rl-ease),color 130ms var(--rl-ease)}.rl-icon-btn:hover{background:var(--rl-surface-hover);color:var(--rl-text)}.rl-icon-btn.is-active{background:var(--rl-ink-soft);color:var(--rl-ink)}.rl-icon-btn.is-danger:hover{background:rgba(244,63,94,0.16);color:var(--rl-danger)}.rl-icon-btn:disabled{opacity:0.35;cursor:not-allowed}.rl-pop-body{min-height:0;flex:1;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:11px}.rl-pop-body::-webkit-scrollbar,.rl-drawer-body::-webkit-scrollbar{width:6px}.rl-pop-body::-webkit-scrollbar-thumb,.rl-drawer-body::-webkit-scrollbar-thumb{background:var(--rl-border-strong);border-radius:6px}.rl-pop-foot{flex-shrink:0;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 14px;border-top:1px solid var(--rl-border);background:rgba(0,0,0,0.14)}#rl-root[data-theme=\"light\"] .rl-pop-foot{background:rgba(21,23,28,0.03)}.rl-btn{height:32px;padding:0 12px;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:12.5px;font-weight:600;background:var(--rl-surface);border:1px solid var(--rl-border);color:var(--rl-text);transition:background 140ms var(--rl-ease),border-color 140ms var(--rl-ease),transform 100ms var(--rl-ease)}.rl-btn:hover{background:var(--rl-surface-hover);border-color:var(--rl-border-strong)}.rl-btn:active{transform:scale(0.98)}.rl-btn.is-primary{background:var(--rl-ink);border-color:transparent;color:var(--rl-ink-fg);box-shadow:0 4px 14px rgba(225,29,46,0.32)}.rl-btn.is-primary:hover{background:var(--rl-ink-hover)}.rl-btn.is-sm{height:26px;padding:0 9px;font-size:11.5px;border-radius:7px}.rl-btn.is-ghost{background:transparent;border-color:transparent;color:var(--rl-text-dim)}.rl-btn.is-ghost:hover{background:var(--rl-surface);color:var(--rl-text)}.rl-scope-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-shrink:0}.rl-seg-sm{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:8px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-seg-btn{height:24px;padding:0 8px;border-radius:6px;font-size:11px;font-weight:600;color:var(--rl-text-dim);transition:background 130ms var(--rl-ease),color 130ms var(--rl-ease)}.rl-seg-btn:hover{color:var(--rl-text)}.rl-seg-btn.is-active{background:var(--rl-surface-hover);color:var(--rl-text);box-shadow:0 1px 3px rgba(0,0,0,0.25)}.rl-templates{display:flex;flex-wrap:wrap;gap:5px;flex-shrink:0}.rl-tmpl-btn{padding:4px 8px;border-radius:7px;background:var(--rl-surface);border:1px solid var(--rl-border);font-size:11.5px;color:var(--rl-text-dim);transition:border-color 130ms var(--rl-ease),color 130ms var(--rl-ease),background 130ms var(--rl-ease)}.rl-tmpl-btn:hover{border-color:var(--rl-ink);color:var(--rl-text);background:var(--rl-ink-soft)}.rl-textarea-shell{position:relative;border-radius:10px;background:var(--rl-recessed);border:1px solid var(--rl-border);overflow:hidden;transition:border-color 140ms var(--rl-ease)}.rl-textarea-shell:focus-within{border-color:var(--rl-ink)}.rl-textarea{width:100%;min-height:78px;max-height:180px;padding:10px 11px 12px;border:0;background:transparent;color:var(--rl-text);font-size:13px;line-height:1.5;resize:vertical;outline:none}.rl-textarea::placeholder{color:var(--rl-text-muted)}.rl-char-track{height:2.5px;width:100%;background:rgba(255,255,255,0.06)}.rl-char-bar{height:100%;width:0%;background:var(--rl-ink);transition:width 120ms var(--rl-ease),background 160ms var(--rl-ease)}.rl-char-bar.is-warn{background:var(--rl-amber)}.rl-char-bar.is-over{background:var(--rl-danger)}.rl-attach-preview{position:relative;border-radius:9px;overflow:hidden;border:1px solid var(--rl-border);background:var(--rl-recessed)}.rl-attach-preview img{display:block;width:100%;max-height:132px;object-fit:cover}.rl-attach-remove{position:absolute;top:6px;right:6px;width:24px;height:24px;border-radius:6px;background:rgba(12,14,18,0.85);color:#ffffff;display:grid;place-items:center}.rl-breadcrumbs{display:flex;flex-wrap:wrap;align-items:center;gap:3px;padding:6px 8px;border-radius:8px;background:var(--rl-recessed);border:1px solid var(--rl-border);flex-shrink:0}.rl-crumb{font-family:var(--rl-font-mono);font-size:11px;color:var(--rl-text-dim);padding:2px 5px;border-radius:5px}.rl-crumb:hover{background:var(--rl-surface-hover);color:var(--rl-text)}.rl-crumb.is-leaf{color:var(--rl-ink);font-weight:600}.rl-crumb-sep{color:var(--rl-text-muted);font-size:10px}.rl-source-strip{display:flex;flex-direction:column;gap:3px;padding:6px 9px;border-radius:8px;background:var(--rl-recessed);border:1px solid var(--rl-border);font-family:var(--rl-font-mono);font-size:11px;min-width:0;flex-shrink:0}.rl-source-card{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:9px;background:var(--rl-recessed);border:1px solid var(--rl-border);flex-shrink:0}.rl-source-head{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0}.rl-source-ident{display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden}.rl-source-fw{flex-shrink:0;padding:1px 6px;border-radius:5px;font-family:var(--rl-font-mono);font-size:9.5px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;background:var(--rl-surface-hover);color:var(--rl-text);border:1px solid var(--rl-border)}.rl-source-fw.is-react{color:#38bdf8;border-color:rgba(56,189,248,0.35);background:rgba(56,189,248,0.12)}.rl-source-fw.is-next{color:var(--rl-text);border-color:var(--rl-border-strong);background:var(--rl-surface-hover)}.rl-source-fw.is-vue{color:#4ade80;border-color:rgba(74,222,128,0.35);background:rgba(34,197,94,0.12)}.rl-source-fw.is-svelte{color:#fb923c;border-color:rgba(251,146,60,0.35);background:rgba(249,115,22,0.14)}.rl-source-fw.is-astro{color:#c084fc;border-color:rgba(192,132,252,0.35);background:rgba(168,85,247,0.14)}#rl-root[data-theme=\"light\"] .rl-source-fw.is-react{color:#0369a1;background:rgba(3,105,161,0.1)}#rl-root[data-theme=\"light\"] .rl-source-fw.is-vue{color:#15803d;background:rgba(21,128,61,0.1)}#rl-root[data-theme=\"light\"] .rl-source-fw.is-svelte{color:#c2410c;background:rgba(194,65,12,0.1)}#rl-root[data-theme=\"light\"] .rl-source-fw.is-astro{color:#7e22ce;background:rgba(126,34,206,0.1)}.rl-source-comp{font-family:var(--rl-font-mono);font-size:11.5px;font-weight:600;color:var(--rl-sky);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-source-loc{font-family:var(--rl-font-mono);font-size:11px;color:var(--rl-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}.rl-source-meta{font-family:var(--rl-font-mono);font-size:10.5px;color:var(--rl-emerald);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-source-stack{font-family:var(--rl-font-mono);font-size:10px;color:var(--rl-text-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-list-source{font-family:var(--rl-font-mono);font-size:10.5px;color:var(--rl-sky);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:-2px}.rl-range-row{display:flex;align-items:center;gap:8px}.rl-range{flex:1;accent-color:var(--rl-ink)}.rl-drawer{position:fixed;top:16px;right:16px;bottom:84px;width:min(416px,calc(100vw - 24px));max-width:calc(100vw - 24px);z-index:62;pointer-events:auto;display:flex;flex-direction:column;border-radius:16px;background:var(--rl-bg);backdrop-filter:blur(24px) saturate(165%);border:1px solid var(--rl-border);box-shadow:var(--rl-shadow-card),var(--rl-specular);overflow:hidden;contain:layout style;animation:rl-enter-right 220ms var(--rl-ease)}.rl-drawer-head{flex-shrink:0;min-width:0;padding:12px 14px 10px;border-bottom:1px solid var(--rl-border);display:flex;align-items:center;justify-content:space-between;gap:8px}.rl-drawer-title{min-width:0;font-family:var(--rl-font-display);font-size:14.5px;font-weight:700;letter-spacing:-0.015em;display:flex;align-items:center;gap:8px;overflow:hidden}.rl-drawer-title span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rl-drawer-tabs{flex-shrink:0;display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:8px 12px;border-bottom:1px solid var(--rl-border);background:var(--rl-recessed);overflow-x:hidden}.rl-filter-tab{height:26px;padding:0 8px;border-radius:7px;font-size:11px;font-weight:600;color:var(--rl-text-dim);white-space:nowrap;display:inline-flex;align-items:center;gap:4px;flex-shrink:0;font-variant-numeric:tabular-nums;transition:background 130ms var(--rl-ease),color 130ms var(--rl-ease)}.rl-tab-count{font-family:var(--rl-font-mono);font-size:10.5px;font-weight:600;opacity:0.72}.rl-filter-tab.is-active .rl-tab-count{color:var(--rl-ink);opacity:1}.rl-filter-tab:hover{color:var(--rl-text);background:var(--rl-surface)}.rl-filter-tab.is-active{background:var(--rl-surface-hover);color:var(--rl-text);box-shadow:inset 0 0 0 1px var(--rl-border-strong)}.rl-drawer-body{min-height:0;flex:1;overflow-x:hidden;overflow-y:auto;scrollbar-width:thin;padding:10px 12px;display:flex;flex-direction:column;gap:8px}.rl-list-item{flex-shrink:0;min-width:0;padding:10px 11px;border-radius:10px;background:var(--rl-surface);border:1px solid var(--rl-border);display:flex;flex-direction:column;gap:6px;overflow:hidden;transition:border-color 140ms var(--rl-ease),background 140ms var(--rl-ease)}.rl-list-item:hover{border-color:var(--rl-border-strong);background:var(--rl-surface-hover)}.rl-list-item.is-selected{border-color:var(--rl-ink)}.rl-list-top{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 8px;min-width:0}.rl-list-label{display:flex;align-items:center;gap:7px;min-width:0;font-family:var(--rl-font-mono);font-size:11.5px;font-weight:600;color:var(--rl-text)}.rl-list-selector{font-size:11px;color:var(--rl-sky);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rl-list-idx{width:20px;height:20px;border-radius:6px;background:var(--rl-ink);color:#ffffff;font-size:10.5px;display:grid;place-items:center;flex-shrink:0}.rl-list-idx.is-style{background:var(--rl-amber);color:#141007}.rl-list-idx.is-resolved{background:var(--rl-emerald)}.rl-list-text{font-size:12.5px;color:var(--rl-text-dim);line-height:1.45;overflow-wrap:anywhere;min-width:0}.rl-list-foot{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 8px;font-size:11px;color:var(--rl-text-muted)}.rl-empty-state{padding:36px 16px;text-align:center;color:var(--rl-text-dim);display:flex;flex-direction:column;align-items:center;gap:8px}.rl-toast-stack{position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:85;pointer-events:none;display:flex;flex-direction:column;align-items:center;gap:8px}.rl-toast{pointer-events:auto;display:flex;align-items:center;gap:10px;padding:9px 13px;border-radius:10px;background:var(--rl-bg-solid);border:1px solid var(--rl-border-strong);box-shadow:var(--rl-shadow-island);font-size:12.5px;color:var(--rl-text);animation:rl-enter-up 180ms var(--rl-ease)}.rl-toast-action{padding:3px 8px;border-radius:6px;background:var(--rl-ink);color:var(--rl-ink-fg);font-size:11.5px;font-weight:600}.rl-tool-btn.has-diff-ready{border-color:rgba(245,158,11,0.45)}.rl-tool-btn.has-diff-ready .rl-count.is-diff{background:var(--rl-amber);color:#111318}@keyframes rl-rec-pulse{0%,100%{opacity:1;transform:scale(1);box-shadow:0 0 0 0 rgba(225,29,46,0.65)}50%{opacity:0.72;transform:scale(0.92);box-shadow:0 0 0 5px rgba(225,29,46,0)}}.rl-card.is-wide{width:396px}.rl-rec-dot{width:8px;height:8px;border-radius:50%;background:#ff2b43;flex-shrink:0;animation:rl-rec-pulse 1.1s ease-in-out infinite}.rl-tool-btn.rl-rec-btn.is-recording{background:rgba(225,29,46,0.22);border-color:rgba(225,29,46,0.62);color:#ffffff;font-variant-numeric:tabular-nums}#rl-root[data-theme=\"light\"] .rl-tool-btn.rl-rec-btn.is-recording{background:rgba(200,20,36,0.14);color:var(--rl-ink)}.rl-pin.has-repro::after{content:\"\";position:absolute;top:-1px;right:-1px;width:8px;height:8px;border-radius:50%;background:#ff2b43;border:1.5px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.4)}.rl-pin-preview-repro{margin-top:4px;padding-top:4px;border-top:1px solid var(--rl-border);font-family:var(--rl-font-mono);font-size:10px;color:var(--rl-ink);font-weight:600}.rl-tool-btn.has-ref-active{border-color:rgba(56,189,248,0.45)}.rl-ref-pin-strip{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:8px;background:rgba(56,189,248,0.1);border:1px solid rgba(56,189,248,0.28)}#rl-root[data-theme=\"light\"] .rl-ref-pin-strip{background:rgba(3,105,161,0.06);border-color:rgba(3,105,161,0.22)}.rl-ref-pin-strip-head{display:flex;align-items:center;justify-content:space-between;gap:6px}.rl-ref-pin-strip-title{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:700;color:var(--rl-sky)}.rl-ref-pin-strip-meta{font-size:10.5px;line-height:1.4;color:var(--rl-text);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.rl-vp-menu.is-env-studio{width:min(328px,calc(100vw - 24px));padding:12px;gap:10px;max-height:min(74vh,520px);overflow-y:auto}.rl-env-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.rl-env-title{font-size:12.5px;font-weight:700;color:var(--rl-text);letter-spacing:-0.01em}.rl-env-reset-btn{height:22px;padding:0 8px;border-radius:6px;border:1px solid var(--rl-border);background:var(--rl-surface);color:var(--rl-text-dim);font-size:11px;font-weight:600;transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease)}.rl-env-reset-btn:hover{background:var(--rl-ink-soft);color:var(--rl-ink);border-color:var(--rl-ink)}.rl-env-group{display:flex;flex-direction:column;gap:5px}.rl-env-label-row{display:flex;align-items:baseline;justify-content:space-between;gap:8px}.rl-env-label{font-size:11px;font-weight:600;color:var(--rl-text-dim)}.rl-env-meta{font-size:10px;color:var(--rl-text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-env-seg{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;padding:3px;border-radius:9px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-env-vp-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:3px;padding:3px;border-radius:9px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-env-seg-btn{height:26px;padding:0 4px;border-radius:6px;font-size:11.5px;font-weight:600;color:var(--rl-text-dim);white-space:nowrap;font-variant-numeric:tabular-nums;transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease)}.rl-env-seg-btn:hover{color:var(--rl-text);background:var(--rl-surface)}.rl-env-seg-btn.is-active{background:var(--rl-ink);color:#ffffff}.rl-env-toggle-row{width:100%;padding:7px 9px;border-radius:8px;border:1px solid var(--rl-border);background:var(--rl-recessed);display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;transition:background 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-env-toggle-row:hover{background:var(--rl-surface)}.rl-env-toggle-row.is-active{border-color:var(--rl-ink);background:var(--rl-ink-soft)}.rl-env-toggle-copy{display:flex;flex-direction:column;gap:2px;min-width:0}.rl-env-toggle-title{font-size:11.5px;font-weight:600;color:var(--rl-text)}.rl-env-toggle-sub{font-size:10px;color:var(--rl-text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rl-env-switch{flex-shrink:0;padding:2px 7px;border-radius:5px;font-family:var(--rl-font-mono);font-size:10.5px;font-weight:700;background:var(--rl-surface);color:var(--rl-text-dim)}.rl-env-toggle-row.is-active .rl-env-switch{background:var(--rl-ink);color:#ffffff}.rl-env-diag{display:flex;flex-direction:column;gap:6px;padding:8px 9px;border-radius:8px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-env-diag-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.rl-env-diag-status{font-size:11px;font-weight:600;font-variant-numeric:tabular-nums}.rl-env-diag-status.is-ok{color:var(--rl-emerald,#22c55e)}.rl-env-diag-status.is-warn{color:var(--rl-amber,#f59e0b)}.rl-env-link-btn{font-size:11px;font-weight:600;color:var(--rl-sky,#38bdf8);white-space:nowrap}.rl-env-link-btn:hover{text-decoration:underline}.rl-env-clipped-list{display:flex;flex-direction:column;gap:3px}.rl-env-clipped-item{width:100%;padding:4px 7px;border-radius:6px;background:var(--rl-surface);display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10.5px;color:var(--rl-text);transition:background 120ms var(--rl-ease)}.rl-env-clipped-item:hover{background:var(--rl-surface-hover)}.rl-env-clipped-lbl{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rl-env-clipped-ov{flex-shrink:0;color:var(--rl-amber,#f59e0b);font-weight:600;font-variant-numeric:tabular-nums}.rl-sim-pin-strip{display:flex;flex-direction:column;gap:3px;padding:7px 9px;border-radius:8px;background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.28)}#rl-root[data-theme=\"light\"] .rl-sim-pin-strip{background:rgba(180,83,9,0.06);border-color:rgba(180,83,9,0.24)}.rl-sim-pin-strip-head{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:700;color:var(--rl-amber,#f59e0b)}.rl-sim-pin-strip-meta{font-size:10.5px;line-height:1.4;color:var(--rl-text);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.rl-dock-wrap[data-tier=\"compact-desktop\"] .rl-dock{gap:4px;padding:5px 7px}.rl-dock-wrap[data-tier=\"compact-desktop\"] .rl-tool-btn{padding:0 8px;gap:5px;font-size:12px}.rl-dock-wrap[data-tier=\"compact-desktop\"] .rl-tool-btn.is-icon{width:31px;padding:0}.rl-dock-wrap[data-tier=\"tablet\"] .rl-dock{gap:4px;padding:5px 7px}.rl-dock-wrap[data-tier=\"tablet\"] .rl-seg-track{gap:2px;padding:2px}.rl-dock-wrap[data-tier=\"tablet\"] .rl-tool-btn{height:34px;padding:0 7px;gap:4px;font-size:12px}.rl-dock-wrap[data-tier=\"tablet\"] .rl-tool-btn.is-icon{width:34px;padding:0}.rl-dock-wrap[data-tier=\"tablet\"] .rl-divider{margin:0 1px;height:18px}.rl-dock-wrap[data-tier=\"mobile\"] .rl-dock{gap:4px;padding:5px 6px}.rl-dock-wrap[data-tier=\"mobile\"] .rl-seg-track{gap:2px;padding:2px}.rl-dock-wrap[data-tier=\"mobile\"] .rl-tool-btn{height:34px;padding:0 7px;gap:4px;font-size:11.5px;flex-shrink:0}.rl-dock-wrap[data-tier=\"mobile\"] .rl-tool-btn.is-icon{width:34px;padding:0}.rl-dock-wrap[data-tier=\"mobile\"] .rl-tool-btn.has-count{padding:0 7px}.rl-dock-wrap[data-tier=\"mobile\"] .rl-brand-mark{width:26px;height:26px}.rl-dock-wrap[data-compact-mobile=\"1\"] .rl-dock{gap:2px;padding:4px 4px}.rl-dock-wrap[data-compact-mobile=\"1\"] .rl-seg-track{gap:1px;padding:1px}.rl-dock-wrap[data-compact-mobile=\"1\"] .rl-tool-btn{height:30px;padding:0 4px;gap:2px}.rl-dock-wrap[data-compact-mobile=\"1\"] .rl-tool-btn.is-icon{width:28px;padding:0}.rl-dock-wrap[data-compact-mobile=\"1\"] .rl-brand-mark{width:22px;height:22px;border-radius:7px}.rl-dock-wrap[data-compact-mobile=\"1\"] .rl-dock{flex-wrap:wrap;justify-content:center;row-gap:2px}.rl-tool-dot{position:absolute;top:4px;right:4px;width:6px;height:6px;border-radius:999px;background:var(--rl-ink);box-shadow:0 0 0 1.5px var(--rl-bg-solid);pointer-events:none}.rl-tool-dot.is-diff{background:var(--rl-amber,#f59e0b)}.rl-dock-more-menu{position:fixed;z-index:70;pointer-events:auto;padding:10px;border-radius:14px;background:var(--rl-bg);backdrop-filter:blur(22px) saturate(165%);border:1px solid var(--rl-border-strong);box-shadow:var(--rl-shadow-card),var(--rl-specular);display:flex;flex-direction:column;gap:9px;max-height:min(64vh,420px);overflow-y:auto;animation:rl-pop-in 150ms var(--rl-ease)}.rl-more-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 2px}.rl-more-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.rl-more-tile{min-height:42px;padding:7px 9px;border-radius:10px;border:1px solid var(--rl-border);background:var(--rl-recessed);color:var(--rl-text);display:flex;align-items:center;gap:8px;text-align:left;min-width:0;transition:background 130ms var(--rl-ease),border-color 130ms var(--rl-ease),transform 110ms var(--rl-ease)}.rl-more-tile:hover{background:var(--rl-surface-hover);border-color:var(--rl-border-strong)}.rl-more-tile:active{transform:scale(0.98)}.rl-more-tile.is-active{background:var(--rl-ink);border-color:transparent;color:var(--rl-ink-fg)}.rl-more-tile.is-passive{background:var(--rl-ink-soft);border-color:var(--rl-ink)}.rl-more-tile-ico{width:24px;height:24px;border-radius:7px;background:var(--rl-surface);display:grid;place-items:center;flex-shrink:0;color:var(--rl-text-dim)}.rl-more-tile.is-active .rl-more-tile-ico{background:rgba(255,255,255,0.18);color:var(--rl-ink-fg)}.rl-more-tile.is-passive .rl-more-tile-ico{color:var(--rl-ink)}.rl-more-tile-copy{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}.rl-more-tile-label{font-size:11.5px;font-weight:600;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-more-tile-sub{font-size:10px;color:var(--rl-text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-more-tile.is-active .rl-more-tile-sub{color:rgba(255,255,255,0.8)}.rl-more-tile-badge{flex-shrink:0;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:var(--rl-amber,#f59e0b);color:#14161b;font-size:10.5px;font-weight:700;display:inline-flex;align-items:center;justify-content:center}@media (max-width:680px){.rl-ribbon{max-width:calc(100% - 16px);gap:6px;padding:5px 8px 5px 10px;font-size:11.5px}.rl-ribbon.rl-repro-hud{max-width:calc(100% - 16px)}.rl-repro-hud-row{flex-wrap:wrap;justify-content:center;gap:5px;padding:6px 8px}.rl-repro-live-counts{display:none}.rl-tool-btn.rl-rec-btn.is-recording{width:auto;padding:0 7px}.rl-drawer{top:auto;left:10px;right:10px;bottom:72px;width:auto;max-width:none;height:min(56vh,460px)}.rl-drawer-head{padding:10px 12px 9px}.rl-drawer-title{font-size:13.5px}.rl-drawer-tabs{padding:7px 10px;gap:4px}.rl-filter-tab{padding:0 7px;font-size:11px}.rl-drawer-body{padding:8px 10px}.rl-card,.rl-card.is-wide,.rl-card.is-workbench{width:calc(100vw - 20px);left:10px !important;max-height:calc(100vh - 110px)}.rl-draw-wrap[data-dock^=\"top-\"]{top:10px;left:10px;right:10px;transform:none}.rl-draw-wrap[data-dock^=\"bottom-\"]{bottom:76px;left:10px;right:10px;transform:none}.rl-draw-bar{max-width:100%;flex-wrap:wrap;justify-content:center;gap:5px;row-gap:6px;padding:6px 8px}}#rl-root .rl-dock-wrap.is-dragging-dock .rl-dock-inner,#rl-root .rl-draw-wrap.is-dragging-dock .rl-draw-inner{transition:none}@media (prefers-reduced-motion:reduce){#rl-root *,#rl-root *::before,#rl-root *::after{animation-duration:0.01ms !important;transition-duration:0.01ms !important}}";
const UI_LOCALES={"en":{"pickHint":"Click any element to attach a prompt · Esc cancels","adjustHint":"Click an element to adjust · Esc cancels","commentTool":"Comment","commentTitle":"Comment","adjustTool":"Adjust","adjustTitle":"Adjust","composerPlaceholder":"What should change here?","sendTitle":"Save annotation (Enter)","shotOn":"Screenshot attached","composerClose":"Close and cancel the comment","pasteTooLarge":"Image too large (max 4 MB)","pasteRemove":"Remove attached image","charCountHint":"Recommended up to 300 characters","undo":"Undo","pseudoElement":"Element","cssPastedApplied":"{n} adjustments applied","cssPastedIgnored":"{n} values ignored","eyedropper":"Pick a color from the page","eyedropperPickHint":"Sample the color from the capture (approximate) · Esc cancels","eyedropperFail":"Could not capture the page to pick a color","templatesLabel":"Templates","templateAlignDesign":"Align with the design","templateReduceSpacing":"Reduce spacing","templateIncreaseContrast":"Increase contrast","templateFixOverflow":"Fix overflow","templateExplainWhy":"Explain why this is a problem","attachesTo":"attaches to the session chat","savedHint":"Saved. Use Send on the card above the composer to dispatch","saveFailed":"Failed to save: ","editComment":"Edit the comment…","saveEdit":"Save edit","resolved":"Resolve","reopen":"Reopen","del":"Delete","pinStale":"Target not found. The pin is stale. Drag the marker to re-anchor.","ambiguousSelectorWarning":"This selector matches {n} elements on the page.","ambiguousSelectorDetail":"Selector: {selector}","focusMode":"Focus","focusModeExit":"Exit focus","focusModeActive":"Focusing: {label}. Press Esc to exit.","focusModeDismiss":"Dismiss focus mode","duplicatePin":"Duplicate","duplicateHint":"Click an element to duplicate this pin. Press Esc to cancel.","duplicateDone":"Pin duplicated.","pinDimensions":"Dimensions","ancestorTrail":"Click an ancestor to re-anchor","copyCss":"Copy CSS","cssCopied":"CSS copied to clipboard","cssCopyFailed":"Could not copy CSS","copySelector":"Copy selector","selectorCopied":"Selector copied","tokenSuggestions":"Design tokens","a11yTitle":"Accessibility","imgDetails":"Image details","unitToggle":"Toggle px / rem","viewportCustomHint":"200–4000 px","viewportCustomAdd":"Save custom width","viewportCustomInvalid":"Width must be between 200 and 4000 px","dictateTitle":"Dictate the comment","dictateListening":"Listening…","dictateDenied":"Microphone access was denied","dictateError":"Dictation failed","dictateUnsupported":"Dictation is not supported in this browser","tourSkip":"Skip","tourNext":"Next","tourFinish":"Finish","tourComment":"Comment mode: point at any element and write what should change.","tourAdjust":"Adjust mode: edit styles live with undo and redo.","tourDraw":"Draw mode: sketch over the page with brush and eraser.","tourSend":"Send the comment and the pending counter appears here until the agent resolves it.","imgDetailsFormat":"Format","imgDetailsSize":"Natural → rendered","imgDetailsUpscaled":"Served smaller than displayed ({p}% larger)","imgDetailsDownscaled":"Served larger than displayed ({p}% smaller)","imgDetailsAltMissing":"Missing alt attribute","a11yContrast":"Text contrast","a11yAccessibleName":"Accessible name","a11yImgAlt":"Image alt","a11yRole":"Role","a11yTargetSize":"Target size","a11yPass":"Pass","a11yFail":"Fail","a11yWarn":"Warn","a11yUnknown":"Unknown","a11yNotApplicable":"n/a","a11yFixApply":"Apply","a11yFixDiscard":"Discard","a11yFixContrastProposal":"Contrast {before} → {after} (ratio {ratioBefore} → {ratioAfter})","a11yFixAltProposal":"Alt text: {value}","a11yFixApplied":"Fix applied.","a11yFixDiscarded":"Fix discarded.","pinDeleted":"Annotation deleted.","a11yNoAutoFix":"No automatic fix for this check.","a11yFixContrastUnavailable":"This background cannot reach a 4.5:1 contrast ratio. Change the background instead.","auditFixComment":"Accessibility fix (text contrast)","auditFixCommentAlt":"Accessibility fix (image alt text)","groupBtn":"Group","groupHint":"Click elements to group, then press Enter","groupCreated":"Group created","viewportLabel":"Preview width","viewportReset":"Full width","rulerOnTitle":"Ruler on: hold Alt to measure","rulerOffTitle":"Ruler off","rulerAria":"Ruler","rulerAnchorHint":"Hold Alt and hover to measure · C to comment · Esc to clear","rulerMeasureSuffix":"Alt to measure","rulerParent":"Parent","rulerSpacingTitle":"Don't send the spacing","rulerSpacingAria":"Remove spacing","inspectorStates":"States","quality":"Capture quality","qualityDesc":"JPEG quality and maximum size of the crops","qualityLight":"Light","qualityStandard":"Standard","qualityHigh":"High","timeout":"Capture timeout (s)","timeoutDesc":"Seconds before a slow capture falls back to a simplified crop. 0 waits forever.","captureRunning":"Capturing the page…","captureSimplified":"Capturing without images…","captureCancel":"Cancel","captureTimeoutFallback":"The capture took too long; trying without images","captureTimeoutFailed":"The capture did not finish in time","auditCancel":"Cancel","auditPartial":"Partial results; the audit was interrupted","auditLimit":"Audit element limit","auditLimitDesc":"Maximum elements checked by the page audit (50 to 2000)","drawDock":"Drawing dock position","drawDockDesc":"Where the drawing toolbar docks","drawDockLeft":"Left (vertical)","drawDockTop":"Top (horizontal)","drawDockRight":"Right (vertical)","drawDockBottom":"Bottom (above the main dock)","toolbarDock":"Toolbar position","toolbarDockDesc":"Where the main toolbar docks","toolbarHide":"Hide the main toolbar","toolbarHideDesc":"Collapse the toolbar into a small grip","mainToolbarDock":"Toolbar position","mainToolbarDockDesc":"Where the main toolbar docks","mainToolbarDockBottomLeft":"Bottom left","mainToolbarDockBottomCenter":"Bottom center","mainToolbarDockBottomRight":"Bottom right","mainToolbarDockTopLeft":"Top left","mainToolbarDockTopCenter":"Top center","mainToolbarDockTopRight":"Top right","mainToolbarHide":"Hide the main toolbar","mainToolbarHideDesc":"Collapse the toolbar into a small grip","inspectorFilterPlaceholder":"Filter properties","inspectorFilterNoResults":"No properties match this filter","inspectorFilterClear":"Clear the filter","viewPending":"View pending annotations","sendNow":"Send the annotations to the agent now","sendBtn":"Send","discard":"Discard annotations","removePin":"Remove this pin","noComment":"(no comment)","panelClose":"Close (discards the preview)","commentOptional":"Comment (optional when there are adjustments)","cancelBtn":"Cancel","confirmBtn":"✓ Confirm","resetPrefix":"Restore · ","dragHint":"drag to adjust","presets":"presets","linkOn":"Unlink values","linkOff":"Link values","rawHint":"raw value (CSS syntax)","adjustSaved":"Adjustments saved. They attach to your next prompt.","deliveredToast":"Annotations delivered to the agent with your message","secText":"Text","secFill":"Fill","secTypography":"Typography","secSize":"Size & layout","secSpacing":"Spacing","secBorder":"Border","secConstraints":"Constraints & position","secEffects":"Effects","sizeWH":"Width × Height","marginQ":"Margin","paddingQ":"Padding","radiusQ":"Border radius","styleBold":"Bold","styleItalic":"Italic","styleUnderline":"Underline","shadowSX":"Offset X","shadowSY":"Offset Y","shadowBlur":"Blur","shadowSpread":"Spread","shadowColor":"Color","shadowInset":"Inset","tfTX":"Move X","tfTY":"Move Y","tfSX":"Scale X","tfSY":"Scale Y","tfRot":"Rotate","alignL":"L","alignC":"C","alignR":"R","alignJ":"J","prop.color":"Text color","prop.background-color":"Background","prop.opacity":"Opacity","prop.font-family":"Font","prop.font-weight":"Weight","prop.font-style":"Font style","prop.font-size":"Font size","prop.line-height":"Line height","prop.letter-spacing":"Letter spacing","prop.text-align":"Alignment","prop.text-decoration":"Decoration","prop.text-transform":"Case","prop.width":"Width","prop.height":"Height","prop.min-width":"Min width","prop.max-width":"Max width","prop.min-height":"Min height","prop.max-height":"Max height","prop.display":"Display","prop.position":"Position","prop.top":"Top","prop.right":"Right","prop.bottom":"Bottom","prop.left":"Left","prop.z-index":"Layer","prop.flex-direction":"Flex direction","prop.flex-wrap":"Flex wrap","prop.justify-content":"Justify content","prop.align-items":"Align items","prop.align-content":"Align content","prop.gap":"Gap","prop.row-gap":"Row gap","prop.column-gap":"Column gap","prop.overflow":"Overflow","prop.margin-top":"Margin top","prop.margin-right":"Margin right","prop.margin-bottom":"Margin bottom","prop.margin-left":"Margin left","prop.padding-top":"Padding top","prop.padding-right":"Padding right","prop.padding-bottom":"Padding bottom","prop.padding-left":"Padding left","prop.border-width":"Border width","prop.border-style":"Border style","prop.border-color":"Border color","prop.border-radius":"Border radius","prop.box-shadow":"Shadow","prop.transform":"Transform","drawTool":"Draw","drawTitle":"Free canvas","drawHint":"Draw over the page. Esc exits.","drawBrush":"Brush","drawErase":"Erase","drawText":"Text","drawRect":"Rectangle","drawCircle":"Ellipse","drawArrow":"Arrow","drawClear":"Clear drawings","drawExit":"Exit canvas","drawBlack":"Black","drawRed":"Red, for corrections","drawBlue":"Blue, for highlights","drawGreen":"Green","drawShapes":"Shapes","drawLine":"Line","drawStep":"Step","drawUndo":"Undo","drawRedo":"Redo","adjustUndo":"Undo","adjustRedo":"Redo","drawSend":"Add to chat","drawColor":"Color","drawWidth":"Thickness","drawThin":"Thin","drawMedium":"Medium","drawThick":"Thick","drawSentHint":"Added to chat. It follows your next message.","drawShotFail":"Could not capture the screen","drawWhite":"White","eyeTitle":"Show/hide pins","statusTitle":"Live Review active","toolbarMoveTitle":"Move toolbar (drag or click to dock · double-click to reset)","toolbarMoveAria":"Move toolbar","toolbarHiddenTitle":"Show toolbar","toolbarHideTitle":"Hide toolbar","toolbarDockedToast":"Toolbar docked {position}","pendingTitle":"Annotations waiting for your next prompt in the chat","pendingCount":"{n} pending","restoredPins":"Redline: {n} pin(s) restored","a11yAuditPage":"Page accessibility audit","a11yAuditScanned":"Scanned {scanned} elements, {findings} findings","a11yAuditNoIssues":"No accessibility issues found in the scanned elements.","a11yAuditGroupContrast":"Contrast","a11yAuditGroupName":"Accessible name","a11yAuditGroupAlt":"Image alt","a11yAuditGroupRole":"Role","a11yAuditGroupTargetSize":"Target size","a11yAuditGroupOverflow":"Horizontal overflow","a11yAuditIssuesCount":"{n} issues","title":"Point at elements on the page — the agent fixes the code","lang":"Language","langDesc":"Overlay and chat card language. Auto follows this app.","auto":"Auto (follow the app)","theme":"Theme","themeDesc":"How the overlay looks on the page","themeDark":"Dark","themeLight":"Light","themeContrast":"High contrast","hotkeys":"Shortcuts","hotkeyComment":"Comment mode key","hotkeyAdjust":"Adjust mode key","hotkeyDraw":"Draw mode key","capture":"Click here and press a key","duplicateKey":"That shortcut is already used by another mode. Pick a different one.","screenshot":"Screenshot","screenshotDesc":"Attach a cropped screenshot of the marked region with each pin","pad":"Context padding (px)","links":"Project","repo":"GitHub repository","issues":"Report an issue","saveError":"The settings were not saved","notLoaded":"The settings could not be read from the service, so they were not changed","unreachable":"Redline service unreachable","savedNote":"Saved","panelDrag":"Drag to move · double-click to reset","tplTitle":"Comment templates","tplDesc":"One-click messages inserted into the comment composer. Changes apply on save.","tplAdd":"Add template","tplEdit":"Edit","tplRemove":"Remove","tplSave":"Save","tplCancel":"Cancel","tplEmpty":"No custom templates - the built-in ones are used.","tplReset":"Restore defaults","tplPlaceholder":"Template text","tourReplay":"Show the tour again","tourReplayDesc":"The intro tour returns on the next page the overlay injects.","hotkeyHidePins":"Hide pins key","reservedKey":"\"{k}\" is reserved by the browser or the app and never reaches the page.","supportTitle":"Star the project on GitHub","supportMessage":"If the overlay saves you time, a ⭐ on GitHub takes seconds and helps other people find it.","starAction":"Star on GitHub","supportThanks":"Thank you! Every star helps the project reach more people.","supportDismiss":"Dismiss","update.title":"Updates","update.checking":"Checking for updates…","update.current":"You have the latest version.","update.available":"Version {version} is available.","update.installing":"Installing {version}…","update.restart":"Version {version} is installed. Restart the harness to finish.","update.manual":"Version {version} is available. This copy was not installed from npm; update it from Settings → Plugins.","update.failed":"Update check failed: {error}","update.version":"Version {version}","update.check":"Check for updates","update.install":"Update now","update.notes":"Release notes","update.whatsNew":"What's new","whatsNew.title":"What's new in {version}","whatsNew.close":"Close","whatsNew.star":"Enjoying Redline? ","whatsNew.starLink":"Star it on GitHub","whatsNew.starDismiss":"Don't ask again","support.star":"⭐","support.thanks":"Thank you! Every star helps the project reach more people.","alignCenter":"Align center","alignJustify":"Align justify","alignLeft":"Align left","alignRight":"Align right","all":"All","annotationFallback":"Annotation","annotationPinLabel":"Annotation pin","applyFix":"Apply & Pin","attachSpacing":"Box spacing","auditCheckAlt":"Missing image alt","auditCheckContrast":"Low text contrast","auditCheckName":"Missing accessible name","auditCheckOverflow":"Horizontal overflow","auditCheckTargetSize":"Undersized touch target","auditClean":"No issues in this category","auditCleanHint":"All scanned elements passed this check.","auditFixOverflowSummary":"Constrain {excess} overflow ({after})","auditFixPropSummary":"Fix {prop}: {before} → {after}","auditFixTargetSummary":"Resize target {before} → ≥{after}","auditLiveFixComment":"A11y live fix ({check}): {detail}","auditMeasured":"Measured {val}","auditScanningProgress":"Scanning DOM… {p}%","auditTabAlt":"Alt","auditTabOverflow":"Overflow","auditTabTarget":"Target","auditTitle":"A11y & Overflow Audit","back":"Back","borderRadius":"Border & Radius","boxScrubHint":"{prop} — drag left/right to scrub, click to type","cancel":"Cancel","cancelRevert":"Cancel & Revert","capturedPinContextAlt":"Captured pin context","close":"Close","composerTitle":"New Redline Note","confirmPin":"Confirm & Pin","copiedCss":"CSS patch copied","copiedSelector":"Selector copied","cssChangesCount":"{n} CSS change(s)","delete":"Delete","deletedPinToast":"Deleted Pin #{n}","dictate":"Voice dictation","dimensions":"Dimensions","directText":"Text Content","dragDock":"Drag to move toolbar · Double-click to recenter","dragDockBrand":"Redline Atelier · Drag to move","dragDrawDock":"Drag to move draw bar · Double-click to recenter","drawColorAmber":"Amber","drawColorBlue":"Cobalt","drawColorGreen":"Emerald","drawColorPurple":"Violet","drawColorRed":"Vermilion","drawColorWhite":"Chalk","drawDockMoveAria":"Move drawing toolbar","drawSelect":"Select & adjust points","drawStudioAria":"Vector Drawing Studio","drawWidthBold":"Bold","drawWidthMed":"Medium","drawWidthThin":"Thin","duplicate":"Duplicate pin","duplicatedPinToast":"Duplicated as Pin #{n}","editNote":"Edit comment","elevationShadow":"Elevation Shadow","fixAndPin":"Fix & Pin","groupConfirm":"Comment on {n}","groupedElementsCount":"{n} elements grouped","groupNoteTitle":"Group Feedback","hintAdjust":"Click an element to inspect Box Model, Tokens & CSS","hintAudit":"Review contrast, alt text, tap targets & overflow","hintComment":"Click any element to drop a pin · Hold Alt to measure","hintDraw":"Sketch callouts · Hold Shift for 15° snap · Esc to exit","hintGroup":"Select multiple elements, then annotate them together","hintRuler":"Hover elements to inspect Margin, Padding & Flex Gaps","hintViewport":"Preview viewport width active","imgScaleDownscaled":"downscaled","imgScaleUpscaled":"upscaled","imgTelemetryLine":"Natural {nw}×{nh} · Rendered {rw}×{rh}{scale}","inspect":"Inspect","jump":"Jump","layoutFlow":"Layout & Flow","ledgerEmpty":"No pins in this view","ledgerEmptyHint":"Press C to annotate any element or V to record live CSS edits.","ledgerTitle":"Pin Ledger","linkMarginSides":"Link all margin sides","linkPaddingSides":"Link all padding sides","liveFixApplied":"Live fix applied ({prop}) · Pin #{n}","modeAdjust":"Style Workbench","modeAudit":"A11y Audit","modeComment":"Comment","modeDraw":"Draw Studio","modeGroup":"Group","next":"Next","noPropMatches":"No matching CSS properties","note":"Feedback Note","open":"Open","pastedReferenceAlt":"Pasted reference","pause":"Pause","pinAriaLabel":"Pin {n}: {label}","pinKindComment":"comment","pinKindGroup":"group","pinKindStyle":"style","pinNumberLabel":"Pin #{n}","pinSaved":"Pin #{n} sent to agent","pinWord":"Pin","pinsCount":"{n} pins","play":"Play","previewFix":"Preview fix","primaryToolsAria":"Primary Tools","redo":"Redo","removeImage":"Remove image","rescan":"Rescan","reset":"Reset","resolve":"Resolve","resolvedStatus":"Resolved","ruler":"Optical Ruler","save":"Save","scrubMarginHint":"Drag left/right to scrub all margin sides","scrubPaddingHint":"Drag left/right to scrub all padding sides","searchProps":"Filter properties (e.g. padding, radius, shadow)…","sendPin":"Send Pin","sendSketch":"Send Sketch","sketchSent":"Sketch sent to agent","skip":"Skip","spotlight":"Toggle Focus Spotlight","styleAdjustedComment":"Adjusted {n} style property(ies)","styleInspectionNote":"Style inspection note","styleNotePlaceholder":"Optional note for agent…","styleWorkbench":"Style Workbench","surfaceColor":"Color & Tokens","tabLayout":"Layout","tabTypeFx":"Type & FX","tabVisual":"Visual","tfScale":"Scale","themeChanged":"Theme: {name}","themeNameDark":"Obsidian Studio","themeNameHc":"High Contrast AAA","themeNameLight":"Alabaster Paper","tmplContrastLabel":"Fix contrast","tmplContrastText":"Increase text contrast to pass WCAG AA (4.5:1+).","tmplCopyLabel":"Refine copy","tmplCopyText":"Shorten and clarify this copy for quicker scannability.","tmplMobileLabel":"Mobile wrap","tmplMobileText":"Check mobile wrapping and prevent horizontal overflow.","tmplSpacingLabel":"Tighten spacing","tmplSpacingText":"Tighten padding and alignment here to match surrounding rhythm.","toggleOff":"Off","toggleOn":"On","toolAudit":"Page A11y & Overflow Audit","toolbarAria":"Redline Atelier Toolbar","toolGroup":"Multi-element group","toolLedger":"Pin Ledger","toolRuler":"Optical Box-Model Ruler","toolThemeCycle":"Theme: {theme} (click to cycle)","tourAgentHandoff":"AGENT HANDOFF","tourAppliedBadge":"Applied ✓","tourBoxModelStudio":"BOX-MODEL STUDIO","tourCssBeforeAfter":"CSS BEFORE → AFTER","tourDialogLabel":"Redline Atelier Product Tour","tourDomMeta":"DOM + 2x Screenshot","tourDragScrub":"Drag to scrub","tourKicker1":"01 / POINT & ANNOTATE","tourKicker2":"02 / BOX-MODEL STUDIO","tourKicker3":"03 / LIVE A11Y & 3-POINT VECTOR","tourKicker4":"04 / MAGNETIC ISLAND & HANDOFF","tourLiveAudit":"LIVE A11Y AUDIT","tourLiveElement":"LIVE ELEMENT","tourMagneticSnap":"MAGNETIC ISLAND SNAP","tourMockCta":"Upgrade Workspace","tourMockSub":"Unlimited browser redlines & diffs","tourSampleBilling":"Quarterly billing summary","tourSampleCanvasLabel":"Raise contrast AA+","tourSampleNote":"Raise button contrast & radius to 12px","tourSentBadge":"Sent to Agent","tourStart":"Start redlining","tourStep1Desc":"Press C to lock onto live DOM nodes, dictate or type feedback, and stream selector + 2× screenshot context straight to your coding agent.","tourStep1Title":"Point at any element, drop a numbered redline pin","tourStep2Desc":"Press V to open the Style Workbench—drag directly on Margin/Padding fields to scrub pixels in real time and emit exact before/after CSS diffs.","tourStep2Title":"Drag-to-scrub spacing & edit live CSS diffs","tourStep3Desc":"Click Fix & Pin in the Audit Drawer (A) to preview contrast fixes live on the page, or press D for 3-point curved arrows and direct canvas text.","tourStep3Title":"Apply live A11y fixes & sketch directly on canvas","tourStep4Desc":"Drag the floating dock with frosted landing previews to any screen edge, and manage every pin, fix, and vector sketch in the Pin Ledger (L).","tourStep4Title":"Snap the drafting island anywhere, ship clean JSON","tourSyncedBadge":"SYNCED","tourTab1":"01 Pin","tourTab2":"02 Style","tourTab3":"03 Audit & Draw","tourTab4":"04 Dock & Agent","tourTimeline":"Preview timeline","tourTryAudit":"Run A11y Audit (A)","tourTryLedger":"Open Pin Ledger (L)","tourTryPin":"Try Pin Mode (C)","tourTryStyle":"Try Style Workbench (V)","tourVectorText":"3-POINT VECTOR & TEXT","transformFx":"Transform FX","tweakStyle":"Tweak CSS","typography":"Typography","visualBoxModel":"Interactive Box Model","vpDesktop":"Desktop","vpLaptop":"Laptop","vpMobile":"Mobile","vpTablet":"Tablet","componentStack":"Component stack","copiedSource":"Source location copied","copySource":"Copy source","sourceLocation":"Source location","baselineCapturedToast":"Baseline snapshot saved","baselinesReadyToast":"{n} baseline snapshot(s) ready to compare","diffAccept":"Accept","diffAcceptTitle":"Mark fix verified and clear baseline","diffAcceptedToast":"Fix verified · baseline cleared","diffAfterLabel":"After · Live","diffBeforeAlt":"Before baseline snapshot","diffBeforeLabel":"Before","diffBlink":"Before","diffBlinkHint":"Toggle full Before snapshot (Space)","diffCompare":"Compare","diffCompareBeforeAfter":"Compare Before / After","diffComputing":"Analyzing…","diffEmptyHint":"Drop a pin or style edit to save a Before snapshot automatically. After reload, compare Before vs After live.","diffEmptyTitle":"No saved baselines yet","diffExactMatch":"0.0% match","diffFollowUp":"Note","diffFollowUpTitle":"Add follow-up note on this element","diffModeOnion":"Onion","diffModePixel":"Diff","diffModeSplit":"Split","diffModesAria":"Comparison modes","diffNoBaselines":"No saved baselines on this page yet","diffOpacityAria":"Baseline opacity","diffRescan":"Recalculate pixel diff","diffShort":"Diff","diffTabBaselines":"Diffs","diffTargetMissing":"Element not found on this page","diffTitle":"Before / After Visual Diff","toolVisualDiff":"Before / After Visual Diff ({n} baseline)","reproTool":"Repro","toolReproTitle":"Record Bug Micro-Repro (3–8s + Trace)","reproDurationAria":"Clip duration","reproLiveAct":"{n} act","reproTabClipTitle":"Optionally record browser tab video clip","reproClipOn":"Clip ON","reproAddClip":"+ Clip","reproStopAttach":"Stop & Attach","modeReproPick":"Attach Repro","hintReproPick":"Click any element to attach the captured micro-repro · Esc cancels","reproAttachBtn":"Record Repro","reproRerecord":"Record again","reproRemove":"Remove micro-repro","reproCopyTrace":"Copy repro timeline","reproCopied":"Micro-repro timeline copied","reproModeClip":"Clip + Trace","reproModeFrames":"Frames + Trace","reproModeTrace":"Trace","reproStatActions":"{n} actions","reproStatDom":"{n} DOM","reproStatErrors":"{n} err","reproStatNet":"{n} 4xx/5xx","reproKeyframeAlt":"Captured repro keyframe","reproSignalsTitle":"Detected signals","reproFilterIssues":"Errors & Net","reproFilterActions":"Actions","reproTimelineEmpty":"No events in this filter.","reproAutoComment":"Bug micro-repro ({s}s · {act} actions, {err} errors, {net} 4xx/5xx)","reproCapturedToast":"Captured {s}s repro · {act} actions, {err} err, {net} 4xx/5xx","reproPickTargetToast":"{summary} — click any element to attach","reproCancelledToast":"Micro-repro cancelled","reproClipStartedToast":"Tab video clip recording active","reproClipFallbackToast":"Tab video skipped · capturing interaction trace & keyframes","toolReference":"Figma / Reference Overlay (Onion-Skin)","modeRefSnap":"Align Mockup","hintRefSnap":"Click any element to align the reference overlay over it · Esc cancels","refTitle":"Reference Overlay","refSubtitle":"Onion-Skin · Figma / Design Mockup","refDropTitle":"Paste (Ctrl+V), drop, or choose mockup","refDropHint":"PNG, WebP, JPEG or SVG · Align pixel-by-pixel over the live page","refDropActive":"Drop design mockup to mount Onion-Skin overlay","refSamplesLabel":"Quick demo Figma specs","refInvalidImage":"Could not read image — paste or drop a PNG, JPEG, WebP, or SVG","refLoaded":"Reference loaded ({w}×{h}) · Drag or nudge with arrows","refAligned":"Mockup aligned to element","refRemoved":"Reference overlay cleared","refToggleVis":"Show / hide mockup","refReplace":"Replace image","refRemove":"Remove mockup","refLocked":"Locked (Click-Through)","refUnlocked":"Unlocked (Move / Scale)","refAnnotate":"Annotate Divergence","refAnnotateHint":"Reference locked · Click any misaligned element to drop a pin","refOpacity":"Opacity","refScale":"Scale","refFitWidth":"Fit","refModeOnion":"Onion","refModeDiff":"Diff","refModeMultiply":"Multiply","refSplit":"Split","refSplitPos":"Split position","refSplitCurtain":"Curtain","refBlendAria":"Comparison blend mode","refAnchorScroll":"Scroll-Anchored","refAnchorFixed":"Viewport-Fixed","refSnapTitle":"Click any page element to align the mockup over it","refSnapElement":"Snap to Element","refNudgeHint":"Arrows nudge 1px · Shift+Arrows 10px when unlocked","refContextLabel":"Figma / Reference Alignment","refDetachContext":"Detach reference context","refAutoComment":"Alignment divergence vs {name}: {summary}","simStatesAria":"Force interactive states","simMatchedRules":"{n} CSS rule(s) matched","simNoMatchedRules":"0 CSS rules matched","simFocusRingOk":"Focus ring","simFocusRingMissing":"No visible focus ring (WCAG 2.4.7)","simForceStateAria":"Force :{state} state","simSchemeDark":"Dark","simSchemeLight":"Light","simSchemeAuto":"Dark/Light","simSchemeAutoOpt":"Auto","simSchemeCycleHint":"Cycle page color scheme (Auto → Dark → Light)","simZoom200Short":"Zoom 200%","simZoomHint":"Test WCAG 1.4.4 Resize Text / Zoom 200%","simTextSpacingShort":"WCAG 1.4.12","simTextSpacingHint":"Test WCAG 1.4.12 Text Spacing (1.5× line, 0.12em letter, 0.16em word)","styleStateNote":"State inspection ({state})","simClippedShort":"{n} clipped","simRibbonTag":"State Sim","simStudioTitle":"States & WCAG Simulator","simColorSchemeLabel":"Page Color Scheme","simSchemeRulesApplied":"{n} native @media rule(s) active","simSchemeTokenApplied":"color-scheme & root theme active","simZoomLabel":"Zoom / Reflow","simTextSpacingTitle":"Text Spacing (WCAG 1.4.12)","simReducedMotionTitle":"Reduced Motion","simReflowIssues":"{c} clipped · {x}px horiz. overflow","simReflowClean":"Clean reflow · 0 clipped","simOpenAudit":"A11y Audit","simResetToast":"Page state simulations reset","simPinContextLabel":"Simulated State","auditCheckClipping":"Text clipped (WCAG 1.4.4 / 1.4.12)","dockMoreToolsTitle":"More Tools","wbUseTokenHint":"Replace hardcoded value with {token} ({val})","wbContrastFixedToast":"Contrast fixed → {val}","wbContrastLargeMeta":"Large text ({px}px) · AA ≥ 3.0","wbContrastNormalMeta":"Normal ({px}px) · AA ≥ 4.5","wbFixWithToken":"Fix AA ({tok})","wbFixContrastAA":"Fix AA","wbContrastLiveTitle":"Live WCAG contrast ({fg} on {bg})","wbTokensDetected":"{n} :root tokens","wbToggleTracksTitle":"Toggle live Flex / Grid tracks overlay on page","wbTracksOn":"Tracks ON","wbTracksOff":"Tracks OFF","wbWrap":"Wrap","wbFlexDirWrap":"Direction & Wrap","wbGridColumns":"Grid Columns","wbColGap":"Column gap","wbRowGap":"Row gap","wbJustifyItems":"Justify items","auditCheckFocusOrder":"Broken focus order (tabindex)","auditCheckFocusVisible":"Missing :focus-visible indicator","auditCheckHeadingOrder":"Heading hierarchy skipped","auditCheckImageCls":"Image missing width/height (CLS)","auditBatchBtn":"390 + 1440","auditBatchTitle":"Scan Mobile (390px) and Desktop (1440px) together","auditBatchPhaseMobile":"Scanning Mobile (390px)…","auditBatchPhaseDesktop":"Scanning Desktop (1440px)…","auditBatchGroupLabel":"Viewport Breakpoints","auditBpMobile":"Mobile 390px","auditBpDesktop":"Desktop 1440px","auditBpBoth":"Both","auditTabFocus":"Focus","auditTabHeadings":"Headings","auditTabMedia":"CLS / Alt","auditTabNames":"Names","auditGroupMobile":"Mobile · 390px only","auditGroupDesktop":"Desktop · 1440px only","auditGroupBoth":"Both · 390px & 1440px","auditPreviewMobile":"Preview 390px","auditResetViewport":"Reset 1440px","drawStepsPanelAria":"Linked Step Notes","drawStepNotesTitle":"Step Notes ({n})","drawRedactTitle":"Redacted Regions","drawRedactCount":"{n} blurred","drawStepNotePlaceholder":"Describe step #{n} for agent…","drawRedactHint":"Sensitive regions will be irreversibly pixelated before sending the screenshot.","drawStepArrowHint":"Numbered arrow linked to agent notes (1, 2, 3)","drawStepArrow":"Numbered arrow","drawRedactToolHint":"Blur / Redact sensitive data (click element or drag box)","drawRedactTool":"Blur / Redact","drawRedactMosaic":"Blur / Mosaic","drawRedactSolid":"Solid Blackout","drawSnapOnHint":"Smart DOM Snap ON (hold Alt to bypass)","drawSnapOffHint":"Smart DOM Snap OFF (click to enable)","drawSnapLabel":"Smart DOM Snap"}};
for(const lang of Object.keys(UI_LOCALES)){
__locales[lang]=UI_LOCALES[lang];
}
const entry=__req("index.js");
entry.bootRedlineOverlay({cssText:REDLINE_CSS,locales:__locales});
})();
