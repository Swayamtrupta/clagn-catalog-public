// Approximate observatory site positions (east-positive longitude; geodetic latitude).
// For planning only. Individual telescope pointing limits are not modelled.
const SITE = {
  rubin:{name:"Rubin Observatory / Cerro Pachón, Chile",latitude:-30.2446,longitude:-70.7494,height:2663,timeZone:"America/Santiago"},
  gemini_s:{name:"Gemini South / SOAR, Cerro Pachón, Chile",latitude:-30.2407,longitude:-70.7366,height:2722,timeZone:"America/Santiago"},
  ctio:{name:"CTIO / Cerro Tololo, Chile",latitude:-30.169,longitude:-70.8065,height:2207,timeZone:"America/Santiago"},
  paranal:{name:"ESO Paranal / VLT, Chile",latitude:-24.6259,longitude:-70.4032,height:2635,timeZone:"America/Santiago"},
  lasilla:{name:"ESO La Silla, Chile",latitude:-29.2567,longitude:-70.7346,height:2400,timeZone:"America/Santiago"},
  alma:{name:"ALMA / Chajnantor, Chile",latitude:-23.029,longitude:-67.755,height:5050,timeZone:"America/Santiago"},
  maunakea:{name:"Maunakea / Gemini North / Keck / Subaru, Hawaiʻi",latitude:19.826,longitude:-155.474,height:4205,timeZone:"Pacific/Honolulu"},
  kittpeak:{name:"Kitt Peak National Observatory, Arizona",latitude:31.9583,longitude:-111.5967,height:2096,timeZone:"America/Phoenix"},
  palomar:{name:"Palomar Observatory, California",latitude:33.3563,longitude:-116.865,height:1702,timeZone:"America/Los_Angeles"},
  mcdonald:{name:"McDonald Observatory, Texas",latitude:30.6717,longitude:-104.022,height:2075,timeZone:"America/Chicago"},
  apache:{name:"Apache Point Observatory, New Mexico",latitude:32.7803,longitude:-105.8203,height:2788,timeZone:"America/Denver"},
  lapalma:{name:"La Palma / GTC / ING, Canary Islands",latitude:28.7566,longitude:-17.892,height:2267,timeZone:"Atlantic/Canary"},
  calaralto:{name:"Calar Alto Observatory, Spain",latitude:37.2236,longitude:-2.5463,height:2168,timeZone:"Europe/Madrid"},
  asiago:{name:"Asiago / Cima Ekar, Italy",latitude:45.8486,longitude:11.569,height:1350,timeZone:"Europe/Rome"},
  milankovic:{name:"Milanković / Vidojevica, Serbia",latitude:43.1402,longitude:21.5557,height:1150,timeZone:"Europe/Belgrade"},
  metsahovi:{name:"Metsähovi Radio Observatory, Finland",latitude:60.217,longitude:24.393,height:60,timeZone:"Europe/Helsinki"},
  sao:{name:"SAO / BTA, Russia",latitude:43.6533,longitude:41.4417,height:2070,timeZone:"Europe/Moscow"},
  hct:{name:"Himalayan Chandra Telescope / Hanle, Ladakh",latitude:32.6947,longitude:75.9642,height:4500,timeZone:"Asia/Kolkata"},
  lamost:{name:"LAMOST / Xinglong Observatory, China",latitude:40.3933,longitude:117.5772,height:900,timeZone:"Asia/Shanghai"},
  siding:{name:"Siding Spring Observatory, Australia",latitude:-31.2754,longitude:149.0673,height:1165,timeZone:"Australia/Sydney"},
  saao:{name:"SAAO / SALT, Sutherland, South Africa",latitude:-32.3794,longitude:20.8107,height:1798,timeZone:"Africa/Johannesburg"},
  opd:{name:"Observatório do Pico dos Dias, Brazil",latitude:-22.5344,longitude:-45.5825,height:1864,timeZone:"America/Sao_Paulo"},
  casleo:{name:"CASLEO / El Leoncito, Argentina",latitude:-31.7985,longitude:-69.2956,height:2552,timeZone:"America/Argentina/San_Juan"},
  spt:{name:"South Pole Telescope, Antarctica",latitude:-89.99,longitude:0,height:2835,timeZone:"Antarctica/McMurdo"}
};
const params = new URLSearchParams(window.location.search);
const ra = params.has("ra")&&params.get("ra").trim()!==""?Number(params.get("ra")):NaN;
const dec = params.has("dec")&&params.get("dec").trim()!==""?Number(params.get("dec")):NaN;
const targetName = params.get("name") || "Catalog source";
const requestedDate = params.get("date");

const $ = id => document.getElementById(id);

function validDateString(value){
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
}

