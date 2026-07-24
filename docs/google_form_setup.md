# Google Form setup for CL-AGN submissions

Create a new Google Form titled **Changing-Look AGN Catalog Submission**.

## Recommended sections

### 1. Submission type
- Single source submission
- Update to an existing catalog source
- CSV source-list upload

### 2. Submitter information
- Name (required)
- Email (required)
- Institution / collaboration
- Consent to be contacted about validation

### 3. Single-source information
- Main source name (required for single-source submissions)
- Alternative names
- Right ascension
- Declination
- Coordinate format: decimal degrees / sexagesimal
- Coordinate reference or resolver
- Spectroscopic redshift
- Redshift reference
- Optical class
- CLAGN confirmation status
- Transition type: turn-on / turn-off / recurrent / partial / uncertain / other
- Initial spectral type
- Final spectral type
- Changed feature(s)
- Observation epoch(s)
- Observatory
- Instrument
- Number of optical spectra
- Discovery or confirmation reference
- ADS bibcode / DOI / arXiv identifier
- Spectrum access URL
- Multi-wavelength data availability
- Notes

### 4. Source-list upload
Enable **File upload** and accept `.csv` files. Point users to `data/clagn_submission_template.csv`. Google Forms file uploads require respondents to sign in to a Google account.

### 5. Validation declaration
- I checked the online duplicate checker.
- I confirm that the submitted coordinates and references are accurate to the best of my knowledge.

## Embed the form
In Google Forms select **Send → Embed HTML**, copy the URL inside the iframe `src`, then update `googleFormUrl` in `config.js`.
