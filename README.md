# CLAGN Database v1.0.0 — December 2026 catalog refresh

This is a **complete clean snapshot** of your supplied local Supabase
frontend archive, upgraded for the December 2026 catalog. Its six active
frontend files matched the published portal byte-for-byte before the update.
It retains the background image, Google Analytics tag, citation, existing
Google Form, submission template, public Supabase configuration and interface.
The database version remains v1.0.0. Old backup files, Git history and the
private data CSV are intentionally excluded.

Architecture: GitHub Pages serves the frontend; Supabase hosts the catalog
and, optionally, the NED resolver function. There is no need to create a new
GitHub repository or Supabase project.

## 1. Prepare the updated table in Supabase

Do not delete or rename the existing table. Open your existing project
(ixrljzqjugyopkgqbnvq), choose SQL Editor > New query, paste the **contents** of
setup/01_create_catalog.sql and click Run. This creates a new table,
public.catalog_v1_202612, with no public read or write access yet.
All CSV fields are text to preserve exact 64-bit Gaia identifiers, flags,
case-sensitive headers and decimal strings. object_id is the unique primary key.

In Table Editor, select catalog_v1_202612, then Insert > Import data from CSV.
Choose the original file you supplied:
CLAGN_catalog_1440_for_web_Gaia_DR4.csv
Do not commit this catalog to GitHub or copy it into the website folder.
Use the explicit SQL-created schema rather than allowing inference of Gaia IDs.

When import has finished, paste the contents of setup/02_validate_and_enable_read.sql
in SQL Editor and run. It checks 1,440 rows, 486 columns, 1,317 Gaia IDs and
310 accepted eRASS3 matches before granting read-only API access to anon and
authenticated. RLS remains enabled. Expected result:

| total_sources | accepted_xray | accepted_erass3 | new_xray | gaia_matches |
|---:|---:|---:|---:|---:|
| 1440 | 639 | 310 | 62 | 1317 |

If validation throws an error, STOP; do not change config.js or delete the live
table. Check import row count and errors. Do not repeat the CREATE statement
if the new table already exists. The old catalog is untouched.

## 2. Update a local copy of the Supabase website

Extract the ZIP to Downloads. Keep your original public website's Git
repository intact. The new snapshot already has the same project URL and
publishable key as your uploaded configuration and points to the new table:

```js
catalogTable: "catalog_v1_202612",
supabasePageSize: 250,
nedResolverProxyEnabled: false,
```

Never put a service_role or secret key in config.js.

Preview **from the extracted folder**, without replacing the old version:
```bash
cd "$HOME/Downloads/clagn-catalog-supabase-v1.0-202612"
python3 -m http.server 8010
```
Open http://localhost:8010/ and hard refresh (Cmd+Shift+R).
If the port is in use, stop the old local server first. This leaves your
personal static site on its existing port and the published website unchanged.
Do not open index.html with a file:// URL. Do not copy the full catalog CSV
into this folder.

## 3. Verify the updated interface before publishing

- Header: 1,440 sources · 486 catalog columns.
- Catalog: Prev, Next, direct page number, variable page size, filtered counts.
  Default 25 rows per page => 58 pages, last page 1,426–1,440.
  100 rows per page => 15 pages; "All" => 1 page.
- Columns menu: Core, X-ray, Gaia, radio, IR, UV/gamma and all 486 columns.
  Global search still searches all fields, even when columns are hidden.
- Open CLAGN_0001: its Gaia source ID should be 2545946215229450112 (exact).
  Source popups retain images, external archive links, spectra links and
  multiwavelength tags. Gaia and accepted eRASS3 have dedicated display; an
  unaccepted eRASS3 association is noted but does not count as a detection.
- Statistics: 989 spectroscopically confirmed; 451 candidates, of which 185
  spectroscopic, 180 photometric, 77 EVQ and 9 variable BEL candidates.
  1,355 IR, 918 GALEX best matches, 639 accepted X-ray, 190 radio/VLBI (including
  LoTSS), 9 candidate Fermi matches, 16 ALMA archive entries.
  eROSITA DR2: 510 in footprint; 324 preliminary associations including 310 accepted;
  62 new X-ray identifications; 359 combined DR1/DR2 eROSITA matches.
  Gaia: 1,317 counterpart IDs, 1,196 in gaia_source, 1,145 with parallax,
  290 unreliable-astrometry flags, 711 flagged for review.
