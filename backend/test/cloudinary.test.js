import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createEmployeePhotoSignature,
  createProjectImageSignature,
  validateEmployeePhoto,
  validateProjectImage,
} from "../services/cloudinary.js";

const ownerId = "507f1f77bcf86cd799439011";
const config = { cloudName: "fastline-demo", apiKey: "test-key", apiSecret: "test-secret" };

test("Cloudinary upload signature binds the image to its account folder and public ID", () => {
  const timestamp = 1_800_000_000;
  const result = createProjectImageSignature(ownerId, config, timestamp);
  const signedParams = `folder=${result.folder}&public_id=${result.publicId}&timestamp=${timestamp}`;
  const expected = createHash("sha1").update(`${signedParams}${config.apiSecret}`).digest("hex");

  assert.equal(result.folder, `fastline/project-cars/${ownerId}`);
  assert.match(result.publicId, /^car-[\w-]+$/);
  assert.equal(result.signature, expected);
  assert.equal("apiSecret" in result, false);
});

test("Cloudinary signs employee photos into the account-specific folder", () => {
  const employeePhoto = createEmployeePhotoSignature(ownerId, config, 1_800_000_000);

  assert.equal(employeePhoto.folder, `fastline/employee-profiles/${ownerId}`);
  assert.match(employeePhoto.publicId, /^employee-[\w-]+$/);
});

test("project image validation accepts only owner-scoped Cloudinary image URLs", () => {
  const image = {
    folder: `fastline/project-cars/${ownerId}`,
    publicId: "car-example",
    url: `https://res.cloudinary.com/${config.cloudName}/image/upload/v123/fastline/project-cars/${ownerId}/car-example.jpg`,
  };

  assert.equal(validateProjectImage(image, ownerId, config.cloudName), null);
  assert.notEqual(validateProjectImage(image, "507f1f77bcf86cd799439012", config.cloudName), null);
});

test("employee photos are validated against Cloudinary", () => {
  const photo = {
    folder: `fastline/employee-profiles/${ownerId}`,
    publicId: "employee-example",
    url: `https://res.cloudinary.com/${config.cloudName}/image/upload/v123/fastline/employee-profiles/${ownerId}/employee-example.webp`,
  };

  assert.equal(validateEmployeePhoto(photo, ownerId, config.cloudName), null);
});

test("project image validation rejects non-Cloudinary URLs", () => {
  const image = {
    folder: `fastline/project-cars/${ownerId}`,
    publicId: "car-example",
    url: `https://example.com/${config.cloudName}/image/upload/car-example.jpg`,
  };

  assert.notEqual(validateProjectImage(image, ownerId, config.cloudName), null);
});
