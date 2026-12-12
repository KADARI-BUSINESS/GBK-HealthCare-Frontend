import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultReceptionDirectoryQuery, receptionDirectoryFields, receptionDirectoryQueryString } from "../src/api/receptionDirectoryQuery.ts";

test("directory requests the first page of twenty, newest registrations first", () => {
  const params = new URLSearchParams(receptionDirectoryQueryString(defaultReceptionDirectoryQuery));
  assert.deepEqual(Object.fromEntries(params), {
    query: "", page: "0", size: "20", sort: "registeredVisitDate", direction: "desc",
  });
});

test("directory encodes patient search as one value and sends page and sort to the server", () => {
  const params = new URLSearchParams(receptionDirectoryQueryString({
    query: "  A&B + test?  ", page: 2, size: 50, sort: "fullName", direction: "asc",
  }));
  assert.deepEqual(Object.fromEntries(params), {
    query: "A&B + test?", page: "2", size: "50", sort: "fullName", direction: "asc",
  });
  assert.deepEqual(Object.keys(receptionDirectoryFields), [
    "patientId", "fullName", "age", "gender", "mobileNumber", "registeredVisitDate",
  ]);
});