- Interactive plots: eRASS3 flux vs redshift, Gaia proper motion, Gaia parallax
  significance vs offset, separation/status counts; click a scatter point to open
  its source.
- Sky map: continuous redshift, stepped categorical colorbars, exact MW coverage categories,
  Gaia separation class and eROSITA DR2 status. The red selection ring remains
  on color changes. Click a point to open the catalog entry.
- MW map uses exact coverage combinations: optical only 52; optical+IR 258;
  optical+IR+UV 398; optical+IR+UV+X 371; optical+IR+UV+X+radio/VLBI 78;
  complete including Fermi gamma-ray candidate 1; other combinations 282.
  Gamma-ray matches are candidates. ALMA archive entries are not treated as
  secure radio detections; Gaia astrometry is optical and not a separate band.
- Visibility: choose Rubin or any of the 23 additional locations; date reflects
  location's IANA timezone, local noon to local noon, daylight/twilight/night
  shading, target/Sun/Moon curves, 0–90 degree altitude and airmass axis.
  At South Pole station, use New Zealand/McMurdo station time.
- Duplicate checker: matching catalog names/aliases resolve locally first.
  Explicit Resolve name or Search catalog tries SIMBAD, NED's newer API,
  optional proxy, legacy NED lookup and a CDS NED-only mirror. Entering name
  alone auto-fills an exact local match; a failed external lookup does not
  guarantee that a source is absent from the catalog.

## 4. Optional NED Edge Function for cross-origin compatibility

NED's API may refuse browser cross-origin requests. The optional relay keeps
the request server-side (no database access, no secret key). The current
NED service is tried directly first. The direct service returned HTTP 503 in
our test environment; this does not establish a global NED outage. A relay
cannot fix an actual upstream outage.

In the existing Supabase project, go to Edge Functions > Deploy a new
function > Via Editor (or create a function in the dashboard editor).
Name the function `ned-resolver` and replace the editor code with the contents
of `supabase/functions/ned-resolver/index.ts`. Deploy it. Keep JWT verification
enabled; use the existing public publishable key only, as the frontend does.
Alternatively, if you have the Supabase CLI installed, from the extracted folder:
```bash
supabase login
supabase functions deploy ned-resolver --project-ref ixrljzqjugyopkgqbnvq
```
For local testing, after deployment, set `nedResolverProxyEnabled: true`
in the extracted snapshot's config.js. Refresh http://localhost:8010/ and
test the Duplicate checker on an extragalactic name not present in the
catalog (e.g., M31). Try an exact local CLAGN name as well; the local match
should resolve without external services. The proxy is attempted only if
the direct NED lookup did not work, so a successful SIMBAD lookup does not
test the proxy.

You can also check the relay directly in the browser DevTools Console of
localhost:8010 (read the code before running):
```js
fetch(window.CLAGN_CONFIG.supabaseUrl + "/functions/v1/ned-resolver?name=M31", {
  headers: {apikey: window.CLAGN_CONFIG.supabasePublishableKey}
}).then(async r => console.log(r.status, await r.text()));
```
A successful response contains a NED result with coordinates. If you get
401, 403, 429, 502 or a network failure, set the toggle back to false and
continue with local names, direct NED and manual coordinates. Do not add
privileged credentials to the browser or disable gateway security to fix it.
The core portal does not depend on this optional function.

The function accepts only the portal and localhost:8010 origins, one short
name per request, uses hard-coded HTTPS NED endpoints, short timeouts, a small
cache, and 24 upstream requests per minute per warm function instance.
It does not access the catalog. This is **not** a global rate limit, and
origin checks are not authentication. Monitor usage; disable the relay if
abused. A live NED outage cannot be fixed by the relay.

## 5. Publish the frontend

