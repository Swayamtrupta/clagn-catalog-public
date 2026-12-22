const config = window.CLAGN_CONFIG || {};
let catalogData = [];
let multiwavelengthRows = [];
let multiwavelengthBySource = new Map();
let table = null;
let resolverTimer = null;
let selectedSkyIndex = null;
let sourceIndexByObjectId = new Map();
let sourceDetailCache = new Map();
let sourceDetailNodeCache = new Map();
let sourceRenderToken = 0;

const $ = id => document.getElementById(id);
$("site-title").textContent = config.siteTitle || "Changing-Look AGN Catalog";
$("site-subtitle").textContent = config.subtitle || "";
$("check-radius").value = config.defaultSearchRadiusArcsec || 5;

const WAVELENGTH_META = {
  astrometry:{label:"Optical astrometry",color:"#168a8a",short:"Gaia"},
  submm:{label:"Millimeter / submillimeter",color:"#a65329",short:"mm"},
  gamma:  {label:"Gamma-ray", color:"#7a3db8", short:"γ"},
  xray:   {label:"X-ray",     color:"#2f6fdb", short:"X"},
  uv:     {label:"UV",        color:"#7b5bd6", short:"UV"},
  optical:{label:"Optical",   color:"#239b56", short:"Opt"},
  nir:    {label:"Near-IR",   color:"#e67e22", short:"NIR"},
  mir:    {label:"Mid-IR",    color:"#d35400", short:"MIR"},
  fir:    {label:"Far-IR",    color:"#8d6e63", short:"FIR"},
  radio:  {label:"Radio",     color:"#b3261e", short:"R"},
  other:  {label:"Other",     color:"#607d8b", short:"Other"}
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;"}[c]));
}
function isPresent(value) {
  return value !== null && value !== undefined && String(value).trim() !== "" && !["nan","null","none","undefined"].includes(String(value).trim().toLowerCase());
}
function normalizeName(value) { return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
function splitAliases(value) { return isPresent(value) ? String(value).split(/[;,|]/).map(v=>v.trim()).filter(Boolean) : []; }
function sourceNames(row) { return [row.object_id, row.main_name, ...splitAliases(row.alternative_names)].filter(isPresent); }
function sourceKey(row) { return normalizeName(row.object_id || row.main_name); }

function parseRA(value) {
  const text=String(value||"").trim(); if(!text) return null;
  if(!/[hms:\s]/i.test(text)||/^[-+]?\d+(\.\d+)?$/.test(text)){const n=Number(text);return Number.isFinite(n)&&n>=0&&n<360?n:null;}
  const parts=text.toLowerCase().replace(/[hms]/g,":").replace(/\s+/g,":").split(":").filter(Boolean).map(Number);
  if(parts.length<2||parts.length>3||parts.some(v=>!Number.isFinite(v))||parts[0]<0||parts[1]<0||parts[1]>=60||(parts[2]??0)<0||(parts[2]??0)>=60) return null;
  const deg=(Math.abs(parts[0])+(parts[1]||0)/60+(parts[2]||0)/3600)*15; return deg>=0&&deg<360?deg:null;
}
function parseDec(value) {
  const text=String(value||"").trim(); if(!text) return null;
  if(!/[dms°':\s]/i.test(text)||/^[-+]?\d+(\.\d+)?$/.test(text)){const n=Number(text);return Number.isFinite(n)&&n>=-90&&n<=90?n:null;}
  const sign=text.startsWith("-")?-1:1;
  const parts=text.replace(/^[-+]/,"").toLowerCase().replace(/[d°m's\"]/g,":").replace(/\s+/g,":").split(":").filter(Boolean).map(Number);
  if(parts.length<2||parts.length>3||parts.some(v=>!Number.isFinite(v))||parts[0]<0||parts[1]<0||parts[1]>=60||(parts[2]??0)<0||(parts[2]??0)>=60) return null;
  const deg=sign*(Math.abs(parts[0])+(parts[1]||0)/60+(parts[2]||0)/3600); return deg>=-90&&deg<=90?deg:null;
}
function separationArcsec(ra1,dec1,ra2,dec2){const r=Math.PI/180,d1=dec1*r,d2=dec2*r,dra=(ra1-ra2)*r;const c=Math.sin(d1)*Math.sin(d2)+Math.cos(d1)*Math.cos(d2)*Math.cos(dra);return Math.acos(Math.min(1,Math.max(-1,c)))/r*3600;}

function activateTab(tabId) {
  document.querySelectorAll(".tab,.tab-panel").forEach(x=>x.classList.remove("active"));
  const tab=document.querySelector(`.tab[data-tab="${tabId}"]`); if(tab) tab.classList.add("active");
  const panel=$(tabId); if(panel) panel.classList.add("active");
  if(tabId==="sky-map") setTimeout(()=>{
    renderSkyMap($("map-color-field")?.value || "redshift", selectedSkyIndex);
    if($("all-sky-map")._fullLayout)Plotly.Plots.resize($("all-sky-map"));
  },50);
  if(tabId==="statistics") requestAnimationFrame(()=>{
    renderStatistics();
    document.querySelectorAll(".statistics-plots .plot-box").forEach(plot=>{
      if(plot&&plot._fullLayout) Plotly.Plots.resize(plot);
    });
  });
}

function searchCatalog(name,ra,dec,radius){
  const target=normalizeName(name),results=[];
  catalogData.forEach((row,index)=>{
    let nameScore=0;
    if(target){const nn=sourceNames(row).map(normalizeName);if(nn.includes(target))nameScore=3;else if(nn.some(n=>n.includes(target)||target.includes(n)))nameScore=2;}
    let sep=null;
    if(ra!==null&&dec!==null){const rra=Number(row.ra_deg),rdec=Number(row.dec_deg);if(validCoordinates(row))sep=separationArcsec(ra,dec,rra,rdec);}
    const coordMatch=sep!==null&&sep<=radius;
    if(nameScore>0||coordMatch)results.push({row,index,nameScore,sep,coordMatch});
  });
  return results.sort((a,b)=>a.coordMatch!==b.coordMatch?(a.coordMatch?-1:1):a.nameScore!==b.nameScore?b.nameScore-a.nameScore:(a.sep??Infinity)-(b.sep??Infinity)).slice(0,config.maxDuplicateResults||20);
}

function wavelengthKey(value){
  const v=String(value||"").toLowerCase().replace(/[\s_-]/g,"");
  if(v.includes("astrom"))return "astrometry"; if(v.includes("submm")||v.includes("millimeter"))return "submm";
  if(v.includes("gamma"))return "gamma"; if(v.includes("xray")||v==="x")return "xray";
  if(v==="uv"||v.includes("ultraviolet"))return "uv"; if(v.includes("opt"))return "optical";
  if(v.includes("nir")||v.includes("nearir"))return "nir"; if(v.includes("mir")||v.includes("midir"))return "mir";
  if(v.includes("fir")||v.includes("farir"))return "fir"; if(v.includes("radio")||v.includes("vlbi")||v.includes("alma")||v.includes("lotss"))return "radio";
  return "other";
}

const ARCHIVE_URLS = {
  VLASS:"https://cirada.ca/vlasscatalogueql0", FIRST:"https://sundog.stsci.edu/", NVSS:"https://www.cv.nrao.edu/nvss/",
  RACS:"https://research.csiro.au/racs/", SUMSS:"https://www.astrop.physics.usyd.edu.au/sumsscat/", RFC:"https://astrogeo.org/rfc/",
  ALMA:"https://almascience.nrao.edu/aq/", LoTSS:"https://lofar-surveys.org/",
  Gaia:"https://gea.esac.esa.int/archive/", eRASS3:"https://erosita.mpe.mpg.de/",
  ROSAT:"https://heasarc.gsfc.nasa.gov/W3Browse/rosat/", eRASS1:"https://erosita.mpe.mpg.de/dr1/",
  XMM:"https://xmmssc.aip.de/catlandingpage/", Chandra:"https://cda.harvard.edu/csc2/",
  AllWISE:"https://irsa.ipac.caltech.edu/Missions/wise.html", CatWISE:"https://irsa.ipac.caltech.edu/data/CatWISE/",
  "2MASS":"https://irsa.ipac.caltech.edu/Missions/2mass.html", AKARI:"https://darts.isas.jaxa.jp/astro/akari/",
  GALEX:"https://galex.stsci.edu/GR6/", Fermi:"https://fermi.gsfc.nasa.gov/ssc/data/access/lat/12yr_catalog/"
};
function firstPresent(row, keys){for(const k of keys){if(isPresent(row[k]))return row[k];}return "";}
function detected(row,key){const v=String(row[key]??"").trim().toLowerCase();return ["true","yes","1","y","detected"].includes(v);}
function joinValues(parts){return parts.filter(x=>isPresent(x)).join("; ");}
function makeMW(row,wavelength,catalog,band,flux,error,unit,id,extra=""){
  return {object_id:row.object_id,main_name:row.main_name,wavelength,catalog,band_or_frequency:band,
    flux_value:flux,flux_error:error,flux_unit:unit,detection_flag:"yes",data_url:ARCHIVE_URLS[catalog]||"",
    reference:"",notes:joinValues([id?`ID: ${id}`:"",extra])};
}
function wideCatalogMWRows(row){
  const out=[];
  if(detected(row,"detected_VLASS")) out.push(makeMW(row,"radio","VLASS","3 GHz",firstPresent(row,["VLASS_flux_total_mJy","VLASS_flux_peak_mJy"]),firstPresent(row,["VLASS_flux_total_err_mJy","VLASS_flux_peak_err_mJy"]),"mJy",row.VLASS_primary_id,row.VLASS_morphology));
  if(detected(row,"detected_FIRST")) out.push(makeMW(row,"radio","FIRST","1.4 GHz",firstPresent(row,["FIRST_flux_total_mJy","FIRST_flux_peak_mJy"]),row.FIRST_rms_mJy,"mJy",row.FIRST_primary_id));
  if(detected(row,"detected_NVSS")) out.push(makeMW(row,"radio","NVSS","1.4 GHz",row.NVSS_flux_1p4GHz_mJy,row.NVSS_flux_1p4GHz_err_mJy,"mJy",row.NVSS_primary_id));
  if(detected(row,"detected_RACS")) out.push(makeMW(row,"radio","RACS","0.8875 GHz",firstPresent(row,["RACS_flux_total_mJy","RACS_flux_peak_mJy"]),firstPresent(row,["RACS_flux_total_err_mJy","RACS_flux_peak_err_mJy"]),"mJy",row.RACS_primary_id));
  if(detected(row,"detected_SUMSS")) out.push(makeMW(row,"radio","SUMSS","843 MHz",firstPresent(row,["SUMSS_flux_total_mJy","SUMSS_flux_peak_mJy"]),firstPresent(row,["SUMSS_flux_total_err_mJy","SUMSS_flux_peak_err_mJy"]),"mJy",row.SUMSS_primary_id));
  if(detected(row,"detected_RFC")) out.push(makeMW(row,"radio","RFC","VLBI compact core",joinValues([isPresent(row.rfc_FsX_Jy)?`X=${row.rfc_FsX_Jy}`:"",isPresent(row.rfc_FsC_Jy)?`C=${row.rfc_FsC_Jy}`:""]),"","Jy",row.rfc_name||row.rfc_common_name,"compact-core layer"));
  if(detected(row,"alma_detected_archive")) out.push(makeMW(row,"submm","ALMA",row.alma_bands||"archive",row.alma_n_observations,"","observations",row.alma_project_codes,row.alma_science_keywords));
  if(detected(row,"detected_LoTSS")) out.push(makeMW(row,"radio","LoTSS","144 MHz",row.LoTSS_Speak,row.LoTSS_e_Speak,"mJy beam⁻¹",row.LoTSS_primary_id));
  if(detected(row,"detected_ROSAT_any")) out.push(makeMW(row,"xray","ROSAT","0.1–2.4 keV",firstPresent(row,["ROSATBSC_count_rate","ROSATFSC_count_rate","ROSAT2RXS_counts"]),firstPresent(row,["ROSATBSC_count_rate_err","ROSATFSC_count_rate_err","ROSAT2RXS_counts_err"]),"count rate / counts",row.ROSAT_preferred_catalog));
  if(detected(row,"detected_eRASS1_any")) out.push(makeMW(row,"xray","eRASS1","soft/hard X-ray",firstPresent(row,["ERASSMAIN_MLFlux1","ERASSSUPP_MLFlux1","ERASSHARD_MLFlux0"]),"","catalog flux",row.eRASS1_preferred_layer));
  if(detected(row,"detected_XMMDR13")) out.push(makeMW(row,"xray","XMM","0.2–12 keV",row.XMMDR13_Flux8,row.XMMDR13_e_Flux8,"erg s⁻¹ cm⁻²",row.XMMDR13_primary_id));
  if(detected(row,"detected_CHANDRA_CSC")) out.push(makeMW(row,"xray","Chandra","broad band",firstPresent(row,["CHANDRA_CSC_b_flux_ap","CHANDRA_CSC_m_flux_ap"]),"","erg s⁻¹ cm⁻²",row.CHANDRA_CSC_primary_id));
  if(detected(row,"detected_AllWISE")) out.push(makeMW(row,"mir","AllWISE","W1/W2/W3/W4",joinValues([isPresent(row.AllWISE_W1mag)?`W1=${row.AllWISE_W1mag}`:"",isPresent(row.AllWISE_W2mag)?`W2=${row.AllWISE_W2mag}`:"",isPresent(row.AllWISE_W3mag)?`W3=${row.AllWISE_W3mag}`:"",isPresent(row.AllWISE_W4mag)?`W4=${row.AllWISE_W4mag}`:""]),"","mag",row.AllWISE_primary_id));
  if(detected(row,"detected_CatWISE2020")) out.push(makeMW(row,"mir","CatWISE","W1/W2",joinValues([isPresent(row.CatWISE2020_W1mag)?`W1=${row.CatWISE2020_W1mag}`:"",isPresent(row.CatWISE2020_W2mag)?`W2=${row.CatWISE2020_W2mag}`:""]),"","mag",row.CatWISE2020_primary_id));
  if(detected(row,"detected_2MASS_PSC")) out.push(makeMW(row,"nir","2MASS","J/H/K",joinValues([isPresent(row["2MASS_Jmag"])?`J=${row["2MASS_Jmag"]}`:"",isPresent(row["2MASS_Hmag"])?`H=${row["2MASS_Hmag"]}`:"",isPresent(row["2MASS_Kmag"])?`K=${row["2MASS_Kmag"]}`:""]),"","mag",row["2MASS_primary_id"]));
  if(detected(row,"detected_AKARI_any")) out.push(makeMW(row,"fir","AKARI","9–160 μm",joinValues([isPresent(row.AKARI_IRC_S09_Jy)?`9μm=${row.AKARI_IRC_S09_Jy}`:"",isPresent(row.AKARI_IRC_S18_Jy)?`18μm=${row.AKARI_IRC_S18_Jy}`:"",isPresent(row.AKARI_FIS_S90_Jy)?`90μm=${row.AKARI_FIS_S90_Jy}`:""]),"","Jy",row.AKARI_IRC_primary_id||row.AKARI_FIS_primary_id));
  if(detected(row,"detected_GALEX_best")||detected(row,"detected_GALEX_strong")) out.push(makeMW(row,"uv","GALEX","FUV/NUV",joinValues([isPresent(row.GALEX_FUVmag)?`FUV=${row.GALEX_FUVmag}`:"",isPresent(row.GALEX_NUVmag)?`NUV=${row.GALEX_NUVmag}`:""]),"","AB mag",row.GALEX_primary_id,row.GALEX_match_quality));
  if(detected(row,"detected_Fermi_4FGL_DR3_candidate")) out.push(makeMW(row,"gamma","Fermi","4FGL-DR3",firstPresent(row,["Fermi_4FGL_DR3_EF100","Fermi_4FGL_DR3_F1000i"]),firstPresent(row,["Fermi_4FGL_DR3_e_EF100","Fermi_4FGL_DR3_e_F1000i"]),"catalog flux",row.Fermi_4FGL_DR3_primary_id,row.Fermi_4FGL_DR3_candidate_quality));
  if (detected(row,"detected_eRASS3_main_LS10_strict") || isPresent(row.eRASS3_IAUNAME)) {
    const accepted=detected(row,"detected_eRASS3_main_LS10_strict");
    out.push(makeMW(row,"xray","eRASS3","0.2–2.3 keV",row.eRASS3_flux_0p2_2p3,"","erg s⁻¹ cm⁻²",row.eRASS3_IAUNAME,
      joinValues([accepted?"Accepted strict LS10/NWAY match":"Preliminary association — not accepted",
      isPresent(row.eRASS3_NWAY_p_any)?"p_any="+row.eRASS3_NWAY_p_any:"",
      isPresent(row.eRASS3_NWAY_p_i)?"p_i="+row.eRASS3_NWAY_p_i:"",
      isPresent(row.eRASS3_opt_to_LS10_arcsec)?"Optical offset="+row.eRASS3_opt_to_LS10_arcsec+"″":""])));
    if(!accepted) out[out.length-1].detection_flag="candidate";
  }
  if (isPresent(row.gaia_source_id)) {
    out.push(makeMW(row,"astrometry","Gaia","DR4 counterpart",isPresent(row.gaia_sep_arcsec)?Number(row.gaia_sep_arcsec).toFixed(3):"","","arcsec",row.gaia_source_id,
      joinValues([detected(row,"gaia_in_gaia_source")?"In gaia_source":"Not flagged in gaia_source",
      detected(row,"gaia_review_required")?"Review required":"",detected(row,"gaia_unreliable_astrometry")?"Unreliable astrometry flag":""])));
  }
  return out;
}
function getMWRows(row){const keys=[normalizeName(row.object_id),normalizeName(row.main_name),...splitAliases(row.alternative_names).map(normalizeName)].filter(Boolean);const out=[];keys.forEach(k=>(multiwavelengthBySource.get(k)||[]).forEach(r=>{if(!out.includes(r))out.push(r);}));wideCatalogMWRows(row).forEach(r=>out.push(r));return out;}
function mwBadges(row,compact=true){
  const rows=getMWRows(row).filter(r=>r.detection_flag!=="candidate"); if(!rows.length)return "";
  const groups={}; rows.forEach(r=>{const k=wavelengthKey(r.wavelength);(groups[k]??=[]).push(r);});
  return `<div class="mw-badges">${Object.entries(groups).map(([k,items])=>{const m=WAVELENGTH_META[k]||WAVELENGTH_META.other;const tip=items.map(x=>[x.catalog,x.band_or_frequency,isPresent(x.flux_value)?`${x.flux_value} ${x.flux_unit||""}`:""].filter(Boolean).join(" · ")).join(" | ");return `<span class="mw-badge" style="--mw-color:${m.color}" title="${escapeHtml(`${m.label}: ${tip}`)}">${m.short}<span class="mw-count">${items.length}</span></span>`;}).join("")}</div>`;
}
function mwDetails(row){
  const rows=getMWRows(row); if(!rows.length)return `<p class="hint">No linked multi-wavelength detections are present for this source in the current catalog.</p>`;
  const groups={}; rows.forEach(r=>{const k=wavelengthKey(r.wavelength);(groups[k]??=[]).push(r);});
  return `<div class="mw-detail-grid">${Object.entries(groups).map(([k,items])=>{const m=WAVELENGTH_META[k]||WAVELENGTH_META.other;return `<section class="mw-detail" style="border-left-color:${m.color}"><h3 style="color:${m.color}">${m.label}</h3>${items.map(x=>`<div class="mw-measurement"><strong>${escapeHtml(x.catalog||"Catalog")}</strong>${isPresent(x.band_or_frequency)?` · ${escapeHtml(x.band_or_frequency)}`:""}<br>${isPresent(x.flux_value)?`${k==="astrometry"?"Offset":x.flux_unit==="mag"||x.flux_unit==="AB mag"?"Photometry":"Value"}: ${escapeHtml(x.flux_value)} ${escapeHtml(x.flux_unit||"")}${isPresent(x.flux_error)?` ± ${escapeHtml(x.flux_error)}`:""}`:"Measurement not listed"}${isPresent(x.notes)?`<br><span class="hint">${escapeHtml(x.notes)}</span>`:""}${isPresent(x.data_url)?`<br><a href="${escapeHtml(x.data_url)}" target="_blank" rel="noopener">Open data/catalog entry</a>`:""}</div>`).join("")}</section>`;}).join("")}</div>`;
}

function sourceCard(result){const r=result.row,sep=result.sep!==null?`${result.sep.toFixed(result.sep<10?2:1)}″`:"—";return `<article class="match-card"><div class="match-title"><button class="source-link" data-source-index="${result.index}">${escapeHtml(r.main_name||r.object_id)}</button><span class="match-sep">Separation: ${sep}</span></div>${mwBadges(r)}<div class="match-grid"><div><strong>Aliases</strong><br>${escapeHtml(r.alternative_names||"—")}</div><div><strong>Coordinates</strong><br>${escapeHtml(r.ra_deg)}, ${escapeHtml(r.dec_deg)}</div><div><strong>Redshift</strong><br>${escapeHtml(r.redshift||"—")}</div><div><strong>Class</strong><br>${escapeHtml(r.clagn_classification||r.optical_class||"—")}</div><div><strong>Transition</strong><br>${escapeHtml(r.transition_type||"—")}</div><div><strong>Reference</strong><br>${escapeHtml(r.reference||"—")}</div></div></article>`;}

let resolverGeneration=0;
const resolverCache=new Map();
async function timedFetch(url,options={},ms=6500){
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),ms);
  try{
    const response=await fetch(url,{...options,signal:controller.signal});
    if(!response.ok)throw new Error("HTTP "+response.status);
    return await response.text();
  }finally{clearTimeout(timeout);}
}
function verifiedPosition(ra,dec,service){
  if(!isPresent(ra)||!isPresent(dec))throw new Error("No coordinates returned");
  ra=Number(ra);dec=Number(dec);
  if(!Number.isFinite(ra)||ra<0||ra>=360||!Number.isFinite(dec)||Math.abs(dec)>90)throw new Error("Invalid position");
  return {ra,dec,service};
}
function sesamePosition(xmlText,service){
  const xml=new DOMParser().parseFromString(xmlText,"application/xml");
  const preferred=[...xml.querySelectorAll("Resolver")].find(r=>String(r.getAttribute("name")).startsWith("S="))||xml;
  return verifiedPosition(preferred.querySelector("jradeg")?.textContent,preferred.querySelector("jdedeg")?.textContent,service);
}
function nedPosition(xmlText){
  if(xmlText.trim().startsWith("{")){
    const obj=JSON.parse(xmlText),pos=obj.Preferred?.Position;
    if(Number(obj.ResultCode)!==3||!pos)throw new Error("NED did not return a unique object");
    return verifiedPosition(pos.RA,pos.Dec,"NED ObjectLookup (legacy)");
  }
  const xml=new DOMParser().parseFromString(xmlText,"application/xml");
  for(const table of xml.getElementsByTagNameNS("*","TABLE")){
    const fields=[...table.getElementsByTagNameNS("*","FIELD")];
    const name=f=>String(f.getAttribute("name")||"").toLowerCase().replace(/\s+/g," ").trim();
    const index=(axis,ucd)=>fields.findIndex(f=> (name(f)===axis+" (equatorial j2000)" || String(f.getAttribute("ucd")||"").toLowerCase().startsWith(ucd)) && ["deg","degree","degrees"].includes(String(f.getAttribute("unit")||"").toLowerCase()));
    const a=index("lon","pos.eq.ra"),b=index("lat","pos.eq.dec");
    const records=[...table.getElementsByTagNameNS("*","TR")];
    if(a>=0&&b>=0&&records.length){
      if(records.length!==1)throw new Error("NED returned multiple coordinate matches");
      const cells=[...records[0].getElementsByTagNameNS("*","TD")];
      return verifiedPosition(cells[a]?.textContent,cells[b]?.textContent,"NED");
    }
  }
  throw new Error("NED returned no unambiguous J2000 position");
}
async function resolveSourceName({silent=false}={}){
  const generation=++resolverGeneration;
  const name=$("check-name").value.trim(),status=$("resolver-status");
  const stillCurrent=()=>generation===resolverGeneration&&$("check-name").value.trim()===name;
  const apply=result=>{
    if(!stillCurrent())return false;
    $("check-ra").value=result.ra.toFixed(8);$("check-dec").value=result.dec.toFixed(8);
    status.className="field-status success-text";
    status.textContent="Coordinates from "+result.service+": RA "+result.ra.toFixed(6)+", Dec "+result.dec.toFixed(6);
    return true;
  };
  if(!name){status.textContent="";return false;}
  // Never resolve a partial name to the first fuzzy match.
  const local=searchCatalog(name,null,null,5).filter(x=>x.nameScore===3);
  if(local.length===1&&validCoordinates(local[0].row))return apply(verifiedPosition(local[0].row.ra_deg,local[0].row.dec_deg,"catalog ("+local[0].row.main_name+")"));
  if(local.length>1){status.textContent="Multiple exact catalog aliases; enter coordinates to disambiguate.";return false;}
  if(resolverCache.has(normalizeName(name)))return apply(resolverCache.get(normalizeName(name)));
  if(config.enableExternalNameResolver===false){status.textContent="Name not found locally; enter coordinates manually.";return false;}
  const encoded=encodeURIComponent(name);
  // Try SIMBAD, then independent NED API. Optional same-project Edge Function bypasses CORS.
  const methods=[
    ["CDS Sesame / SIMBAD",async()=>sesamePosition(await timedFetch("https://cds.unistra.fr/cgi-bin/nph-sesame/-oxp/S?"+encoded),"CDS Sesame / SIMBAD")],
    ["NED",async()=>nedPosition(await timedFetch("https://ned.ipac.caltech.edu/NED::API/OverviewOfObject?TARGET="+encoded))]
  ];
  if(config.nedResolverProxyEnabled)methods.push(["NED (server fallback)",async()=>{
    const {url,key}=validateSupabaseConfig();
    return nedPosition(await timedFetch(url+"/functions/v1/ned-resolver?name="+encoded,{headers:{apikey:key}},9000));
  }]);
  methods.push(["NED ObjectLookup (legacy)",async()=>nedPosition(await timedFetch("https://ned.ipac.caltech.edu/srs/ObjectLookup?name="+encoded))]);
  // Independent CDS mirror's NED-only lookup, useful if direct NED is cross-origin restricted.
  methods.push(["NED via CDS mirror",async()=>sesamePosition(await timedFetch("https://vizier.cfa.harvard.edu/viz-bin/nph-sesame/-oxp/N?"+encoded),"NED via CDS mirror")]);
  for(const [label,fn] of methods){
    if(!stillCurrent())return false;
    status.className="field-status";status.textContent="Resolving with "+label+"…";
    try{const result=await fn();resolverCache.set(normalizeName(name),result);return apply(result);}
    catch(error){if(!silent)console.warn(label,error);}
  }
  if(stillCurrent()){
    status.className="field-status error-text";
    status.textContent="SIMBAD and NED did not return a usable position. Enter coordinates manually, or look up the name in NED.";
  }
  return false;
}

async function runChecker(event){
  if(event)event.preventDefault();
  clearTimeout(resolverTimer);
  const name=$("check-name").value.trim(),radius=Number($("check-radius").value)||5,message=$("checker-message"),box=$("checker-results");box.innerHTML="";
  if(!name&&!$("check-ra").value.trim()&&!$("check-dec").value.trim()){message.className="status-box warning";message.textContent="Enter a source name, coordinates, or both.";return;}
  if(name&&!$("check-ra").value.trim()&&!$("check-dec").value.trim())await resolveSourceName({silent:true});
  if(name!==$("check-name").value.trim())return;
  const raText=$("check-ra").value.trim(),decText=$("check-dec").value.trim();let ra=null,dec=null;
  if(raText||decText){ra=parseRA(raText);dec=parseDec(decText);if(ra===null||dec===null){message.className="status-box error";message.textContent="Coordinates could not be parsed. Supply both RA and Dec in decimal degrees or sexagesimal form.";return;}}
  const matches=searchCatalog(name,ra,dec,radius);
  if(matches.length){message.className="status-box success";message.innerHTML=`<strong>${matches.length} possible match${matches.length===1?"":"es"} found.</strong> Review the entries before submitting.`;box.innerHTML=matches.map(sourceCard).join("")+submissionPrompt("Submit an update or additional information");}
  else{message.className="status-box info";message.innerHTML="<strong>No catalog match found.</strong> This does not guarantee the source is unpublished; literature validation is still required. If name resolution failed, supply coordinates to complete the positional check.";box.innerHTML=submissionPrompt("Submit this candidate");}
}
function submissionPrompt(label){const u=configuredFormUrl();return `<div class="submission-prompt"><p>You may continue to the curated submission form.</p>${u?`<a class="button-link primary-link" href="${escapeHtml(u)}" target="_blank" rel="noopener">${escapeHtml(label)}</a>`:`<span class="hint">Google Form is not configured yet.</span>`}</div>`;}
function bibcodeLinks(value){return String(value||"").split(";").map(v=>v.trim()).filter(Boolean).map(v=>`<a href="https://ui.adsabs.harvard.edu/abs/${encodeURIComponent(v)}/abstract" target="_blank" rel="noopener">${escapeHtml(v)}</a>`).join("; ");}
function externalSourceLinks(row){
  const rawName=row.main_name||row.object_id||"";
  const name=encodeURIComponent(rawName);
  const pos=`${row.ra_deg} ${row.dec_deg}`;
  const visibilityUrl=
    `visibility.html?ra=${encodeURIComponent(row.ra_deg)}`+
    `&dec=${encodeURIComponent(row.dec_deg)}`+
    `&name=${name}`;

  return `<div class="external-links">
    <a href="https://simbad.cfa.harvard.edu/simbad/sim-id?Ident=${name}" target="_blank" rel="noopener">SIMBAD</a>
    <a href="https://ned.ipac.caltech.edu/byname?objname=${name}" target="_blank" rel="noopener">NED</a>
    <a href="https://aladin.cds.unistra.fr/AladinLite/?target=${encodeURIComponent(pos)}&fov=0.05&survey=P%2FDSS2%2Fcolor" target="_blank" rel="noopener">Aladin</a>
    <a href="${visibilityUrl}" target="_blank" rel="noopener">Visibility plot</a>
  </div>`;
}
function validCoordinates(row){return isPresent(row.ra_deg)&&isPresent(row.dec_deg)&&Number.isFinite(Number(row.ra_deg))&&Number.isFinite(Number(row.dec_deg))&&Number(row.ra_deg)>=0&&Number(row.ra_deg)<360&&Math.abs(Number(row.dec_deg))<=90;}
function surveyCutout(row){
  if(!validCoordinates(row))return `<section class="source-cutout unavailable"><p class="hint">No decimal coordinates are available for an image cutout.</p></section>`;

  const ra=Number(row.ra_deg);
  const dec=Number(row.dec_deg);
  const size=256;
  const pixscale=0.262;

  // Primary preview: Legacy Survey. If that service is unavailable,
  // initializeCutoutFallback() switches once to a CDS/Aladin HiPS preview.
  const legacyPreview=`https://www.legacysurvey.org/viewer/cutout.jpg?ra=${encodeURIComponent(ra)}&dec=${encodeURIComponent(dec)}&layer=ls-dr10&pixscale=${pixscale}&size=${size}`;
  const cdsPreview=`https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=CDS%2FP%2FDESI-Legacy-Surveys%2FDR10%2Fcolor&width=${size}&height=${size}&fov=${encodeURIComponent((size*pixscale/3600).toFixed(6))}&projection=TAN&coordsys=icrs&ra=${encodeURIComponent(ra)}&dec=${encodeURIComponent(dec)}&format=jpg`;
  const legacyViewer=`https://www.legacysurvey.org/viewer?ra=${encodeURIComponent(ra)}&dec=${encodeURIComponent(dec)}&layer=ls-dr10&zoom=15`;
  const cdsViewer=`https://aladin.cds.unistra.fr/AladinLite/?target=${encodeURIComponent(`${ra} ${dec}`)}&fov=0.05`;

  return `<section class="source-cutout cutout-loading">
    <a class="cutout-image-link"
       href="${legacyViewer}"
       data-primary-href="${legacyViewer}"
       data-fallback-href="${cdsViewer}"
       target="_blank"
       rel="noopener"
       title="Open the interactive Legacy Survey viewer">
      <img src="${legacyPreview}"
           data-fallback-src="${cdsPreview}"
           data-preview-source="Legacy Survey"
           alt="Optical cutout centered on ${escapeHtml(row.main_name||row.object_id)}"
           loading="eager"
           fetchpriority="high"
           decoding="async"
           referrerpolicy="no-referrer">
    </a>
    <p class="cutout-status hint">Loading Legacy Survey preview…</p>
    <p class="cutout-error hint" hidden>The external image services are temporarily unavailable. The catalog entry and coordinates remain available.</p>
    <div class="cutout-footer">
      <span>≈67″ × 67″ · <span class="cutout-provider">Legacy Survey</span></span>
      <a class="cutout-portal-link"
         href="${legacyViewer}"
         data-primary-href="${legacyViewer}"
         data-fallback-href="${cdsViewer}"
         target="_blank"
         rel="noopener">Interactive Legacy Survey view</a>
    </div>
  </section>`;
}
function splitUrls(value){return isPresent(value)?String(value).split(/[;|]/).map(v=>v.trim()).filter(v=>/^https?:\/\//i.test(v)):[];}
function publicDataLinks(row){
  const links=[];
  const add=(label,url,note="")=>{if(isPresent(url)&&/^https?:\/\//i.test(String(url).trim())&&!links.some(x=>x.url===String(url).trim()))links.push({label,url:String(url).trim(),note});};
  const observed=String(row.observed_with||row.spectrum_description||"").toLowerCase();
  const name=encodeURIComponent(row.main_name||row.object_id||"");
  const has=(...terms)=>terms.some(term=>observed.includes(term));
  add("SDSS spectrum",row.sdss_spectrum_url,"Direct spectrum");
  if(validCoordinates(row)&&has("sdss","boss","eboss")&&!links.some(x=>/sdss/i.test(x.label))){
    const ra=Number(row.ra_deg),dec=Number(row.dec_deg);
    add("Search SDSS spectra",`https://skyserver.sdss.org/dr18/VisualTools/navi?ra=${encodeURIComponent(ra)}&dec=${encodeURIComponent(dec)}`,"Coordinate search");
  }
  add("DESI DR1 spectrum",row.desi_spectrum_url,"Direct spectrum");
  if(validCoordinates(row)&&has("desi")&&!links.some(x=>/desi/i.test(x.label))){
    const ra=Number(row.ra_deg),dec=Number(row.dec_deg);
    add("DESI DR1 spectrum",`https://www.legacysurvey.org/viewer?ra=${encodeURIComponent(ra)}&dec=${encodeURIComponent(dec)}&layer=ls-dr10&zoom=16&spectra=desi-dr1`,"Coordinate search");
  }
  add("6dFGS spectrum",row["6df_spectrum_url"]||row["6dfgs_spectrum_url"],"Direct spectrum");
  if(has("6df","6dfgs")&&!links.some(x=>/6df/i.test(x.label))) add("6dFGS spectra",`https://ned.ipac.caltech.edu/forms/SearchSpectra.html`,"Search NED spectral archive by source name");
  add("LAMOST spectrum",row.lamost_spectrum_url,"Direct spectrum");
  if(has("lamost")&&!links.some(x=>/lamost/i.test(x.label))) add("LAMOST spectra",`https://www.lamost.org/dr10/search`,"Cone-search the public LAMOST archive");
  add("2dF spectrum",row["2df_spectrum_url"]||row["2dfgrs_spectrum_url"],"Direct spectrum");
  if(has("2df","2qz")&&!links.some(x=>/2df|2qz/i.test(x.label))) add("2dF / 2QZ spectra",`https://ned.ipac.caltech.edu/forms/SearchSpectra.html`,"Search NED spectral archive by source name");
  add("GAMA spectrum",row.gama_spectrum_url,"Direct spectrum");
  if(has("gama")&&!links.some(x=>/gama/i.test(x.label))) add("GAMA spectra",`https://www.gama-survey.org/dr4/`,"Public GAMA data release");
  add("ESO spectrum",row.eso_spectrum_url,"Direct spectrum");
  if(has("eso","vlt","x-shooter","fors","muse")&&!links.some(x=>/eso/i.test(x.label))) add("ESO Science Archive",`https://archive.eso.org/scienceportal/`,"Search public processed and raw spectra");
  add("NED spectrum",row.ned_spectrum_url,"Direct spectrum");
  if(has("6df","2df","gama","wigglez","zcosmos")&&!links.some(x=>/ned/i.test(x.label))) add("NED spectral database",`https://ned.ipac.caltech.edu/forms/SearchSpectra.html`,"Search spectra compiled from public surveys");
  add("Public spectrum",row.spectrum_url||row.public_spectrum_url,"Direct spectrum");
  splitUrls(row.spectrum_urls||row.public_spectrum_urls||row.other_spectrum_urls).forEach((url,i)=>add(`Spectrum ${i+1}`,url,"External archive"));
  const render=items=>items.map(x=>`<a class="data-resource" href="${escapeHtml(x.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(x.label)}</strong><span>${escapeHtml(x.note)}</span></a>`).join("");
  return `<section class="public-data-panel"><h3>Public spectra</h3>${links.length?`<div class="data-resource-grid">${render(links)}</div>`:`<p class="hint">No public spectrum link is recorded for this source yet.</p>`}</section>`;
}
function initializeCutoutFallback(){
  const img=document.querySelector("#source-detail .source-cutout img");
  if(!img)return;

  const box=img.closest(".source-cutout");
  const errorMessage=box?.querySelector(".cutout-error");
  const statusMessage=box?.querySelector(".cutout-status");
  const provider=box?.querySelector(".cutout-provider");
  const imageLink=box?.querySelector(".cutout-image-link");
  const portalLink=box?.querySelector(".cutout-portal-link");
  const fallbackSrc=img.dataset.fallbackSrc||"";
  let fallbackTried=false;
  let timeoutId=null;

  const clearTimer=()=>{
    if(timeoutId!==null){
      window.clearTimeout(timeoutId);
      timeoutId=null;
    }
  };

  const loaded=()=>{
    clearTimer();
    box?.classList.remove("cutout-loading","cutout-failed");
    if(errorMessage)errorMessage.hidden=true;
    if(statusMessage)statusMessage.hidden=true;
    img.hidden=false;

    if(!fallbackTried){
      const primaryHref=
        portalLink?.dataset.primaryHref||
        imageLink?.dataset.primaryHref||
        "";

      if(imageLink&&primaryHref){
        imageLink.href=primaryHref;
        imageLink.title="Open the interactive Legacy Survey viewer";
      }

      if(portalLink&&primaryHref){
        portalLink.href=primaryHref;
        portalLink.textContent="Interactive Legacy Survey view";
        portalLink.title="Open the interactive Legacy Survey viewer";
      }
    }
  };

  const showFailure=()=>{
    clearTimer();
    box?.classList.remove("cutout-loading");
    box?.classList.add("cutout-failed");
    img.hidden=true;
    if(statusMessage)statusMessage.hidden=true;
    if(errorMessage)errorMessage.hidden=false;
  };

  const tryFallback=()=>{
    if(fallbackTried||!fallbackSrc){
      showFailure();
      return;
    }
    fallbackTried=true;
    clearTimer();
    if(statusMessage){
      statusMessage.hidden=false;
      statusMessage.textContent="Legacy Survey is unavailable; loading a CDS/Aladin fallback preview…";
    }
    if(provider)provider.textContent="CDS/Aladin fallback";

    const fallbackHref=
      portalLink?.dataset.fallbackHref||
      imageLink?.dataset.fallbackHref||
      "";

    if(imageLink&&fallbackHref){
      imageLink.href=fallbackHref;
      imageLink.title="Open this position in the CDS Aladin portal";
    }

    if(portalLink&&fallbackHref){
      portalLink.href=fallbackHref;
      portalLink.textContent="Open in CDS Aladin";
      portalLink.title="Open this position in the CDS Aladin portal";
    }

    img.dataset.previewSource="CDS/Aladin";
    img.src=fallbackSrc;
    timeoutId=window.setTimeout(showFailure,10000);
  };

  img.onload=loaded;
  img.onerror=tryFallback;

  // Do not let an unresponsive Legacy Survey request leave the panel spinning.
  timeoutId=window.setTimeout(tryFallback,7000);

  // Handle images already resolved from the browser cache.
  if(img.complete){
    if(img.naturalWidth>0)loaded();
    else tryFallback();
  }
}
function gaiaDetail(row){
  if(!isPresent(row.gaia_source_id))return "";
  const keys=[
    ["gaia_source_id","Gaia source ID"],["gaia_ra","RA (deg)"],["gaia_dec","Dec (deg)"],
    ["gaia_ra_error","RA uncertainty (mas)"],["gaia_dec_error","Dec uncertainty (mas)"],
    ["gaia_ref_epoch","Reference epoch"],["gaia_parallax","Parallax (mas)"],["gaia_parallax_error","Parallax uncertainty (mas)"],
    ["gaia_pmra","PM RA* (mas/yr)"],["gaia_pmra_error","PM RA* uncertainty (mas/yr)"],
    ["gaia_pmdec","PM Dec (mas/yr)"],["gaia_pmdec_error","PM Dec uncertainty (mas/yr)"],
    ["gaia_sep_arcsec","Catalog separation (arcsec)"],["gaia_offset_class","Offset class"],
    ["gaia_in_gaia_source","In gaia_source"],["gaia_quality_flag","Quality flag"],["gaia_spurious_class","Spurious class"],
    ["gaia_unreliable_astrometry","Unreliable astrometry"],["gaia_review_required","Review required"]
  ];
  return `<h3>Gaia DR4 astrometry</h3><p class="hint">Counterpart and quality flags as supplied in the catalog; offsets and astrometric measurements do not by themselves establish a physical association.</p><dl class="survey-detail-grid">${keys.map(([k,label])=>`<div><dt>${label}</dt><dd>${escapeHtml(isPresent(row[k])?row[k]:"—")}</dd></div>`).join("")}</dl>`;
}
function buildSourceDetail(index){
  if(sourceDetailCache.has(index))return sourceDetailCache.get(index);
  const row=catalogData[index]; if(!row)return "";
  const preferred=["main_name","alternative_names","ra_deg","dec_deg","ra_hms","dec_dms","redshift","optical_class","clagn_classification","transition_type","initial_spectral_type","final_spectral_type","changed_feature","n_optical_spectra","first_spectrum_date","last_spectrum_date","observed_with","reference","reference_bibcode","confirmation_status","duplicate_notes"];
  const resourceFields=["sdss_spectrum_url","desi_spectrum_url","6df_spectrum_url","6dfgs_spectrum_url","lamost_spectrum_url","2df_spectrum_url","2dfgrs_spectrum_url","gama_spectrum_url","eso_spectrum_url","ned_spectrum_url","spectrum_url","public_spectrum_url","spectrum_urls","public_spectrum_urls","other_spectrum_urls"];
  const fields=[...preferred,...Object.keys(row).filter(k=>!preferred.includes(k)&&!resourceFields.includes(k))];
  const rows=fields.filter(k=>isPresent(row[k])).map(k=>`<tr><th>${escapeHtml(k)}</th><td>${k.includes("bibcode")?bibcodeLinks(row[k]):escapeHtml(row[k])}</td></tr>`).join("");
  const html=`<div class="source-detail-top"><div class="source-detail-intro"><h2>${escapeHtml(row.main_name||row.object_id)}</h2><div class="source-action-row"><button class="secondary-button show-on-sky" data-source-index="${index}">Show on sky map</button><button class="secondary-button open-in-catalog" data-source-index="${index}">Open in catalog</button></div>${externalSourceLinks(row)}${mwBadges(row,false)}</div>${surveyCutout(row)}</div>${publicDataLinks(row)}<h3>Multi-wavelength information</h3>${mwDetails(row)}${gaiaDetail(row)}<h3>Catalog metadata</h3><table class="detail-table">${rows}</table>`;
  sourceDetailCache.set(index,html); return html;
}
function getSourceDetailNode(index){
  let node=sourceDetailNodeCache.get(index);
  if(node)return node;
  const wrapper=document.createElement("div");
  wrapper.className="source-detail-content";
  wrapper.innerHTML=buildSourceDetail(index);
  sourceDetailNodeCache.set(index,wrapper);
  return wrapper;
}
function prewarmSource(index){
  if(!Number.isInteger(index)||sourceDetailNodeCache.has(index))return;
  const run=()=>{if(!sourceDetailNodeCache.has(index))getSourceDetailNode(index);};
  if("requestIdleCallback" in window)requestIdleCallback(run,{timeout:250});else setTimeout(run,0);
}
function showSource(index){
  const row=catalogData[index]; if(!row)return;
  const modal=$("source-modal"),detail=$("source-detail"),token=++sourceRenderToken;
  openModal(modal);
  const cached=sourceDetailNodeCache.get(index);
  if(cached){detail.replaceChildren(cached);initializeCutoutFallback();return;}
  detail.replaceChildren();
  const loading=document.createElement("div");
  loading.className="source-loading";
  loading.innerHTML=`<h2>${escapeHtml(row.main_name||row.object_id)}</h2><p>Loading source details…</p>`;
  detail.appendChild(loading);
  setTimeout(()=>{
    if(token!==sourceRenderToken||!modal.classList.contains("open"))return;
    detail.replaceChildren(getSourceDetailNode(index));
    initializeCutoutFallback();
  },0);
}
const CORE_FIELDS=["object_id","main_name","ra_deg","dec_deg","redshift","clagn_classification","transition_type","reference","confirmation_status"];
const GROUP_PATTERNS={
  erosita:/^(eRASS|ERASS|eROSITA|in_eROSITA|xray_|n_xray|new_xray|ROSAT|XMM|CHANDRA|detected_(eRASS|ERASS|ROSAT|XMM|CHANDRA))/i,
  gaia:/^gaia_/i,
  radio:/^(VLASS|FIRST|NVSS|RACS|SUMSS|RFC|radio_|n_radio|alma_|LoTSS|low_frequency|detected_(VLASS|FIRST|NVSS|RACS|SUMSS|RFC|LoTSS))/i,
  ir:/^(AllWISE|CatWISE|2MASS|AKARI|WISE_|infrared_|n_infrared|has_WISE|has_AllWISE|detected_(AllWISE|CatWISE|2MASS|AKARI))/i,
  uvgamma:/^(GALEX|Fermi|uv_|detected_(GALEX|Fermi))/i
};
function displayColumns(group,fields){
  if(group==="all")return fields;
  const core=group==="core"?CORE_FIELDS:["main_name","ra_deg","dec_deg","redshift"];
  return fields.filter(f=>core.includes(f)||GROUP_PATTERNS[group]?.test(f));
}
function inferSorter(name){
  // Identifiers (notably 64-bit Gaia IDs) are strings, never floating point.
  if(/(_id|_ids|_name|bibcode|reference|flag|class|type|notes|status|catalog|layer|version|epoch_date|ra_hms|dec_dms)$/i.test(name))return "string";
  return /(^ra_deg$|^dec_deg$|redshift|^n_|sep|arcsec|mas|flux|parallax|pmra|pmdec|_error|_mag|mag$|_epoch$|_yr$|_probability|_p_any|_p_i|_counts|_rate|_like)/i.test(name)?"number":"string";
}
function buildColumns(fields,group="core"){
  const shown=displayColumns(group,fields);
  const ordered=[...CORE_FIELDS.filter(c=>shown.includes(c)),...shown.filter(c=>!CORE_FIELDS.includes(c))];
  return ordered.map(field=>({
    title:field,field,sorter:inferSorter(field),headerFilter:"input",
    width:field==="main_name"?280:undefined,
    formatter:field==="main_name"?cell=>{
      const r=cell.getRow().getData();
      return `<div class="main-name-cell"><button class="table-source-link" data-object-id="${escapeHtml(r.object_id)}">${escapeHtml(cell.getValue())}</button>${mwBadges(r)}</div>`;
    }:field.includes("bibcode")?cell=>bibcodeLinks(cell.getValue()):"plaintext"
  }));
}
function updatePagination(){
  if(!table)return;
  const count=table.getDataCount("active");
  const size=Number(table.getPageSize())||25;
  const max=Math.max(1,Math.ceil(count/size));
  const page=Math.min(max,Number(table.getPage())||1);
  const first=count?(page-1)*size+1:0,last=Math.min(count,page*size);
  $("page-status").textContent=`Page ${page} of ${max} · ${first.toLocaleString()}–${last.toLocaleString()} of ${count.toLocaleString()} sources${count!==catalogData.length?" (filtered)":""}`;
  $("page-number").value=page;$("page-number").max=max;$("page-number").disabled=count===0;
  $("page-prev").disabled=page<=1;$("page-next").disabled=page>=max;
}
function setupTable(data,fields){
  table=new Tabulator("#catalog-table",{data,index:"object_id",columns:buildColumns(fields),layout:"fitData",height:"72vh",pagination:true,paginationMode:"local",paginationSize:25,paginationButtonCount:5,paginationCounter:"rows",movableColumns:true,clipboard:false,downloadReady:()=>false,placeholder:"No catalog rows found."});
  table.on("tableBuilt",()=>{
    updatePagination();
    $("page-prev").onclick=()=>table.previousPage().catch(()=>{});
    $("page-next").onclick=()=>table.nextPage().catch(()=>{});
    $("page-number").onchange=()=>table.setPage(Math.max(1,Math.min(Number($("page-number").max),Number($("page-number").value)||1))).catch(()=>updatePagination());
    $("page-size").onchange=()=>{table.setPageSize($("page-size").value==="all"?Math.max(1,catalogData.length):Number($("page-size").value));updatePagination();};
    $("column-set").onchange=()=>{table.clearHeaderFilter();table.setColumns(buildColumns(fields,$("column-set").value));updatePagination();};
  });
  ["pageLoaded","dataFiltered","dataProcessed","renderComplete"].forEach(event=>table.on(event,updatePagination));
}

function renderStatistics(){
  if(!catalogData.length||!window.Plotly)return;
  const validZ=catalogData.map(r=>numeric(r.redshift)).filter(v=>v!==null);
  const isTrue=v=>["true","yes","1","detected"].includes(String(v??"").trim().toLowerCase());
  const countField=field=>catalogData.reduce((n,r)=>n+(isTrue(r[field])?1:0),0);
  const statusCounts={
    "Spectroscopically confirmed":0,
    "Spectroscopic candidates":0,
    "Photometric candidates":0,
    "Extreme-variable QSO candidates":0,
    "Variable broad-line candidates":0,
    "Other / unspecified candidates":0
  };
  catalogData.forEach(r=>{
    const status=String(r.confirmation_status||"").toLowerCase();
    const evidence=String(r.candidate_evidence_type||"").toLowerCase();
    if(status.includes("spectroscopic_confirmed")||String(r.catalog_subset||"").toLowerCase()==="confirmed_main_catalog")statusCounts["Spectroscopically confirmed"]++;
    else if(evidence.includes("spectroscopic_candidate"))statusCounts["Spectroscopic candidates"]++;
    else if(evidence.includes("photometric_candidate"))statusCounts["Photometric candidates"]++;
    else if(evidence.includes("evq"))statusCounts["Extreme-variable QSO candidates"]++;
    else if(evidence.includes("variable_bel"))statusCounts["Variable broad-line candidates"]++;
    else statusCounts["Other / unspecified candidates"]++;
  });
  const confirmed=statusCounts["Spectroscopically confirmed"];
  const candidates=catalogData.length-confirmed;
  const anyMW=catalogData.filter(r=>coverageFlags(r).some(Boolean)).length;
  $("summary-cards").innerHTML=[
    ["Catalog sources",catalogData.length],
    ["Spectroscopically confirmed",confirmed],
    ["Candidate / follow-up sample",candidates],
    ["Photometric candidates",statusCounts["Photometric candidates"]],
    ["Spectroscopic candidates",statusCounts["Spectroscopic candidates"]],
    ["With multi-wavelength data",anyMW],
    ["Accepted X-ray (incl. DR2)",catalogData.filter(r=>coverageFlags(r)[2]).length],
    ["Accepted eRASS3",countField("detected_eRASS3_main_LS10_strict")],
    ["Gaia counterparts",catalogData.filter(r=>isPresent(r.gaia_source_id)).length]
  ].map(([a,b])=>`<div class="summary-card"><span>${a}</span><strong>${Number(b).toLocaleString()}</strong></div>`).join("");

  const plotConfig={responsive:true,displaylogo:false};
  const transparentLayout={paper_bgcolor:"rgba(0,0,0,0)",plot_bgcolor:"rgba(0,0,0,0)",font:{color:plotTextColor()},hoverlabel:{bgcolor:currentTheme()==="dark"?"#101824":"#fff",font:{color:plotTextColor()}}};
  const statusEntries=Object.entries(statusCounts).filter(([,v])=>v>0);
  Plotly.react("candidate-status-chart",[{labels:statusEntries.map(x=>x[0]),values:statusEntries.map(x=>x[1]),type:"pie",hole:.48,textinfo:"value",texttemplate:"%{value:,}",textposition:"inside",insidetextorientation:"horizontal",hovertemplate:"%{label}: %{value:,}<extra></extra>",sort:false}],{...transparentLayout,title:"Confirmed sources and candidate evidence",margin:{t:55,r:20,b:110,l:20},showlegend:true,legend:{orientation:"h",x:0,y:-.05,xanchor:"left",yanchor:"top",font:{size:10},bgcolor:"rgba(0,0,0,0)"},uniformtext:{minsize:10,mode:"hide"}},plotConfig);

  const wavelengthCounts=Object.fromEntries(["Infrared","Ultraviolet","X-ray","Radio / VLBI","Gamma-ray candidates"].map((label,i)=>[label,catalogData.filter(r=>coverageFlags(r)[i]).length]));
  Plotly.react("wavelength-coverage-chart",[{x:Object.values(wavelengthCounts),y:Object.keys(wavelengthCounts),type:"bar",orientation:"h",text:Object.values(wavelengthCounts).map(v=>v.toLocaleString()),textposition:"auto",hovertemplate:"%{y}: %{x:,} sources<extra></extra>"}],{...transparentLayout,title:"Multi-wavelength coverage by regime",margin:{t:55,r:25,b:45,l:125},xaxis:{title:"Unique source count",rangemode:"tozero"},yaxis:{autorange:"reversed"}},plotConfig);

  const catalogFields=[
    ["AllWISE","detected_AllWISE"],["CatWISE2020","detected_CatWISE2020"],["2MASS PSC","detected_2MASS_PSC"],["GALEX","detected_GALEX_best"],
    ["VLASS","detected_VLASS"],["FIRST","detected_FIRST"],["NVSS","detected_NVSS"],["RACS","detected_RACS"],["SUMSS","detected_SUMSS"],["LoTSS","detected_LoTSS"],["RFC VLBI","detected_RFC"],["ALMA archive","alma_detected_archive"],
    ["ROSAT BSC","detected_ROSATBSC"],["ROSAT FSC","detected_ROSATFSC"],["ROSAT 2RXS","detected_ROSAT2RXS"],["eRASS1 main","detected_ERASSMAIN"],["eRASS1 supplementary","detected_ERASSSUPP"],["eRASS1 hard","detected_ERASSHARD"],["XMM-Newton DR13","detected_XMMDR13"],["Chandra CSC","detected_CHANDRA_CSC"],
    ["eRASS3 DR2 accepted","detected_eRASS3_main_LS10_strict"],["AKARI IRC","detected_AKARI_IRC"],["AKARI FIS","detected_AKARI_FIS"],["Fermi 4FGL-DR3 candidate","detected_Fermi_4FGL_DR3_candidate"]
  ];
  const catalogCounts=catalogFields.map(([name,field])=>[name,countField(field)]).filter(([,v])=>v>0).sort((a,b)=>a[1]-b[1]);
  Plotly.react("catalog-coverage-chart",[{x:catalogCounts.map(x=>x[1]),y:catalogCounts.map(x=>x[0]),type:"bar",orientation:"h",text:catalogCounts.map(x=>x[1].toLocaleString()),textposition:"auto",hovertemplate:"%{y}: %{x:,} sources<extra></extra>"}],{...transparentLayout,title:"Source counts in individual public multi-wavelength catalogs",margin:{t:60,r:35,b:50,l:165},xaxis:{title:"Unique CLAGN source count",rangemode:"tozero"}},plotConfig);

  const zBins=30,zMin=validZ.length?Math.min(...validZ):0,zMax=validZ.length?Math.max(...validZ):1,zWidth=(zMax-zMin||1)/zBins,zCounts=Array(zBins).fill(0);validZ.forEach(z=>{const i=Math.min(zBins-1,Math.max(0,Math.floor((z-zMin)/zWidth)));zCounts[i]++;});const zEdges=Array.from({length:zBins+1},(_,i)=>zMin+i*zWidth),stepX=[],stepY=[];for(let i=0;i<zBins;i++){stepX.push(zEdges[i],zEdges[i+1]);stepY.push(zCounts[i],zCounts[i]);}
  Plotly.react("redshift-hist",[{x:stepX,y:stepY,type:"scatter",mode:"lines",fill:"tozeroy",line:{shape:"hv",width:2},fillcolor:"rgba(126,87,194,.38)",hovertemplate:"z=%{x:.2f}<br>%{y:,} sources<extra></extra>"}],{...transparentLayout,title:"Redshift distribution",margin:{t:50,r:20,b:45,l:55},xaxis:{title:"Redshift",rangemode:"tozero"},yaxis:{title:"Number of sources",rangemode:"tozero"}},plotConfig);
  const counts={};catalogData.forEach(r=>{const k=r.clagn_classification||r.optical_class||"Unspecified";counts[k]=(counts[k]||0)+1;});
  const e=Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,12).reverse();
  Plotly.react("class-bar",[{x:e.map(x=>x[1]),y:e.map(x=>x[0]),type:"bar",orientation:"h",text:e.map(x=>x[1].toLocaleString()),textposition:"auto",hovertemplate:"%{y}: %{x:,}<extra></extra>"}],{...transparentLayout,title:"Most common classifications",margin:{t:50,r:20,b:45,l:10},yaxis:{automargin:true},xaxis:{title:"Source count"}},plotConfig);
  renderSurveyDiagnostics(transparentLayout,plotConfig);
}
function numeric(value){
  return isPresent(value)&&Number.isFinite(Number(value))?Number(value):null;
}
function coverageFlags(row){
  const has=(...keys)=>keys.some(k=>detected(row,k));
  return [
    has("infrared_detected_any_with_AKARI","infrared_detected_any","detected_AllWISE","detected_CatWISE2020","detected_2MASS_PSC","detected_AKARI_any"),
    has("uv_detected_any_best","uv_detected_any_strong","detected_GALEX_best","detected_GALEX_strong"),
    has("xray_detected_any_DR2_accepted","xray_detected_any","detected_eRASS3_main_LS10_strict","detected_ROSAT_any","detected_eRASS1_any","detected_XMMDR13","detected_CHANDRA_CSC"),
    has("radio_or_vlbi_or_lowfreq_detected_any","radio_or_vlbi_detected_any","radio_detected_any","detected_LoTSS","detected_RFC"),
    has("detected_Fermi_4FGL_DR3_candidate")
  ];
}
const MW_COLORS=["#a5a5a5","#F0E442","#56B4E9","#009E73","#0072B2","#CC79A7","#777777"];
const MW_LABELS=["Optical","Optical+IR","Optical+IR+UV","Optical+IR+UV+X-rays","Optical+IR+UV+X-rays+Radio/VLBI","Optical+IR+UV+X-rays+Radio/VLBI+γ-rays*","Other combinations"];
function coverageLabel(row){
  const flags=coverageFlags(row);
  let n=0;while(n<flags.length&&flags[n])n++;
  return flags.slice(n).some(Boolean)?MW_LABELS[6]:MW_LABELS[n];
}
function exactCoverage(row){
  return ["Optical",...["IR","UV","X-rays","Radio/VLBI","γ-ray candidate"].filter((_,i)=>coverageFlags(row)[i])].join(" + ");
}
function erositaStatus(row){
  if(detected(row,"detected_eRASS3_main_LS10_strict"))return "Accepted DR2";
  if(isPresent(row.eRASS3_IAUNAME))return "Preliminary only";
  if(detected(row,"in_eROSITA_DE_DR2_footprint"))return "In footprint, no match";
  return "Outside / unknown footprint";
}
const MAP_PALETTE=["#0072B2","#E69F00","#009E73","#CC79A7","#D55E00","#56B4E9","#F0E442","#777777","#7B3294","#1B9E77","#984EA3","#A65628"];
function transitionCategory(row){
  const v=String(row.transition_type||"").trim().toLowerCase();
  if(!v)return "Unspecified";
  if(v.includes("repeat")||(v.includes("turn-on")&&v.includes("turn-off")))return "Repeating / mixed";
  if(v.includes("turn-off"))return "Turn-off / dimming";
  if(v.includes("turn-on"))return "Turn-on / brightening";
  if(v.includes("extreme variability"))return "Extreme variability";
  if(v.includes("variable broad"))return "Variable broad lines";
  if(v.includes("archival")||v.includes("literature"))return "Literature CL";
  return "Other transition";
}
function discreteScale(colors){
  const n=colors.length;
  return colors.flatMap((color,i)=>[[i/n,color],[(i+1)/n,color]]);
}
function mapCategory(row,field){
  if(field==="mw_coverage")return coverageLabel(row);
  if(field==="transition_type")return transitionCategory(row);
  if(field==="erosita_status")return erositaStatus(row);
  return isPresent(row[field])?String(row[field]):"Unspecified";
}
function wrapTick(value){
  const parts=String(value).split(/(?<=\+)|\s+/);
  let line="",out=[];
  for(const p of parts){
    if((line+p).length>25&&line){out.push(line.trim());line="";}
    line+=p+(p.endsWith("+")?"":" ");
  }
  if(line)out.push(line.trim());
  return out.map(escapeHtml).join("<br>");
}
function renderSkyMap(colorField="redshift", selectedIndex=selectedSkyIndex){
  if(!catalogData.length||!window.Plotly)return;
  if(Number.isInteger(selectedIndex))selectedSkyIndex=selectedIndex;
  selectedIndex=selectedSkyIndex;
  const entries=catalogData.map((row,index)=>({row,index})).filter(e=>validCoordinates(e.row));
  const rows=entries.map(e=>e.row),indices=entries.map(e=>e.index);
  const lon=r=>Number(r.ra_deg)>180?Number(r.ra_deg)-360:Number(r.ra_deg);
  const text=r=>`<b>${escapeHtml(r.main_name||r.object_id)}</b><br>RA=${escapeHtml(r.ra_deg)}, Dec=${escapeHtml(r.dec_deg)}<br>z=${escapeHtml(r.redshift||"—")}<br>${escapeHtml(r.clagn_classification||"Unspecified")}<br>${escapeHtml(r.transition_type||"Unspecified")}<br>${escapeHtml(exactCoverage(r))}<br><b>Click to open in catalog</b>`;
  const trace={type:"scattergeo",mode:"markers",showlegend:false,lon:rows.map(lon),lat:rows.map(r=>Number(r.dec_deg)),text:rows.map(text),customdata:indices,hovertemplate:"%{text}<extra></extra>",marker:{size:5,opacity:.78,line:{width:.25,color:"white"},showscale:true}};
  const numericField=colorField==="redshift";
  if(numericField){
    trace.marker.color=rows.map(r=>numeric(r.redshift));
    trace.marker.colorscale="Viridis";
    trace.marker.colorbar={title:"Redshift",thickness:18};
  }else{
    const cats=colorField==="mw_coverage"?MW_LABELS:colorField==="erosita_status"?["Accepted DR2","Preliminary only","In footprint, no match","Outside / unknown footprint"]:[...new Set(rows.map(r=>mapCategory(r,colorField)))].sort();
    const colors=colorField==="mw_coverage"?MW_COLORS:cats.map((_,i)=>MAP_PALETTE[i%MAP_PALETTE.length]);
    const label={clagn_classification:"CLAGN classification",transition_type:"Transition category",sky_hemisphere:"Hemisphere",mw_coverage:"Coverage",gaia_offset_class:"Gaia offset (arcsec)",erosita_status:"eROSITA DR2"}[colorField];
    trace.marker.color=rows.map(r=>cats.indexOf(mapCategory(r,colorField)));
    trace.marker.cmin=-.5;trace.marker.cmax=cats.length-.5;
    trace.marker.colorscale=discreteScale(colors);
    trace.marker.colorbar={title:{text:label,side:"top"},tickmode:"array",tickvals:cats.map((_,i)=>i),ticktext:cats.map(wrapTick),thickness:18,tickfont:{size:10},len:.92};
  }
  $("map-note").textContent=colorField==="mw_coverage"?"Exact combinations of recorded wavelength associations; combinations with gaps are grouped as Other combinations. *γ-ray entries are candidates, not confirmed associations. ALMA archival coverage and Gaia astrometry do not add a detection band.":colorField==="transition_type"?"Transition descriptions are grouped into discrete categories; hover for the original catalog label.":colorField==="erosita_status"?"Accepted strict DR2 matches are kept separate from preliminary associations.":"Click a marker to open the source. The selection is retained when changing the map color.";
  const traces=[trace];
  const selected=catalogData[selectedIndex];
  if(selected&&validCoordinates(selected))traces.push({type:"scattergeo",mode:"markers",lon:[lon(selected)],lat:[Number(selected.dec_deg)],text:[text(selected)],customdata:[selectedIndex],hovertemplate:"%{text}<extra></extra>",marker:{size:19,symbol:"circle-open",color:"#e53935",line:{color:"#e53935",width:3}},showlegend:false});
  const plot=$("all-sky-map");
  Plotly.react(plot,traces,{showlegend:false,font:{color:plotTextColor()},paper_bgcolor:"rgba(0,0,0,0)",margin:{t:20,r:10,b:10,l:10},hoverlabel:{bgcolor:currentTheme()==="dark"?"#101824":"#fff",font:{color:plotTextColor()}},uirevision:"sky-map",geo:{projection:{type:"mollweide"},showland:false,showocean:false,showlakes:false,showrivers:false,showcoastlines:false,showcountries:false,showsubunits:false,showframe:true,framecolor:"rgba(90,100,120,0.75)",bgcolor:"rgba(0,0,0,0)",lataxis:{showgrid:true,gridcolor:"rgba(120,130,150,0.28)"},lonaxis:{showgrid:true,gridcolor:"rgba(120,130,150,0.28)"}}},{responsive:true,displaylogo:false}).then(()=>{
    plot.removeAllListeners?.("plotly_click");
    plot.on("plotly_click",e=>{const i=e.points?.[0]?.customdata;if(Number.isInteger(i)){selectedSkyIndex=i;openCatalogEntry(i,true);}});
  });
}

function renderSurveyDiagnostics(layout,plotConfig){
  const count=predicate=>catalogData.filter(predicate).length;
  const n=key=>count(r=>detected(r,key));
  const hasGaia=r=>isPresent(r.gaia_source_id);
  const finite=(r,k)=>numeric(r[k])!==null;
  const bar=(id,title,entries,xTitle="Unique source count")=>{
    Plotly.react(id,[{x:entries.map(x=>x[1]),y:entries.map(x=>x[0]),type:"bar",orientation:"h",marker:{color:entries.map((x,i)=>x[2]||MAP_PALETTE[i%MAP_PALETTE.length])},text:entries.map(x=>x[1].toLocaleString()),textposition:"auto",hovertemplate:"%{y}: %{x:,}<extra></extra>"}],{...layout,title:{text:title,font:{size:15}},margin:{t:60,r:35,b:50,l:15},xaxis:{title:xTitle,rangemode:"tozero"},yaxis:{automargin:true,autorange:"reversed"}},plotConfig);
  };
  bar("coverage-combinations","Exact multiwavelength combinations",MW_LABELS.map((v,i)=>[v.replace("Optical+IR+UV+X-rays+Radio/VLBI+γ-rays*","Opt+IR+UV+X+R+γ*").replace("Optical+IR+UV+X-rays+Radio/VLBI","Opt+IR+UV+X+R"),count(r=>coverageLabel(r)===v),MW_COLORS[i]]));
  bar("erosita-summary","eROSITA DR2 associations (overlapping counts)",[
    ["DR2 footprint",n("in_eROSITA_DE_DR2_footprint")],["Preliminary incl. accepted",count(r=>isPresent(r.eRASS3_IAUNAME))],["Accepted DR2",n("detected_eRASS3_main_LS10_strict")],["New X-ray IDs from DR2",n("new_xray_identification_from_DR2")],["DR1 or DR2 eROSITA",n("eROSITA_detected_any_DR1_or_DR2")],["All accepted X-ray",count(r=>coverageFlags(r)[2])]
  ]);
  bar("gaia-summary","Gaia DR4 counterpart and quality flags",[
    ["Counterpart ID",count(hasGaia)],["In gaia_source",n("gaia_in_gaia_source")],["Parallax available",count(r=>hasGaia(r)&&finite(r,"gaia_parallax"))],["Unreliable astrometry",n("gaia_unreliable_astrometry")],["Review required",n("gaia_review_required")]
  ]);
  const offsetOrder=["<=0.1","0.1-0.3","0.3-0.5","0.5-1","1-2","2-5","no_match"];
  const offsetLabels=[...offsetOrder,...new Set(catalogData.map(r=>r.gaia_offset_class).filter(v=>isPresent(v)&&!offsetOrder.includes(v)))];
  bar("gaia-offset","Gaia optical counterpart separation bins",offsetLabels.map(v=>[v==="no_match"?"No match":v+"″",count(r=>r.gaia_offset_class===v)]));
  const scatter=(id,title,xTitle,yTitle,select,x,y,groups,{logY=false,errors=false}={})=>{
    const entries=catalogData.map((r,i)=>({r,i})).filter(({r})=>select(r)&&x(r)!==null&&y(r)!==null&&(!logY||y(r)>0));
    const traces=groups.map(([name,predicate,color])=>{
      const subset=entries.filter(({r})=>predicate(r));
      return {name,type:"scattergl",mode:"markers",x:subset.map(({r})=>x(r)),y:subset.map(({r})=>y(r)),customdata:subset.map(e=>e.i),text:subset.map(({r})=>escapeHtml(r.main_name)),marker:{size:7,opacity:.7,color},hovertemplate:"<b>%{text}</b><br>x=%{x:.4g}<br>y=%{y:.4g}<extra>"+name+"</extra>"};
    }).filter(t=>t.x.length);
    const plot=$(id);
    Plotly.react(plot,traces,{...layout,title:{text:title,font:{size:15}},margin:{t:60,r:25,b:65,l:75},xaxis:{title:xTitle,automargin:true},yaxis:{title:yTitle,type:logY?"log":"linear",automargin:true},legend:{orientation:"h",y:1.04,x:0},hovermode:"closest"},plotConfig).then(()=>{
      plot.removeAllListeners?.("plotly_click");
      plot.on("plotly_click",event=>{const index=event.points?.[0]?.customdata;if(Number.isInteger(index))showSource(index);});
    });
  };
  scatter("erosita-flux-z","Accepted eRASS3 flux versus redshift","Redshift","0.2–2.3 keV flux (erg s⁻¹ cm⁻²)",r=>detected(r,"detected_eRASS3_main_LS10_strict"),r=>numeric(r.redshift),r=>numeric(r.eRASS3_flux_0p2_2p3),[["New X-ray ID",r=>detected(r,"new_xray_identification_from_DR2"),"#D55E00"],["Previously X-ray detected",r=>!detected(r,"new_xray_identification_from_DR2"),"#0072B2"]],{logY:true});
  const qualityGroups=[["Not flagged",r=>!detected(r,"gaia_unreliable_astrometry")&&isPresent(r.gaia_unreliable_astrometry),"#0072B2"],["Unreliable flag",r=>detected(r,"gaia_unreliable_astrometry"),"#D55E00"],["Unknown quality",r=>!isPresent(r.gaia_unreliable_astrometry),"#777777"]];
  scatter("gaia-pm","Gaia DR4 proper motion","μα* (mas yr⁻¹)","μδ (mas yr⁻¹)",hasGaia,r=>numeric(r.gaia_pmra),r=>numeric(r.gaia_pmdec),qualityGroups);
  scatter("gaia-parallax","Gaia DR4 parallax significance vs offset","Optical–Gaia separation (arcsec)","Parallax / σ(parallax)",r=>hasGaia(r)&&numeric(r.gaia_parallax_error)>0&&finite(r,"gaia_parallax"),r=>numeric(r.gaia_sep_arcsec),r=>numeric(r.gaia_parallax)/numeric(r.gaia_parallax_error),qualityGroups);
}

function clearCatalogHighlights(){document.querySelectorAll("#catalog-table .catalog-row-highlight").forEach(el=>el.classList.remove("catalog-row-highlight"));}
async function openCatalogEntry(index,openDetails=false){const row=catalogData[index];if(!row||!table)return;if(openDetails)showSource(index);else closeModal($("source-modal"));activateTab("catalog");$("global-search").value="";table.clearFilter(true);const objectId=String(row.object_id||"");const mainName=String(row.main_name||"");table.setFilter(data=>String(data.object_id||"")===objectId||(mainName&&String(data.main_name||"")===mainName));setTimeout(async()=>{const matches=table.getRows("active");if(matches.length){clearCatalogHighlights();const tr=matches[0];tr.getElement().classList.add("catalog-row-highlight");try{await table.scrollToRow(tr,"center",false);}catch(e){}}},0);}
function showSourceOnSky(index){const row=catalogData[index];if(!row)return;selectedSkyIndex=index;closeModal($("source-modal"));activateTab("sky-map");}
function configuredFormUrl(){const u=config.googleFormUrl||"";return u&&!u.includes("REPLACE_WITH_YOUR_GOOGLE_FORM_ID")?u.replace("?embedded=true",""):"";}
function setupFormEmbed(){const u=config.googleFormUrl||"";if(configuredFormUrl()){$("google-form-frame").src=u;$("open-form-link").href=configuredFormUrl();}else{$("google-form-frame").srcdoc='<div style="font-family:system-ui;padding:2rem"><h2>Google Form not configured</h2><p>Edit <code>config.js</code> and replace <code>googleFormUrl</code>.</p></div>';$("open-form-link").removeAttribute("href");$("open-form-link").textContent="Google Form not configured";}}
function openModal(m){m.classList.add("open");m.setAttribute("aria-hidden","false");}
function closeModal(m){
  sourceRenderToken++;
  m.classList.remove("open");
  m.setAttribute("aria-hidden","true");
  // Keep the detached/cached detail node intact; avoiding DOM destruction makes closing instant.
  const detail=$("source-detail");
  if(detail)detail.replaceChildren();
}
function indexMW(){multiwavelengthBySource=new Map();multiwavelengthRows.forEach(r=>{[r.object_id,r.main_name].filter(isPresent).map(normalizeName).forEach(k=>{if(!multiwavelengthBySource.has(k))multiwavelengthBySource.set(k,[]);multiwavelengthBySource.get(k).push(r);});});}

function currentTheme(){return document.documentElement.dataset.theme==="dark"?"dark":"light";}
function plotTextColor(){return currentTheme()==="dark"?"#eef4ff":"#162033";}
function applyTheme(theme,{rerender=true}={}){
  const next=theme==="dark"?"dark":"light";
  document.documentElement.dataset.theme=next;
  localStorage.setItem("clagn-theme",next);
  document.querySelectorAll("[data-theme-option]").forEach(button=>{
    const active=button.dataset.themeOption===next;
    button.classList.toggle("active",active);
    button.setAttribute("aria-pressed",String(active));
  });
  if(rerender&&catalogData.length){
    if($("sky-map").classList.contains("active"))renderSkyMap($("map-color-field")?.value||"redshift",selectedSkyIndex);
    if($("statistics").classList.contains("active"))renderStatistics();
  }
}
function setupEvents(){
  applyTheme(currentTheme(),{rerender:false});
  document.querySelectorAll("[data-theme-option]").forEach(button=>button.addEventListener("click",()=>applyTheme(button.dataset.themeOption)));
  document.querySelectorAll(".tab").forEach(t=>t.addEventListener("click",()=>activateTab(t.dataset.tab)));
  $("checker-form").addEventListener("submit",runChecker);
  $("reset-checker").addEventListener("click",()=>{clearTimeout(resolverTimer);resolverGeneration++;$("checker-form").reset();$("check-radius").value=config.defaultSearchRadiusArcsec||5;$("checker-message").innerHTML="";$("checker-results").innerHTML="";$("resolver-status").textContent="";});
  $("open-checker").addEventListener("click",()=>{activateTab("duplicate-checker");setTimeout(()=>$("check-name").focus(),50);});
  $("resolve-name").addEventListener("click",()=>{clearTimeout(resolverTimer);resolveSourceName();});
  ["check-ra","check-dec"].forEach(id=>$(id).addEventListener("input",()=>{clearTimeout(resolverTimer);resolverGeneration++;}));
  $("check-name").addEventListener("input",()=>{clearTimeout(resolverTimer);resolverGeneration++;$("check-ra").value="";$("check-dec").value="";$("resolver-status").textContent="";resolverTimer=setTimeout(()=>{if($("check-name").value.trim().length>=3){const n=$("check-name").value.trim();if(searchCatalog(n,null,null,5).some(x=>x.nameScore===3))resolveSourceName({silent:true});}},500);});
  document.querySelectorAll("[data-close-source]").forEach(x=>x.addEventListener("click",()=>closeModal($("source-modal"))));
  document.addEventListener("click",e=>{const sky=e.target.closest(".show-on-sky");if(sky){showSourceOnSky(Number(sky.dataset.sourceIndex));return;}const cat=e.target.closest(".open-in-catalog");if(cat){openCatalogEntry(Number(cat.dataset.sourceIndex),false);return;}const b=e.target.closest("[data-source-index]");if(b){showSource(Number(b.dataset.sourceIndex));return;}const t=e.target.closest(".table-source-link");if(t){const i=sourceIndexByObjectId.get(String(t.dataset.objectId));if(Number.isInteger(i))showSource(i);}});
  document.addEventListener("pointerover",e=>{const t=e.target.closest(".table-source-link");if(!t)return;const i=sourceIndexByObjectId.get(String(t.dataset.objectId));prewarmSource(i);},{passive:true});
  document.addEventListener("focusin",e=>{const t=e.target.closest(".table-source-link");if(!t)return;const i=sourceIndexByObjectId.get(String(t.dataset.objectId));prewarmSource(i);});
  $("global-search").addEventListener("input",e=>{const v=e.target.value.toLowerCase();if(!table)return;if(!v)return table.clearFilter(true);table.setFilter(row=>Object.values(row).some(c=>String(c??"").toLowerCase().includes(v)));});
  $("clear-search").addEventListener("click",()=>{$("global-search").value="";if(table)table.clearFilter(true);});
  $("map-color-field").addEventListener("change",e=>renderSkyMap(e.target.value, selectedSkyIndex));
}

function validateSupabaseConfig(){
  const url=String(config.supabaseUrl||"").replace(/\/+$/,"");
  const key=String(config.supabasePublishableKey||"").trim();
  if(!url||!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)){
    throw new Error("Set a valid supabaseUrl in config.js.");
  }
  if(!key||key.includes("PASTE_YOUR_")){
    throw new Error("Add the Supabase publishable key to config.js.");
  }
  return {url,key};
}

async function fetchSupabaseTable(tableName){
  const {url,key}=validateSupabaseConfig();
  const pageSize=Math.min(1000,Math.max(1,Number(config.supabasePageSize)||1000));
  const rows=[];
  let offset=0;

  while(true){
    const endpoint=
      `${url}/rest/v1/${encodeURIComponent(tableName)}`+
      `?select=*&order=object_id.asc&offset=${offset}&limit=${pageSize}`;

    const response=await fetch(endpoint,{
      headers:{
        apikey:key,
        ...(key.startsWith("eyJ")?{Authorization:`Bearer ${key}`}:{}),
        Accept:"application/json"
      }
    });

    if(!response.ok){
      let detail="";
      const body=await response.text();
      try{
        const payload=JSON.parse(body);
        detail=payload.message||payload.hint||payload.details||body;
      }catch{
        detail=body;
      }
      throw new Error(
        `Supabase request for "${tableName}" failed (${response.status}): ${detail||response.statusText}`
      );
    }

    const page=await response.json();
    if(!Array.isArray(page)){
      throw new Error(`Unexpected response received for Supabase table "${tableName}".`);
    }

    rows.push(...page);
    if(!page.length) break;
    offset+=page.length;
    $("row-count").textContent="Loading catalog… "+rows.length.toLocaleString()+" sources";
  }

  return rows;
}

async function init(){
  setupEvents();
  setupFormEmbed();

  try{
    const catalogTable = config.catalogTable || "catalog";

    // Load the single wide catalog table from Supabase.
    // The multi-wavelength information is stored in the catalog columns.
    const catalogRows = await fetchSupabaseTable(catalogTable);
    if(!catalogRows.length)throw new Error("The catalog is empty or public SELECT access is not enabled. Verify the imported table and its RLS policy.");
    if(new Set(catalogRows.map(r=>String(r.object_id))).size!==catalogRows.length)throw new Error("Duplicate object IDs returned by the catalog. Verify the imported table and retry.");

    catalogData = catalogRows.filter(row =>
      Object.values(row).some(isPresent)
    );

    sourceIndexByObjectId = new Map(
      catalogData.map((row, index) => [
        String(row.object_id),
        index
      ])
    );

    sourceDetailCache.clear();
    sourceDetailNodeCache.clear();

    /*
     * There is no separate multiwavelength table in this interim version.
     *
     * The existing wideCatalogMWRows() function derives the multi-wavelength
     * badges and measurements directly from the fields in each catalog row.
     */
    multiwavelengthRows = [];
    indexMW();

    const fields = Object.keys(catalogData[0] || {});

    $("row-count").textContent =
      `${catalogData.length.toLocaleString()} sources · ` +
      `${fields.length} catalog columns`;

    setupTable(catalogData, fields);
    if($("sky-map").classList.contains("active"))renderSkyMap();
    if($("statistics").classList.contains("active"))renderStatistics();

  }catch(error){
    console.error(error);

    $("row-count").textContent = "Catalog failed to load";

    $("catalog-table").innerHTML =
      `<div class="card">` +
      `<strong>Could not load the Supabase catalog.</strong>` +
      `<p>${escapeHtml(error.message || error)}</p>` +
      `<p>Check <code>config.js</code>, the catalog table name, ` +
      `the publishable key, and the Supabase RLS policy.</p>` +
      `</div>`;
  }
}

init();