(function(){"use strict";const __mods=Object.create(null);__mods["core/repro-playwright.js"]=function(__req,exports){const MAX_PLAYWRIGHT_STEPS=28;const MAX_PLAYWRIGHT_CHARS=5800;function sanitizeTestTitle(raw){const clean=String(raw||"micro-repro verification")
.replace(/[\r\n\t]+/g," ")
.replace(/\s{2,}/g," ")
.trim()
.slice(0,72);return clean||"micro-repro verification";}
function safeComment(raw,maxLen=110){return String(raw||"")
.replace(/[\r\n]+/g," ")
.replace(/\s{2,}/g," ")
.trim()
.slice(0,maxLen);}
function normalizePlaywrightKey(rawKey){const k=String(rawKey||"").trim();if(!k)return"Enter";if(k===" ")return"Space";return k;}
function sampleInputForEvent(ev){const detail=String(ev?.detail||"");if(/secret/i.test(detail)){return{value:"TEST_SECRET_VALUE",isSecret:true};}
const lenMatch=/length=(\d+)/.exec(detail);const targetLen=lenMatch?Math.max(1,Math.min(24,Number(lenMatch[1])||4)):4;const label=`${ev?.label||""} ${ev?.selector||""}`.toLowerCase();if(label.includes("email"))return{value:"test@example.com",isSecret:false};if(label.includes("search")||label.includes("query"))return{value:"sample query",isSecret:false};if(label.includes("phone")||label.includes("tel"))return{value:"5550100",isSecret:false};if(label.includes("url")||label.includes("link"))return{value:"https://example.com",isSecret:false};return{value:"test".repeat(Math.ceil(targetLen/4)).slice(0,targetLen),isSecret:false};}
function generatePlaywrightReproTest(repro,opts={}){if(!repro||typeof repro!=="object")return"";const events=Array.isArray(repro.events)?repro.events:[];const summary=repro.summary||{};const fallbackUrl=
typeof window!=="undefined"&&window.location&&window.location.href
?window.location.href
:"http://localhost:3000/";const pageUrl=String(opts.pageUrl||repro.pageUrl||fallbackUrl).slice(0,320);const primaryLabel=summary.primaryTarget?.label||summary.primaryTarget?.selector||"";const titleHint=opts.testName||(primaryLabel?`repro: ${primaryLabel}`:"repro: user interaction trace");const testTitle=sanitizeTestTitle(titleHint);const hasGraphqlOrRpc=events.some((ev)=>ev&&ev.kind==="network"&&ev.failed&&(ev.errorKind==="graphql"||ev.errorKind==="rpc")
);const perfEvents=events.filter((ev)=>ev&&ev.kind==="perf");const failedNetUrls=events
.filter((ev)=>ev&&ev.kind==="network"&&ev.failed&&ev.url)
.slice(0,4);const lines=[
'import { test, expect } from "@playwright/test";',"",`test(${JSON.stringify(testTitle)}, async ({ page }) => {`,"  const consoleErrors: string[] = [];","  const failedRequests: string[] = [];","",'  page.on("console", (msg) => {','    if (msg.type() === "error") consoleErrors.push(msg.text());',"  });",'  page.on("pageerror", (err) => consoleErrors.push(err.message));','  page.on("response", async (res) => {',"    if (res.status() >= 400) {",'      failedRequests.push(`${res.status()} ${res.request().method()} ${res.url()}`);',"      return;","    }",];if(hasGraphqlOrRpc){lines.push('    const ct = res.headers()["content-type"] || "";','    if (res.status() < 300 && /json|graphql/i.test(ct)) {',"      try {","        const body = await res.json();","        if (Array.isArray(body?.errors) && body.errors.length > 0) {",'          failedRequests.push(`GQL 200 ${res.url()}: ${body.errors[0]?.message || "errors"}`);',"        } else if (body?.error) {",'          failedRequests.push(`RPC 200 ${res.url()}: ${typeof body.error === "string" ? body.error : body.error?.message || "error"}`);',"        }","      } catch {","      }","    }"
);}
lines.push("  });");const vp=repro.viewport;if(vp&&Number.isFinite(Number(vp.width))&&Number.isFinite(Number(vp.height))&&vp.width>=200&&vp.height>=200){lines.push(`  await page.setViewportSize({ width: ${Math.round(vp.width)}, height: ${Math.round(vp.height)} });`
);}
lines.push(`  await page.goto(${JSON.stringify(pageUrl)}, { waitUntil: "domcontentloaded" });`);let stepCount=0;let lastInputSel="";for(const ev of events){if(!ev||typeof ev!=="object")continue;if(stepCount>=MAX_PLAYWRIGHT_STEPS)break;if(ev.kind==="click"&&ev.selector){lastInputSel="";lines.push(`  await page.locator(${JSON.stringify(ev.selector)}).first().click();`);stepCount+=1;}else if(ev.kind==="dblclick"&&ev.selector){lastInputSel="";lines.push(`  await page.locator(${JSON.stringify(ev.selector)}).first().dblclick();`);stepCount+=1;}else if(ev.kind==="input"&&ev.selector){if(lastInputSel===ev.selector)continue;lastInputSel=ev.selector;const sample=sampleInputForEvent(ev);if(sample.isSecret){lines.push("  // Replace with test fixture credential (original secret redacted)");}
lines.push(`  await page.locator(${JSON.stringify(ev.selector)}).first().fill(${JSON.stringify(sample.value)});`
);stepCount+=1;}else if(ev.kind==="key"){lastInputSel="";const key=normalizePlaywrightKey(ev.detail);if(ev.selector&&(key==="Enter"||key==="Escape"||key==="Tab")){lines.push(`  await page.locator(${JSON.stringify(ev.selector)}).first().press(${JSON.stringify(key)});`);}else{lines.push(`  await page.keyboard.press(${JSON.stringify(key)});`);}
stepCount+=1;}else if(ev.kind==="scroll"){lastInputSel="";const sx=Number.isFinite(Number(ev.scrollX))?Math.round(Number(ev.scrollX)):0;const sy=Number.isFinite(Number(ev.scrollY))?Math.round(Number(ev.scrollY)):0;lines.push(`  await page.evaluate(() => window.scrollTo(${sx}, ${sy}));`);stepCount+=1;}else if(ev.kind==="network"&&ev.failed){const tag=ev.errorKind==="graphql"?"GraphQL HTTP 200":ev.errorKind==="rpc"?"RPC HTTP 200":`HTTP ${ev.status||"ERR"}`;lines.push(`  // Observed failure: [${tag}] ${safeComment(`${ev.method||"GET"} ${ev.url||""} ${ev.detail||""}`,96)}`);}else if(ev.kind==="error"||(ev.kind==="console"&&ev.level==="error")){lines.push(`  // Observed error: ${safeComment(ev.detail,96)}`);}else if(ev.kind==="perf"){const perfLabel=
ev.metric==="CLS"
?`CLS ${Number(ev.value||0).toFixed(3)}`
:`${ev.metric||"JANK"} ${Math.round(Number(ev.durationMs)||0)}ms`;lines.push(`  // Observed Web Vitals: ${safeComment(`${perfLabel} ${ev.detail||""}`,96)}`);}
}
if(stepCount===0){lines.push("  // No pointer/keyboard steps recorded — verify page load and runtime health");}
if(failedNetUrls.length>0){lines.push('  await page.waitForLoadState("networkidle").catch(() => {});');}
lines.push("",'  expect(consoleErrors, "Expected zero console/runtime errors").toEqual([]);','  expect(failedRequests, "Expected zero failed HTTP/GraphQL/RPC responses").toEqual([]);'
);if(perfEvents.length>0){const clsTotal=perfEvents
.filter((e)=>e.metric==="CLS")
.reduce((acc,e)=>acc+(Number(e.value)||0),0);const maxJank=perfEvents
.filter((e)=>e.metric!=="CLS")
.reduce((acc,e)=>Math.max(acc,Number(e.durationMs)||0),0);const parts=[];if(clsTotal>0)parts.push(`CLS=${clsTotal.toFixed(3)} (target < 0.10)`);if(maxJank>0)parts.push(`max jank=${Math.round(maxJank)}ms (target < 200ms)`);if(parts.length>0){lines.push(`  // Verify Web Vitals regression resolved: ${parts.join(", ")}`);}
}
lines.push("});");const code=lines.join("\n");return code.length>MAX_PLAYWRIGHT_CHARS?`${code.slice(0,MAX_PLAYWRIGHT_CHARS-20)}\n  // truncated\n});`:code;}
exports.generatePlaywrightReproTest=generatePlaywrightReproTest;};__mods["core/repro-recorder.js"]=function(__req,exports){const{isOverlayNode,cssPath,quickLabel,captureViewport}=__req("core/dom.js");const{inspectElementSource}=__req("core/component-source.js");const{captureNativeFrame}=__req("core/native-capture.js");const{loadHtml2Canvas,raceWithTimeout,encodeCanvasSingle,downscaleDataUrlToThumb}=__req("core/capture.js");const{isInternalRedlineRequest,scrubTelemetryUrl,formatConsoleArgs,getTelemetryBus}=__req("core/telemetry-bus.js");const{generatePlaywrightReproTest}=__req("core/repro-playwright.js");const MIN_REPRO_MS=3000;const MAX_REPRO_MS=8000;const DEFAULT_REPRO_MS=5000;const REPRO_DURATION_PRESETS=Object.freeze([3000,5000,8000]);const MAX_REPRO_EVENTS=120;const MAX_REPRO_KEYFRAMES=6;const MAX_CLIP_BYTES=1_200_000;const INTERACTIVE_HOVER_TAGS=new Set([
"A","BUTTON","SUMMARY","SELECT","INPUT","LABEL","DIALOG","DETAILS",]);const MODAL_OR_STATE_ATTRS=new Set([
"open","hidden","aria-expanded","aria-hidden","aria-modal","aria-selected","aria-invalid","data-state","data-open","class",]);function clampReproDuration(ms){const num=Math.round(Number(ms));if(!Number.isFinite(num))return DEFAULT_REPRO_MS;return Math.max(MIN_REPRO_MS,Math.min(MAX_REPRO_MS,num));}
function formatReproOffset(tMs){const safe=Math.max(0,Number.isFinite(Number(tMs))?Number(tMs):0);return`+${(safe/1000).toFixed(2)}s`;}
function scrubUrl(rawUrl,baseOrigin=""){return scrubTelemetryUrl(rawUrl,baseOrigin,260);}
function eventPriority(ev){if(!ev||typeof ev!=="object")return 0;if(ev.kind==="error"||(ev.kind==="console"&&ev.level==="error"))return 5;if(ev.kind==="network"&&ev.failed)return 5;if(ev.kind==="perf"){if((ev.metric==="CLS"&&Number(ev.value)>=0.1)||Number(ev.durationMs)>=200)return 4;return 3;}
if(ev.kind==="click"||ev.kind==="dblclick")return 4;if(ev.kind==="console"&&ev.level==="warn")return 3;if(ev.kind==="mutation"||ev.kind==="input"||ev.kind==="key")return 2;return 1;}
function coalesceReproEvents(rawEvents,maxEvents=MAX_REPRO_EVENTS){if(!Array.isArray(rawEvents)||rawEvents.length===0)return[];const sorted=[...rawEvents]
.filter((ev)=>ev&&typeof ev==="object"&&typeof ev.kind==="string")
.sort((a,b)=>(a.tMs||0)-(b.tMs||0));const merged=[];for(const ev of sorted){const prev=merged.length>0?merged[merged.length-1]:null;if(prev&&
ev.kind==="scroll"&&
prev.kind==="scroll"&&
Math.abs((ev.tMs||0)-(prev.endMs??prev.tMs??0))<=220
){const startX=Number.isFinite(prev.fromX)?prev.fromX:(prev.scrollX||0);const startY=Number.isFinite(prev.fromY)?prev.fromY:(prev.scrollY||0);const nextX=Number.isFinite(ev.scrollX)?ev.scrollX:startX;const nextY=Number.isFinite(ev.scrollY)?ev.scrollY:startY;const dx=Math.round(nextX-startX);const dy=Math.round(nextY-startY);prev.fromX=startX;prev.fromY=startY;prev.scrollX=nextX;prev.scrollY=nextY;prev.endMs=ev.tMs||prev.tMs;prev.deltaX=dx;prev.deltaY=dy;const dir=Math.abs(dy)>=Math.abs(dx)
?dy>=0?`down ${Math.abs(dy)}px`:`up ${Math.abs(dy)}px`
:dx>=0?`right ${Math.abs(dx)}px`:`left ${Math.abs(dx)}px`;prev.detail=`scroll ${dir} (y=${Math.round(nextY)})`;continue;}
if(prev&&
ev.kind==="hover"&&
prev.kind==="hover"&&
ev.selector&&
ev.selector===prev.selector&&
(ev.tMs||0)-(prev.tMs||0)<=280
){prev.dwellMs=Math.max(prev.dwellMs||0,ev.dwellMs||0);continue;}
if(prev&&
ev.kind==="mutation"&&
prev.kind==="mutation"&&
ev.selector&&
ev.selector===prev.selector&&
ev.detail===prev.detail&&
(ev.tMs||0)-(prev.tMs||0)<=180
){continue;}
if(prev&&
ev.kind==="perf"&&
prev.kind==="perf"&&
ev.metric==="CLS"&&
prev.metric==="CLS"&&
(ev.selector||"")===(prev.selector||"")&&
Math.abs((ev.tMs||0)-(prev.tMs||0))<=300
){const combined=Math.round(((Number(prev.value)||0)+(Number(ev.value)||0))*1000)/1000;prev.value=combined;prev.level=combined>=0.1?"error":"warn";prev.detail=`layout shift CLS ${combined.toFixed(3)}`;continue;}
merged.push({...ev});}
if(merged.length<=maxEvents)return merged;const indexed=merged.map((ev,idx)=>({ev,idx,prio:eventPriority(ev)}));const keepIndices=new Set();const byPrioDesc=[...indexed].sort((a,b)=>b.prio-a.prio||a.idx-b.idx);for(const item of byPrioDesc){if(keepIndices.size>=maxEvents)break;keepIndices.add(item.idx);}
return indexed.filter((item)=>keepIndices.has(item.idx)).map((item)=>item.ev);}
function detectReproAnomalies(events){if(!Array.isArray(events)||events.length===0)return[];const anomalies=[];const seenKeys=new Set();const pushUnique=(key,msg)=>{if(seenKeys.has(key))return;seenKeys.add(key);anomalies.push(msg);};const lastClickBySel=new Map();for(const ev of events){if(ev.kind!=="click"&&ev.kind!=="dblclick")continue;const sel=ev.selector||ev.label||"";if(!sel)continue;const prev=lastClickBySel.get(sel);if(prev&&(ev.tMs-prev.tMs)<=350){const gap=Math.max(1,Math.round(ev.tMs-prev.tMs));pushUnique(`rapid-click:${sel}`,`Rapid repeat click on ${ev.label||sel} (${gap}ms apart)`
);}
lastClickBySel.set(sel,ev);}
const netEvents=events.filter((ev)=>ev.kind==="network"&&ev.url);for(let i=0;i<netEvents.length;i+=1){const a=netEvents[i];const aStart=Number.isFinite(a.startMs)?a.startMs:(a.tMs-(a.durationMs||0));const aEnd=Number.isFinite(a.endMs)?a.endMs:a.tMs;const aKey=`${a.method||"GET"} ${a.url}`;for(let j=i+1;j<netEvents.length;j+=1){const b=netEvents[j];const bKey=`${b.method||"GET"} ${b.url}`;if(aKey!==bKey)continue;const bStart=Number.isFinite(b.startMs)?b.startMs:(b.tMs-(b.durationMs||0));if(bStart<=aEnd&&bStart>=aStart){pushUnique(`race-net:${aKey}`,`Overlapping concurrent requests: ${aKey} (potential race condition)`
);}
}
}
const clicks=events.filter((ev)=>ev.kind==="click"||ev.kind==="dblclick");for(const ev of netEvents){if(!ev.failed)continue;const trigger=[...clicks].reverse().find((c)=>c.tMs<=ev.tMs&&ev.tMs-c.tMs<=1600);const statusPart=
ev.errorKind==="graphql"
?`GraphQL error (HTTP ${ev.status||200})`
:ev.errorKind==="rpc"
?`RPC error (HTTP ${ev.status||200})`
:ev.status
?`HTTP ${ev.status}`
:"network failure";const errSuffix=(ev.errorKind==="graphql"||ev.errorKind==="rpc")&&ev.detail?`: ${String(ev.detail).slice(0,72)}`:"";if(trigger){pushUnique(`click-net:${ev.method}:${ev.url}:${ev.status}:${ev.errorKind||""}`,`${statusPart} on ${ev.method||"GET"} ${ev.url}${errSuffix} (+${Math.round(ev.tMs-trigger.tMs)}ms after clicking ${trigger.label||trigger.selector})`
);}else{pushUnique(`net-fail:${ev.method}:${ev.url}:${ev.status}:${ev.errorKind||""}`,`${statusPart} on ${ev.method||"GET"} ${ev.url}${errSuffix}`
);}
}
for(const ev of events){if(ev.kind!=="error"&&!(ev.kind==="console"&&ev.level==="error"))continue;const trigger=[...clicks].reverse().find((c)=>c.tMs<=ev.tMs&&ev.tMs-c.tMs<=1500);const snippet=String(ev.detail||"Runtime error").slice(0,96);if(trigger){pushUnique(`click-err:${snippet}`,`Error "${snippet}" (+${Math.round(ev.tMs-trigger.tMs)}ms after clicking ${trigger.label||trigger.selector})`
);}
}
const mutBySel=new Map();for(const ev of events){if(ev.kind!=="mutation"||!ev.selector)continue;const list=mutBySel.get(ev.selector)||[];list.push(ev.tMs||0);mutBySel.set(ev.selector,list);}
for(const[sel,times]of mutBySel.entries()){if(times.length>=3){for(let i=0;i<=times.length-3;i+=1){if(times[i+2]-times[i]<=800){pushUnique(`flicker:${sel}`,`Rapid DOM state oscillation on ${sel} (${times.length} mutations in ${Math.round(times[times.length-1]-times[0])}ms)`
);break;}
}
}
}
let totalCls=0;let worstClsTarget="";let worstJankEv=null;for(const ev of events){if(ev.kind!=="perf")continue;if(ev.metric==="CLS"){const val=Number(ev.value)||0;totalCls+=val;if(!worstClsTarget&&(ev.label||ev.selector))worstClsTarget=ev.label||ev.selector;}else if(Number(ev.durationMs)>=200){if(!worstJankEv||Number(ev.durationMs)>Number(worstJankEv.durationMs||0)){worstJankEv=ev;}
}
}
if(totalCls>=0.1){pushUnique("perf:cls",`Layout shift instability (CLS ${totalCls.toFixed(2)})${worstClsTarget?` near ${worstClsTarget}`:""}`
);}
if(worstJankEv){const metric=worstJankEv.metric||"LONGTASK";const dur=Math.round(Number(worstJankEv.durationMs)||0);const target=worstJankEv.label||worstJankEv.selector||"";pushUnique(`perf:jank:${metric}`,`Main-thread jank (${metric} ${dur}ms > 200ms threshold)${target?` on ${target}`:""}`
);}
return anomalies.slice(0,6);}
function summarizeRepro(events,durationMs=0){const list=Array.isArray(events)?events:[];let clicks=0;let hovers=0;let scrolls=0;let mutations=0;let inputs=0;let keys=0;let consoleErrors=0;let consoleWarns=0;let failedRequests=0;let graphqlErrors=0;let perfIssues=0;let totalCls=0;let maxJankMs=0;let firstFailureMs=Infinity;let firstPerfMs=Infinity;for(const ev of list){if(ev.kind==="click"||ev.kind==="dblclick")clicks+=1;else if(ev.kind==="hover")hovers+=1;else if(ev.kind==="scroll")scrolls+=1;else if(ev.kind==="mutation")mutations+=1;else if(ev.kind==="input")inputs+=1;else if(ev.kind==="key")keys+=1;else if(ev.kind==="error"){consoleErrors+=1;firstFailureMs=Math.min(firstFailureMs,ev.tMs||0);}else if(ev.kind==="console"){if(ev.level==="error"){consoleErrors+=1;firstFailureMs=Math.min(firstFailureMs,ev.tMs||0);}else if(ev.level==="warn"){consoleWarns+=1;}
}else if(ev.kind==="network"&&ev.failed){failedRequests+=1;if(ev.errorKind==="graphql"||ev.errorKind==="rpc")graphqlErrors+=1;firstFailureMs=Math.min(firstFailureMs,ev.tMs||0);}else if(ev.kind==="perf"){perfIssues+=1;if(ev.metric==="CLS"){totalCls+=Number(ev.value)||0;}else{maxJankMs=Math.max(maxJankMs,Math.round(Number(ev.durationMs)||0));}
firstPerfMs=Math.min(firstPerfMs,ev.tMs||0);}
}
const clickable=list.filter((ev)=>(ev.kind==="click"||ev.kind==="dblclick")&&ev.selector);const anchorSignalMs=Number.isFinite(firstFailureMs)?firstFailureMs:firstPerfMs;let primary=null;if(clickable.length>0){if(Number.isFinite(anchorSignalMs)){const beforeFail=[...clickable].reverse().find((ev)=>(ev.tMs||0)<=anchorSignalMs);primary=beforeFail||clickable[0];}else{primary=clickable[0];}
}else{primary=list.find((ev)=>(ev.kind==="hover"||ev.kind==="input"||ev.kind==="mutation"||ev.kind==="perf")&&ev.selector)||null;}
const anomalies=detectReproAnomalies(list);const interactions=clicks+hovers+scrolls+inputs+keys;return{durationMs:Math.max(0,Math.round(durationMs)),totalEvents:list.length,interactions,clicks,hovers,scrolls,mutations,inputs,keys,consoleErrors,consoleWarns,failedRequests,graphqlErrors,perfIssues,totalCls:Math.round(totalCls*1000)/1000,maxJankMs,anomalies,primaryTarget:primary
?{selector:primary.selector||"",label:primary.label||primary.selector||"",component:primary.component||"",}
:null,};}
function formatReproEventLine(ev){const ts=formatReproOffset(ev.tMs);if(ev.kind==="network"){const suffix=ev.errorKind==="graphql"?"·GQL":ev.errorKind==="rpc"?"·RPC":"";const status=ev.status?`HTTP ${ev.status}${suffix}`:"ERR";const dur=Number.isFinite(ev.durationMs)?` (${Math.round(ev.durationMs)}ms)`:"";const detail=ev.detail?` — ${ev.detail}`:"";return`${ts} [NET ${status}] ${ev.method||"GET"} ${ev.url||""}${dur}${detail}`;}
if(ev.kind==="perf"){const target=ev.selector?` (${ev.selector})`:ev.label?` (${ev.label})`:"";if(ev.metric==="CLS"){return`${ts} [PERF CLS ${Number(ev.value||0).toFixed(3)}] ${ev.detail||"layout shift"}${target}`;}
const metric=ev.metric||"LONGTASK";return`${ts} [PERF ${metric} ${Math.round(Number(ev.durationMs)||0)}ms] ${ev.detail||"main-thread stall"}${target}`;}
if(ev.kind==="console"||ev.kind==="error"){const tag=ev.kind==="error"?"EXCEPTION":ev.level==="warn"?"CONSOLE.WARN":"CONSOLE.ERROR";return`${ts} [${tag}] ${ev.detail||""}`;}
if(ev.kind==="scroll"){return`${ts} [SCROLL] ${ev.detail||`y=${Math.round(ev.scrollY||0)}`}`;}
if(ev.kind==="mutation"){const target=ev.selector?` on ${ev.selector}`:"";return`${ts} [DOM] ${ev.detail||"state changed"}${target}`;}
const target=ev.label||ev.selector||"";const comp=ev.component?` <${ev.component}>`:"";const extra=ev.detail?` · ${ev.detail}`:"";const sel=ev.selector&&ev.selector!==ev.label?` (${ev.selector})`:"";return`${ts} [${String(ev.kind||"event").toUpperCase()}] ${target}${comp}${sel}${extra}`;}
function formatReproMarkdown(repro){if(!repro||typeof repro!=="object")return"";const durSec=((repro.durationMs||0)/1000).toFixed(1);const sum=repro.summary||summarizeRepro(repro.events||[],repro.durationMs||0);const replayTag=repro.retroactive?" · Instant Replay":"";const extras=[];if(sum.graphqlErrors>0)extras.push(`${sum.graphqlErrors} GraphQL/RPC 200 error(s)`);if(sum.perfIssues>0){const perfBits=[];if(sum.totalCls>0)perfBits.push(`CLS ${sum.totalCls.toFixed(2)}`);if(sum.maxJankMs>0)perfBits.push(`max ${sum.maxJankMs}ms`);extras.push(`${sum.perfIssues} perf marker(s)${perfBits.length?` (${perfBits.join(", ")})`:""}`);}
const extraStr=extras.length>0?`, ${extras.join(", ")}`:"";const lines=[
`### Micro-Repro Trace (${durSec}s · ${repro.captureMode||"trace"}${replayTag})`,`Summary: ${sum.interactions} interaction(s), ${sum.consoleErrors} console error(s), ${sum.failedRequests} failed request(s), ${sum.mutations} DOM mutation(s)${extraStr}.`,];if(Array.isArray(sum.anomalies)&&sum.anomalies.length>0){lines.push("","Detected signals:");for(const signal of sum.anomalies){lines.push(`- ${signal}`);}
}
const events=Array.isArray(repro.events)?repro.events:[];if(events.length>0){lines.push("","Timeline:");for(const ev of events.slice(0,60)){lines.push(`- ${formatReproEventLine(ev)}`);}
}
const pwCode=typeof repro.playwrightTest==="string"&&repro.playwrightTest.trim()
?repro.playwrightTest.trim()
:generatePlaywrightReproTest(repro);if(pwCode){lines.push("","Playwright E2E test:","```ts",pwCode,"```");}
return lines.join("\n");}
function serializeReproForTransport(repro){if(!repro||typeof repro!=="object")return null;const events=(Array.isArray(repro.events)?repro.events:[]).slice(0,MAX_REPRO_EVENTS).map((ev)=>({tMs:Math.max(0,Math.round(Number(ev.tMs)||0)),kind:String(ev.kind||"event").slice(0,24),...(ev.level?{level:String(ev.level).slice(0,16)}:{}),...(ev.selector?{selector:String(ev.selector).slice(0,320)}:{}),...(ev.label?{label:String(ev.label).slice(0,120)}:{}),...(ev.component?{component:String(ev.component).slice(0,80)}:{}),...(ev.detail?{detail:String(ev.detail).slice(0,280)}:{}),...(ev.method?{method:String(ev.method).slice(0,16)}:{}),...(ev.url?{url:String(ev.url).slice(0,260)}:{}),...(Number.isFinite(ev.status)?{status:Math.round(ev.status)}:{}),...(Number.isFinite(ev.durationMs)?{durationMs:Math.round(ev.durationMs)}:{}),...(ev.failed?{failed:true}:{}),...(ev.errorKind==="graphql"||ev.errorKind==="rpc"?{errorKind:ev.errorKind}:{}),...(ev.metric?{metric:String(ev.metric).slice(0,16)}:{}),...(Number.isFinite(ev.value)?{value:Math.round(Number(ev.value)*1000)/1000}:{}),...(Number.isFinite(ev.dwellMs)?{dwellMs:Math.round(ev.dwellMs)}:{}),...(Number.isFinite(ev.scrollY)?{scrollY:Math.round(ev.scrollY)}:{}),...(Number.isFinite(ev.deltaY)?{deltaY:Math.round(ev.deltaY)}:{}),}));const summary=summarizeRepro(events,repro.durationMs||0);const clip=
repro.clip&&typeof repro.clip==="object"
?{mimeType:String(repro.clip.mimeType||"video/webm").slice(0,64),durationMs:Math.max(0,Math.round(Number(repro.clip.durationMs)||0)),sizeBytes:Math.max(0,Math.round(Number(repro.clip.sizeBytes)||0)),...(typeof repro.clip.dataUrl==="string"&&
repro.clip.dataUrl.startsWith("data:video/")&&
repro.clip.sizeBytes<=MAX_CLIP_BYTES
?{dataUrl:repro.clip.dataUrl}
:{}),}
:null;const keyframes=(Array.isArray(repro.keyframes)?repro.keyframes:[])
.slice(0,MAX_REPRO_KEYFRAMES)
.filter((kf)=>kf&&typeof kf.thumbUrl==="string"&&kf.thumbUrl.startsWith("data:image/"))
.map((kf)=>({tMs:Math.max(0,Math.round(Number(kf.tMs)||0)),reason:String(kf.reason||"frame").slice(0,24),label:String(kf.label||"").slice(0,100),thumbUrl:kf.thumbUrl,}));const playwrightTest=(typeof repro.playwrightTest==="string"&&repro.playwrightTest.trim()
?repro.playwrightTest
:generatePlaywrightReproTest({...repro,events,summary})
).slice(0,6000);return{id:String(repro.id||`repro_${Date.now()}`).slice(0,64),durationMs:Math.max(0,Math.round(Number(repro.durationMs)||0)),maxDurationMs:clampReproDuration(repro.maxDurationMs||DEFAULT_REPRO_MS),captureMode:String(repro.captureMode||"trace").slice(0,32),...(repro.retroactive?{retroactive:true}:{}),startedAt:typeof repro.startedAt==="string"?repro.startedAt.slice(0,40):new Date().toISOString(),viewport:repro.viewport||null,summary,events,keyframes,clip,...(playwrightTest?{playwrightTest}:{}),};}
function releaseReproMedia(item){if(typeof URL==="undefined"||typeof URL.revokeObjectURL!=="function")return;const list=Array.isArray(item)?item:[item];for(const entry of list){const repro=entry?.repro||entry;const blobUrl=repro?.clip?.blobUrl;if(typeof blobUrl==="string"&&blobUrl.startsWith("blob:")){try{URL.revokeObjectURL(blobUrl);}catch{}
}
}
}
function pickSupportedVideoMime(){if(typeof globalThis.MediaRecorder==="undefined"||typeof globalThis.MediaRecorder.isTypeSupported!=="function"){return"";}
const candidates=[
"video/webm;codecs=vp9","video/webm;codecs=vp8","video/webm","video/mp4",];for(const mime of candidates){try{if(globalThis.MediaRecorder.isTypeSupported(mime))return mime;}catch{}
}
return"";}
function supportsTabVideoCapture(){return(typeof navigator!=="undefined"&&
Boolean(navigator.mediaDevices)&&
typeof navigator.mediaDevices.getDisplayMedia==="function"&&
typeof globalThis.MediaRecorder!=="undefined"
);}
function readBlobAsDataUrl(blob){return new Promise((resolve)=>{try{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||""));reader.onerror=()=>resolve("");reader.readAsDataURL(blob);}catch{resolve("");}
});}
function isInterestingHoverTarget(el){if(!el||el.nodeType!==1||el===document.body||el===document.documentElement)return false;if(INTERACTIVE_HOVER_TAGS.has(el.tagName))return true;if(el.getAttribute("role")||el.getAttribute("data-testid")||el.getAttribute("aria-haspopup")||el.getAttribute("aria-expanded")!==null){return true;}
if(el.classList&&el.classList.length>0){try{const cs=window.getComputedStyle(el);if(cs.cursor==="pointer")return true;if(cs.transitionDuration&&cs.transitionDuration!=="0s")return true;}catch{}
}
return false;}
function describeMutation(record){if(!record||!record.target||record.target.nodeType!==1)return null;const el=record.target;if(record.type==="attributes"){const attr=record.attributeName||"";if(!MODAL_OR_STATE_ATTRS.has(attr))return null;if(attr==="class"){const cls=String(el.className||"").trim();const shortCls=cls?`.${cls.split(/\s+/).slice(0,3).join(".")}`:"(cleared)";return`class -> ${shortCls}`;}
const val=el.getAttribute(attr);return val===null?`removed [${attr}]`:`${attr}="${String(val).slice(0,48)}"`;}
if(record.type==="childList"){const added=Array.from(record.addedNodes||[]).filter((n)=>n.nodeType===1&&!isOverlayNode(n));const removed=Array.from(record.removedNodes||[]).filter((n)=>n.nodeType===1&&!isOverlayNode(n));const notable=added.find((n)=>n.tagName==="DIALOG"||n.getAttribute("role")==="dialog"||n.getAttribute("role")==="alert"||n.getAttribute("role")==="tooltip"||/modal|dialog|drawer|toast|popover|menu/i.test(String(n.className||n.id||"")));if(notable)return`mounted ${quickLabel(notable)}`;const gone=removed.find((n)=>n.tagName==="DIALOG"||n.getAttribute("role")==="dialog"||/modal|dialog|drawer|toast|popover|menu/i.test(String(n.className||n.id||"")));if(gone)return`unmounted ${quickLabel(gone)}`;}
return null;}
const KEYFRAME_MAX_EDGE=360;const KEYFRAME_QUALITY=0.58;const KEYFRAME_NATIVE_TIMEOUT_MS=650;const KEYFRAME_IDLE_TIMEOUT_MS=650;const KEYFRAME_H2C_TIMEOUT_MS=550;const KEYFRAME_SLOW_H2C_MS=220;const KEYFRAME_BASE_COOLDOWN_MS=900;const KEYFRAME_MAX_FALLBACK_COOLDOWN_MS=2400;function waitForIdleSlice(timeoutMs=KEYFRAME_IDLE_TIMEOUT_MS,isAborted=null){if(typeof isAborted==="function"&&isAborted())return Promise.resolve(false);return new Promise((resolve)=>{let settled=false;let idleId=null;let timerId=null;const finish=()=>{if(settled)return;settled=true;if(idleId!==null&&typeof globalThis.cancelIdleCallback==="function"){try{globalThis.cancelIdleCallback(idleId);}catch{}
}
if(timerId!==null)clearTimeout(timerId);resolve(!(typeof isAborted==="function"&&isAborted()));};if(typeof globalThis.requestIdleCallback==="function"){idleId=globalThis.requestIdleCallback(finish,{timeout:Math.max(80,Number(timeoutMs)||KEYFRAME_IDLE_TIMEOUT_MS)});timerId=setTimeout(finish,Math.max(120,(Number(timeoutMs)||KEYFRAME_IDLE_TIMEOUT_MS)+60));}else{timerId=setTimeout(finish,Math.min(120,Math.max(40,Number(timeoutMs)||80)));}
});}
async function grabTabStreamThumb(stream,{maxEdge=KEYFRAME_MAX_EDGE,quality=KEYFRAME_QUALITY}={}){if(!stream||typeof stream.getVideoTracks!=="function")return"";if(typeof globalThis.document==="undefined"||typeof globalThis.ImageCapture!=="function")return"";const track=stream.getVideoTracks().find((tr)=>tr&&tr.readyState==="live");if(!track)return"";let bmp=null;try{const ic=new globalThis.ImageCapture(track);if(typeof ic.grabFrame!=="function")return"";const grabbed=await raceWithTimeout(ic.grabFrame(),250);if(grabbed.status!=="ok"||!grabbed.value||grabbed.value.width<=0||grabbed.value.height<=0){return"";}
bmp=grabbed.value;const longest=Math.max(bmp.width,bmp.height);const scale=maxEdge>0&&longest>maxEdge?maxEdge/longest:1;const dw=Math.max(1,Math.round(bmp.width*scale));const dh=Math.max(1,Math.round(bmp.height*scale));const canvas=document.createElement("canvas");canvas.width=dw;canvas.height=dh;const ctx=canvas.getContext("2d");if(!ctx)return"";ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";ctx.drawImage(bmp,0,0,dw,dh);return encodeCanvasSingle(canvas,{maxEdge:0,quality}).dataUrl||"";}catch{return"";}finally{if(bmp&&typeof bmp.close==="function"){try{bmp.close();}catch{}
}
}
}
async function captureKeyframeThumb(apiBase,options={}){const{maxEdge=KEYFRAME_MAX_EDGE,quality=KEYFRAME_QUALITY,immediate=false,allowDomFallback=true,nativeTimeoutMs=KEYFRAME_NATIVE_TIMEOUT_MS,idleTimeoutMs=KEYFRAME_IDLE_TIMEOUT_MS,tabStream=null,isAborted=null,onCaptureMeta=null,nativeCapture=captureNativeFrame,downscaleDataUrl=downscaleDataUrlToThumb,html2canvasLoader=loadHtml2Canvas,waitForIdle=waitForIdleSlice,}=options;const aborted=()=>typeof isAborted==="function"&&isAborted();if(aborted())return"";const perfNow=()=>(typeof performance!=="undefined"&&typeof performance.now==="function"?performance.now():Date.now());if(tabStream){const t0=perfNow();const streamThumb=await grabTabStreamThumb(tabStream,{maxEdge,quality});if(aborted())return"";if(streamThumb){if(typeof onCaptureMeta==="function"){onCaptureMeta({engine:"tab-stream",durationMs:Math.round(perfNow()-t0),deferred:false});}
return streamThumb;}
}
if(typeof nativeCapture==="function"){const t0=perfNow();try{const vp=typeof window!=="undefined"
?{width:window.innerWidth,height:window.innerHeight,dpr:window.devicePixelRatio||1}
:{width:1280,height:800,dpr:1};const nativeOut=await raceWithTimeout(nativeCapture({viewport:vp,quality:Math.max(0.6,quality),timeoutMs:nativeTimeoutMs,maxEdge,}),nativeTimeoutMs+120
);if(aborted())return"";const frame=nativeOut.status==="ok"?nativeOut.value:null;if(frame&&typeof frame.dataUrl==="string"&&frame.dataUrl.startsWith("data:image/")){const alreadySmall=
Number(frame.width)>0&&
Number(frame.height)>0&&
Math.max(Number(frame.width),Number(frame.height))<=maxEdge;const thumbUrl=alreadySmall
?frame.dataUrl
:await downscaleDataUrl(frame.dataUrl,{maxEdge,quality,timeoutMs:nativeTimeoutMs});if(aborted())return"";if(thumbUrl){if(typeof onCaptureMeta==="function"){onCaptureMeta({engine:frame.engine||"native",durationMs:Math.round(perfNow()-t0),deferred:false,});}
return thumbUrl;}
}
}catch{}
}
if(!allowDomFallback||typeof window==="undefined"||typeof document==="undefined")return"";if(!immediate){const okToProceed=await waitForIdle(idleTimeoutMs,isAborted);if(!okToProceed||aborted())return"";}
const tDom=perfNow();try{const h2c=await raceWithTimeout(html2canvasLoader(apiBase),700);if(aborted())return"";if(h2c.status!=="ok"||typeof h2c.value!=="function")return"";const width=window.innerWidth;const height=window.innerHeight;const task=h2c.value(document.body,{x:window.scrollX||0,y:window.scrollY||0,width,height,windowWidth:width,windowHeight:height,scrollX:0,scrollY:0,scale:0.32,useCORS:true,allowTaint:false,logging:false,ignoreElements:(node)=>isOverlayNode(node),});const out=await raceWithTimeout(task,KEYFRAME_H2C_TIMEOUT_MS);if(aborted())return"";if(out.status!=="ok"||!out.value)return"";const encoded=encodeCanvasSingle(out.value,{maxEdge,quality}).dataUrl;if(encoded&&typeof onCaptureMeta==="function"){onCaptureMeta({engine:"html2canvas",durationMs:Math.round(perfNow()-tDom),deferred:!immediate,});}
return encoded;}catch{return"";}
}
function createReproRecorder(recorderOptions={}){let active=false;let startedAtPerf=0;let startedAtIso="";let maxDurationMs=DEFAULT_REPRO_MS;let recordingId="";let apiBase="";let events=[];let keyframes=[];let keyframeBusy=false;let lastKeyframeAt=-10000;let fallbackCooldownMs=KEYFRAME_BASE_COOLDOWN_MS;let lastKeyframeWasDomFallback=false;let captureGen=0;let tickTimer=null;let autoStopTimer=null;let startFrameTimer=null;let hoverTimer=null;let pendingHoverEl=null;let onTickCb=null;let onEventCb=null;let onStopCb=null;let anchorTargetRef=null;let lastClickedElement=null;let firstClickedElement=null;let unsubscribeTelemetry=null;let mutationObserver=null;let perfObservers=[];let mediaStream=null;let mediaRecorder=null;let videoChunks=[];let videoMime="";let videoClipReady=false;let listenersAttached=false;const perfNow=()=>
typeof performance!=="undefined"&&typeof performance.now==="function"?performance.now():Date.now();const nowOffset=()=>Math.max(0,Math.round(perfNow()-startedAtPerf));function liveCounts(){let interactions=0;let errors=0;let failedNet=0;let perfIssues=0;for(const ev of events){if(ev.kind==="click"||ev.kind==="dblclick"||ev.kind==="hover"||ev.kind==="scroll"||ev.kind==="input"||ev.kind==="key"){interactions+=1;}else if(ev.kind==="error"||(ev.kind==="console"&&ev.level==="error")){errors+=1;}else if(ev.kind==="network"&&ev.failed){failedNet+=1;}else if(ev.kind==="perf"){perfIssues+=1;}
}
return{elapsedMs:active?Math.min(maxDurationMs,nowOffset()):0,maxDurationMs,interactions,errors,failedNet,perfIssues,totalEvents:events.length,hasTabClip:Boolean(mediaRecorder&&mediaRecorder.state==="recording"),};}
function pushEvent(ev,{requestFrame=false,frameReason="event",frameLabel=""}={}){if(!active)return;const entry={tMs:Number.isFinite(ev.tMs)?Math.max(0,Math.round(ev.tMs)):nowOffset(),...ev,};events.push(entry);if(events.length>MAX_REPRO_EVENTS*2){events=coalesceReproEvents(events,MAX_REPRO_EVENTS);}
if(onEventCb){try{onEventCb(entry,liveCounts());}catch{}
}
if(requestFrame){void maybeCaptureKeyframe(frameReason,frameLabel,entry.tMs);}
}
async function maybeCaptureKeyframe(reason,label,tMs){if(!active||keyframeBusy||keyframes.length>=MAX_REPRO_KEYFRAMES-1)return;const now=performance.now();const minGap=lastKeyframeWasDomFallback?fallbackCooldownMs:KEYFRAME_BASE_COOLDOWN_MS;if(reason!=="start"&&now-lastKeyframeAt<minGap)return;const myGen=captureGen;keyframeBusy=true;lastKeyframeAt=now;try{const thumbUrl=await captureKeyframeThumb(apiBase,{immediate:false,tabStream:mediaStream,isAborted:()=>!active||myGen!==captureGen,onCaptureMeta:(meta)=>{if(meta&&meta.engine==="html2canvas"){lastKeyframeWasDomFallback=true;if(meta.durationMs>KEYFRAME_SLOW_H2C_MS){fallbackCooldownMs=Math.min(KEYFRAME_MAX_FALLBACK_COOLDOWN_MS,Math.max(fallbackCooldownMs,Math.round(meta.durationMs*6))
);}
}else{lastKeyframeWasDomFallback=false;fallbackCooldownMs=KEYFRAME_BASE_COOLDOWN_MS;}
},});if(thumbUrl&&active&&myGen===captureGen){keyframes.push({tMs:Math.max(0,Math.round(tMs)),reason,label:String(label||reason).slice(0,100),thumbUrl,});}
}finally{keyframeBusy=false;}
}
function elementMeta(node){if(!node||node.nodeType!==1||isOverlayNode(node))return null;const selector=cssPath(node);const label=quickLabel(node);const source=inspectElementSource(node);return{selector,label,component:source?.component||"",};}
function onClick(ev){if(!active||isOverlayNode(ev.target))return;const target=ev.target&&ev.target.nodeType===1?ev.target:null;if(!target)return;const meta=elementMeta(target);if(!meta)return;if(!firstClickedElement)firstClickedElement=target;lastClickedElement=target;pushEvent({kind:ev.type==="dblclick"?"dblclick":"click",...meta,x:Math.round(ev.clientX||0),y:Math.round(ev.clientY||0),},{requestFrame:true,frameReason:"click",frameLabel:meta.label}
);}
function onPointerOver(ev){if(!active||isOverlayNode(ev.target))return;const raw=ev.target&&ev.target.nodeType===1?ev.target:null;if(!raw)return;const candidate=raw.closest?raw.closest("button, a, [role='button'], [data-testid], summary, details, .feature-row, .card")||raw:raw;if(!candidate||isOverlayNode(candidate)||!isInterestingHoverTarget(candidate))return;if(pendingHoverEl===candidate)return;if(hoverTimer){clearTimeout(hoverTimer);hoverTimer=null;}
pendingHoverEl=candidate;const enteredAt=performance.now();hoverTimer=setTimeout(()=>{hoverTimer=null;if(!active||pendingHoverEl!==candidate)return;const meta=elementMeta(candidate);if(!meta)return;pushEvent({kind:"hover",...meta,dwellMs:Math.round(performance.now()-enteredAt),});},140);}
function onPointerOut(ev){if(pendingHoverEl&&ev.target&&pendingHoverEl.contains(ev.target)){if(hoverTimer){clearTimeout(hoverTimer);hoverTimer=null;}
pendingHoverEl=null;}
}
function onScroll(){if(!active)return;pushEvent({kind:"scroll",scrollX:Math.round(window.scrollX||0),scrollY:Math.round(window.scrollY||0),detail:`scroll (y=${Math.round(window.scrollY||0)})`,});}
function onKeyDown(ev){if(!active||isOverlayNode(ev.target))return;const key=String(ev.key||"");if(!["Enter","Escape","Tab","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space"," "].includes(key)){return;}
const target=ev.target&&ev.target.nodeType===1?ev.target:null;const meta=target?elementMeta(target):{selector:"",label:"",component:""};pushEvent({kind:"key",...meta,detail:key===" "?"Space":key,});}
function onInput(ev){if(!active||isOverlayNode(ev.target))return;const target=ev.target&&ev.target.nodeType===1?ev.target:null;if(!target)return;const meta=elementMeta(target);if(!meta)return;const inputType=String(target.type||"").toLowerCase();const isSecret=inputType==="password"||/pass|secret|token|card|cvv/i.test(`${target.name||""} ${target.id||""}`);const len=typeof target.value==="string"?target.value.length:0;pushEvent({kind:"input",...meta,detail:isSecret?"edited secret field":`value length=${len}`,});}
function onTelemetryEvent(ev){if(!active||!ev)return;if(ev.channel==="runtime"){if(ev.subtype==="unhandledrejection"){const msg=ev.reasonText||"Unhandled promise rejection";pushEvent({kind:"error",level:"error",detail:`UnhandledRejection: ${msg}`.slice(0,280),},{requestFrame:true,frameReason:"error",frameLabel:"UnhandledRejection"}
);}else{const msg=String(ev.errorMessage||ev.message||"Uncaught error").slice(0,260);pushEvent({kind:"error",level:"error",detail:msg,},{requestFrame:true,frameReason:"error",frameLabel:msg.slice(0,48)}
);}
return;}
if(ev.channel==="console"){if(ev.isInternal||!ev.message)return;if(ev.level==="error"){pushEvent({kind:"console",level:"error",detail:ev.message},{requestFrame:true,frameReason:"error",frameLabel:ev.message.slice(0,48)}
);}else if(ev.level==="warn"){pushEvent({kind:"console",level:"warn",detail:ev.message});}
return;}
if(ev.channel==="network"){if(ev.transport==="xhr"&&ev.aborted)return;const startMs=Number.isFinite(ev.startPerf)?Math.max(0,Math.round(ev.startPerf-startedAtPerf)):nowOffset();const endMs=Number.isFinite(ev.endPerf)?Math.max(startMs,Math.round(ev.endPerf-startedAtPerf)):nowOffset();const durationMs=Number.isFinite(ev.durationMs)?ev.durationMs:Math.max(0,endMs-startMs);if(ev.failed){const status=Number.isFinite(ev.status)?ev.status:0;const isSilentErr=ev.errorKind==="graphql"||ev.errorKind==="rpc";pushEvent({tMs:endMs,startMs,endMs,kind:"network",level:status>=500||status===0||isSilentErr?"error":"warn",method:ev.method||"GET",url:ev.url||"",status,durationMs,failed:true,...(isSilentErr?{errorKind:ev.errorKind}:{}),detail:ev.detail||ev.message||"",},{requestFrame:true,frameReason:"network",frameLabel:`${isSilentErr?(ev.errorKind==="graphql"?"GQL 200":"RPC 200"):status||"ERR"} ${ev.url||""}`,}
);}else if(ev.transport==="fetch"){pushEvent({tMs:endMs,startMs,endMs,kind:"network",level:"info",method:ev.method||"GET",url:ev.url||"",status:ev.status,durationMs,failed:false,});}
}
}
function installInterceptors(){if(listenersAttached)return;listenersAttached=true;if(typeof document!=="undefined"&&typeof document.addEventListener==="function"){document.addEventListener("click",onClick,true);document.addEventListener("dblclick",onClick,true);document.addEventListener("pointerover",onPointerOver,true);document.addEventListener("pointerout",onPointerOut,true);document.addEventListener("keydown",onKeyDown,true);document.addEventListener("input",onInput,true);}
if(typeof window!=="undefined"&&typeof window.addEventListener==="function"){window.addEventListener("scroll",onScroll,{passive:true,capture:true});}
const bus=getTelemetryBus(recorderOptions);unsubscribeTelemetry=bus.subscribe({windowError:true,consoleError:true,consoleWarn:true,network:true,networkDetail:true,networkSuccessApi:true,onEvent:onTelemetryEvent,});if(typeof MutationObserver==="function"&&typeof document!=="undefined"&&document.body){let mutBurst=0;let mutWindowStart=perfNow();mutationObserver=new MutationObserver((records)=>{if(!active)return;const now=perfNow();if(now-mutWindowStart>400){mutWindowStart=now;mutBurst=0;}
for(const rec of records){if(mutBurst>=6)break;const node=rec.target;if(!node||node.nodeType!==1||isOverlayNode(node))continue;const desc=describeMutation(rec);if(!desc)continue;mutBurst+=1;const meta=elementMeta(node);if(!meta)continue;pushEvent({kind:"mutation",...meta,detail:desc,});}
});try{mutationObserver.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["class","open","hidden","aria-expanded","aria-hidden","aria-modal","data-state","data-open"],});}catch{}
}
const PerfObs=recorderOptions.PerformanceObserver||(typeof globalThis.PerformanceObserver==="function"?globalThis.PerformanceObserver:null);if(PerfObs){const addPerfObs=(cfg,onEntry)=>{try{const obs=new PerfObs((list)=>{if(!active)return;const entries=list&&typeof list.getEntries==="function"?list.getEntries():[];for(const entry of entries)onEntry(entry);});obs.observe(cfg);perfObservers.push(obs);}catch{}
};addPerfObs({type:"layout-shift",buffered:false},(entry)=>{if(!entry||entry.hadRecentInput)return;const val=Number(entry.value)||0;if(val<0.05)return;const srcNode=Array.isArray(entry.sources)?entry.sources.find((s)=>s&&s.node&&s.node.nodeType===1&&!isOverlayNode(s.node))?.node:null;const meta=srcNode?elementMeta(srcNode):{selector:"",label:"",component:""};pushEvent({kind:"perf",metric:"CLS",value:Math.round(val*1000)/1000,level:val>=0.1?"error":"warn",...(meta||{}),detail:`layout shift CLS ${val.toFixed(3)}`,});});addPerfObs({type:"longtask",buffered:false},(entry)=>{const dur=Math.round(Number(entry?.duration)||0);if(dur<50)return;pushEvent({kind:"perf",metric:"LONGTASK",durationMs:dur,level:dur>=200?"error":"warn",detail:`main thread blocked ${dur}ms`,});});addPerfObs({type:"event",durationThreshold:200,buffered:false},(entry)=>{const dur=Math.round(Number(entry?.duration)||0);if(dur<200)return;const node=entry.target&&entry.target.nodeType===1&&!isOverlayNode(entry.target)?entry.target:null;const meta=node?elementMeta(node):{selector:"",label:"",component:""};pushEvent({kind:"perf",metric:"INP",durationMs:dur,level:"error",...(meta||{}),detail:`${entry.name||"interaction"} latency ${dur}ms`,});});}
}
function teardownInterceptors(){if(hoverTimer){clearTimeout(hoverTimer);hoverTimer=null;}
pendingHoverEl=null;if(tickTimer){clearInterval(tickTimer);tickTimer=null;}
if(autoStopTimer){clearTimeout(autoStopTimer);autoStopTimer=null;}
if(startFrameTimer){clearTimeout(startFrameTimer);startFrameTimer=null;}
if(listenersAttached){listenersAttached=false;if(typeof document!=="undefined"&&typeof document.removeEventListener==="function"){document.removeEventListener("click",onClick,true);document.removeEventListener("dblclick",onClick,true);document.removeEventListener("pointerover",onPointerOver,true);document.removeEventListener("pointerout",onPointerOut,true);document.removeEventListener("keydown",onKeyDown,true);document.removeEventListener("input",onInput,true);}
if(typeof window!=="undefined"&&typeof window.removeEventListener==="function"){window.removeEventListener("scroll",onScroll,{capture:true});}
}
if(unsubscribeTelemetry){unsubscribeTelemetry();unsubscribeTelemetry=null;}
if(mutationObserver){try{mutationObserver.disconnect();}catch{}
mutationObserver=null;}
if(perfObservers.length>0){for(const obs of perfObservers){try{obs.disconnect();}catch{}
}
perfObservers=[];}
}
async function attachTabVideoStream(){if(!active||!supportsTabVideoCapture())return false;if(mediaRecorder&&mediaRecorder.state==="recording")return true;try{const stream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:15,max:20}},audio:false,preferCurrentTab:true,selfBrowserSurface:"include",});if(!active){stream.getTracks().forEach((tr)=>tr.stop());return false;}
mediaStream=stream;videoChunks=[];videoMime=pickSupportedVideoMime();const opts={videoBitsPerSecond:600_000};if(videoMime)opts.mimeType=videoMime;mediaRecorder=new MediaRecorder(stream,opts);mediaRecorder.ondataavailable=(ev)=>{if(ev.data&&ev.data.size>0)videoChunks.push(ev.data);};const[track]=stream.getVideoTracks();if(track){track.addEventListener("ended",()=>{if(active)void stop();},{once:true});}
mediaRecorder.start(250);videoClipReady=true;if(onTickCb)onTickCb(liveCounts());return true;}catch{return false;}
}
async function finalizeVideoClip(durationMs){const rec=mediaRecorder;const stream=mediaStream;mediaRecorder=null;mediaStream=null;let clip=null;if(rec&&rec.state!=="inactive"){await new Promise((resolve)=>{const done=()=>resolve();rec.addEventListener("stop",done,{once:true});try{rec.stop();}catch{resolve();}
setTimeout(resolve,600);});}
if(stream){try{stream.getTracks().forEach((tr)=>tr.stop());}catch{}
}
if(videoChunks.length>0){const type=videoMime||videoChunks[0]?.type||"video/webm";const blob=new Blob(videoChunks,{type});videoChunks=[];if(blob.size>0){const blobUrl=typeof URL!=="undefined"&&typeof URL.createObjectURL==="function"?URL.createObjectURL(blob):"";const dataUrl=blob.size<=MAX_CLIP_BYTES?await readBlobAsDataUrl(blob):"";clip={mimeType:type,durationMs:Math.round(durationMs),sizeBytes:blob.size,blobUrl,dataUrl,};}
}else{videoChunks=[];}
return clip;}
function scheduleAutoStop(){if(autoStopTimer){clearTimeout(autoStopTimer);autoStopTimer=null;}
if(!active)return;const remaining=Math.max(80,maxDurationMs-nowOffset());autoStopTimer=setTimeout(()=>{if(active)void stop({autoStopped:true});},remaining);}
async function start(options={}){if(active)return false;maxDurationMs=clampReproDuration(options.maxDurationMs??DEFAULT_REPRO_MS);apiBase=options.apiBase||"";onTickCb=typeof options.onTick==="function"?options.onTick:null;onEventCb=typeof options.onEvent==="function"?options.onEvent:null;onStopCb=typeof options.onStop==="function"?options.onStop:null;anchorTargetRef=options.anchorTarget||null;lastClickedElement=null;firstClickedElement=null;events=[];keyframes=[];videoChunks=[];videoClipReady=false;keyframeBusy=false;lastKeyframeAt=-10000;fallbackCooldownMs=KEYFRAME_BASE_COOLDOWN_MS;lastKeyframeWasDomFallback=false;captureGen+=1;recordingId=`repro_${Date.now()}_${Math.random().toString(36).slice(2,6)}`;startedAtPerf=performance.now();startedAtIso=new Date().toISOString();active=true;installInterceptors();if(options.captureTabClip){await attachTabVideoStream();}
startFrameTimer=setTimeout(()=>{startFrameTimer=null;if(active)void maybeCaptureKeyframe("start","Start",nowOffset());},180);tickTimer=setInterval(()=>{if(!active)return;if(onTickCb){try{onTickCb(liveCounts());}catch{}
}
},80);scheduleAutoStop();if(onTickCb)onTickCb(liveCounts());return true;}
function setDuration(nextMs){maxDurationMs=clampReproDuration(nextMs);if(active){scheduleAutoStop();if(onTickCb)onTickCb(liveCounts());}
return maxDurationMs;}
async function stop({cancelled=false,autoStopped=false}={}){if(!active)return null;active=false;captureGen+=1;const durationMs=Math.max(100,Math.min(maxDurationMs,nowOffset()));teardownInterceptors();const clip=cancelled?(await finalizeVideoClip(0),null):await finalizeVideoClip(durationMs);if(cancelled){events=[];keyframes=[];if(onStopCb){try{onStopCb(null,{cancelled:true,autoStopped});}catch{}
}
return null;}
if(!clip&&keyframes.length<MAX_REPRO_KEYFRAMES){const endThumb=await captureKeyframeThumb(apiBase,{immediate:true});if(endThumb){keyframes.push({tMs:Math.round(durationMs),reason:"end",label:"End",thumbUrl:endThumb,});}
}
const normalizedEvents=coalesceReproEvents(events,MAX_REPRO_EVENTS);const summary=summarizeRepro(normalizedEvents,durationMs);const captureMode=clip
?"trace+clip"
:keyframes.length>0
?"trace+keyframes"
:"trace";const repro={id:recordingId,durationMs:Math.round(durationMs),maxDurationMs,captureMode,startedAt:startedAtIso,viewport:captureViewport(),events:normalizedEvents,keyframes:keyframes.slice(0,MAX_REPRO_KEYFRAMES),clip,summary,autoStopped:Boolean(autoStopped),};repro.playwrightTest=generatePlaywrightReproTest(repro);let primaryTargetEl=null;if(summary.primaryTarget?.selector&&typeof document!=="undefined"){try{const matched=document.querySelector(summary.primaryTarget.selector);if(matched&&matched.isConnected&&!isOverlayNode(matched)){primaryTargetEl=matched;}
}catch{}
}
const inferredEl=
anchorTargetRef&&anchorTargetRef.isConnected
?anchorTargetRef
:primaryTargetEl
?primaryTargetEl
:lastClickedElement&&lastClickedElement.isConnected
?lastClickedElement
:firstClickedElement&&firstClickedElement.isConnected
?firstClickedElement
:null;if(onStopCb){try{onStopCb(repro,{cancelled:false,autoStopped,targetElement:inferredEl});}catch{}
}
return{repro,targetElement:inferredEl};}
return{start,stop,cancel:()=>stop({cancelled:true}),setDuration,enableTabClip:attachTabVideoStream,isRecording:()=>active,hasTabClip:()=>videoClipReady,getLiveState:liveCounts,destroy:()=>{if(active){void stop({cancelled:true});}else{teardownInterceptors();}
},};}
async function buildRetroactiveRepro(snapshot,{apiBase="",pageUrl="",captureKeyframe=true}={}){const snap=snapshot&&typeof snapshot==="object"?snapshot:{};const rawEvents=Array.isArray(snap.events)?snap.events:[];const durationMs=Math.max(100,Math.min(10_000,Math.round(Number(snap.durationMs)||8000)));const normalizedEvents=coalesceReproEvents(rawEvents,MAX_REPRO_EVENTS);const summary=summarizeRepro(normalizedEvents,durationMs);const keyframes=[];if(captureKeyframe){try{const thumb=await captureKeyframeThumb(apiBase,{immediate:true});if(thumb){keyframes.push({tMs:durationMs,reason:"replay",label:"Instant Replay",thumbUrl:thumb,});}
}catch{}
}
const repro={id:`replay_${Date.now()}_${Math.random().toString(36).slice(2,6)}`,durationMs,maxDurationMs:clampReproDuration(snap.windowMs||8000),captureMode:keyframes.length>0?"replay+keyframes":"replay",retroactive:true,startedAt:typeof snap.startedAt==="string"&&snap.startedAt?snap.startedAt:new Date(Date.now()-durationMs).toISOString(),viewport:snap.viewport||captureViewport(),events:normalizedEvents,keyframes,clip:null,summary,autoStopped:false,};repro.playwrightTest=generatePlaywrightReproTest(repro,{pageUrl:pageUrl||snap.pageUrl||""});let primaryTargetEl=null;if(summary.primaryTarget?.selector&&typeof document!=="undefined"){try{const matched=document.querySelector(summary.primaryTarget.selector);if(matched&&matched.isConnected&&!isOverlayNode(matched)){primaryTargetEl=matched;}
}catch{}
}
const targetElement=
snap.anchorTarget&&snap.anchorTarget.isConnected
?snap.anchorTarget
:primaryTargetEl;return{repro,targetElement};}
exports.isInternalRedlineUrl=isInternalRedlineRequest;exports.formatConsoleArgs=formatConsoleArgs;exports.generatePlaywrightReproTest=generatePlaywrightReproTest;exports.clampReproDuration=clampReproDuration;exports.formatReproOffset=formatReproOffset;exports.scrubUrl=scrubUrl;exports.coalesceReproEvents=coalesceReproEvents;exports.detectReproAnomalies=detectReproAnomalies;exports.summarizeRepro=summarizeRepro;exports.formatReproEventLine=formatReproEventLine;exports.formatReproMarkdown=formatReproMarkdown;exports.serializeReproForTransport=serializeReproForTransport;exports.releaseReproMedia=releaseReproMedia;exports.pickSupportedVideoMime=pickSupportedVideoMime;exports.supportsTabVideoCapture=supportsTabVideoCapture;exports.waitForIdleSlice=waitForIdleSlice;exports.captureKeyframeThumb=captureKeyframeThumb;exports.createReproRecorder=createReproRecorder;exports.buildRetroactiveRepro=buildRetroactiveRepro;exports.MIN_REPRO_MS=MIN_REPRO_MS;exports.MAX_REPRO_MS=MAX_REPRO_MS;exports.DEFAULT_REPRO_MS=DEFAULT_REPRO_MS;exports.REPRO_DURATION_PRESETS=REPRO_DURATION_PRESETS;exports.MAX_REPRO_EVENTS=MAX_REPRO_EVENTS;exports.MAX_REPRO_KEYFRAMES=MAX_REPRO_KEYFRAMES;exports.MAX_CLIP_BYTES=MAX_CLIP_BYTES;};__mods["ui/repro-card.js"]=function(__req,exports){const{el,clear,svgIcon,copyText}=__req("ui/dom-builder.js");const{formatReproOffset,formatReproMarkdown,summarizeRepro,generatePlaywrightReproTest}=__req("core/repro-recorder.js");function isIssueEvent(ev){if(!ev)return false;if(ev.kind==="error")return true;if(ev.kind==="console"&&(ev.level==="error"||ev.level==="warn"))return true;if(ev.kind==="network"&&ev.failed)return true;if(ev.kind==="perf")return true;return false;}
function isActionEvent(ev){if(!ev)return false;return(ev.kind==="click"||
ev.kind==="dblclick"||
ev.kind==="hover"||
ev.kind==="scroll"||
ev.kind==="input"||
ev.kind==="key"||
ev.kind==="mutation"
);}
function badgeMetaForEvent(ev){if(ev.kind==="network"){if(ev.errorKind==="graphql"){return{text:"GQL 200",tone:"is-net-fail"};}
if(ev.errorKind==="rpc"){return{text:"RPC 200",tone:"is-net-fail"};}
const code=ev.status?String(ev.status):"ERR";return{text:`NET ${code}`,tone:ev.failed?"is-net-fail":"is-net",};}
if(ev.kind==="perf"){if(ev.metric==="CLS"){return{text:"CLS",tone:Number(ev.value)>=0.1?"is-error":"is-warn"};}
if(ev.metric==="INP"){return{text:"INP",tone:"is-error"};}
return{text:"JANK",tone:Number(ev.durationMs)>=200?"is-error":"is-warn"};}
if(ev.kind==="error"||(ev.kind==="console"&&ev.level==="error")){return{text:"ERR",tone:"is-error"};}
if(ev.kind==="console"&&ev.level==="warn"){return{text:"WARN",tone:"is-warn"};}
if(ev.kind==="click"||ev.kind==="dblclick"){return{text:ev.kind==="dblclick"?"DBL":"CLICK",tone:"is-action"};}
if(ev.kind==="hover")return{text:"HOVER",tone:"is-subtle"};if(ev.kind==="scroll")return{text:"SCROLL",tone:"is-subtle"};if(ev.kind==="mutation")return{text:"DOM",tone:"is-dom"};if(ev.kind==="input")return{text:"INPUT",tone:"is-action"};if(ev.kind==="key")return{text:"KEY",tone:"is-subtle"};return{text:String(ev.kind||"EV").toUpperCase().slice(0,6),tone:"is-subtle"};}
function eventBodyText(ev){if(ev.kind==="network"){const dur=Number.isFinite(ev.durationMs)?` · ${Math.round(ev.durationMs)}ms`:"";const detail=ev.detail?` — ${ev.detail}`:"";return`${ev.method||"GET"} ${ev.url||""}${dur}${detail}`;}
if(ev.kind==="perf"){const metricVal=
ev.metric==="CLS"
?`CLS ${Number(ev.value||0).toFixed(3)}`
:`${Math.round(Number(ev.durationMs)||0)}ms`;const target=ev.label||ev.selector||"";const detail=ev.detail&&!ev.detail.includes(metricVal)?` · ${ev.detail}`:"";return`${metricVal}${detail}${target?` · ${target}`:""}`;}
if(ev.kind==="console"||ev.kind==="error"){return ev.detail||"Runtime error";}
if(ev.kind==="scroll"){return ev.detail||`y=${Math.round(ev.scrollY||0)}`;}
if(ev.kind==="mutation"){const target=ev.label||ev.selector||"";return target?`${ev.detail||"state changed"} · ${target}`:ev.detail||"state changed";}
const target=ev.label||ev.selector||"";const extra=ev.detail?` · ${ev.detail}`:"";return`${target}${extra}`.trim()||ev.kind;}
function formatBytes(bytes){const n=Number(bytes)||0;if(n<=0)return"";if(n<1024)return`${n} B`;if(n<1024*1024)return`${(n/1024).toFixed(0)} KB`;return`${(n/(1024*1024)).toFixed(2)} MB`;}
function buildReproCard(repro,{t,compact=false,onCopy,onRemove,onRerecord,onHighlightSelector,onClearHighlight,}={}){if(!repro||typeof repro!=="object")return null;const tr=typeof t==="function"?t:(_k,fb)=>fb||_k;const events=Array.isArray(repro.events)?repro.events:[];const summary=repro.summary||summarizeRepro(events,repro.durationMs||0);const durSec=((repro.durationMs||summary.durationMs||0)/1000).toFixed(1);const clipSrc=repro.clip?.blobUrl||repro.clip?.dataUrl||repro.clip?.url||"";const keyframes=Array.isArray(repro.keyframes)?repro.keyframes.filter((k)=>k&&k.thumbUrl):[];const issueCount=events.filter(isIssueEvent).length;const actionCount=events.filter(isActionEvent).length;let activeFilter=issueCount>0&&compact?"issues":"all";let selectedFrameIdx=keyframes.length>0?keyframes.length-1:-1;let pwExpanded=false;const getPlaywrightCode=()=>
typeof repro.playwrightTest==="string"&&repro.playwrightTest.trim()
?repro.playwrightTest.trim()
:generatePlaywrightReproTest(repro);const card=el("div",{class:`rl-repro-card${compact?" is-compact":""}`});const modeBadgeText=repro.retroactive
?keyframes.length>0
?tr("reproModeInstantFrames","Instant Replay · Frames")
:tr("reproModeInstant","Instant Replay")
:clipSrc
?tr("reproModeClip","Clip + Trace")
:keyframes.length>0
?tr("reproModeFrames","Frames + Trace")
:tr("reproModeTrace","Trace");const pwSlot=el("div",{class:"rl-repro-pw-slot"});const pwToggleBtn=el("button",{class:"rl-repro-pw-btn",type:"button",title:tr("reproPlaywrightToggle","Preview & copy Playwright E2E test"),"aria-expanded":"false",onClick:()=>{pwExpanded=!pwExpanded;pwToggleBtn.classList.toggle("is-active",pwExpanded);pwToggleBtn.setAttribute("aria-expanded",String(pwExpanded));renderPlaywrightBox();},},[svgIcon("code",12),el("span",{text:"Playwright"})]
);function renderPlaywrightBox(){clear(pwSlot);if(!pwExpanded)return;const code=getPlaywrightCode();if(!code)return;const copyBtn=el("button",{class:"rl-btn is-sm",type:"button",onClick:async()=>{await copyText(code);copyBtn.textContent=tr("copied","Copied");setTimeout(()=>{if(copyBtn.isConnected)copyBtn.textContent=tr("reproCopyPlaywright","Copy .spec.ts");},1400);if(typeof onCopy==="function")onCopy(code);},text:tr("reproCopyPlaywright","Copy .spec.ts"),}
);pwSlot.appendChild(el("div",{class:"rl-repro-pw-box"},[
el("div",{class:"rl-repro-pw-head"},[
el("span",{class:"rl-repro-pw-title",text:"Playwright E2E (.spec.ts)"}),copyBtn,]),el("pre",{class:"rl-repro-pw-code rl-mono",text:code}),])
);}
const headerActions=el("div",{class:"rl-repro-head-actions"},[
pwToggleBtn,el("button",{class:"rl-icon-btn",type:"button",title:tr("reproCopyTrace","Copy repro timeline"),"aria-label":tr("reproCopyTrace","Copy repro timeline"),onClick:async()=>{const md=formatReproMarkdown(repro);await copyText(md);if(typeof onCopy==="function")onCopy(md);},},[svgIcon("copy",13)]
),typeof onRerecord==="function"
?el("button",{class:"rl-icon-btn",type:"button",title:tr("reproRerecord","Record again"),"aria-label":tr("reproRerecord","Record again"),onClick:()=>onRerecord(),},[svgIcon("refresh",13)]
)
:null,typeof onRemove==="function"
?el("button",{class:"rl-icon-btn is-danger",type:"button",title:tr("reproRemove","Remove micro-repro"),"aria-label":tr("reproRemove","Remove micro-repro"),onClick:()=>onRemove(),},[svgIcon("close",13)]
)
:null,]);const head=el("div",{class:"rl-repro-head"},[
el("div",{class:"rl-repro-title-row"},[
el("span",{class:`rl-repro-badge${repro.retroactive?" is-replay":""}`},[
svgIcon(repro.retroactive?"replay":clipSrc?"video":"activity",12),el("span",{text:`${durSec}s`}),]),el("span",{class:"rl-repro-mode",text:modeBadgeText}),]),headerActions,]);card.appendChild(head);const perfSummaryParts=[];if(summary.totalCls>0)perfSummaryParts.push(`CLS ${Number(summary.totalCls).toFixed(2)}`);if(summary.maxJankMs>0)perfSummaryParts.push(`${Math.round(summary.maxJankMs)}ms jank`);const stats=el("div",{class:"rl-repro-stats"},[
el("span",{class:"rl-repro-stat",text:tr("reproStatActions","{n} actions",{n:summary.interactions||0}),}),summary.mutations>0
?el("span",{class:"rl-repro-stat",text:tr("reproStatDom","{n} DOM",{n:summary.mutations}),})
:null,el("span",{class:`rl-repro-stat${summary.consoleErrors>0?" is-danger":""}`,text:tr("reproStatErrors","{n} err",{n:summary.consoleErrors||0}),}),el("span",{class:`rl-repro-stat${summary.failedRequests>0?" is-danger":""}`,text:summary.graphqlErrors>0
?tr("reproStatNetGql","{n} net ({g} GQL)",{n:summary.failedRequests||0,g:summary.graphqlErrors})
:tr("reproStatNet","{n} 4xx/5xx",{n:summary.failedRequests||0}),}),summary.perfIssues>0
?el("span",{class:`rl-repro-stat${summary.totalCls>=0.1||summary.maxJankMs>=200?" is-danger":" is-warn"}`,text:perfSummaryParts.join(" · ")||`${summary.perfIssues} perf`,})
:null,]);card.appendChild(stats);card.appendChild(pwSlot);if(clipSrc){const sizeText=formatBytes(repro.clip?.sizeBytes);const videoEl=el("video",{class:"rl-repro-video",src:clipSrc,controls:true,playsinline:true,muted:true,preload:"metadata",});card.appendChild(el("div",{class:"rl-repro-media"},[
videoEl,sizeText
?el("div",{class:"rl-repro-media-meta",text:`WebM · ${durSec}s · ${sizeText}`})
:null,])
);}else if(keyframes.length>0){const filmWrap=el("div",{class:"rl-repro-filmstrip-wrap"});const stageSlot=el("div",{class:"rl-repro-frame-stage"});const stripRow=el("div",{class:"rl-repro-filmstrip"});function renderFilmstrip(){clear(stageSlot);clear(stripRow);const activeFrame=keyframes[selectedFrameIdx]||keyframes[0];if(activeFrame){stageSlot.appendChild(el("div",{class:"rl-repro-stage-inner"},[
el("img",{src:activeFrame.thumbUrl,alt:activeFrame.label||tr("reproKeyframeAlt","Captured repro keyframe"),}),el("span",{class:"rl-repro-stage-tag",text:`${formatReproOffset(activeFrame.tMs)}${activeFrame.label?` · ${activeFrame.label}`:""}`,}),])
);}
if(keyframes.length>1){keyframes.forEach((kf,idx)=>{stripRow.appendChild(el("button",{class:`rl-repro-thumb${idx===selectedFrameIdx?" is-active":""}`,type:"button",title:`${formatReproOffset(kf.tMs)} ${kf.label||""}`.trim(),onClick:()=>{selectedFrameIdx=idx;renderFilmstrip();},},[
el("img",{src:kf.thumbUrl,alt:formatReproOffset(kf.tMs)}),el("span",{class:"rl-repro-thumb-ts",text:formatReproOffset(kf.tMs)}),]
)
);});}
}
renderFilmstrip();filmWrap.appendChild(stageSlot);if(keyframes.length>1)filmWrap.appendChild(stripRow);card.appendChild(filmWrap);}
if(Array.isArray(summary.anomalies)&&summary.anomalies.length>0){const anomWrap=el("div",{class:"rl-repro-anomalies"},[
el("div",{class:"rl-repro-anomalies-title",text:tr("reproSignalsTitle","Detected signals"),}),...summary.anomalies.slice(0,3).map((msg)=>
el("div",{class:"rl-repro-anomaly-item",text:msg})
),]);card.appendChild(anomWrap);}
const timelineWrap=el("div",{class:"rl-repro-timeline-wrap"});const filterRow=el("div",{class:"rl-repro-filters",role:"tablist"});const listEl=el("div",{class:"rl-repro-list"});function renderTimeline(){clear(filterRow);clear(listEl);const tabs=[
{id:"all",label:`${tr("all","All")} (${events.length})`},{id:"issues",label:`${tr("reproFilterIssues","Errors & Net")} (${issueCount})`},{id:"actions",label:`${tr("reproFilterActions","Actions")} (${actionCount})`},];for(const tab of tabs){filterRow.appendChild(el("button",{class:`rl-repro-filter${activeFilter===tab.id?" is-active":""}`,type:"button",role:"tab","aria-selected":String(activeFilter===tab.id),text:tab.label,onClick:()=>{activeFilter=tab.id;renderTimeline();},})
);}
const filtered=
activeFilter==="issues"
?events.filter(isIssueEvent)
:activeFilter==="actions"
?events.filter(isActionEvent)
:events;if(!filtered.length){listEl.appendChild(el("div",{class:"rl-repro-empty",text:tr("reproTimelineEmpty","No events in this filter."),})
);return;}
for(const ev of filtered.slice(0,40)){const badge=badgeMetaForEvent(ev);const bodyTxt=eventBodyText(ev);const row=el("div",{class:`rl-repro-ev ${badge.tone}`,title:ev.selector?`${bodyTxt} (${ev.selector})`:bodyTxt,onMouseenter:()=>{if(ev.selector&&typeof onHighlightSelector==="function"){onHighlightSelector(ev.selector);}
},onMouseleave:()=>{if(typeof onClearHighlight==="function")onClearHighlight();},},[
el("span",{class:"rl-repro-ts",text:formatReproOffset(ev.tMs)}),el("span",{class:`rl-repro-kind ${badge.tone}`,text:badge.text}),el("span",{class:"rl-repro-msg",text:bodyTxt}),]
);listEl.appendChild(row);}
}
renderTimeline();timelineWrap.appendChild(filterRow);timelineWrap.appendChild(listEl);card.appendChild(timelineWrap);return card;}
exports.buildReproCard=buildReproCard;};const __rt=globalThis.__LR_RUNTIME__;if(__rt&&typeof __rt.register==="function"){__rt.register("repro",__mods,{css:".rl-ribbon.rl-repro-hud{flex-direction:column;align-items:stretch;gap:0;padding:0;overflow:hidden;max-width:min(96vw,720px);background:var(--rl-bg-solid);border-color:rgba(225,29,46,0.5)}.rl-repro-hud-row{display:flex;align-items:center;gap:8px;padding:7px 10px;flex-wrap:nowrap}.rl-repro-hud .rl-ribbon-action{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:24px;margin-left:0;padding:0 9px;white-space:nowrap;flex-shrink:0}.rl-rec-indicator{display:inline-flex;align-items:center;gap:5px;font-family:var(--rl-font-mono);font-size:10.5px;font-weight:700;letter-spacing:0.06em;color:#ff4d61}#rl-root[data-theme=\"light\"] .rl-rec-indicator{color:var(--rl-ink)}.rl-repro-timer{font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--rl-text);white-space:nowrap}.rl-repro-presets{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:7px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-repro-preset{height:20px;padding:0 6px;border-radius:5px;font-family:var(--rl-font-mono);font-size:10.5px;font-weight:600;color:var(--rl-text-dim);transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease)}.rl-repro-preset:hover{color:var(--rl-text)}.rl-repro-preset.is-active{background:var(--rl-ink);color:#ffffff}.rl-repro-live-counts{display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--rl-text-dim);white-space:nowrap}.rl-repro-live-counts .is-danger{color:var(--rl-danger);font-weight:600}.rl-ribbon-action.is-clip-on{background:rgba(16,185,129,0.16);border-color:rgba(16,185,129,0.42);color:var(--rl-emerald)}.rl-repro-progress-track{height:3px;width:100%;background:var(--rl-recessed)}.rl-repro-progress-fill{height:100%;background:var(--rl-ink);transition:width 80ms linear}.rl-repro-card{display:flex;flex-direction:column;gap:8px;padding:10px 11px;border-radius:10px;background:var(--rl-recessed);border:1px solid var(--rl-border);flex-shrink:0}.rl-repro-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.rl-repro-title-row{display:inline-flex;align-items:center;gap:7px;min-width:0}.rl-repro-badge{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border-radius:6px;background:var(--rl-ink-soft);border:1px solid rgba(225,29,46,0.35);color:var(--rl-ink);font-family:var(--rl-font-mono);font-size:11px;font-weight:700;font-variant-numeric:tabular-nums}.rl-repro-mode{font-size:11.5px;font-weight:600;color:var(--rl-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-repro-head-actions{display:inline-flex;align-items:center;gap:2px}.rl-repro-stats{display:flex;flex-wrap:wrap;gap:5px}.rl-repro-stat{padding:2px 7px;border-radius:6px;background:var(--rl-surface);border:1px solid var(--rl-border);font-family:var(--rl-font-mono);font-size:10.5px;color:var(--rl-text-dim);font-variant-numeric:tabular-nums}.rl-repro-badge.is-replay{background:rgba(56,189,248,0.14);border-color:rgba(56,189,248,0.38);color:var(--rl-sky,#38bdf8)}#rl-root[data-theme=\"light\"] .rl-repro-badge.is-replay{background:rgba(2,132,199,0.1);border-color:rgba(2,132,199,0.32);color:#0369a1}.rl-repro-pw-btn{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 7px;border-radius:6px;background:var(--rl-surface);border:1px solid var(--rl-border);color:var(--rl-text-dim);font-family:var(--rl-font-mono);font-size:10.5px;font-weight:600;white-space:nowrap;cursor:pointer;transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-repro-pw-btn:hover,.rl-repro-pw-btn.is-active{background:var(--rl-surface-hover);border-color:var(--rl-border-strong);color:var(--rl-text)}.rl-repro-pw-box{display:flex;flex-direction:column;gap:5px;padding:7px 8px;border-radius:8px;background:var(--rl-surface);border:1px solid var(--rl-border)}.rl-repro-pw-head{display:flex;align-items:center;justify-content:space-between;gap:6px}.rl-repro-pw-title{font-family:var(--rl-font-mono);font-size:10px;font-weight:700;color:var(--rl-text-dim)}.rl-repro-pw-code{margin:0;padding:7px 8px;border-radius:6px;background:var(--rl-recessed);border:1px solid var(--rl-border);font-size:10px;line-height:1.45;color:var(--rl-text);max-height:150px;overflow:auto;white-space:pre}.rl-repro-stat.is-danger{background:rgba(244,63,94,0.14);border-color:rgba(244,63,94,0.35);color:var(--rl-danger);font-weight:600}.rl-repro-stat.is-warn{background:rgba(245,158,11,0.14);border-color:rgba(245,158,11,0.35);color:var(--rl-amber);font-weight:600}.rl-repro-media{display:flex;flex-direction:column;gap:4px}.rl-repro-video{width:100%;max-height:170px;border-radius:8px;border:1px solid var(--rl-border);background:#0a0c10;display:block}.rl-repro-media-meta{font-family:var(--rl-font-mono);font-size:10px;color:var(--rl-text-muted);text-align:right}.rl-repro-filmstrip-wrap{display:flex;flex-direction:column;gap:6px}.rl-repro-stage-inner{position:relative;border-radius:8px;overflow:hidden;border:1px solid var(--rl-border);background:#0a0c10}.rl-repro-stage-inner img{width:100%;max-height:124px;object-fit:cover;display:block}.rl-repro-card.is-compact .rl-repro-stage-inner img{max-height:92px}.rl-repro-stage-tag{position:absolute;left:6px;bottom:6px;padding:2px 6px;border-radius:5px;background:rgba(11,13,18,0.82);color:#f4f6fb;font-family:var(--rl-font-mono);font-size:10px;font-weight:600}.rl-repro-filmstrip{display:flex;gap:5px;overflow-x:auto;padding-bottom:2px}.rl-repro-thumb{position:relative;flex:0 0 64px;height:40px;border-radius:6px;overflow:hidden;border:1.5px solid var(--rl-border);background:#0b0d12;padding:0;cursor:pointer;transition:border-color 120ms var(--rl-ease),transform 120ms var(--rl-ease)}.rl-repro-thumb:hover{border-color:var(--rl-border-strong)}.rl-repro-thumb.is-active{border-color:var(--rl-ink)}.rl-repro-thumb img{width:100%;height:100%;object-fit:cover;display:block}.rl-repro-thumb-ts{position:absolute;right:2px;bottom:2px;padding:0 3px;border-radius:3px;background:rgba(11,13,18,0.8);color:#ffffff;font-family:var(--rl-font-mono);font-size:8.5px;line-height:1.3}.rl-repro-anomalies{display:flex;flex-direction:column;gap:4px;padding:8px 9px;border-radius:8px;background:rgba(244,63,94,0.1);border:1px solid rgba(244,63,94,0.28)}#rl-root[data-theme=\"light\"] .rl-repro-anomalies{background:rgba(200,20,36,0.06);border-color:rgba(200,20,36,0.22)}.rl-repro-anomalies-title{font-family:var(--rl-font-mono);font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--rl-danger)}.rl-repro-anomaly-item{font-size:11.5px;line-height:1.35;color:var(--rl-text)}.rl-repro-timeline-wrap{display:flex;flex-direction:column;gap:6px}.rl-repro-filters{display:flex;gap:4px}.rl-repro-filter{height:23px;padding:0 8px;border-radius:6px;background:var(--rl-surface);border:1px solid var(--rl-border);font-size:11px;font-weight:600;color:var(--rl-text-dim);transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-repro-filter:hover{color:var(--rl-text)}.rl-repro-filter.is-active{background:var(--rl-surface-hover);border-color:var(--rl-border-strong);color:var(--rl-text)}.rl-repro-list{max-height:168px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;padding-right:2px}.rl-repro-card.is-compact .rl-repro-list{max-height:128px}.rl-repro-list::-webkit-scrollbar{width:5px}.rl-repro-list::-webkit-scrollbar-thumb{background:var(--rl-border-strong);border-radius:5px}.rl-repro-empty{font-size:11.5px;color:var(--rl-text-muted);padding:6px 2px}.rl-repro-ev{display:grid;grid-template-columns:44px auto minmax(0,1fr);align-items:baseline;gap:6px;padding:4px 6px;border-radius:6px;background:var(--rl-surface);border:1px solid transparent;font-size:11px;line-height:1.35}.rl-repro-ev:hover{border-color:var(--rl-border-strong)}.rl-repro-ev.is-error,.rl-repro-ev.is-net-fail{background:rgba(244,63,94,0.1);border-color:rgba(244,63,94,0.25)}.rl-repro-ev.is-warn{background:rgba(245,158,11,0.1);border-color:rgba(245,158,11,0.24)}.rl-repro-ts{font-family:var(--rl-font-mono);font-size:10px;color:var(--rl-text-muted);font-variant-numeric:tabular-nums}.rl-repro-kind{font-family:var(--rl-font-mono);font-size:9.5px;font-weight:700;padding:1px 4px;border-radius:4px;background:var(--rl-recessed);color:var(--rl-text-dim);white-space:nowrap}.rl-repro-kind.is-error,.rl-repro-kind.is-net-fail{background:rgba(244,63,94,0.2);color:var(--rl-danger)}.rl-repro-kind.is-warn{background:rgba(245,158,11,0.2);color:var(--rl-amber)}.rl-repro-kind.is-action{background:rgba(56,189,248,0.16);color:var(--rl-sky)}.rl-repro-kind.is-dom{background:rgba(168,85,247,0.16);color:#c084fc}#rl-root[data-theme=\"light\"] .rl-repro-kind.is-dom{color:#7e22ce}.rl-repro-msg{color:var(--rl-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"});}else{(globalThis.__LR_PENDING_CHUNKS__=globalThis.__LR_PENDING_CHUNKS__||[]).push(["repro",__mods,{css:".rl-ribbon.rl-repro-hud{flex-direction:column;align-items:stretch;gap:0;padding:0;overflow:hidden;max-width:min(96vw,720px);background:var(--rl-bg-solid);border-color:rgba(225,29,46,0.5)}.rl-repro-hud-row{display:flex;align-items:center;gap:8px;padding:7px 10px;flex-wrap:nowrap}.rl-repro-hud .rl-ribbon-action{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:24px;margin-left:0;padding:0 9px;white-space:nowrap;flex-shrink:0}.rl-rec-indicator{display:inline-flex;align-items:center;gap:5px;font-family:var(--rl-font-mono);font-size:10.5px;font-weight:700;letter-spacing:0.06em;color:#ff4d61}#rl-root[data-theme=\"light\"] .rl-rec-indicator{color:var(--rl-ink)}.rl-repro-timer{font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--rl-text);white-space:nowrap}.rl-repro-presets{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:7px;background:var(--rl-recessed);border:1px solid var(--rl-border)}.rl-repro-preset{height:20px;padding:0 6px;border-radius:5px;font-family:var(--rl-font-mono);font-size:10.5px;font-weight:600;color:var(--rl-text-dim);transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease)}.rl-repro-preset:hover{color:var(--rl-text)}.rl-repro-preset.is-active{background:var(--rl-ink);color:#ffffff}.rl-repro-live-counts{display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--rl-text-dim);white-space:nowrap}.rl-repro-live-counts .is-danger{color:var(--rl-danger);font-weight:600}.rl-ribbon-action.is-clip-on{background:rgba(16,185,129,0.16);border-color:rgba(16,185,129,0.42);color:var(--rl-emerald)}.rl-repro-progress-track{height:3px;width:100%;background:var(--rl-recessed)}.rl-repro-progress-fill{height:100%;background:var(--rl-ink);transition:width 80ms linear}.rl-repro-card{display:flex;flex-direction:column;gap:8px;padding:10px 11px;border-radius:10px;background:var(--rl-recessed);border:1px solid var(--rl-border);flex-shrink:0}.rl-repro-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.rl-repro-title-row{display:inline-flex;align-items:center;gap:7px;min-width:0}.rl-repro-badge{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border-radius:6px;background:var(--rl-ink-soft);border:1px solid rgba(225,29,46,0.35);color:var(--rl-ink);font-family:var(--rl-font-mono);font-size:11px;font-weight:700;font-variant-numeric:tabular-nums}.rl-repro-mode{font-size:11.5px;font-weight:600;color:var(--rl-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl-repro-head-actions{display:inline-flex;align-items:center;gap:2px}.rl-repro-stats{display:flex;flex-wrap:wrap;gap:5px}.rl-repro-stat{padding:2px 7px;border-radius:6px;background:var(--rl-surface);border:1px solid var(--rl-border);font-family:var(--rl-font-mono);font-size:10.5px;color:var(--rl-text-dim);font-variant-numeric:tabular-nums}.rl-repro-badge.is-replay{background:rgba(56,189,248,0.14);border-color:rgba(56,189,248,0.38);color:var(--rl-sky,#38bdf8)}#rl-root[data-theme=\"light\"] .rl-repro-badge.is-replay{background:rgba(2,132,199,0.1);border-color:rgba(2,132,199,0.32);color:#0369a1}.rl-repro-pw-btn{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 7px;border-radius:6px;background:var(--rl-surface);border:1px solid var(--rl-border);color:var(--rl-text-dim);font-family:var(--rl-font-mono);font-size:10.5px;font-weight:600;white-space:nowrap;cursor:pointer;transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-repro-pw-btn:hover,.rl-repro-pw-btn.is-active{background:var(--rl-surface-hover);border-color:var(--rl-border-strong);color:var(--rl-text)}.rl-repro-pw-box{display:flex;flex-direction:column;gap:5px;padding:7px 8px;border-radius:8px;background:var(--rl-surface);border:1px solid var(--rl-border)}.rl-repro-pw-head{display:flex;align-items:center;justify-content:space-between;gap:6px}.rl-repro-pw-title{font-family:var(--rl-font-mono);font-size:10px;font-weight:700;color:var(--rl-text-dim)}.rl-repro-pw-code{margin:0;padding:7px 8px;border-radius:6px;background:var(--rl-recessed);border:1px solid var(--rl-border);font-size:10px;line-height:1.45;color:var(--rl-text);max-height:150px;overflow:auto;white-space:pre}.rl-repro-stat.is-danger{background:rgba(244,63,94,0.14);border-color:rgba(244,63,94,0.35);color:var(--rl-danger);font-weight:600}.rl-repro-stat.is-warn{background:rgba(245,158,11,0.14);border-color:rgba(245,158,11,0.35);color:var(--rl-amber);font-weight:600}.rl-repro-media{display:flex;flex-direction:column;gap:4px}.rl-repro-video{width:100%;max-height:170px;border-radius:8px;border:1px solid var(--rl-border);background:#0a0c10;display:block}.rl-repro-media-meta{font-family:var(--rl-font-mono);font-size:10px;color:var(--rl-text-muted);text-align:right}.rl-repro-filmstrip-wrap{display:flex;flex-direction:column;gap:6px}.rl-repro-stage-inner{position:relative;border-radius:8px;overflow:hidden;border:1px solid var(--rl-border);background:#0a0c10}.rl-repro-stage-inner img{width:100%;max-height:124px;object-fit:cover;display:block}.rl-repro-card.is-compact .rl-repro-stage-inner img{max-height:92px}.rl-repro-stage-tag{position:absolute;left:6px;bottom:6px;padding:2px 6px;border-radius:5px;background:rgba(11,13,18,0.82);color:#f4f6fb;font-family:var(--rl-font-mono);font-size:10px;font-weight:600}.rl-repro-filmstrip{display:flex;gap:5px;overflow-x:auto;padding-bottom:2px}.rl-repro-thumb{position:relative;flex:0 0 64px;height:40px;border-radius:6px;overflow:hidden;border:1.5px solid var(--rl-border);background:#0b0d12;padding:0;cursor:pointer;transition:border-color 120ms var(--rl-ease),transform 120ms var(--rl-ease)}.rl-repro-thumb:hover{border-color:var(--rl-border-strong)}.rl-repro-thumb.is-active{border-color:var(--rl-ink)}.rl-repro-thumb img{width:100%;height:100%;object-fit:cover;display:block}.rl-repro-thumb-ts{position:absolute;right:2px;bottom:2px;padding:0 3px;border-radius:3px;background:rgba(11,13,18,0.8);color:#ffffff;font-family:var(--rl-font-mono);font-size:8.5px;line-height:1.3}.rl-repro-anomalies{display:flex;flex-direction:column;gap:4px;padding:8px 9px;border-radius:8px;background:rgba(244,63,94,0.1);border:1px solid rgba(244,63,94,0.28)}#rl-root[data-theme=\"light\"] .rl-repro-anomalies{background:rgba(200,20,36,0.06);border-color:rgba(200,20,36,0.22)}.rl-repro-anomalies-title{font-family:var(--rl-font-mono);font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--rl-danger)}.rl-repro-anomaly-item{font-size:11.5px;line-height:1.35;color:var(--rl-text)}.rl-repro-timeline-wrap{display:flex;flex-direction:column;gap:6px}.rl-repro-filters{display:flex;gap:4px}.rl-repro-filter{height:23px;padding:0 8px;border-radius:6px;background:var(--rl-surface);border:1px solid var(--rl-border);font-size:11px;font-weight:600;color:var(--rl-text-dim);transition:background 120ms var(--rl-ease),color 120ms var(--rl-ease),border-color 120ms var(--rl-ease)}.rl-repro-filter:hover{color:var(--rl-text)}.rl-repro-filter.is-active{background:var(--rl-surface-hover);border-color:var(--rl-border-strong);color:var(--rl-text)}.rl-repro-list{max-height:168px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;padding-right:2px}.rl-repro-card.is-compact .rl-repro-list{max-height:128px}.rl-repro-list::-webkit-scrollbar{width:5px}.rl-repro-list::-webkit-scrollbar-thumb{background:var(--rl-border-strong);border-radius:5px}.rl-repro-empty{font-size:11.5px;color:var(--rl-text-muted);padding:6px 2px}.rl-repro-ev{display:grid;grid-template-columns:44px auto minmax(0,1fr);align-items:baseline;gap:6px;padding:4px 6px;border-radius:6px;background:var(--rl-surface);border:1px solid transparent;font-size:11px;line-height:1.35}.rl-repro-ev:hover{border-color:var(--rl-border-strong)}.rl-repro-ev.is-error,.rl-repro-ev.is-net-fail{background:rgba(244,63,94,0.1);border-color:rgba(244,63,94,0.25)}.rl-repro-ev.is-warn{background:rgba(245,158,11,0.1);border-color:rgba(245,158,11,0.24)}.rl-repro-ts{font-family:var(--rl-font-mono);font-size:10px;color:var(--rl-text-muted);font-variant-numeric:tabular-nums}.rl-repro-kind{font-family:var(--rl-font-mono);font-size:9.5px;font-weight:700;padding:1px 4px;border-radius:4px;background:var(--rl-recessed);color:var(--rl-text-dim);white-space:nowrap}.rl-repro-kind.is-error,.rl-repro-kind.is-net-fail{background:rgba(244,63,94,0.2);color:var(--rl-danger)}.rl-repro-kind.is-warn{background:rgba(245,158,11,0.2);color:var(--rl-amber)}.rl-repro-kind.is-action{background:rgba(56,189,248,0.16);color:var(--rl-sky)}.rl-repro-kind.is-dom{background:rgba(168,85,247,0.16);color:#c084fc}#rl-root[data-theme=\"light\"] .rl-repro-kind.is-dom{color:#7e22ce}.rl-repro-msg{color:var(--rl-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"}]);}
})();
