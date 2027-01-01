/* Sailboat — object storage module.
 *
 * One small module for masters and covers. It uses Neon Object Storage
 * (S3-compatible, same Neon project) when these variables are set:
 *
 *   NEON_STORAGE_ENDPOINT   S3 endpoint URL of the Neon storage bucket
 *   NEON_STORAGE_BUCKET     bucket name
 *   NEON_STORAGE_KEY        access key id
 *   NEON_STORAGE_SECRET     secret access key
 *   NEON_STORAGE_REGION     optional, default us-east-1
 *   NEON_STORAGE_PUBLIC_URL optional public base URL for covers/
 *
 * Without them it falls back to a local disk directory (server/.data/storage),
 * so local development works with no cloud account. Covers live under covers/
 * and are served publicly through the API; masters live under masters/ and are
 * only reachable through short-lived presigned links.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");

const ENDPOINT = process.env.NEON_STORAGE_ENDPOINT || "";
const REGION = process.env.NEON_STORAGE_REGION || "us-east-1";
const BUCKET = process.env.NEON_STORAGE_BUCKET || "";
const ACCESS_KEY = process.env.NEON_STORAGE_KEY || "";
const SECRET_KEY = process.env.NEON_STORAGE_SECRET || "";
const PUBLIC_URL = (process.env.NEON_STORAGE_PUBLIC_URL || "").replace(/\/+$/, "");
const DISK_DIR = process.env.STORAGE_DIR || path.join(__dirname, ".data", "storage");
const USE_S3 = !!(ENDPOINT && BUCKET && ACCESS_KEY && SECRET_KEY);

let client = null;
function s3() {
  if (!client) {
    client = new S3Client({
      region: REGION,
      endpoint: ENDPOINT,
      forcePathStyle: true,
      credentials: { accessKeyId: ACCESS_KEY, secretAccessKey: SECRET_KEY }
    });
  }
  return client;
}

function driver() { return USE_S3 ? "s3" : "disk"; }

// Keys are always "<prefix>/<owner>/<id>.<ext>"; reject anything else.
function safeKey(key) {
  if (typeof key !== "string" || !/^(masters|covers)\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(key) || key.includes("..")) {
    throw new Error("Invalid storage key");
  }
  return key;
}

function diskPath(key) {
  const p = path.resolve(DISK_DIR, safeKey(key));
  if (!p.startsWith(path.resolve(DISK_DIR) + path.sep)) throw new Error("Invalid storage key");
  return p;
}

async function putBuffer(key, buf, contentType) {
  safeKey(key);
  if (USE_S3) {
    await s3().send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: buf, ContentType: contentType || "application/octet-stream" }));
    return;
  }
  const p = diskPath(key);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, buf);
}

async function getBuffer(key) {
  safeKey(key);
  if (USE_S3) {
    const out = await s3().send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    const bytes = await out.Body.transformToByteArray();
    return Buffer.from(bytes);
  }
  return fs.readFileSync(diskPath(key));
}

async function stat(key) {
  safeKey(key);
  if (USE_S3) {
    const out = await s3().send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return { size: Number(out.ContentLength) || 0, contentType: out.ContentType || "" };
  }
  try {
    const st = fs.statSync(diskPath(key));
    return { size: st.size, contentType: "" };
  } catch (e) { return null; }
}

async function exists(key) {
  return !!(await stat(key));
}

async function remove(key) {
  safeKey(key);
  if (USE_S3) {
    await s3().send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
    return;
  }
  try { fs.unlinkSync(diskPath(key)); } catch (e) { /* already gone */ }
}

async function presignPut(key, contentType, expiresIn = 600) {
  safeKey(key);
  return getSignedUrl(s3(), new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: contentType || "application/octet-stream" }), { expiresIn });
}

async function presignGet(key, expiresIn = 300) {
  safeKey(key);
  return getSignedUrl(s3(), new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn });
}

function publicUrl(key) {
  if (!PUBLIC_URL) return "";
  return PUBLIC_URL + "/" + safeKey(key);
}

// Short-lived upload tokens for the local disk fallback (no S3 presigning).
const uploadTokens = new Map();
function makeDiskUploadToken(key, userId, contentType, ttlMs = 10 * 60 * 1000) {
  const token = crypto.randomBytes(18).toString("hex");
  uploadTokens.set(token, { key, userId, contentType, expires: Date.now() + ttlMs });
  return token;
}
function useDiskUploadToken(token) {
  const rec = uploadTokens.get(token);
  if (!rec) return null;
  uploadTokens.delete(token);
  if (rec.expires < Date.now()) return null;
  return rec;
}

module.exports = {
  driver: driver, useS3: USE_S3, safeKey: safeKey, putBuffer: putBuffer, getBuffer: getBuffer, stat: stat,
  exists: exists, remove: remove, presignPut: presignPut, presignGet: presignGet, publicUrl: publicUrl,
  diskPath: diskPath, DISK_DIR: DISK_DIR, makeDiskUploadToken: makeDiskUploadToken, useDiskUploadToken: useDiskUploadToken,
  config: { endpoint: ENDPOINT, bucket: BUCKET, region: REGION, publicUrl: PUBLIC_URL }
};
