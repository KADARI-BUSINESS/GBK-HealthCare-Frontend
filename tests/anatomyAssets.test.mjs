import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const asset = (name) => new URL(`../public/anatomy/${name}`, import.meta.url);
const manifest = JSON.parse(readFileSync(asset("phase2-sources.json"), "utf8"));
const heart = JSON.parse(readFileSync(asset("heart-source.json"), "utf8"));
const source = readFileSync(new URL("../src/components/anatomy/organStructures.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { organStructures } = await import(`data:text/javascript,${encodeURIComponent(outputText)}`);

function readVertex(glb, document, accessorIndex, index, binaryOffset) {
  const accessor = document.accessors[accessorIndex];
  const bufferView = document.bufferViews[accessor.bufferView];
  assert.equal(accessor.type, "VEC3");
  assert.equal(accessor.componentType, 5126);
  assert.ok(index >= 0 && index < accessor.count);
  const start = binaryOffset + (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
    + index * (bufferView.byteStride ?? 12);
  return [0, 4, 8].map((offset) => glb.readFloatLE(start + offset));
}

for (const [id, provenance] of Object.entries({ heart: heart.runtime, ...manifest })) {
  test(`${id} uses a pinned local GLB and WebP preview`, () => {
    const glb = readFileSync(asset(`${id}.glb`));
    assert.equal(createHash("sha256").update(glb).digest("hex"), provenance.sha256);
    assert.equal(glb.toString("ascii", 0, 4), "glTF");
    assert.equal(glb.readUInt32LE(4), 2);
    assert.equal(glb.readUInt32LE(8), glb.length);

    const endJson = 20 + glb.readUInt32LE(12);
    const document = JSON.parse(glb.toString("utf8", 20, endJson));
    assert.ok(document.buffers.every((buffer) => !buffer.uri));
    assert.ok((document.images ?? []).every((image) => !image.uri));
    assert.deepEqual(document.extensionsRequired ?? [], []);

    const preview = readFileSync(asset(`${id}-preview.webp`));
    assert.equal(preview.toString("ascii", 8, 12), "WEBP");
    if (id === "heart") return;

    for (const { mesh, index } of provenance.anchors) {
      const hotspot = organStructures[id].find((structure) => structure.id === mesh);
      const node = document.nodes.find((entry) => entry.name === mesh);
      assert.ok(hotspot && node);
      const attributes = document.meshes[node.mesh].primitives[0].attributes;
      for (const [key, value] of [["POSITION", hotspot.position], ["NORMAL", hotspot.normal]]) {
        const actual = readVertex(glb, document, attributes[key], index, endJson + 8);
        const anchor = value.split(" ").map(Number.parseFloat);
        assert.ok(anchor.every((coordinate, axis) => Math.abs(coordinate - actual[axis]) < 1e-6));
      }
    }
  });
}
