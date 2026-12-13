import {fetchBitunixDataPilot} from './vendor/cryptojuju-charts/backtest/agents/bitunix-data-pilot.mjs';
import {compareBitunixReadbacks} from './vendor/cryptojuju-charts/backtest/agents/bitunix-readback-consistency.mjs';
import {makeBitunixFetchPage} from './vendor/cryptojuju-charts/backtest/bitunix-adapter.mjs';
const fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(12000),cache:'no-store',credentials:'omit'})});
const o={symbol:'LINKUSDT',timeframe:'15m',closedBars:480,historicalEndExclusiveMs:1728477900000,anchorBars:3,retries:1,expansionOnly:true,cohort3Only:true,fetchPage};
const a=await fetchBitunixDataPilot({...o,pageBars:150}),b=await fetchBitunixDataPilot({...o,pageBars:100});
const brief=p=>({status:p.status,reason:p.reason,raw:p.provenance.rawSha256,derived:p.provenance.derivedSha256,quality:p.quality,issues:p.normalizationIssues,missing:Array.from({length:483},(_,i)=>1728043200000+i*900000).filter(t=>!p.rawRows.some(x=>x.time===t)),requests:p.requests});
console.log('CJ_LINK15_DIAG '+JSON.stringify({a:brief(a),b:brief(b),repeat:compareBitunixReadbacks(a,b)}));
