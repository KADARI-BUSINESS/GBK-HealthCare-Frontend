import test from 'node:test';
import assert from 'node:assert/strict';
import { prescriptionWorkspaceActions as get, draftMatches, changeMedicine, prescriptionReviewRecords } from '../src/api/prescriptionWorkspace.ts';

const initial = { loaded:true, canOrder:true, ambiguous:false, hasCurrent:false,
  draftCount:0, validDraft:false, drawerOpen:false, busy:false, itemCount:0, consultationSigned:false };
const state = changes => get({...initial,...changes});
const saved = {draftCount:1, validDraft:true, itemCount:2};
const current = {hasCurrent:true};
test('new visit has only medicine entry and no separate signature action', () => {
  const a=state({});
  assert.equal(a.showEditor,true); assert.equal(a.canAdd,true);
  assert.equal(a.showUpdate,false); assert.equal(a.showSign,false);
});
test('saved medicines are immediately editable; normal consultation signs at review', () => {
  const a=state(saved);
  assert.equal(a.canEdit,true); assert.equal(a.canAdd,true); assert.equal(a.showSign,false);
});
test('signed prescription is read-only and allows an explicit update', () => {
  const a=state(current);
  assert.equal(a.showEditor,false); assert.equal(a.canEdit,false); assert.equal(a.showUpdate,true);
});
test('replacement allows editing one draft, no second replacement; signing after consultation is explicit', () => {
  const a=state({...current,...saved,consultationSigned:true});
  assert.equal(a.showEditor,true); assert.equal(a.canEdit,true); assert.equal(a.showUpdate,false); assert.equal(a.showSign,true);
});
test('busy and open medicine entry disable conflicting actions', () => {
  for (const mode of [{busy:true},{drawerOpen:true}]) {
    const a=state({...current,...saved,consultationSigned:true,...mode});
    assert.equal(a.showEdits,true); assert.equal(a.canEdit,false); assert.equal(a.canAdd,false);
    assert.equal(a.showUpdate,false); assert.equal(a.showSign,false);
  }
});
test('unverified, unauthorized, invalid or ambiguous records cannot be changed', () => {
  for (const mode of [{loaded:false},{canOrder:false},{ambiguous:true},{validDraft:false},{draftCount:2}]) {
    const a=state({...current,...saved,consultationSigned:true,...mode});
    assert.equal(a.canEdit,false); assert.equal(a.showUpdate,false); assert.equal(a.showSign,false);
  }
});
test('30 medicine limit permits edits but no extra medicine', () => {
  const a=state({...saved,itemCount:30});
  assert.equal(a.canEdit,true); assert.equal(a.canAdd,false);
});
test('editor token must match the exact unsigned record', () => {
  const base={id:7,status:'DRAFT',patientVisitId:9,doctorId:1,discardToken:'token'};
  assert.equal(draftMatches(base,{...base}),true);
  for (const change of [{id:8},{status:'SIGNED'},{status:'DISCARDED'},{doctorId:2},{patientVisitId:8},{discardToken:'new'},{discardToken:null}])
    assert.equal(draftMatches(base,{...base,...change}),false);
  assert.equal(draftMatches({...base,discardToken:null},{...base,discardToken:null}),false);
});
test('adding and editing a medicine preserve the other rows and never mutate the snapshot', () => {
  const one={medicineName:'Synthetic A'}, two={medicineName:'Synthetic B'}, updated={medicineName:'Synthetic C'};
  const rows=[one];
  assert.deepEqual(changeMedicine(rows,null,two),[one,two]);
  assert.deepEqual(changeMedicine([one,two],0,updated),[updated,two]);
  assert.deepEqual(rows,[one]);
  for (const index of [-1,1,0.5]) assert.equal(changeMedicine(rows,index,two),null);
  assert.equal(changeMedicine(Array(30).fill(one),null,two),null);
});
test('review includes only the draft or current prescription while retaining full snapshot', () => {
  const v1={id:1,status:'SIGNED'},v2={id:2,status:'SIGNED'},draft={id:3,status:'DRAFT'};
  const full=[v1,v2,draft];
  assert.deepEqual(prescriptionReviewRecords(full,v2,false),[draft]);
  assert.deepEqual(prescriptionReviewRecords([v1,v2],v2,false),[v2]);
  assert.deepEqual(prescriptionReviewRecords([],undefined,false),[]);
  assert.equal(prescriptionReviewRecords(undefined,undefined,false),undefined);
  assert.deepEqual(prescriptionReviewRecords(full,undefined,true),full);
  assert.deepEqual(full,[v1,v2,draft]);
});
