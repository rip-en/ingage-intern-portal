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
  // Your developer can add another adapter in portal-runtime.js.
  dataBackend: 'local',

  // Only needed when dataBackend is 'firestore'. From Firebase console > Project settings.
  firebase: {
    apiKey: '',
    authDomain: '',
    projectId: '',
    appId: '',
  },

  // Kola chat endpoint (see api/kola.js). Set to false to hide the chat.
  kolaEndpoint: false,
};

