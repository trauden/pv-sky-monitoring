// Combined PV + SkyImage dashboard
const CONFIG = {
  apiUrl: "https://script.google.com/macros/s/AKfycbzjDJwbLH_v9QjV1kg7qYOSd6UjvOjgpGXpfQftJzD50Q7cjBNZENg_UZVEz0rLsCDo/exec",
  refreshMs: 10000,
  liveBufferLimit: 300,
  batteryAlarmThreshold: 20,
  unchangedChecksBeforeAlarm: 5,
  skyFreshnessCheckMs: 60000
};
const PV = {
  received:"GSHEET DATE+TIME", time:"ESP8266sent DATE+TIME", temp:"Temperature",
  humidity:"Humidity", lux:"Lux", power:"PV POWER", min:"MIN POWER",
  max:"MAX POWER", variance:"VAR POWER", stderr:"STAN_ERR POWER"
};
const SKY = {
  time:"Date time", name:"Image's name", info:"Image's info", link:"Image's link",
  azimuth:"Azimuth (deg)", roll:"Roll angle (deg)", pitch:"Pitch angle (deg)",
  yaw:"Yaw angle (deg)", battery:"Battery level (%)", phoneTemp:"Phone temperature (°C)"
};
let pvRecords=[], skyRecords=[], pvHistory=[], skyHistory=[];
let charts={}; let timer=null; let busy=false;
const $=id=>document.getElementById(id);
const raw=(r,k)=>r && r[k]!==undefined && r[k]!==null && r[k]!=="" ? r[k] : null;
const num=(r,k)=>{const v=raw(r,k);if(v===null)return null;const n=Number(v);return Number.isFinite(n)?n:null;};
const fmt=(v,d=2)=>v===null||v===undefined||v===""?"—":Number.isFinite(Number(v))?Number(v).toLocaleString(undefined,{maximumFractionDigits:d}):String(v);
const date=(v)=>{if(!v)return null;const d=new Date(v);return isNaN(d)?null:d;};
const showDate=v=>date(v)?date(v).toLocaleString():v||"—";
const pvTime=r=>r?.measurementTimeISO||raw(r,PV.time);
const skyTime=r=>r?.measurementTimeISO||raw(r,SKY.time);
function toast(m){const e=$("toast");e.textContent=m;e.classList.add("show");clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove("show"),4500);}
function status(state,msg){$("statusDot").className="status-dot "+state;$("connectionText").textContent=msg;}
async function api(params){
  if(!CONFIG.apiUrl||CONFIG.apiUrl.includes("PASTE_YOUR"))throw Error("Set CONFIG.apiUrl in script.js to your Apps Script /exec URL.");
  const url=new URL(CONFIG.apiUrl);Object.entries(params).forEach(([k,v])=>{if(v!==null&&v!==undefined&&v!=="")url.searchParams.set(k,v);});
  return new Promise((resolve,reject)=>{
    const cb="pvSkyCb_"+Math.random().toString(36).slice(2),s=document.createElement("script");let done=false;
    const finish=(err,data)=>{if(done)return;done=true;clearTimeout(t);delete window[cb];s.remove();err?reject(err):resolve(data);};
    const t=setTimeout(()=>finish(Error("API request timed out.")),25000);
    window[cb]=data=>finish(null,data);s.onerror=()=>finish(Error("Cannot load Apps Script API. Check deployment URL and access."));
    url.searchParams.set("callback",cb);s.src=url.toString();document.body.appendChild(s);
  });
}
async function loadLatest(){
  if(busy)return;busy=true;
  try{
    const d=await api({action:"latest"});if(d.error)throw Error(d.error);
    // The API returns only one latest appended row per sheet. Keep a small
    // browser-side rolling buffer so live charts still show recent history.
    appendLiveRecord(pvRecords,d.pvRecords&&d.pvRecords[0],"pv");
    appendLiveRecord(skyRecords,d.skyRecords&&d.skyRecords[0],"sky");
    if(pvRecords[0])renderPV(pvRecords[0]);
    if(skyRecords[0])renderSky(skyRecords[0]);
    if(pvRecords.length)renderPVCharts(pvRecords);
    if(skyRecords.length)renderSkyCharts(skyRecords);
    $("apiUpdated").textContent=new Date(d.serverTime||Date.now()).toLocaleTimeString();
    status("online","Connected · refreshed "+new Date().toLocaleTimeString());
  }catch(e){status("offline","Connection error");toast(e.message);console.error(e);}
  finally{busy=false;}
}

