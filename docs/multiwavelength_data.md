# Multi-wavelength companion table

The website reads `data/multiwavelength.csv` and joins it to `data/catalog.csv` using either `object_id` or `main_name`.

Required/recommended columns:

- `object_id`
- `main_name`
- `wavelength` — e.g. Radio, X-ray, UV, Optical, NIR, MIR, FIR, Gamma-ray
- `catalog` — e.g. VLASS, FIRST, ROSAT, eRASS1, XMM, GALEX, WISE
- `band_or_frequency`
- `flux_value`
- `flux_error`
- `flux_unit`
- `detection_flag`
- `data_url`
- `reference`
- `notes`

Use one row per source/catalog measurement. Multiple rows for one source are supported. The source-name cell displays wavelength badges; clicking the source opens the complete measurements and links.

The distributed file is header-only because the current supplied 47-column optical catalog does not contain the earlier per-source multi-wavelength measurements. Copy the real measurements into this companion file without changing its filename.
