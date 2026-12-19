const cities={昆明:[25.04,102.72],北京:[39.9,116.4],上海:[31.23,121.47],广州:[23.13,113.26],成都:[30.57,104.07],杭州:[30.27,120.15],大理:[25.6,100.27]};
export function conditions(code) {
  if([0,1].includes(code))return ["clear",code===0?"晴":"晴间多云"];
  if([2,3].includes(code))return ["cloudy",code===2?"多云":"阴"];
  if([45,48].includes(code))return ["fog","雾"];
  if([71,73,75,77,85,86].includes(code))return ["snow","雪"];
  if(code>=95)return ["rain","雷雨"];
  if(code>=51&&code<=82)return ["rain","雨"];
  return ["unknown","暂无天气"];
}
export function period(minute,rise,set){
  if(minute<rise-25||minute>=set+30)return "night";
  if(minute<rise+65)return "dawn";
  return minute>=set-65?"sunset":"day";
}
async function request(url,signal){
  const response=await fetch(url,{signal,referrerPolicy:"no-referrer",credentials:"omit"});
  if(!response.ok)throw Error("weather unavailable");
  return response.json();
}
export function bindWeather(stage,input,preset,apply){
  const $=selector=>document.querySelector(selector);
  try{ input.value=localStorage.getItem("psyche-display-city")||"昆明" }catch{}
  const place=()=>input.value.trim()||"昆明";
  let zone="Asia/Shanghai",rise=390,set=1110,observed,info="",controller,last="";
  const manual={clear:"晴",cloudy:"阴",rain:"雨"};
  function update(){
    const parts=new Intl.DateTimeFormat("zh-CN",{timeZone:zone,year:"numeric",month:"numeric",day:"numeric",weekday:"short",
      hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
    const get=k=>parts.find(p=>p.type===k).value;
    const stamp=get("hour")+":"+get("minute");
    const light=period(60*Number(get("hour"))+Number(get("minute")),rise,set);
    const auto=preset.value==="auto";
    const [kind,label]=!auto?[preset.value,manual[preset.value]]:observed?conditions(observed.weather_code):
      ["unknown",info==="查询中"?"查询中":"暂无天气"];
    const temp=auto&&Number.isFinite(observed?.temperature_2m)?Math.round(observed.temperature_2m)+"°":"";
    const dayline=$(".dayline");
    const weekday=get("weekday");
    $("#day-city").textContent=place();
    $(".paper-date").dataset.year=get("year");
    $(".cal-month").textContent=get("month")+"月";
    $(".cal-number").textContent=get("day");
    $(".cal-week").textContent=weekday;
    $(".day-clock").textContent=stamp;
    $("#day-weather").textContent=(auto?"":"手动 · ")+label+(temp?" "+temp:"");
    $(".weather-symbol").textContent=({clear:light==="night"?"☾":"☀",cloudy:"☁",rain:"☂",fog:"≋",snow:"❄",unknown:"◷"})[kind];
    $("#weather-info").textContent=auto?info:"手动天气 · "+label;
    dayline.title=place()+" · "+zone+" · "+$("#weather-info").textContent;
    const signature=[place(),light,kind].join("/");
    if(last===signature)return;
    last=signature;
    stage.dataset.period=light;
    stage.dataset.condition=kind;
    apply(kind==="rain"?"rain":["cloudy","fog","snow"].includes(kind)?"cloudy":"clear");
    stage.dispatchEvent(new Event("climate-change"));
  }
  async function refresh(reset=false){
    controller?.abort();
    if(reset){zone="Asia/Shanghai";rise=390;set=1110;observed=null}
    if(preset.value!=="auto"){update();return}
    const city=place().replace(/市$/,"");
    const req=controller=new AbortController();
    const timer=setTimeout(()=>req.abort(),10000);
    if(!observed)info="查询中";
    update();
    try{
      let point=Object.hasOwn(cities,city)?cities[city]:null;
      if(!point){
        if(!/^[\p{L} ·-]+$/u.test(city))throw Error("city");
        const geo=await request("https://geocoding-api.open-meteo.com/v1/search?count=5&language=zh&name="+encodeURIComponent(city),req.signal);
        const found=geo.results?.find(x=>x.name.replace(/市$/,"").toLowerCase()===city.toLowerCase());
        if(!found)throw Error("city");
        point=[found.latitude.toFixed(2),found.longitude.toFixed(2)];
      }
      const result=await request("https://api.open-meteo.com/v1/forecast?latitude="+point[0]+"&longitude="+point[1]+"&current=temperature_2m,weather_code,is_day&daily=sunrise,sunset&timezone=auto&forecast_days=1",req.signal);
      if(controller!==req)return;
      if(!Number.isFinite(result.current?.weather_code))throw Error("weather");
      const mins=t=>Number(t.slice(11,13))*60+Number(t.slice(14,16));
      const age=Date.now()-Date.parse(result.current.time+"Z")+result.utc_offset_seconds*1000;
      if(!Number.isFinite(age)||Math.abs(age)>5400000)throw Error("stale");
      zone=result.timezone;
      if(result.daily?.sunrise?.[0]&&result.daily?.sunset?.[0]){
        rise=mins(result.daily.sunrise[0]);set=mins(result.daily.sunset[0]);
      }
      observed=result.current;
      info=place()+" · "+observed.time.slice(11,16)+" 更新";
    }catch(e){
      if(controller!==req)return;
      observed=null;
      info=e.message==="city"?"未找到该城市，按北京时间配景":"天气暂不可用，按时段配景";
    }finally{clearTimeout(timer)}
    update();
  }
  input.addEventListener("change",()=>{
    input.value=place();
    try{localStorage.setItem("psyche-display-city",place())}catch{}
    refresh(true);
  });
  preset.addEventListener("change",()=>refresh());
  refresh(true);
  const tick=()=>{update();setTimeout(tick,60000-Date.now()%60000)};
  tick();
  setInterval(()=>refresh(),15*60*1000);
}
