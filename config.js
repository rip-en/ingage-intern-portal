// INGAGE Intern Portal settings. Fill these in before deploying.
window.PORTAL_CONFIG = {
  // From the Clerk dashboard > API keys. Turn on Google, Email and Discord under
  // User & Authentication > SSO connections / Email.
  clerkPublishableKey: 'pk_test_ZGVjaWRpbmctbWlubm93LTUxOTEuY2xlcmsuYWNjb3VudHMuZGV2JA',

  // Whoever signs in with one of these emails is the portal owner (full admin,
  // approves access requests, can make other admins).
  ownerEmails: ['ingagewithzenith@gmail.com', 'ebnazmul06@gmail.com'],

  // Where the data is stored:
  //   'local'     = this browser only, for trying it out (nothing is shared between people)
  //   'firestore' = Firebase Firestore (fill in firebase below)
  //   'supabase'  = Supabase Postgres (fill in supabase below; Clerk third-party auth required)
  dataBackend: 'supabase',

  // Only needed when dataBackend is 'firestore'. From Firebase console > Project settings.
  firebase: {
    apiKey: '',
    authDomain: '',
    projectId: '',
    appId: '',
  },

  // Only needed when dataBackend is 'supabase'.
  supabase: {
    url: 'https://cxirohonyuudtkjogger.supabase.co',
    publishableKey: 'sb_publishable_RpbY93CvwkC9QLibQ6SVXQ_2MCLPeMR',
    // Same-origin Vercel API that verifies Clerk and proxies to Supabase.
    functionUrl: '/api/portal-db',
  },

  // Kola chat endpoint (see api/kola.js). Set to false to hide the chat.
  kolaEndpoint: false,
};
