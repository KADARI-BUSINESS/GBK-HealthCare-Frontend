import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePrescriptionVersions, prescriptionVersionLabel, canSignDraft } from '../src/api/prescriptionVersions.ts';

const make = (id, revision, status, parent = null, extras = {}) => ({
  id, patientVisitId: 44, doctorId: 9, revision, status, supersedesPrescriptionId: parent,
  signedAt: status === 'SIGNED' ? '2026-12-17T12:00:00' : null,
  discardToken: status === 'DRAFT' ? 'a'.repeat(64) : null, items: [], ...extras,
});
const first = make(8, 1, 'SIGNED');
const draft = make(9, 2, 'DRAFT', 8);
const discarded = make(9, 2, 'DISCARDED', 8);
const replacement = make(10, 3, 'SIGNED', 8);
test('empty and discarded-only history has no current version', () => {
  assert.deepEqual(resolvePrescriptionVersions([]), {current: undefined, ambiguous: false});
  assert.equal(resolvePrescriptionVersions([discarded]).current, undefined);
});
test('draft and discarded replacements preserve current', () => {
  assert.equal(resolvePrescriptionVersions([first, draft]).current.id, 8);
  assert.equal(resolvePrescriptionVersions([discarded, first]).current.id, 8);
  assert.equal(canSignDraft(draft, [first, draft]), true);
  assert.equal(prescriptionVersionLabel(first, [first, draft]), 'CURRENT SIGNED');
});
test('signed replacement advances current, allows skipped discarded revision', () => {
  const history = [replacement, discarded, first];
  assert.equal(resolvePrescriptionVersions(history).current.id, 10);
  assert.equal(prescriptionVersionLabel(first, history), 'SUPERSEDED');
  assert.equal(prescriptionVersionLabel(replacement, history), 'CURRENT SIGNED');
  assert.equal(prescriptionVersionLabel(discarded, history), 'DISCARDED');
});
test('legacy independent, forked, missing-parent histories cannot be resolved', () => {
  const root = make(11, 4, 'SIGNED');
  const fork = make(12, 5, 'SIGNED', 8);
  const missing = make(13, 6, 'SIGNED', 999);
  for (const history of [[first, root], [first, replacement, fork], [missing]]) {
    assert.equal(resolvePrescriptionVersions(history).ambiguous, true);
    assert.equal(resolvePrescriptionVersions(history).current, undefined);
    assert.equal(prescriptionVersionLabel(history[0], history), 'SIGNED · CURRENT UNVERIFIED');
  }
});
test('signed history cannot cross visit or doctor', () => {
  assert.equal(resolvePrescriptionVersions([first, {...replacement, doctorId: 10}]).ambiguous, true);
  assert.equal(resolvePrescriptionVersions([first, {...replacement, patientVisitId: 45}]).ambiguous, true);
});
test('stale base, no token, duplicate drafts and invalid revision block signing', () => {
  const stale = make(11, 4, 'DRAFT', 8);
  assert.equal(canSignDraft(stale, [first, replacement, stale]), false);
  const noBase = make(11, 4, 'DRAFT');
  assert.equal(canSignDraft(noBase, [first, noBase]), false);
  assert.equal(canSignDraft({...draft, discardToken: null}, [first, {...draft, discardToken: null}]), false);
  assert.equal(canSignDraft(draft, [first, draft, stale]), false);
  assert.equal(canSignDraft({...draft, revision: 1}, [first, {...draft, revision: 1}]), false);
});
test('first prescription and next valid replacement are signable', () => {
  const initial = make(15, 3, 'DRAFT');
  assert.equal(canSignDraft(initial, [initial]), true);
  const next = make(16, 4, 'DRAFT', 10);
  assert.equal(canSignDraft(next, [first, replacement, next]), true);
});