function localToday(site){
  const p=localDateTimeParts(new Date(),site.timeZone);
  return p.year+"-"+p.month+"-"+p.day;
}
function defaultDate(site){
  return validDateString(requestedDate)?requestedDate:localToday(site);
}

function localDateTimeParts(date,timeZone){
  const parts=new Intl.DateTimeFormat("en-CA",{
    timeZone,
    year:"numeric",
    month:"2-digit",
    day:"2-digit",
    hour:"2-digit",
    minute:"2-digit",
    second:"2-digit",
    hourCycle:"h23"
  }).formatToParts(date);

  return Object.fromEntries(
    parts.filter(part=>part.type!=="literal").map(part=>[part.type,part.value])
  );
}

function zonedDateTimeToUtc(dateString,hour,minute,timeZone){
  const [year,month,day]=dateString.split("-").map(Number);
  let guess=Date.UTC(year,month-1,day,hour,minute,0);

  for(let iteration=0;iteration<3;iteration++){
    const parts=localDateTimeParts(new Date(guess),timeZone);
    const represented=Date.UTC(
      Number(parts.year),
      Number(parts.month)-1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second)
    );
    const desired=Date.UTC(year,month-1,day,hour,minute,0);
    guess+=desired-represented;
  }

  return new Date(guess);
}

function formatLocalTime(date,timeZone){
  return date.toLocaleTimeString("en-GB",{
    timeZone,
    hour:"2-digit",
    minute:"2-digit",
    hourCycle:"h23"
  });
}

function formatLocalDateTime(date,timeZone){
  return date.toLocaleString("en-GB",{
    timeZone,
    day:"2-digit",
    month:"short",
    hour:"2-digit",
    minute:"2-digit",
    hourCycle:"h23"
  });
}

function formatAltitude(value){
  return Number.isFinite(value) ? `${value.toFixed(1)}°` : "—";
}

function airmassFromAltitude(altitude){
  if(!Number.isFinite(altitude) || altitude <= 0)return null;
  const z=(90-altitude)*Math.PI/180;
  return 1/Math.cos(z);
}

function altitudeFromAirmass(airmass){
  if(!Number.isFinite(airmass) || airmass < 1)return null;
  return 90-Math.acos(1/airmass)*180/Math.PI;
}

function bodyAltitude(body,date,observer){
  const equ= Astronomy.Equator(body,date,observer,true,true);
  return Astronomy.Horizon(date,observer,equ.ra,equ.dec,"normal").altitude;
}

function targetAltitude(date,observer){
  const t=Astronomy.MakeTime(date);
  const r=ra*Math.PI/180,d=dec*Math.PI/180;
  const vector=new Astronomy.Vector(Math.cos(d)*Math.cos(r),Math.cos(d)*Math.sin(r),Math.sin(d),t);
  const eq=Astronomy.EquatorFromVector(Astronomy.RotateVector(Astronomy.Rotation_EQJ_EQD(t),vector));
  return Astronomy.Horizon(date,observer,eq.ra,eq.dec,"normal").altitude;
}

function thresholdIntervals(times,values,predicate){
  const intervals=[];
  let startIndex=null;

  for(let i=0;i<values.length;i++){
    const inside=predicate(values[i]);

    if(inside&&startIndex===null){
      startIndex=i;
    }

    const closes=startIndex!==null&&(!inside||i===values.length-1);
    if(closes){
      const endIndex=inside&&i===values.length-1?i:i-1;
      intervals.push({
        start:times[startIndex],
        end:times[Math.min(endIndex+1,times.length-1)]
      });
      startIndex=null;
    }
  }

  return intervals;
}

function addIntervalShapes(shapes,intervals,startTime,fillcolor,layer="below"){
  intervals.forEach(interval=>{
    shapes.push({
      type:"rect",
      xref:"x",
      yref:"paper",
      x0:(interval.start-startTime)/3600000,
      x1:(interval.end-startTime)/3600000,
      y0:0,
      y1:1,
      fillcolor,
      line:{width:0},
      layer
    });
  });
}

