import test from 'node:test';
import assert from 'node:assert/strict';
import { isWorkflowToken, requireNotesToken, verifyConsultationReview, readVisitFollowUps, nextFollowUpState } from '../src/api/clinicalWorkflow.ts';

const token = 'a'.repeat(64), newToken = 'b'.repeat(64);
const review = {queueEntryId: 7, patientVisitId: 71, notesToken: token, reviewToken: newToken, prescriptions: [], investigations: [], referrals: []};
test('valid review retains the original editor base token and complete snapshot', () => {
  assert.equal(verifyConsultationReview(review, 7, 71, token), review);
  assert.equal(isWorkflowToken(token), true);
});
test('missing, malformed and old client notes tokens cannot authorize saves', () => {
  for (const bad of [null, undefined, '', 'A'.repeat(64), 'bad', 123]) {
    assert.equal(isWorkflowToken(bad), false);
    assert.throws(() => requireNotesToken(bad));
  }
});
test('fresh server review cannot silently upgrade a stale editor token', () => {
  assert.throws(() => verifyConsultationReview({...review,notesToken:newToken},7,71,token), /changed/);
});
test('cross-visit, unavailable and unverified review orders are blocked', () => {
  for(const payload of [null,{...review,queueEntryId:8},{...review,patientVisitId:72},{...review,reviewToken:null},{...review,referrals:null},{...review,prescriptions:[{patientVisitId:72}]}]) {
    assert.throws(() => verifyConsultationReview(payload,7,71,token));
  }
});
const followUp = {id:100,visitId:71,patientId:4,followUpDate:'2026-12-24',followUpNotes:'Synthetic',status:'SCHEDULED'};
test('reopening a signed visit restores the existing appointment', () => {
  assert.deepEqual(nextFollowUpState(readVisitFollowUps([followUp],71,4)),{scheduled:followUp,blocked:''});
});
test('ambiguous, linked, or completed appointment states prevent a duplicate plan', () => {
  for(const rows of [[followUp,{...followUp,id:101}],[{...followUp,status:'IN_PROGRESS'}],[{...followUp,checkedInVisitId:72}],[{...followUp,status:'COMPLETED'}]]) {
    const state=nextFollowUpState(readVisitFollowUps(rows,71,4)); assert.equal(state.scheduled,null); assert.ok(state.blocked);
  }
});
test('no active scheduled follow-up permits planning after cancellation or missed appointment', () => {
  for(const rows of [[],[{...followUp,status:'CANCELLED'}],[{...followUp,status:'MISSED'}]]) assert.deepEqual(nextFollowUpState(readVisitFollowUps(rows,71,4)),{scheduled:null,blocked:''});
});
test('wrong patient or visit, unknown state and invalid date fail closed', () => {
  for(const payload of [null,{},[{...followUp,patientId:5}],[{...followUp,visitId:72}],[{...followUp,status:'UNKNOWN'}],[{...followUp,followUpDate:null}],[{...followUp,followUpDate:"2026-02-30"}]]) assert.throws(()=>readVisitFollowUps(payload,71,4));
});
