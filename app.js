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
  return value !== null && value !== undefined && String(value).trim() !== "" && String(value).toLowerCase() !== "nan";
}
function normalizeName(value) { return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
function splitAliases(value) { return isPresent(value) ? String(value).split(/[;,|]/).map(v=>v.trim()).filter(Boolean) : []; }
function sourceNames(row) { return [row.main_name, ...splitAliases(row.alternative_names)].filter(isPresent); }
function sourceKey(row) { return normalizeName(row.object_id || row.main_name); }

function parseRA(value) {
  const text=String(value||"").trim(); if(!text) return null;
  if(!/[hms:\s]/i.test(text)||/^[-+]?\d+(\.\d+)?$/.test(text)){const n=Number(text);return Number.isFinite(n)&&n>=0&&n<360?n:null;}
  const parts=text.toLowerCase().replace(/[hms]/g,":").replace(/\s+/g,":").split(":").filter(Boolean).map(Number);
  if(parts.length<2||parts.some(v=>!Number.isFinite(v))) return null;
  const deg=(Math.abs(parts[0])+(parts[1]||0)/60+(parts[2]||0)/3600)*15; return deg>=0&&deg<360?deg:null;
}
function parseDec(value) {
  const text=String(value||"").trim(); if(!text) return null;
  if(!/[dms°':\s]/i.test(text)||/^[-+]?\d+(\.\d+)?$/.test(text)){const n=Number(text);return Number.isFinite(n)&&n>=-90&&n<=90?n:null;}
  const sign=text.startsWith("-")?-1:1;
  const parts=text.replace(/^[-+]/,"").toLowerCase().replace(/[d°m's\"]/g,":").replace(/\s+/g,":").split(":").filter(Boolean).map(Number);
  if(parts.length<2||parts.some(v=>!Number.isFinite(v))) return null;
  const deg=sign*(Math.abs(parts[0])+(parts[1]||0)/60+(parts[2]||0)/3600); return deg>=-90&&deg<=90?deg:null;
}
function separationArcsec(ra1,dec1,ra2,dec2){const r=Math.PI/180,d1=dec1*r,d2=dec2*r,dra=(ra1-ra2)*r;const c=Math.sin(d1)*Math.sin(d2)+Math.cos(d1)*Math.cos(d2)*Math.cos(dra);return Math.acos(Math.min(1,Math.max(-1,c)))/r*3600;}

function activateTab(tabId) {
  document.querySelectorAll(".tab,.tab-panel").forEach(x=>x.classList.remove("active"));
  const tab=document.querySelector(`.tab[data-tab="${tabId}"]`); if(tab) tab.classList.add("active");
  const panel=$(tabId); if(panel) panel.classList.add("active");
  if(tabId==="sky-map") setTimeout(()=>{
    renderSkyMap($("map-color-field")?.value || "redshift", selectedSkyIndex);
    Plotly.Plots.resize($("all-sky-map"));
  },50);
  if(tabId==="statistics") requestAnimationFrame(()=>{
    ["candidate-status-chart","wavelength-coverage-chart","catalog-coverage-chart","redshift-hist","class-bar"].forEach(id=>{
      const plot=$(id);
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
    if(ra!==null&&dec!==null){const rra=Number(row.ra_deg),rdec=Number(row.dec_deg);if(Number.isFinite(rra)&&Number.isFinite(rdec))sep=separationArcsec(ra,dec,rra,rdec);}
    const coordMatch=sep!==null&&sep<=radius;
    if(nameScore>0||coordMatch)results.push({row,index,nameScore,sep,coordMatch});
  });
  return results.sort((a,b)=>a.coordMatch!==b.coordMatch?(a.coordMatch?-1:1):a.nameScore!==b.nameScore?b.nameScore-a.nameScore:(a.sep??Infinity)-(b.sep??Infinity)).slice(0,config.maxDuplicateResults||20);
}

function wavelengthKey(value){
  const v=String(value||"").toLowerCase().replace(/[\s_-]/g,"");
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
  return out;
}
function getMWRows(row){const keys=[normalizeName(row.object_id),normalizeName(row.main_name),...splitAliases(row.alternative_names).map(normalizeName)].filter(Boolean);const out=[];keys.forEach(k=>(multiwavelengthBySource.get(k)||[]).forEach(r=>{if(!out.includes(r))out.push(r);}));wideCatalogMWRows(row).forEach(r=>out.push(r));return out;}
function mwBadges(row,compact=true){
  const rows=getMWRows(row); if(!rows.length)return "";
  const groups={}; rows.forEach(r=>{const k=wavelengthKey(r.wavelength);(groups[k]??=[]).push(r);});
  return `<div class="mw-badges">${Object.entries(groups).map(([k,items])=>{const m=WAVELENGTH_META[k]||WAVELENGTH_META.other;const tip=items.map(x=>[x.catalog,x.band_or_frequency,isPresent(x.flux_value)?`${x.flux_value} ${x.flux_unit||""}`:""].filter(Boolean).join(" · ")).join(" | ");return `<span class="mw-badge" style="--mw-color:${m.color}" title="${escapeHtml(`${m.label}: ${tip}`)}">${m.short}<span class="mw-count">${items.length}</span></span>`;}).join("")}</div>`;
}
function mwDetails(row){
  const rows=getMWRows(row); if(!rows.length)return `<p class="hint">No linked multi-wavelength detections are present for this source in the current catalog.</p>`;
  const groups={}; rows.forEach(r=>{const k=wavelengthKey(r.wavelength);(groups[k]??=[]).push(r);});
  return `<div class="mw-detail-grid">${Object.entries(groups).map(([k,items])=>{const m=WAVELENGTH_META[k]||WAVELENGTH_META.other;return `<section class="mw-detail" style="border-left-color:${m.color}"><h3 style="color:${m.color}">${m.label}</h3>${items.map(x=>`<div class="mw-measurement"><strong>${escapeHtml(x.catalog||"Catalog")}</strong>${isPresent(x.band_or_frequency)?` · ${escapeHtml(x.band_or_frequency)}`:""}<br>${isPresent(x.flux_value)?`Flux: ${escapeHtml(x.flux_value)} ${escapeHtml(x.flux_unit||"")}${isPresent(x.flux_error)?` ± ${escapeHtml(x.flux_error)}`:""}`:"Flux not listed"}${isPresent(x.data_url)?`<br><a href="${escapeHtml(x.data_url)}" target="_blank" rel="noopener">Open data/catalog entry</a>`:""}</div>`).join("")}</section>`;}).join("")}</div>`;
}

function sourceCard(result){const r=result.row,sep=result.sep!==null?`${result.sep.toFixed(result.sep<10?2:1)}″`:"—";return `<article class="match-card"><div class="match-title"><button class="source-link" data-source-index="${result.index}">${escapeHtml(r.main_name||r.object_id)}</button><span class="match-sep">Separation: ${sep}</span></div>${mwBadges(r)}<div class="match-grid"><div><strong>Aliases</strong><br>${escapeHtml(r.alternative_names||"—")}</div><div><strong>Coordinates</strong><br>${escapeHtml(r.ra_deg)}, ${escapeHtml(r.dec_deg)}</div><div><strong>Redshift</strong><br>${escapeHtml(r.redshift||"—")}</div><div><strong>Class</strong><br>${escapeHtml(r.clagn_classification||r.optical_class||"—")}</div><div><strong>Transition</strong><br>${escapeHtml(r.transition_type||"—")}</div><div><strong>Reference</strong><br>${escapeHtml(r.reference||"—")}</div></div></article>`;}

async function resolveSourceName({silent=false}={}){
  const name=$("check-name").value.trim(),status=$("resolver-status");
  if(!name){status.textContent="";return false;}
  const local=searchCatalog(name,null,null,config.defaultSearchRadiusArcsec||5).filter(x=>x.nameScore>0);
  if(local.length){const r=local[0].row;$("check-ra").value=r.ra_deg||"";$("check-dec").value=r.dec_deg||"";status.className="field-status success-text";status.textContent=`Coordinates filled from catalog: ${r.main_name||r.object_id}`;return true;}
  if(!config.enableExternalNameResolver){status.textContent="Name not found locally; enter coordinates manually.";return false;}
  status.className="field-status";status.textContent="Resolving with CDS Sesame/SIMBAD…";
  try{
    const url=(config.sesameResolverUrl||"https://cds.unistra.fr/cgi-bin/nph-sesame/-oxp/SNV?")+encodeURIComponent(name);
    const response=await fetch(url,{headers:{Accept:"application/xml,text/xml"}}); if(!response.ok)throw new Error(`HTTP ${response.status}`);
    const xml=new DOMParser().parseFromString(await response.text(),"application/xml");
    const raNode=xml.querySelector("jradeg"),decNode=xml.querySelector("jdedeg");
    const ra=raNode?Number(raNode.textContent):NaN,dec=decNode?Number(decNode.textContent):NaN;
    if(!Number.isFinite(ra)||!Number.isFinite(dec))throw new Error("No coordinates returned");
    $("check-ra").value=ra.toFixed(8);$("check-dec").value=dec.toFixed(8);
    status.className="field-status success-text";status.textContent=`Resolved through CDS Sesame/SIMBAD: RA ${ra.toFixed(6)}, Dec ${dec.toFixed(6)}`;return true;
  }catch(error){status.className="field-status error-text";status.textContent="External name resolution was unavailable or returned no match. Enter coordinates manually, or open SIMBAD/NED using the source name.";if(!silent)console.warn(error);return false;}
}

async function runChecker(event){
  if(event)event.preventDefault();
  const name=$("check-name").value.trim(),radius=Number($("check-radius").value)||5,message=$("checker-message"),box=$("checker-results");box.innerHTML="";
  if(!name&&!$("check-ra").value.trim()&&!$("check-dec").value.trim()){message.className="status-box warning";message.textContent="Enter a source name, coordinates, or both.";return;}
  if(name&&!$("check-ra").value.trim()&&!$("check-dec").value.trim())await resolveSourceName({silent:true});
  const raText=$("check-ra").value.trim(),decText=$("check-dec").value.trim();let ra=null,dec=null;
  if(raText||decText){ra=parseRA(raText);dec=parseDec(decText);if(ra===null||dec===null){message.className="status-box error";message.textContent="Coordinates could not be parsed. Supply both RA and Dec in decimal degrees or sexagesimal form.";return;}}
  const matches=searchCatalog(name,ra,dec,radius);
  if(matches.length){message.className="status-box success";message.innerHTML=`<strong>${matches.length} possible match${matches.length===1?"":"es"} found.</strong> Review the entries before submitting.`;box.innerHTML=matches.map(sourceCard).join("")+submissionPrompt("Submit an update or additional information");}
  else{message.className="status-box info";message.innerHTML="<strong>No catalog match found.</strong> This does not guarantee the source is unpublished; literature validation is still required.";box.innerHTML=submissionPrompt("Submit this candidate");}
}
function submissionPrompt(label){const u=configuredFormUrl();return `<div class="submission-prompt"><p>You may continue to the curated submission form.</p>${u?`<a class="button-link primary-link" href="${escapeHtml(u)}" target="_blank" rel="noopener">${escapeHtml(label)}</a>`:`<span class="hint">Google Form is not configured yet.</span>`}</div>`;}
function bibcodeLinks(value){return String(value||"").split(";").map(v=>v.trim()).filter(Boolean).map(v=>`<a href="https://ui.adsabs.harvard.edu/abs/${encodeURIComponent(v)}/abstract" target="_blank" rel="noopener">${escapeHtml(v)}</a>`).join("; ");}
function externalSourceLinks(row){
  const rawName=row.main_name||row.object_id||"";
  const name=encodeURIComponent(rawName);
  const pos=`${row.ra_deg} ${row.dec_deg}`;
  const today=new Date().toISOString().slice(0,10);
  const visibilityUrl=
    `visibility.html?ra=${encodeURIComponent(row.ra_deg)}`+
    `&dec=${encodeURIComponent(row.dec_deg)}`+
    `&name=${name}`+
    `&date=${today}`;

  return `<div class="external-links">
    <a href="https://simbad.cfa.harvard.edu/simbad/sim-id?Ident=${name}" target="_blank" rel="noopener">SIMBAD</a>
    <a href="https://ned.ipac.caltech.edu/byname?objname=${name}" target="_blank" rel="noopener">NED</a>
    <a href="https://aladin.cds.unistra.fr/AladinLite/?target=${encodeURIComponent(pos)}&fov=0.05&survey=P%2FDSS2%2Fcolor" target="_blank" rel="noopener">Aladin</a>
    <a href="${visibilityUrl}" target="_blank" rel="noopener">Visibility plot</a>
  </div>`;
}
function validCoordinates(row){return Number.isFinite(Number(row.ra_deg))&&Number.isFinite(Number(row.dec_deg));}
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
function buildSourceDetail(index){
  if(sourceDetailCache.has(index))return sourceDetailCache.get(index);
  const row=catalogData[index]; if(!row)return "";
  const preferred=["main_name","alternative_names","ra_deg","dec_deg","ra_hms","dec_dms","redshift","optical_class","clagn_classification","transition_type","initial_spectral_type","final_spectral_type","changed_feature","n_optical_spectra","first_spectrum_date","last_spectrum_date","observed_with","reference","reference_bibcode","confirmation_status","duplicate_notes"];
  const resourceFields=["sdss_spectrum_url","desi_spectrum_url","6df_spectrum_url","6dfgs_spectrum_url","lamost_spectrum_url","2df_spectrum_url","2dfgrs_spectrum_url","gama_spectrum_url","eso_spectrum_url","ned_spectrum_url","spectrum_url","public_spectrum_url","spectrum_urls","public_spectrum_urls","other_spectrum_urls"];
  const fields=[...preferred,...Object.keys(row).filter(k=>!preferred.includes(k)&&!resourceFields.includes(k))];
  const rows=fields.filter(k=>isPresent(row[k])).map(k=>`<tr><th>${escapeHtml(k)}</th><td>${k.includes("bibcode")?bibcodeLinks(row[k]):escapeHtml(row[k])}</td></tr>`).join("");
  const html=`<div class="source-detail-top"><div class="source-detail-intro"><h2>${escapeHtml(row.main_name||row.object_id)}</h2><div class="source-action-row"><button class="secondary-button show-on-sky" data-source-index="${index}">Show on sky map</button><button class="secondary-button open-in-catalog" data-source-index="${index}">Open in catalog</button></div>${externalSourceLinks(row)}${mwBadges(row,false)}</div>${surveyCutout(row)}</div>${publicDataLinks(row)}<h3>Multi-wavelength information</h3>${mwDetails(row)}<h3>Catalog metadata</h3><table class="detail-table">${rows}</table>`;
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
function inferSorter(name){return ["ra","dec","redshift","n_","sep","yr","date","flux"].some(h=>name.toLowerCase().includes(h))?"number":"string";}
function buildColumns(fields){const priority=["object_id","main_name","alternative_names","ra_deg","dec_deg","redshift","optical_class","clagn_classification","transition_type","reference","reference_bibcode"];const ordered=[...priority.filter(c=>fields.includes(c)),...fields.filter(c=>!priority.includes(c))];return ordered.map(field=>({title:field,field,sorter:inferSorter(field),headerFilter:"input",width:["alternative_names","duplicate_notes","duplicate_references","duplicate_bibcodes","followup_reason"].includes(field)?300:undefined,formatter:field==="main_name"?cell=>{const r=cell.getRow().getData();return `<div class="main-name-cell"><button class="table-source-link" data-object-id="${escapeHtml(r.object_id)}">${escapeHtml(cell.getValue())}</button>${mwBadges(r)}</div>`;}:field.includes("bibcode")?cell=>bibcodeLinks(cell.getValue()):undefined}));}
function setupTable(data,fields){table=new Tabulator("#catalog-table",{data,columns:buildColumns(fields),layout:"fitDataStretch",height:"72vh",pagination:true,paginationSize:25,paginationSizeSelector:[10,25,50,100],movableColumns:true,clipboard:false,downloadReady:()=>false,placeholder:"No catalog rows found."});}

function renderStatistics(){
  const validZ=catalogData.map(r=>Number(r.redshift)).filter(Number.isFinite);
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
  const anyMW=catalogData.filter(r=>isTrue(r.radio_or_vlbi_or_lowfreq_detected_any)||isTrue(r.xray_detected_any)||isTrue(r.infrared_detected_any_with_AKARI)||isTrue(r.infrared_detected_any)||isTrue(r.uv_detected_any_best)||isTrue(r.detected_Fermi_4FGL_DR3_candidate)).length;
  $("summary-cards").innerHTML=[
    ["Catalog sources",catalogData.length],
    ["Spectroscopically confirmed",confirmed],
    ["Candidate / follow-up sample",candidates],
    ["Photometric candidates",statusCounts["Photometric candidates"]],
    ["Spectroscopic candidates",statusCounts["Spectroscopic candidates"]],
    ["With multi-wavelength data",anyMW]
  ].map(([a,b])=>`<div class="summary-card"><span>${a}</span><strong>${Number(b).toLocaleString()}</strong></div>`).join("");

  const plotConfig={responsive:true,displaylogo:false};
  const transparentLayout={paper_bgcolor:"rgba(0,0,0,0)",plot_bgcolor:"rgba(0,0,0,0)",font:{color:plotTextColor()}};
  const statusEntries=Object.entries(statusCounts).filter(([,v])=>v>0);
  Plotly.newPlot("candidate-status-chart",[{labels:statusEntries.map(x=>x[0]),values:statusEntries.map(x=>x[1]),type:"pie",hole:.48,textinfo:"value",texttemplate:"%{value:,}",textposition:"inside",insidetextorientation:"horizontal",hovertemplate:"%{label}: %{value:,}<extra></extra>",sort:false}],{...transparentLayout,title:"Confirmed sources and candidate evidence",margin:{t:55,r:165,b:20,l:20},showlegend:true,legend:{x:1.02,y:.5,xanchor:"left",yanchor:"middle",font:{size:11},bgcolor:"rgba(0,0,0,0)"},uniformtext:{minsize:10,mode:"hide"}},plotConfig);

  const wavelengthCounts={
    "Radio / VLBI":catalogData.filter(r=>isTrue(r.radio_or_vlbi_or_lowfreq_detected_any)||isTrue(r.radio_or_vlbi_detected_any)||isTrue(r.radio_detected_any)).length,
    "X-ray":catalogData.filter(r=>isTrue(r.xray_detected_any)||Number(r.n_xray_catalogs_detected)>0).length,
    "Infrared":catalogData.filter(r=>isTrue(r.infrared_detected_any_with_AKARI)||isTrue(r.infrared_detected_any)).length,
    "Ultraviolet":catalogData.filter(r=>isTrue(r.uv_detected_any_best)||isTrue(r.uv_detected_any_strong)).length,
    "Gamma-ray candidates":countField("detected_Fermi_4FGL_DR3_candidate")
  };
  Plotly.newPlot("wavelength-coverage-chart",[{x:Object.values(wavelengthCounts),y:Object.keys(wavelengthCounts),type:"bar",orientation:"h",text:Object.values(wavelengthCounts).map(v=>v.toLocaleString()),textposition:"auto",hovertemplate:"%{y}: %{x:,} sources<extra></extra>"}],{...transparentLayout,title:"Multi-wavelength coverage by regime",margin:{t:55,r:25,b:45,l:125},xaxis:{title:"Unique source count",rangemode:"tozero"},yaxis:{autorange:"reversed"}},plotConfig);

  const catalogFields=[
    ["AllWISE","detected_AllWISE"],["CatWISE2020","detected_CatWISE2020"],["2MASS PSC","detected_2MASS_PSC"],["GALEX","detected_GALEX_best"],
    ["VLASS","detected_VLASS"],["FIRST","detected_FIRST"],["NVSS","detected_NVSS"],["RACS","detected_RACS"],["SUMSS","detected_SUMSS"],["LoTSS","detected_LoTSS"],["RFC VLBI","detected_RFC"],["ALMA archive","alma_detected_archive"],
    ["ROSAT BSC","detected_ROSATBSC"],["ROSAT FSC","detected_ROSATFSC"],["ROSAT 2RXS","detected_ROSAT2RXS"],["eRASS1 main","detected_ERASSMAIN"],["eRASS1 supplementary","detected_ERASSSUPP"],["eRASS1 hard","detected_ERASSHARD"],["XMM-Newton DR13","detected_XMMDR13"],["Chandra CSC","detected_CHANDRA_CSC"],
    ["AKARI IRC","detected_AKARI_IRC"],["AKARI FIS","detected_AKARI_FIS"],["Fermi 4FGL-DR3 candidate","detected_Fermi_4FGL_DR3_candidate"]
  ];
  const catalogCounts=catalogFields.map(([name,field])=>[name,countField(field)]).filter(([,v])=>v>0).sort((a,b)=>a[1]-b[1]);
  Plotly.newPlot("catalog-coverage-chart",[{x:catalogCounts.map(x=>x[1]),y:catalogCounts.map(x=>x[0]),type:"bar",orientation:"h",text:catalogCounts.map(x=>x[1].toLocaleString()),textposition:"auto",hovertemplate:"%{y}: %{x:,} sources<extra></extra>"}],{...transparentLayout,title:"Source counts in individual public multi-wavelength catalogs",margin:{t:60,r:35,b:50,l:165},xaxis:{title:"Unique CLAGN source count",rangemode:"tozero"}},plotConfig);

  const zBins=30,zMin=Math.min(...validZ),zMax=Math.max(...validZ),zWidth=(zMax-zMin||1)/zBins,zCounts=Array(zBins).fill(0);validZ.forEach(z=>{const i=Math.min(zBins-1,Math.max(0,Math.floor((z-zMin)/zWidth)));zCounts[i]++;});const zEdges=Array.from({length:zBins+1},(_,i)=>zMin+i*zWidth),stepX=[],stepY=[];for(let i=0;i<zBins;i++){stepX.push(zEdges[i],zEdges[i+1]);stepY.push(zCounts[i],zCounts[i]);}
  Plotly.newPlot("redshift-hist",[{x:stepX,y:stepY,type:"scatter",mode:"lines",fill:"tozeroy",line:{shape:"hv",width:2},fillcolor:"rgba(126,87,194,.38)",hovertemplate:"z=%{x:.2f}<br>%{y:,} sources<extra></extra>"}],{...transparentLayout,title:"Redshift distribution",margin:{t:50,r:20,b:45,l:55},xaxis:{title:"Redshift",rangemode:"tozero"},yaxis:{title:"Number of sources",rangemode:"tozero"}},plotConfig);
  const counts={};catalogData.forEach(r=>{const k=r.clagn_classification||r.optical_class||"Unspecified";counts[k]=(counts[k]||0)+1;});
  const e=Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,12).reverse();
  Plotly.newPlot("class-bar",[{x:e.map(x=>x[1]),y:e.map(x=>x[0]),type:"bar",orientation:"h",text:e.map(x=>x[1].toLocaleString()),textposition:"auto",hovertemplate:"%{y}: %{x:,}<extra></extra>"}],{...transparentLayout,title:"Most common classifications",margin:{t:50,r:20,b:45,l:190},xaxis:{title:"Source count"}},plotConfig);
}
function renderSkyMap(colorField="redshift", selectedIndex=selectedSkyIndex){
  if (Number.isInteger(selectedIndex)) selectedSkyIndex = selectedIndex;
  selectedIndex = selectedSkyIndex;const indexedRows=catalogData.map((r,index)=>({row:r,index})).filter(x=>Number.isFinite(Number(x.row.ra_deg))&&Number.isFinite(Number(x.row.dec_deg)));const rows=indexedRows.map(x=>x.row),indices=indexedRows.map(x=>x.index),lon=rows.map(r=>Number(r.ra_deg)>180?Number(r.ra_deg)-360:Number(r.ra_deg)),lat=rows.map(r=>Number(r.dec_deg)),text=rows.map(r=>`<b>${escapeHtml(r.main_name||r.object_id)}</b><br>RA=${escapeHtml(r.ra_deg)}, Dec=${escapeHtml(r.dec_deg)}<br>z=${escapeHtml(r.redshift||"—")}<br>${escapeHtml(r.clagn_classification||r.optical_class||"")}<br><b>Click to open in catalog</b>`),values=rows.map(r=>r[colorField]),numeric=colorField==="redshift";const trace={type:"scattergeo",mode:"markers",showlegend:false,lon,lat,text,customdata:indices,hovertemplate:"%{text}<extra></extra>",marker:{size:indices.map(i=>i===selectedIndex?11:5),opacity:indices.map(i=>i===selectedIndex?1:.72),line:{width:indices.map(i=>i===selectedIndex?2:.2),color:"white"}}};if(numeric){trace.marker.color=values.map(v=>Number.isFinite(Number(v))?Number(v):null);trace.marker.colorscale="Viridis";trace.marker.colorbar={title:"Redshift"};trace.marker.showscale=true;}else{const cats=[...new Set(values.map(v=>isPresent(v)?String(v):"Unspecified"))],map=Object.fromEntries(cats.map((c,i)=>[c,i]));trace.marker.color=values.map(v=>map[isPresent(v)?String(v):"Unspecified"]);trace.marker.colorscale="Turbo";trace.marker.colorbar={title:colorField,tickvals:cats.map((_,i)=>i),ticktext:cats};trace.marker.showscale=true;}const traces=[trace];if(Number.isInteger(selectedIndex)){const selectedRow=catalogData[selectedIndex];if(selectedRow&&Number.isFinite(Number(selectedRow.ra_deg))&&Number.isFinite(Number(selectedRow.dec_deg))){const selectedLon=Number(selectedRow.ra_deg)>180?Number(selectedRow.ra_deg)-360:Number(selectedRow.ra_deg);traces.push({type:"scattergeo",mode:"markers",lon:[selectedLon],lat:[Number(selectedRow.dec_deg)],text:[`<b>${escapeHtml(selectedRow.main_name||selectedRow.object_id)}</b><br><b>Selected source</b><br>Click to open in catalog`],customdata:[selectedIndex],hovertemplate:"%{text}<extra></extra>",marker:{size:20,symbol:"circle-open",color:"#e53935",line:{color:"#e53935",width:4}},showlegend:false});}}const plot=$("all-sky-map");Plotly.newPlot(plot,traces,{showlegend:false,font:{color:plotTextColor()},paper_bgcolor:"rgba(0,0,0,0)",margin:{t:10,r:10,b:10,l:10},geo:{projection:{type:"mollweide"},showland:false,showocean:false,showlakes:false,showrivers:false,showcoastlines:false,showcountries:false,showsubunits:false,showframe:true,framecolor:"rgba(90,100,120,0.75)",bgcolor:"rgba(0,0,0,0)",lataxis:{showgrid:true,gridcolor:"rgba(120,130,150,0.28)"},lonaxis:{showgrid:true,gridcolor:"rgba(120,130,150,0.28)"}}},{responsive:true,displaylogo:false}).then(()=>{plot.removeAllListeners?.("plotly_click");plot.on("plotly_click",event=>{const index=Number(event.points?.[0]?.customdata);if(Number.isInteger(index)){selectedSkyIndex=index;openCatalogEntry(index,true);}});});}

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
    renderSkyMap($("map-color-field")?.value||"redshift",selectedSkyIndex);
    renderStatistics();
  }
}
function setupEvents(){
  applyTheme(currentTheme(),{rerender:false});
  document.querySelectorAll("[data-theme-option]").forEach(button=>button.addEventListener("click",()=>applyTheme(button.dataset.themeOption)));
  document.querySelectorAll(".tab").forEach(t=>t.addEventListener("click",()=>activateTab(t.dataset.tab)));
  $("checker-form").addEventListener("submit",runChecker);
  $("reset-checker").addEventListener("click",()=>{$("checker-form").reset();$("check-radius").value=config.defaultSearchRadiusArcsec||5;$("checker-message").innerHTML="";$("checker-results").innerHTML="";$("resolver-status").textContent="";});
  $("open-checker").addEventListener("click",()=>{activateTab("duplicate-checker");setTimeout(()=>$("check-name").focus(),50);});
  $("resolve-name").addEventListener("click",()=>resolveSourceName());
  $("check-name").addEventListener("input",()=>{clearTimeout(resolverTimer);$("resolver-status").textContent="";resolverTimer=setTimeout(()=>{if($("check-name").value.trim().length>=3)resolveSourceName({silent:true});},800);});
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
      `?select=*&offset=${offset}&limit=${pageSize}`;

    const response=await fetch(endpoint,{
      headers:{
        apikey:key,
        Authorization:`Bearer ${key}`,
        Accept:"application/json"
      }
    });

    if(!response.ok){
      let detail="";
      try{
        const payload=await response.json();
        detail=payload.message||payload.hint||payload.details||JSON.stringify(payload);
      }catch{
        detail=await response.text();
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
    if(page.length<pageSize) break;
    offset+=pageSize;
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
    renderSkyMap();
    renderStatistics();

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