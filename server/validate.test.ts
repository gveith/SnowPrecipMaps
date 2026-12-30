import assert from "node:assert/strict";
import test from "node:test";

const FILE_RE = /^[a-z0-9-]+_(pnw|cascades)_(snow|precip)_[0-9]{3}h\.webp$/;

test("frame names accept rendered bachelor files", () => {
  assert.equal(FILE_RE.test("bachelor_pnw_snow_168h.webp"), true);
  assert.equal(FILE_RE.test("bachelor_cascades_precip_006h.webp"), true);
});

test("frame names reject path traversal", () => {
  assert.equal(FILE_RE.test("../bachelor_pnw_snow_168h.webp"), false);
  assert.equal(FILE_RE.test("bachelor_pnw_snow_168h.webp.exe"), false);
});
