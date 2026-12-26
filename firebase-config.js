/* Inside Out — connection settings.
   Leave "firebase" empty to run in local mode (everything stays on one device).
   To share jobs between phones, paste the web config from the Firebase console
   (Project settings > Your apps > Web app). These values are not secret; the
   database rules in firestore.rules and storage.rules are what protect the data.
   ownerEmails: sign-ins with these emails get the owner (tracking) view.
   Everyone else who signs in gets the field view. */
globalThis.IO_CONFIG = {
  // Enable only after scoped activity functions and notices are verified in production.
  activityTrackingEnabled: false,
  activityPushEnabled: false, // independent rollout gate
  firebase: {
    apiKey: 'AIzaSyCUVlc2v5rnAKCbRUKhd36W_x3mtqulcsU',
    authDomain: 'inside-out-qc.firebaseapp.com',
    projectId: 'inside-out-qc',
    storageBucket: 'inside-out-qc.firebasestorage.app',
    messagingSenderId: '74410294777',
    appId: '1:74410294777:web:5c66de6fda014be12d9128'
  },
  ownerEmails: [
    'derek@insideouths.com'
  ]
};
