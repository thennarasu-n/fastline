import { createHash, randomUUID } from "node:crypto";

export function getCloudinaryConfig() {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    return null;
  }
  return {
    cloudName: CLOUDINARY_CLOUD_NAME,
    apiKey: CLOUDINARY_API_KEY,
    apiSecret: CLOUDINARY_API_SECRET,
  };
}

function createUploadSignature(ownerId, folderName, publicId, config, timestamp) {
  const folder = `fastline/${folderName}/${ownerId}`;
  const signedParams = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}`;
  const signature = createHash("sha1").update(`${signedParams}${config.apiSecret}`).digest("hex");

  return {
    cloudName: config.cloudName,
    apiKey: config.apiKey,
    folder,
    publicId,
    timestamp,
    signature,
  };
}

export function createProjectImageSignature(ownerId, config, timestamp = Math.floor(Date.now() / 1000)) {
  return createUploadSignature(ownerId, "project-cars", `car-${randomUUID()}`, config, timestamp);
}

export function createEmployeePhotoSignature(ownerId, config, timestamp = Math.floor(Date.now() / 1000)) {
  return createUploadSignature(ownerId, "employee-profiles", `employee-${randomUUID()}`, config, timestamp);
}

function isCloudinaryImageUrl(urlValue, cloudName, publicId) {
  let url;
  try {
    url = new URL(urlValue);
  } catch {
    return false;
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    return false;
  }
  const uploadPath = "/image/upload/";
  const deliveryPath = decodedPath.split(uploadPath)[1] ?? "";
  const deliverySegments = deliveryPath.split("/");
  if (/^v\d+$/.test(deliverySegments[0] ?? "")) deliverySegments.shift();
  const deliveryFile = deliverySegments.at(-1)?.split(".")[0];

  return url.protocol === "https:"
    && url.hostname === "res.cloudinary.com"
    && !url.port
    && !url.username
    && !url.password
    && !url.search
    && !url.hash
    && decodedPath.split("/")[1] === cloudName
    && decodedPath.includes(uploadPath)
    && deliveryFile === publicId;
}

export function validateScopedImage(image, ownerId, folderName, publicIdPattern, cloudName) {
  if (!image || typeof image !== "object" || Array.isArray(image)) {
    return "Image must include its Cloudinary URL, folder, and public ID.";
  }
  if (
    image.folder !== `fastline/${folderName}/${ownerId}`
    || typeof image.publicId !== "string"
    || !publicIdPattern.test(image.publicId)
    || !isCloudinaryImageUrl(image.url, cloudName, image.publicId)
  ) {
    return "Image must be a valid Cloudinary upload in this account's folder.";
  }
  return null;
}

export function validateProjectImage(image, ownerId, cloudName) {
  return validateScopedImage(image, ownerId, "project-cars", /^car-[\w-]+$/, cloudName);
}

export function validateEmployeePhoto(photo, ownerId, cloudName) {
  return validateScopedImage(photo, ownerId, "employee-profiles", /^employee-[\w-]+$/, cloudName);
}