function renderVisibility(){
  const status=$("visibility-status");
  const dateString=$("visibility-date").value;
  const site=SITE[$("visibility-site").value] || SITE.rubin;
  $("visibility-subtitle").textContent=site.name+" · "+site.latitude.toFixed(4)+"°, "+site.longitude.toFixed(4)+"° E · "+site.height+" m"+($("visibility-site").value==="spt"?" · South Pole station time (NZ time)":"");
  if(!validDateString(dateString)){status.textContent="Select a valid local observing date.";return;}

  if(!Number.isFinite(ra)||ra<0||ra>=360||!Number.isFinite(dec)||dec<-90||dec>90){
    status.textContent="Valid decimal coordinates were not supplied.";
    return;
  }

  if(!window.Astronomy){
    status.textContent="The astronomy calculation library could not be loaded.";
    return;
  }

  status.textContent="Calculating target, Sun, and Moon altitude…";

  const observer=new Astronomy.Observer(site.latitude,site.longitude,site.height);
  // Plot from local noon on the selected date to local noon the next day.
  const start=zonedDateTimeToUtc(dateString,12,0,site.timeZone);
  const stepMinutes=10;
  const next=new Date(dateString+"T12:00:00Z");
  next.setUTCDate(next.getUTCDate()+1);
  const end=zonedDateTimeToUtc(next.toISOString().slice(0,10),12,0,site.timeZone);
  const duration=(end-start)/3600000;
  const samples=Math.round(duration*60/stepMinutes)+1;
  const times=[];
  const elapsedHours=[];
  const localLabels=[];
  const targetAlt=[];
  const sunAlt=[];
  const moonAlt=[];

  for(let i=0;i<samples;i++){
    const date=new Date(start.getTime()+i*stepMinutes*60000);
    times.push(date);
    elapsedHours.push(i*stepMinutes/60);
    localLabels.push(formatLocalDateTime(date,site.timeZone));
    targetAlt.push(targetAltitude(date,observer));
    sunAlt.push(bodyAltitude(Astronomy.Body.Sun,date,observer));
    moonAlt.push(bodyAltitude(Astronomy.Body.Moon,date,observer));
  }

  const targetTrace={
    x:elapsedHours,y:targetAlt,customdata:localLabels,type:"scatter",mode:"lines",
    name:targetName,line:{width:3},
    hovertemplate:"%{customdata}<br>Target: %{y:.1f}°<extra></extra>"
  };
  const moonTrace={
    x:elapsedHours,y:moonAlt,customdata:localLabels,type:"scatter",mode:"lines",
    name:"Moon",line:{width:2,dash:"dot"},
    hovertemplate:"%{customdata}<br>Moon: %{y:.1f}°<extra></extra>"
  };
  const sunTrace={
    x:elapsedHours,y:sunAlt,customdata:localLabels,type:"scatter",mode:"lines",
    name:"Sun",line:{width:2,dash:"dash"},
    hovertemplate:"%{customdata}<br>Sun: %{y:.1f}°<extra></extra>"
  };

  const shapes=[];

  // Daylight (Sun above the horizon): clearly mark the non-observing region.
  const daylightIntervals=thresholdIntervals(times,sunAlt,value=>value>=0);
  addIntervalShapes(shapes,daylightIntervals,start,"rgba(210,220,235,0.30)");

  // Twilight (Sun below horizon but above -18 degrees).
  const twilightIntervals=thresholdIntervals(times,sunAlt,value=>value<0&&value>-18);
  addIntervalShapes(shapes,twilightIntervals,start,"rgba(73,112,170,0.34)");

  // Astronomical night (Sun at or below -18 degrees).
  const darkIntervals=thresholdIntervals(times,sunAlt,value=>value<=-18);
  addIntervalShapes(shapes,darkIntervals,start,"rgba(0,5,18,0.78)");

  const altAirmass15=altitudeFromAirmass(1.5);
  const altAirmass20=altitudeFromAirmass(2.0);

  shapes.push(
    {type:"line",xref:"paper",x0:0,x1:1,y0:altAirmass15,y1:altAirmass15,line:{width:1.5,dash:"dot",color:"rgba(255,255,255,.72)"}},
    {type:"line",xref:"paper",x0:0,x1:1,y0:altAirmass20,y1:altAirmass20,line:{width:1.5,dash:"dot",color:"rgba(255,255,255,.72)"}}
  );

  const airmassAxisTrace={
    x:[0,duration],
    y:[0,90],
    yaxis:"y2",
    type:"scatter",
    mode:"lines",
    line:{width:0},
    opacity:0,
    hoverinfo:"skip",
    showlegend:false
  };

  Plotly.newPlot("visibility-plot",[targetTrace,moonTrace,sunTrace,airmassAxisTrace],{
    title:{
      text:`${targetName} visibility from ${site.name}`,
      y:0.98,
      x:0.5,
      xanchor:"center",
      yanchor:"top"
    },
    paper_bgcolor:"rgba(0,0,0,0)",
    plot_bgcolor:"rgba(0,0,0,.16)",
    font:{color:"#eef4ff"},
    margin:{t:110,r:105,b:65,l:62},
    hovermode:"x unified",
    hoverlabel:{
      bgcolor:"#101824",
      bordercolor:"#607895",
      font:{color:"#eef4ff",size:13}
    },
    legend:{orientation:"h",x:0.5,y:1.12,xanchor:"center",yanchor:"bottom"},
    xaxis:{
      title:`Local time (${site.timeZone})`,
      range:[0,duration],
      tickmode:"array",
      tickvals:Array.from({length:Math.floor(duration/2)+1},(_,index)=>index*2),
      ticktext:Array.from({length:Math.floor(duration/2)+1},(_,index)=>{
        const date=new Date(start.getTime()+index*2*3600000);
        return formatLocalTime(date,site.timeZone)+(index%6===0?`<br>${date.toLocaleDateString("en-GB",{timeZone:site.timeZone,day:"2-digit",month:"short"})}`:"");
      }),
      gridcolor:"rgba(160,180,210,.18)"
    },
    yaxis:{
      title:"Altitude (degrees)",
      range:[0,90],
      dtick:10,
      gridcolor:"rgba(160,180,210,.18)",
      zeroline:true,
      zerolinecolor:"rgba(255,255,255,.38)"
    },
    yaxis2:{
      title:{text:"Airmass",standoff:10},
      overlaying:"y",
      anchor:"x",
      side:"right",
      range:[0,90],
      tickmode:"array",
      tickvals:[
        altitudeFromAirmass(3.0),
        altitudeFromAirmass(2.5),
        altitudeFromAirmass(2.0),
        altitudeFromAirmass(1.5),
        90
      ],
      ticktext:["3.0","2.5","2.0","1.5","1.0"],
      showgrid:false,
      zeroline:false,
      showline:true,
      linecolor:"#c9d8ef",
      tickcolor:"#c9d8ef",
      tickfont:{color:"#eef4ff"},
      titlefont:{color:"#eef4ff"},
      ticks:"outside",
      ticklen:6,
      tickwidth:1
    },
    shapes,
    annotations:[
      {
        xref:"paper",yref:"paper",x:0.01,y:0.985,
        text:"Daylight",
        showarrow:false,xanchor:"left",yanchor:"top",
        font:{size:11,color:"#eef4ff"},
        bgcolor:"rgba(170,190,220,.38)",
        borderpad:4
      },
      {
        xref:"paper",yref:"paper",x:0.01,y:0.935,
        text:"Twilight",
        showarrow:false,xanchor:"left",yanchor:"top",
        font:{size:11,color:"#eef4ff"},
        bgcolor:"rgba(73,112,170,.55)",
        borderpad:4
      },
      {
        xref:"paper",yref:"paper",x:0.01,y:0.885,
        text:"Astronomical night",
        showarrow:false,xanchor:"left",yanchor:"top",
        font:{size:11,color:"#eef4ff"},
        bgcolor:"rgba(0,5,18,.88)",
        borderpad:4
      }
    ]
  },{
    responsive:true,
    displaylogo:false,
    modeBarButtonsToRemove:["lasso2d","select2d"]
  });

  const maxAlt=Math.max(...targetAlt);
  const maxIndex=targetAlt.indexOf(maxAlt);
  const observable=targetAlt.reduce((minutes,alt,i)=>{
    return minutes+(i<samples-1&&alt>=30&&sunAlt[i]<=-18?stepMinutes:0);
  },0);
  const bestAirmass=airmassFromAltitude(maxAlt);

  $("visibility-summary").innerHTML=`
    <div class="metric"><span>Maximum altitude</span><strong>${formatAltitude(maxAlt)}</strong></div>
    <div class="metric"><span>Time of maximum</span><strong>${formatLocalTime(times[maxIndex],site.timeZone)} local</strong></div>
    <div class="metric"><span>Best approximate airmass</span><strong>${bestAirmass?bestAirmass.toFixed(2):"—"}</strong></div>
    <div class="metric"><span>Dark time above 30°</span><strong>${(observable/60).toFixed(1)} h</strong></div>
  `;

  status.textContent="";
}

$("visibility-title").textContent=`${targetName} visibility`;
$("target-ra").textContent=Number.isFinite(ra)?ra.toFixed(6):"—";
$("target-dec").textContent=Number.isFinite(dec)?dec.toFixed(6):"—";
const siteSelect=$("visibility-site");
siteSelect.replaceChildren(...Object.entries(SITE).map(([key,site])=>{
  const opt=document.createElement("option");opt.value=key;opt.textContent=site.name;return opt;
}));
siteSelect.value=SITE[params.get("site")]?params.get("site"):"rubin";
$("visibility-date").value=defaultDate(SITE[siteSelect.value]);
let customDate=validDateString(requestedDate);
$("visibility-date").addEventListener("change",()=>{customDate=true;renderVisibility();});
siteSelect.addEventListener("change",()=>{if(!customDate)$("visibility-date").value=localToday(SITE[siteSelect.value]);renderVisibility();});

renderVisibility();