function appendLiveRecord(buffer,record,kind){
  if(!record)return;
  const key=kind+":"+(record.sourceRow||record.measurementTimeISO||record[ kind==="pv" ? PV.time : SKY.time ]||"");
  if(buffer.length){
    const newest=buffer[0];
    const newestKey=kind+":"+(newest.sourceRow||newest.measurementTimeISO||newest[ kind==="pv" ? PV.time : SKY.time ]||"");
    if(key===newestKey)return;
  }
  buffer.unshift(record);
  const max=kind==="pv"?CONFIG.liveBufferLimit:100;
  if(buffer.length>max)buffer.length=max;
}

function renderPV(r){
  $("pvPower").innerHTML=fmt(num(r,PV.power))+" <small>W</small>";
  $("temperature").innerHTML=fmt(num(r,PV.temp))+" <small>°C</small>";
  $("humidity").innerHTML=fmt(num(r,PV.humidity),1)+" <small>%</small>";
  $("lux").innerHTML=fmt(num(r,PV.lux),1)+" <small>lux</small>";
  $("minPower").textContent=fmt(num(r,PV.min))+" W";$("maxPower").textContent=fmt(num(r,PV.max))+" W";
  $("varPower").textContent=fmt(num(r,PV.variance))+" W²";$("stanErr").textContent=fmt(num(r,PV.stderr))+" W";
  const device=pvTime(r),received=r.receivedTimeISO||raw(r,PV.received);
  $("latestMeasurement").textContent=showDate(device);$("deviceTime").textContent=showDate(device);$("receivedTime").textContent=showDate(received);
  const a=date(received),b=date(device);$("delayValue").textContent=a&&b?fmt((a-b)/1000,1)+" s":"—";
}
function driveId(url){
  if(!url)return null;
  let m=String(url).match(/\/file\/d\/([a-zA-Z0-9_-]+)/)||String(url).match(/[?&]id=([a-zA-Z0-9_-]+)/);
  return m?m[1]:null;
}
function renderSky(r){
  $("skyImageName").textContent=raw(r,SKY.name)||"Latest sky image";
  $("skyCaptureTime").textContent=showDate(skyTime(r));
  $("azimuth").textContent=fmt(num(r,SKY.azimuth))+"°";$("roll").textContent=fmt(num(r,SKY.roll))+"°";
  $("pitch").textContent=fmt(num(r,SKY.pitch))+"°";$("yaw").textContent=fmt(num(r,SKY.yaw))+"°";
  $("battery").textContent=fmt(num(r,SKY.battery),1)+"%";$("phoneTemp").textContent=fmt(num(r,SKY.phoneTemp),1)+" °C";
  $("skyInfo").textContent=raw(r,SKY.info)||"No image metadata supplied.";
  const link=raw(r,SKY.link),id=driveId(link),img=$("skyPreview"),open=$("openDriveLink"),placeholder=$("imagePlaceholder");
  if(link){open.href=link;open.hidden=false;}else{open.hidden=true;}
  if(id){
    // Drive preview requires the file to be shared with viewers who can access this public site.
    img.src="https://drive.google.com/thumbnail?id="+encodeURIComponent(id)+"&sz=w1600";
    img.hidden=false;placeholder.hidden=true;
    img.onerror=()=>{img.hidden=true;placeholder.hidden=false;placeholder.textContent="Preview unavailable. Check Google Drive sharing permissions; use Open original image instead.";};
  }else{img.hidden=true;placeholder.hidden=false;placeholder.textContent="No valid Google Drive file link in the latest row.";}
}
function timeLabel(r){const d=date(pvTime(r)||skyTime(r));return d?d.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:"2-digit"}):"—";}
function dataset(label,data,extra={}){return{label,data,borderWidth:2,pointRadius:0,pointHoverRadius:4,tension:.25,spanGaps:true,...extra};}
function options(y){return{responsive:true,maintainAspectRatio:false,interaction:{mode:"index",intersect:false},plugins:{legend:{labels:{usePointStyle:true,boxWidth:7,font:{size:10}}}},scales:{x:{ticks:{maxTicksLimit:8,maxRotation:0,font:{size:9}},grid:{display:false}},y:{title:{display:true,text:y,font:{size:10}},ticks:{font:{size:9}},grid:{color:"#edf1f6"}}}};}
function replaceChart(id,type,data,opts){if(charts[id])charts[id].destroy();charts[id]=new Chart($(id),{type,data,options:opts});}
function renderPVCharts(records){
  const a=[...records].reverse(),labels=a.map(timeLabel);
  replaceChart("powerChart","line",{labels,datasets:[dataset("PV Power (W)",a.map(r=>num(r,PV.power)))]},options("Power (W)"));
  const o=options("Temperature (°C)");o.scales.y1={position:"right",title:{display:true,text:"Humidity (%)"},grid:{drawOnChartArea:false}};
  replaceChart("environmentChart","line",{labels,datasets:[dataset("Temperature (°C)",a.map(r=>num(r,PV.temp))),dataset("Humidity (%)",a.map(r=>num(r,PV.humidity)),{yAxisID:"y1",borderDash:[5,3]})]},o);
}
function renderSkyCharts(records){
  const a=[...records].reverse(),labels=a.map(timeLabel);
  replaceChart("orientationChart","line",{labels,datasets:[
    dataset("Azimuth",a.map(r=>num(r,SKY.azimuth))),dataset("Roll",a.map(r=>num(r,SKY.roll))),
    dataset("Pitch",a.map(r=>num(r,SKY.pitch))),dataset("Yaw",a.map(r=>num(r,SKY.yaw)))
  ]},options("Angle (degrees)"));
  const o=options("Battery (%)");o.scales.y1={position:"right",title:{display:true,text:"Phone temperature (°C)"},grid:{drawOnChartArea:false}};
  replaceChart("deviceChart","line",{labels,datasets:[
    dataset("Battery (%)",a.map(r=>num(r,SKY.battery))),dataset("Phone temperature (°C)",a.map(r=>num(r,SKY.phoneTemp)),{yAxisID:"y1",borderDash:[5,3]})
  ]},o);
}
function localIso(v){if(!v)return null;const d=new Date(v);return isNaN(d)?null:d.toISOString();}
async function loadHistory(){
  const start=localIso($("startDate").value),end=localIso($("endDate").value);
  if(start&&end&&new Date(start)>new Date(end)){toast("Start date must be before end date.");return;}
  $("historyMessage").textContent="Loading historical data from both spreadsheets…";$("applyFilter").disabled=true;
  try{
    const params={start,end,limit:$("historyLimit").value};
    const [p,s]=await Promise.all([api({action:"history",...params}),api({action:"skyHistory",...params})]);
    if(p.error)throw Error("PV history: "+p.error);if(s.error)throw Error("Sky history: "+s.error);
    pvHistory=p.records||[];skyHistory=s.records||[];renderPVHistory(pvHistory);renderSkyHistory(skyHistory);
    $("historyMessage").textContent=`PV: ${p.count}/${p.totalMatching} records · SkyImage: ${s.count}/${s.totalMatching} records`+
      (p.truncated||s.truncated?" · Some results were limited; increase maximum records.":"");
  }catch(e){$("historyMessage").textContent="History error: "+e.message;toast(e.message);}
  finally{$("applyFilter").disabled=false;}
}
function fillTable(id,rows,cols,emptyCols){
  const body=$(id);body.replaceChildren();
  if(!rows.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=emptyCols;td.className="empty";td.textContent="No records found.";tr.append(td);body.append(tr);return;}
  [...rows].reverse().forEach(r=>{const tr=document.createElement("tr");cols.forEach(c=>{
    const td=document.createElement("td");const v=c.value(r);
    if(c.link&&v){const a=document.createElement("a");a.href=v;a.target="_blank";a.rel="noopener";a.textContent="Open";td.append(a);}
    else td.textContent=v??"—";tr.append(td);
  });body.append(tr);});
}
function renderPVHistory(rows){
  fillTable("pvHistoryBody",rows,[
    {value:r=>showDate(pvTime(r))},{value:r=>showDate(r.receivedTimeISO||r[PV.received])},
    {value:r=>fmt(num(r,PV.temp))},{value:r=>fmt(num(r,PV.humidity),1)},{value:r=>fmt(num(r,PV.lux),1)},
    {value:r=>fmt(num(r,PV.power))},{value:r=>fmt(num(r,PV.min))},{value:r=>fmt(num(r,PV.max))},
    {value:r=>fmt(num(r,PV.variance))},{value:r=>fmt(num(r,PV.stderr))}
  ],10);
}
function renderSkyHistory(rows){
  fillTable("skyHistoryBody",rows,[
    {value:r=>showDate(skyTime(r))},{value:r=>raw(r,SKY.name)},{value:r=>fmt(num(r,SKY.azimuth))+"°"},
    {value:r=>fmt(num(r,SKY.roll))+"°"},{value:r=>fmt(num(r,SKY.pitch))+"°"},{value:r=>fmt(num(r,SKY.yaw))+"°"},
    {value:r=>fmt(num(r,SKY.battery),1)},{value:r=>fmt(num(r,SKY.phoneTemp),1)},{value:r=>raw(r,SKY.link),link:true}
  ],9);
}
function exportCSV(){
  if(!pvHistory.length&&!skyHistory.length){toast("Apply a date filter before exporting.");return;}
  const rows=[["SOURCE","DATE TIME","SHEET RECEIVED","IMAGE NAME","TEMPERATURE_C","HUMIDITY_PERCENT","LUX","PV_POWER_W","MIN_POWER_W","MAX_POWER_W","VAR_POWER_W2","STAN_ERR_POWER_W","IMAGE_LINK","AZIMUTH_DEG","ROLL_DEG","PITCH_DEG","YAW_DEG","BATTERY_PERCENT","PHONE_TEMP_C"]];
  pvHistory.forEach(r=>rows.push(["PV",pvTime(r),r.receivedTimeISO||raw(r,PV.received),"",raw(r,PV.temp),raw(r,PV.humidity),raw(r,PV.lux),raw(r,PV.power),raw(r,PV.min),raw(r,PV.max),raw(r,PV.variance),raw(r,PV.stderr),"","","","","","",""]));
  skyHistory.forEach(r=>rows.push(["SKYIMAGE",skyTime(r),"",raw(r,SKY.name),"","","","","","","","",raw(r,SKY.link),raw(r,SKY.azimuth),raw(r,SKY.roll),raw(r,SKY.pitch),raw(r,SKY.yaw),raw(r,SKY.battery),raw(r,SKY.phoneTemp)]));
  const csv=rows.map(row=>row.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="pv-sky-monitoring-history.csv";a.click();URL.revokeObjectURL(url);
}
function defaultDates(){
  const n=new Date(),s=new Date(n),e=new Date(n);s.setHours(0,0,0,0);e.setHours(23,59,0,0);
  const local=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
  $("startDate").value=local(s);$("endDate").value=local(e);
}
function autoRefresh(){if(timer)clearInterval(timer);if($("autoRefresh").checked)timer=setInterval(loadLatest,CONFIG.refreshMs);}
$("refreshBtn").addEventListener("click",loadLatest);$("autoRefresh").addEventListener("change",autoRefresh);
$("applyFilter").addEventListener("click",loadHistory);$("clearFilter").addEventListener("click",()=>{$("startDate").value="";$("endDate").value="";loadHistory();});
$("exportBtn").addEventListener("click",exportCSV);
defaultDates();loadLatest();autoRefresh();