After all local checks pass, stop the server with Ctrl+C, and open Terminal
in your EXISTING repository (use the actual path on your machine). If unsure,
run `pwd`, `git status` and `git remote -v`. The remote should point to
Swayamtrupta/clagn-catalog-public. If your working tree has pending changes,
back them up/commit them before copying anything.

```bash
git status
git remote -v
git branch backup/pre-dec2026-refresh
NEW="$HOME/Downloads/clagn-catalog-supabase-v1.0-202612"
cp "$NEW"/{index.html,app.js,styles.css,visibility.html,visibility.js,visibility.css,config.js,.gitignore,README.md,SUPABASE_SIMPLE_SETUP.md,CHANGELOG.md} .
git add index.html app.js styles.css visibility.html visibility.js visibility.css config.js .gitignore README.md SUPABASE_SIMPLE_SETUP.md CHANGELOG.md
git diff --cached --stat
git commit -m "Refresh CLAGN v1.0 catalog: eROSITA, Gaia, visibility and sky maps"
git push origin main
```
The above assumes a clean working tree and the main publishing branch.
The existing background and submission template are identical and do not
need copying. Do not copy/replace .git, do not run git init, and do not
stage the original CSV or the local setup files. If you have changed
.gitignore since the uploaded archive, merge the additional exclusions rather
than replacing it. The snapshot contains the existing publishable key only;
it is designed to be public. Never commit secret keys.

Keep the existing Pages setting: Settings > Pages > Deploy from a branch >
main > /(root), assuming that's the current deployment configuration.
Wait for the GitHub Pages workflow to finish, then hard refresh:
https://swayamtrupta.github.io/clagn-catalog-public/

Verify the header and counts again. No live changes were made by this
package; the import, deployment and push are performed by you.

## Rollback

Keep the old table and local copy of the previous frontend. For immediate data
rollback, change config.js catalogTable back to its original value (typically
"catalog"). For full UI rollback, revert the corresponding Git commit.
Neither migration drops or modifies the original table.

## Data protection scope

There is no public CSV file and no bulk-export control. However, this simplified
v1.0 architecture uses a public read-only API and fetches the complete set in
the browser to support local search, map and statistics. A motivated visitor
can reconstruct it from paginated API responses. Read-only RLS prevents edits,
not reading. For stronger export restriction later, use server-side limited
queries, rate limiting and precomputed aggregates rather than fetching all rows.

## References and test scope

Observatory coordinates are approximate planning positions; see ING STARALT
(https://astro.ing.iac.es/staralt/) for the reference interface. Cross-checked
site parameters for Vidojevica (https://vidojevica.aob.rs/), CASLEO
(https://casleo.conicet.gov.ar/coordenadas-del-complejo-astronomico-el-leoncito/),
OPD (https://www.gov.br/lna/pt-br/composicao-1/coast/obs/opd/informacaoes/localizacao),
Metsähovi (https://www.aalto.fi/en/services/coordinates-of-metsahovi), Siding Spring
(https://rsaa.anu.edu.au/observatories/siding-spring-observatory), SAAO
(https://www.saao.ac.za/astronomers/sutherland/), IAO
(https://www.iiap.res.in/centers/iao/), ESO Paranal
(https://www.ls.eso.org/sci/facilities/paranal/site/paranal.html) and SAO
(https://www.sao.ru/Doc-en/Telescopes/bta/descrip.html).
NED API specification: https://ned.ipac.caltech.edu/Docs::API/
Legacy service documentation:
https://ned.ipac.caltech.edu/Documents/Guides/Interface/ObjectLookup
Astronomy Engine: https://github.com/cosinekitty/astronomy

Validated JavaScript syntax, catalog schema and counts against the actual CSV,
mocked multi-page REST loading and constructed Plotly traces for the survey
diagnostics / map, and executed visibility geometry for every site using
Astronomy Engine 2.1.19. Full visual browser rendering could not be completed
because the local Chromium executable is missing. No real Supabase write,
GitHub push, or successful live NED lookup was performed. The local deployment
check is required before pushing.
