window.CLAGN_CONFIG = {
  googleFormUrl:
    "https://docs.google.com/forms/d/10WBpqMC8fph1P43L4jTu86iP4X-0YDoAGkPdIZXw4Lo/viewform?embedded=true",

  // Supabase browser configuration.
  // Use only the public publishable key.
  supabaseUrl:
    "https://ixrljzqjugyopkgqbnvq.supabase.co",

  supabasePublishableKey:
    "sb_publishable_ZZD0SR3jkKwntDkOkUIKDw_aMQI7Stn",

  catalogTable: "catalog_v1_202612",

  // Enable only after the optional NED relay has been deployed and tested.
  nedResolverProxyEnabled: true,

  // The loader requests additional pages automatically.
  supabasePageSize: 250,

  siteTitle:
    "Changing-Look AGN Catalog",

  subtitle:
    "A community database for duplicate checking, source exploration, and curated CL-AGN submissions.",

  defaultSearchRadiusArcsec: 5,
  maxDuplicateResults: 20,

  enableExternalNameResolver: true,

  sesameResolverUrl:
    "https://cds.unistra.fr/cgi-bin/nph-sesame/-oxp/SNV?"
};