# Changing-Look AGN Catalog — simple Supabase edition

A GitHub Pages-compatible CLAGN catalog interface backed by Supabase.

The original functionality is retained:

- searchable and filterable catalog;
- source-detail pop-ups;
- optical cutout and interactive viewer links;
- public spectrum/archive links;
- organized multi-wavelength tags and measurements;
- duplicate checker;
- interactive sky map;
- catalog statistics;
- light and dark themes;
- community submission interface.

The public repository does **not** include the full catalog or multi-wavelength CSV
files. Data are read from Supabase using a public, read-only RLS policy.

Start with [`SUPABASE_SIMPLE_SETUP.md`](SUPABASE_SIMPLE_SETUP.md).

## Local preview

Use port 8010 so the private static version can continue running on port 8000:

```bash
python3 -m http.server 8010
```

Open `http://localhost:8010`.
