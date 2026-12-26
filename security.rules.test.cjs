/* QC-001: run ONLY against disposable local emulators.
   From repository root, install test-only dependencies separately in a scratch
   checkout: npm install --no-save --package-lock=false firebase @firebase/rules-unit-testing firebase-tools
   npx firebase emulators:exec --project demo-iohs-qc-rules --only firestore,storage "node --test security.rules.test.cjs"
   Do not use any real project ID. No real user data or credentials.
*/
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

for (const name of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST']) {
  if (!/^(127\.0\.0\.1|localhost):[0-9]+$/.test(process.env[name] || '')) {
    throw new Error('Refusing to run without a local emulator: ' + name);
  }
}
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, collection, getDoc, getDocs, query, where, setDoc, updateDoc, deleteDoc } = require('firebase/firestore');
const { ref, uploadBytes, getMetadata, deleteObject } = require('firebase/storage');

test('UID membership, job isolation, protected configuration and evidence', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-iohs-qc-rules',
    firestore: { rules: fs.readFileSync(path.join(__dirname, 'firestore.rules'), 'utf8') },
    storage: { rules: fs.readFileSync(path.join(__dirname, 'storage.rules'), 'utf8') }
  });
  const owner = env.authenticatedContext('owner-uid', {email: 'owner@example.invalid'});
  const field = env.authenticatedContext('field-uid', {email: 'field@example.invalid'});
  const other = env.authenticatedContext('other-uid');
  const supervisor = env.authenticatedContext('supervisor-uid');
  const supervisor2 = env.authenticatedContext('supervisor2-uid');
  const unknown = env.authenticatedContext('unknown-uid', {email: 'owner@example.invalid'});
  const inactive = env.authenticatedContext('inactive-uid');
  const guest = env.unauthenticatedContext();
  const job = (ctx, id) => doc(ctx.firestore(), 'jobs', id);
  const member = (ctx, id) => doc(ctx.firestore(), 'staff', id);
  const media = (ctx, id, file = 'proof.jpg') => ref(ctx.storage(), 'jobs/' + id + '/step-1/' + file);
  const image = new Uint8Array([1, 2, 3, 4]);
  const imageMeta = {contentType: 'image/jpeg'};
  const makeJob = (assignedUids) => ({name: 'Synthetic job', assignedUids, state: {}, updatedAt: 1});
  try {
    await env.clearFirestore();
    await env.clearStorage();
    await env.withSecurityRulesDisabled(async (ctx) => {
      for (const [id, role, active] of [
        ['owner-uid','owner',true], ['field-uid','field',true],
        ['other-uid','field',true], ['inactive-uid','field',false], ['supervisor-uid','supervisor',true], ['supervisor2-uid','supervisor',true]
      ]) await setDoc(member(ctx,id), {role,active});
      await setDoc(job(ctx,'assigned'), makeJob(['field-uid','inactive-uid']));
      await setDoc(job(ctx,'other'), makeJob(['other-uid']));
      await setDoc(doc(ctx.firestore(),'templates','bath'), {name:'Bathroom'});
      await setDoc(doc(ctx.firestore(),'config','settings'), {companyName:'Synthetic'});
      await uploadBytes(media(ctx,'other'), image, imageMeta);
    });

    // Reads and queries: Firestore rules do not filter an unscoped query.
    await assertSucceeds(getDocs(collection(owner.firestore(),'jobs')));
    await assertSucceeds(getDocs(query(collection(field.firestore(),'jobs'), where('assignedUids','array-contains','field-uid'))));
    await assertFails(getDocs(collection(field.firestore(),'jobs')));
    await assertSucceeds(getDoc(job(field,'assigned')));
    await assertFails(getDoc(job(field,'other')));
    await assertFails(getDoc(job(unknown,'assigned')));
    await assertFails(getDoc(job(inactive,'assigned')));
    await assertFails(getDoc(job(guest,'assigned')));
    await assertSucceeds(getDoc(member(field,'field-uid')));
    await assertFails(getDoc(member(field,'owner-uid')));
    await assertFails(setDoc(member(field,'field-uid'),{role:'owner',active:true}));
    await assertFails(setDoc(member(owner,'unknown-uid'),{role:'owner',active:true}));

    // Job and config writes: only the owner can alter assignments or schedules.
    await assertSucceeds(setDoc(job(owner,'new'),makeJob(['field-uid'])));
    await assertFails(setDoc(job(owner,'missing-assignment'),{name:'Invalid'}));
    await assertFails(setDoc(job(field,'new-field-job'),makeJob(['field-uid'])));
    await assertSucceeds(updateDoc(job(field,'assigned'),{'state.step-1':{done:true},updatedAt:2}));
    await assertFails(updateDoc(job(field,'assigned'),{assignedUids:['field-uid','other-uid']}));
    await assertFails(updateDoc(job(field,'assigned'),{status:'done'}));
    await assertFails(updateDoc(job(field,'assigned'),{state:'invalid',updatedAt:3}));
    await assertFails(updateDoc(job(field,'other'),{state:{},updatedAt:2}));
    await assertFails(deleteDoc(job(field,'assigned')));
    await assertSucceeds(getDoc(doc(field.firestore(),'templates','bath')));
    await assertFails(setDoc(doc(field.firestore(),'templates','bad'),{name:'No'}));
    await assertSucceeds(setDoc(doc(owner.firestore(),'templates','good'),{name:'Yes'}));
    await assertSucceeds(getDoc(doc(field.firestore(),'config','settings')));
    await assertFails(updateDoc(doc(field.firestore(),'config','settings'),{companyName:'No'}));
    await assertSucceeds(updateDoc(doc(owner.firestore(),'config','settings'),{companyName:'Yes'}));

    // Supervisor: self-assigned creation, scoped read/query and edits; no admin escalation.
    await assertSucceeds(setDoc(job(supervisor,'supervised'),makeJob(['supervisor-uid'])));
    await assertFails(setDoc(job(supervisor,'no-self'),makeJob(['field-uid'])));
    await assertFails(setDoc(job(supervisor,'bad-role'),makeJob(['supervisor-uid','owner-uid'])));
    await assertSucceeds(getDocs(query(collection(supervisor.firestore(),'jobs'),where('assignedUids','array-contains','supervisor-uid'))));
    await assertFails(getDocs(collection(supervisor.firestore(),'jobs')));
    await assertFails(getDoc(job(supervisor,'other')));
    await assertSucceeds(updateDoc(job(supervisor,'supervised'),{name:'New name',startDate:'2027-01-01'}));
    await assertSucceeds(updateDoc(job(supervisor,'supervised'),{assignedUids:['supervisor-uid','field-uid']}));
    await assertFails(updateDoc(job(supervisor,'supervised'),{assignedUids:['field-uid']}));
    await assertFails(updateDoc(job(supervisor,'supervised'),{assignedUids:['supervisor-uid','inactive-uid']}));
    await assertFails(updateDoc(job(supervisor,'supervised'),{assignedUids:['supervisor-uid','supervisor2-uid']}));
    await assertFails(updateDoc(job(supervisor,'other'),{name:'No'}));
    await assertFails(deleteDoc(job(supervisor,'supervised')));
    await assertFails(setDoc(member(supervisor,'supervisor-uid'),{role:'owner',active:true}));
    await assertFails(getDoc(member(supervisor,'owner-uid')));
    await assertSucceeds(getDocs(query(collection(supervisor.firestore(),'staff'),where('role','==','field'),where('active','==',true))));
    await assertFails(getDocs(collection(supervisor.firestore(),'staff')));
    await assertFails(updateDoc(doc(supervisor.firestore(),'config','settings'),{companyName:'No'}));
    await assertFails(setDoc(doc(supervisor.firestore(),'templates','no'),{name:'No'}));
    await assertSucceeds(uploadBytes(media(supervisor,'supervised'),image,imageMeta));
    await assertSucceeds(getMetadata(media(supervisor,'supervised')));
    await assertFails(getMetadata(media(supervisor,'other')));
    await assertSucceeds(updateDoc(job(owner,'supervised'),{assignedUids:['supervisor-uid','supervisor2-uid']}));
    await assertFails(updateDoc(job(supervisor,'supervised'),{assignedUids:['supervisor-uid','field-uid']}));
    await assertSucceeds(updateDoc(job(supervisor,'supervised'),{name:'Still assigned'}));

    // Storage follows job access and forbids overwriting existing evidence.
    await assertSucceeds(uploadBytes(media(field,'assigned'),image,imageMeta));
    await assertSucceeds(getMetadata(media(field,'assigned')));
    await assertSucceeds(getMetadata(media(owner,'assigned')));
    await assertFails(getMetadata(media(field,'other')));
    await assertFails(getMetadata(media(unknown,'assigned')));
    await assertFails(getMetadata(media(guest,'assigned')));
    await assertFails(uploadBytes(media(field,'other','new.jpg'),image,imageMeta));
    await assertFails(uploadBytes(media(field,'missing'),image,imageMeta));
    await assertFails(uploadBytes(media(owner,'missing'),image,imageMeta));
    await assertFails(uploadBytes(media(field,'assigned','invalid.txt'),image,{contentType:'text/plain'}));
    await assertFails(uploadBytes(media(field,'assigned'),image,imageMeta));
    await assertFails(deleteObject(media(owner,'assigned')));

    // Explicit revocation applies to both services without changing sign-in.
    await env.withSecurityRulesDisabled(ctx => updateDoc(member(ctx,'field-uid'),{active:false}));
    await assertFails(getDoc(job(field,'assigned')));
    await assertFails(getMetadata(media(field,'assigned')));
    await assertSucceeds(deleteDoc(job(owner,'new')));
  } finally {
    await env.cleanup();
  }
});
