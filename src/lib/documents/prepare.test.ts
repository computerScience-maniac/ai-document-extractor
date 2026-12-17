import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { fitWithin, jpegName, MAX_IMAGE_EDGE } from "./prepare";

describe("fitWithin", () => {
  test("shrinks a 12 MP phone photo so its longest side fits", () => {
    assert.deepEqual(fitWithin(4032, 3024), { width: MAX_IMAGE_EDGE, height: 1920 });
  });

  test("shrinks portrait photos by their height", () => {
    assert.deepEqual(fitWithin(3024, 4032), { width: 1920, height: MAX_IMAGE_EDGE });
  });

  test("never enlarges a small image", () => {
    assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
  });
});

describe("jpegName", () => {
  test("swaps the extension for .jpg", () => {
    assert.equal(jpegName("IMG_0042.HEIC"), "IMG_0042.jpg");
    assert.equal(jpegName("scan.final.png"), "scan.final.jpg");
  });

  test("adds .jpg when there is no extension", () => {
    assert.equal(jpegName("photo"), "photo.jpg");
  });
});
