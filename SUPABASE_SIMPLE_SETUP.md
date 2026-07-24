# Simple Supabase deployment

This release preserves the original catalog table, duplicate checker, source pop-ups,
interactive sky map, statistics, public spectrum links, multi-wavelength tags, themes,
and community-submission interface.

The only major change is the data source:

- the public site no longer ships `data/catalog.csv` or `data/multiwavelength.csv`;
- the browser reads the `catalog` and `multiwavelength` tables from Supabase;
- anonymous visitors have read-only access;
- there is no catalog-download button or public CSV file in the GitHub repository.

## Important limitation

This is intentionally the simple interim architecture. Because a public browser must
be able to read the Supabase rows, a technically determined user can inspect the
network requests and reconstruct the data. Removing the CSV and download controls
prevents convenient direct downloads, but it is not equivalent to a protected,
rate-limited API. The later Edge Function/Cloudflare architecture is still the
appropriate long-term solution.

## 1. Keep the static version separately

Keep your current static website in its own folder, for example:

```bash
mv clagn-catalog clagn-catalog-static
```

Run the private static version on port 8000:

```bash
cd clagn-catalog-static
python3 -m http.server 8000
```

Open:

```text
http://localhost:8000
```

## 2. Create a separate Supabase working folder

Extract this ZIP and rename the folder:

```bash
mv clagn-catalog-supabase-simple clagn-catalog-supabase
cd clagn-catalog-supabase
```

Run the Supabase version on a different port:

```bash
python3 -m http.server 8010
```

Open:

```text
http://localhost:8010
```

## 3. Import the catalog into Supabase

Use the original CSV files from your private static folder. Do not copy them into
this public GitHub project.

In the Supabase Dashboard for project `ixrljzqjugyopkgqbnvq`:

1. Open **Table Editor**.
2. Choose **New table** or **Import data from CSV**.
3. Import the private `data/catalog.csv` as a table named exactly `catalog`.
4. Import the private `data/multiwavelength.csv` as a table named exactly
   `multiwavelength`.
5. Confirm that the first row was interpreted as column headers.
6. Do not enable anonymous write policies.

If Supabase asks for a primary key, add an automatically generated identity column
named `id`. The website ignores extra columns, although `id` will appear in the
table unless hidden in the existing column configuration.

## 4. Apply read-only access

Open **SQL Editor** in Supabase and run:

```text
supabase/setup.sql
```

This enables Row Level Security, grants anonymous `SELECT`, and denies anonymous
insert, update, and delete operations.

## 5. Add the publishable key

In Supabase, open **Project Settings → API Keys** (or the project's **Connect**
dialog) and copy the key beginning with:

```text
sb_publishable_
```

Open `config.js` and replace:

```javascript
supabasePublishableKey: "PASTE_YOUR_SB_PUBLISHABLE_KEY_HERE",
```

with your publishable key.

Never place an `sb_secret_...`, `service_role`, database password, or JWT secret in
this repository.

## 6. Test locally on port 8010

Restart the server if necessary:

```bash
python3 -m http.server 8010
```

Then open:

```text
http://localhost:8010
```

In Developer Tools → Network, reload the page. You should see requests such as:

```text
https://ixrljzqjugyopkgqbnvq.supabase.co/rest/v1/catalog
https://ixrljzqjugyopkgqbnvq.supabase.co/rest/v1/multiwavelength
```

You should not see:

```text
data/catalog.csv
data/multiwavelength.csv
```

Verify all original functions:

- catalog search and column filters;
- source pop-up and public spectrum links;
- multi-wavelength tags;
- duplicate checker;
- interactive sky map;
- statistics;
- light/dark themes;
- submission form.

## 7. Put this version on GitHub

A clean approach is to use a separate branch while retaining the static release:

```bash
git checkout -b supabase-simple
```

Copy the contents of this package into the repository, then run:

```bash
git add .
git commit -m "Add simple Supabase-backed public catalog"
git push -u origin supabase-simple
```

Review the branch on GitHub before publishing it.

To make this the GitHub Pages version, either merge it into `main`:

```bash
git checkout main
git merge supabase-simple
git push origin main
```

or configure **Settings → Pages** to deploy from `supabase-simple` while testing.

The expected public URL is:

```text
https://swayamtrupta.github.io/clagn-catalog/
```

## 8. Confirm the public deployment

After GitHub Pages finishes deploying:

1. Open the public URL with a cache-busting query:
   `https://swayamtrupta.github.io/clagn-catalog/?v=supabase-simple`
2. Perform a hard reload.
3. In Network, confirm requests go to `supabase.co/rest/v1/`.
4. Confirm no catalog CSV exists at:
   `https://swayamtrupta.github.io/clagn-catalog/data/catalog.csv`

A 404 for that CSV is expected and desired.
