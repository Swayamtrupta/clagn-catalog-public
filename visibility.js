const SITE = {
  rubin: {
    name: "Rubin Observatory / Cerro Pachón",
    latitude: -30.2446,
    longitude: -70.7494,
    height: 2663,
    timeZone: "America/Santiago"
  }
};

const params = new URLSearchParams(window.location.search);
const ra = Number(params.get("ra"));
const dec = Number(params.get("dec"));
const targetName = params.get("name") || "Catalog source";
const requestedDate = params.get("date");

const $ = id => document.getElementById(id);

function validDateString(value){
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
}

function defaultDate(){
  return validDateString(requestedDate)
    ? requestedDate
    : new Date().toISOString().slice(0,10);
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
  return Astronomy.Horizon(date,observer,ra/15,dec,"normal").altitude;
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
  const samples=145;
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
    x:[0,24],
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
      range:[0,24],
      tickmode:"array",
      tickvals:Array.from({length:13},(_,index)=>index*2),
      ticktext:Array.from({length:13},(_,index)=>{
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
    return minutes+(alt>=30&&sunAlt[i]<=-18?stepMinutes:0);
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
$("visibility-date").value=defaultDate();
$("visibility-date").addEventListener("change",renderVisibility);
$("visibility-site").addEventListener("change",renderVisibility);

renderVisibility();
