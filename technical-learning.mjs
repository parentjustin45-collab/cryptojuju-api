/* Shared deterministic research engine. Human labels are exploratory, not objective
 * truth. No thresholds tuned, no trades, no model training, no paid calls.
 * Only within-market/timeframe/direction comparisons; no pooling raw unlike markets. */
import {createHash} from 'node:crypto';
export const PROTOCOL='CJ_TECHNICAL_LEARNING_V1';
export const INDICATORS=Object.freeze(['vector','speed','frank','momfusion','cipher']);
export const POLICY=Object.freeze({exploratoryOnly:true,freshProspectiveAfterFreezeRequired:true,noPromotion:true,noTrading:true,paidCalls:0});
const sha=s=>createHash('sha256').update(s).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
const step={'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1d':86400000};
const valid=x=>typeof x==='number'&&Number.isFinite(x);
const median=a=>{const b=[...a].sort((x,y)=>x-y);return b.length?(b[(b.length-1)>>1]+b[b.length>>1])/2:null;};
export const FEATURES=Object.freeze(['rsi14','stochRsi','momentumRank','momentumComposite','vectorVolumeRatio','vectorSpreadRatio','rangeAtr','bodyRatio','bullStrength','bearStrength','vectorCommon','priorVectorDirection','vectorDirection','ema8_21SpreadPct','ema21_55SpreadPct','upperWickRatio','lowerWickRatio','rangePct','candleReturnPct','speedVolumePct','speedRangePct','waveTrend1','waveTrend2','waveTrendGap','frankOscillator','frankStochK','frankStochD','frankRsi','frankMomentum']);
export function describeWindow(w,tf,target){
 need(Array.isArray(w)&&w.length===6&&step[tf]&&Number.isSafeInteger(target)&&w.every((b,i)=>b.time===target-(5-i)*step[tf]&&b.features&&typeof b.features==='object'),'LEARNING_WINDOW');
 const a=w[0].features,b=w[5].features,out={};
 for(const k of FEATURES){if(valid(b[k]))out[k]=b[k];if(valid(a[k])&&valid(b[k]))out[k+'_delta5']=b[k]-a[k];}
 // Pairwise interactions predeclared, not arbitrary search. Unitless ratios only.
 if(valid(b.bullStrength)&&valid(b.bearStrength))out.strengthBalance=b.bullStrength-b.bearStrength;
 if(valid(b.vectorVolumeRatio)&&valid(b.rangeAtr))out.volumeTimesRangeAtr=b.vectorVolumeRatio*b.rangeAtr;
 if(valid(b.rsi14)&&valid(b.stochRsi))out.rsiStochGap=b.rsi14-b.stochRsi;
 return out;
}
export function rankEffect(a,b){
 if(!a.length||!b.length)return null;
 let wins=0,losses=0;for(const x of a)for(const y of b){if(x>y)wins++;else if(x<y)losses++;}
 return (wins-losses)/(a.length*b.length);
}
export function learn(indicator,examples){
 need(INDICATORS.includes(indicator)&&Array.isArray(examples),'LEARNING_SCOPE');
 const seen=new Set(),labels={},groups=new Map(),paired=[],missing=[],excluded={};
 for(const e of examples){
  need(/^[a-f0-9]{64}$/.test(e.reviewSha256)&&!seen.has(e.reviewSha256),'LEARNING_DUPLICATE');seen.add(e.reviewSha256);
  need(step[e.timeframe]&&/^[A-Z0-9]+USDT$/.test(e.symbol)&&['LONG','SHORT'].includes(e.direction),'LEARNING_CASE_SCOPE');
  if(e.status!=='MATCHED_HUMAN_'+String(e.rating).toUpperCase()||!['excellent','wrong','late','early','move','missing'].includes(e.rating)){excluded[e.status]=(excluded[e.status]??0)+1;continue;}
  labels[e.rating]=(labels[e.rating]??0)+1;
  const g=[e.symbol,e.timeframe,e.direction].join('|');
  const original=e.original?describeWindow(e.original,e.timeframe,e.originalTime*1000):null;
  const desired=e.desired?describeWindow(e.desired,e.timeframe,e.desiredTime*1000):null;
  if(e.rating==='missing'){need(!original&&desired,'LEARNING_MISSING_CASE');missing.push({group:g,features:desired});continue;}
  need(original,'LEARNING_ORIGINAL_CASE');
  const list=groups.get(g)??[];list.push({rating:e.rating,features:original});groups.set(g,list);
  if(['late','early','move'].includes(e.rating)){need(desired,'LEARNING_DESIRED_CASE');const changes={};for(const k of Object.keys(original))if(valid(desired[k]))changes[k]=desired[k]-original[k];paired.push({group:g,rating:e.rating,shiftBars:(e.desiredTime-e.originalTime)*1000/step[e.timeframe],changes});}
 }
 const comparisons=[];
 for(const [group,list] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
  for(const contrast of ['wrong','late','early','move']){
   const a=list.filter(x=>x.rating==='excellent'),b=list.filter(x=>x.rating===contrast);if(a.length<3||b.length<3)continue;
   const keys=[...new Set([...a,...b].flatMap(x=>Object.keys(x.features)))].sort();
   for(const feature of keys){const x=a.map(z=>z.features[feature]).filter(valid),y=b.map(z=>z.features[feature]).filter(valid);if(x.length<3||y.length<3)continue;
    comparisons.push({group,contrast,feature,nExcellent:x.length,nContrast:y.length,medianExcellent:median(x),medianContrast:median(y),rankEffect:rankEffect(x,y)});
   }
  }
 }
 // Require repeatability in at least two strata; these are hypotheses only.
 const aggregate=new Map();for(const c of comparisons){const k=[c.contrast,c.feature].join('|'),g=aggregate.get(k)??[];g.push(c);aggregate.set(k,g);}
 const hypotheses=[];
 for(const [k,g] of aggregate){if(g.length<2)continue;const d=Math.sign(g[0].rankEffect);if(!d||!g.every(x=>Math.sign(x.rankEffect)===d&&Math.abs(x.rankEffect)>=.4))continue;
  const [contrast,feature]=k.split('|');const identity={indicator,contrast,feature,direction:d,method:PROTOCOL};
  hypotheses.push({hypothesisId:sha(JSON.stringify(identity)),...identity,status:'PROPOSED_UNVALIDATED',strata:g.length,evidence:g.map(x=>x.group),medianRankEffect:median(g.map(x=>x.rankEffect))});
 }
 const summarize=(rows,kind)=>{const m=new Map();for(const r of rows){const k=[r.group,r.rating??kind].join('|'),a=m.get(k)??[];a.push(r);m.set(k,a);}return [...m].sort(([a],[b])=>a.localeCompare(b)).map(([group,rs])=>{const keys=[...new Set(rs.flatMap(x=>Object.keys(x.changes??x.features)))].sort();return {group,n:rs.length,medianShiftBars:median(rs.map(x=>x.shiftBars).filter(valid)),features:Object.fromEntries(keys.map(k=>{const v=rs.map(r=>(r.changes??r.features)[k]).filter(valid);return [k,{n:v.length,median:median(v)}];}))};});};
 return {protocol:PROTOCOL,indicator,inputCount:examples.length,labels,excluded,comparisons,hypotheses:hypotheses.sort((a,b)=>a.hypothesisId.localeCompare(b.hypothesisId)),pairedTiming:summarize(paired,'timing'),missingProfiles:summarize(missing,'missing'),limits:{minimumPerClassPerStratum:3,minimumConcordantStrata:2,rankEffectThreshold:.4,missingIsNotNegativeControl:true,notCausalProof:true,selectionBias:true,multipleComparisonsExploratory:true},...POLICY};
}
