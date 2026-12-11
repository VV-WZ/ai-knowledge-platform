import { createHash, createHmac } from "node:crypto";
import { extname } from "node:path";

import { ApiError } from "@/lib/server/errors";

/**
 * Minimal S3 client for Supabase Storage's S3-compatible endpoint.
 *
 * The contest deployment keeps uploads off the Next.js process: the browser
 * PUTs straight to object storage with a presigned URL, because the Trae
 * gateway rejects request bodies above ~10 MiB. Only SigV4 signing, HEAD and
 * DELETE are implemented here; adding the AWS SDK would pull a large tree into
 * a runtime that only needs three calls.
 */

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const UPLOAD_URL_TTL_SECONDS = 900;
export const DOWNLOAD_URL_TTL_SECONDS = 300;

const MIME_OVERRIDES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".csv": "text/csv",
  ".json": "application/json",
  ".txt": "text/plain",
};

/**
 * Only formats the browser can actually extract text from are accepted. The
 * contest build has no server-side office parser, so DOCX / PPTX / XLSX would
 * upload fine but could never become a readable source; listing them here
 * would keep a promise the pipeline cannot keep.
 */
export const SUPPORTED_SOURCE_EXTENSIONS = [".pdf", ".txt", ".md", ".markdown"];

type StorageConfig = {
  endpoint: URL;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
};

type StorageError = {
  code: string;
  message: string;
  status: number;
};

function readStorageConfig(): StorageConfig | StorageError {
  const endpoint = process.env.S3_ENDPOINT?.trim();
  const bucket = process.env.S3_BUCKET?.trim();
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim();
  const backend = (process.env.STORAGE_BACKEND ?? "s3").trim().toLowerCase();

  if (backend !== "s3") {
    return {
      code: "storage_not_configured",
      message: "竞赛版仅支持 S3 兼容对象存储（Supabase Storage）",
      status: 503,
    };
  }
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return {
      code: "storage_not_configured",
      message: "对象存储未配置：缺少 S3_ENDPOINT / S3_BUCKET / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY",
      status: 503,
    };
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return { code: "storage_not_configured", message: "S3_ENDPOINT 不是合法 URL", status: 503 };
  }
  return {
    endpoint: url,
    bucket,
    region: process.env.S3_REGION?.trim() || "us-east-1",
    accessKeyId,
    secretAccessKey,
    forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? "true").toLowerCase() !== "false",
  };
}

function storageReady(): StorageConfig {
  const config = readStorageConfig();
  if ("code" in config) {
    throw new ApiError(config.status, config.code, config.message);
  }
  return config;
}

export function sanitizeFilename(name: string): string {
  const base = name.replace(/\\/g, "/").split("/").pop()?.trim() || "upload.bin";
  const cleaned = base.replace(/[^\w.\- ()\u4e00-\u9fff]+/gu, "_").slice(0, 160);
  return cleaned || "upload.bin";
}

export function guessMime(filename: string, provided?: string | null): string {
  const value = provided?.split(";", 1)[0]?.trim();
  if (value && value !== "application/octet-stream") {
    return value;
  }
  const suffix = extname(filename).toLowerCase();
  return MIME_OVERRIDES[suffix] ?? "application/octet-stream";
}

export function objectKey(workspaceId: string, fileId: string, filename: string): string {
  return `workspaces/${workspaceId}/files/${fileId}/${sanitizeFilename(filename)}`;
}

function encodedObjectPath(config: StorageConfig, key: string): string {
  const prefix = config.endpoint.pathname.replace(/\/+$/, "");
  const bucket = config.forcePathStyle ? `/${encodeURIComponent(config.bucket)}` : "";
  const encodedKey = key.split("/").map((part) => encodeURIComponent(part)).join("/");
  return `${prefix}${bucket}/${encodedKey}`;
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hmac(key: Buffer | string, value: string): Buffer {
  return createHmac("sha256", key).update(value, "utf8").digest();
}

function amzDate(date: Date): string {
  return date.toISOString().replace(/[:-]|\.\d{3}/g, "");
}

type SignInput = {
  method: string;
  key: string;
  expiresSeconds: number;
};

function signRequest(config: StorageConfig, input: SignInput): string {
  const now = new Date();
  const stamp = amzDate(now);
  const dateStamp = stamp.slice(0, 8);
  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const canonicalPath = encodedObjectPath(config, input.key);
  const params: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${config.accessKeyId}/${scope}`,
    "X-Amz-Date": stamp,
    "X-Amz-Expires": String(input.expiresSeconds),
    "X-Amz-SignedHeaders": "host",
  };
  const canonicalQuery = Object.keys(params)
    .sort()
    .map((name) => `${encodeRfc3986(name)}=${encodeRfc3986(params[name])}`)
    .join("&");
  const canonicalRequest = [
    input.method,
    canonicalPath,
    canonicalQuery,
    `host:${config.endpoint.host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    stamp,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${config.secretAccessKey}`, dateStamp), config.region), "s3"),
    "aws4_request",
  );
  const signature = createHmac("sha256", signingKey).update(stringToSign, "utf8").digest("hex");
  return `${config.endpoint.origin}${canonicalPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export function presignPutUrl(
  key: string,
  _contentType?: string,
  expiresSeconds = UPLOAD_URL_TTL_SECONDS,
): string {
  const config = storageReady();
  return signRequest(config, { method: "PUT", key, expiresSeconds });
}

/**
 * Short-lived GET URL the browser follows directly. Redirecting instead of
 * streaming through Next keeps the gateway's 30s first-byte budget out of the
 * transfer path; the object's own content-type is preserved so a PDF still
 * renders inline in the browser's viewer.
 */
export function presignGetUrl(
  key: string,
  expiresSeconds = DOWNLOAD_URL_TTL_SECONDS,
): string {
  const config = storageReady();
  return signRequest(config, { method: "GET", key, expiresSeconds });
}

const STORAGE_TIMEOUT_MS = 8_000;
const STORAGE_ATTEMPTS = 2;

/**
 * Supabase Storage sits behind Cloudflare and answers `connection: close`. A
 * reused pooled socket can therefore stall a HEAD/GET for minutes, so every
 * storage call is bounded and retried once instead of hanging the request.
 */
async function storageFetch(url: string, init: RequestInit = {}): Promise<Response> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < STORAGE_ATTEMPTS; attempt += 1) {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS) });
    } catch (error) {
      lastError = error;
    }
  }
  console.error(
    "[storage] request failed",
    lastError instanceof Error ? lastError.message : "unknown error",
  );
  throw new ApiError(503, "storage_timeout", "对象存储响应超时，请稍后重试");
}

export async function headObject(key: string): Promise<{ size: number; contentType: string | null }> {
  const config = storageReady();
  const url = signRequest(config, { method: "HEAD", key, expiresSeconds: 120 });
  const response = await storageFetch(url, { method: "HEAD" });
  if (response.status === 404) {
    throw new ApiError(409, "file_not_uploaded", "对象尚未写入对象存储");
  }
  if (!response.ok) {
    throw new ApiError(503, "storage_unavailable", `对象存储 HEAD 失败：HTTP ${response.status}`);
  }
  const contentType = response.headers.get("content-type");
  const length = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(length) && length > 0) {
    return { size: length, contentType };
  }
  return { size: await rangedObjectSize(config, key), contentType };
}

/**
 * Supabase Storage compresses `text/*` objects and answers their HEAD with
 * `content-encoding: gzip` and no `content-length` at all. Trusting HEAD alone
 * therefore made every TXT/MD upload look empty and `/complete` rejected it
 * with 409 `file_empty`, even though the PUT had stored the bytes. A one-byte
 * ranged GET reports the real object size in `Content-Range: bytes 0-0/<total>`.
 */
async function rangedObjectSize(config: StorageConfig, key: string): Promise<number> {
  const url = signRequest(config, { method: "GET", key, expiresSeconds: 120 });
  const response = await storageFetch(url, { headers: { Range: "bytes=0-0" } });
  if (response.status === 404) {
    throw new ApiError(409, "file_not_uploaded", "对象尚未写入对象存储");
  }
  if (!response.ok) {
    throw new ApiError(503, "storage_unavailable", `对象存储读取失败：HTTP ${response.status}`);
  }
  await response.body?.cancel();
  if (response.status === 206) {
    const match = /\/(\d+)\s*$/.exec(response.headers.get("content-range") ?? "");
    if (match) {
      return Number(match[1]);
    }
  }
  const length = Number(response.headers.get("content-length") ?? "");
  return Number.isFinite(length) && length > 0 ? length : 0;
}

export async function deleteObject(key: string): Promise<void> {
  const config = storageReady();
  const url = signRequest(config, { method: "DELETE", key, expiresSeconds: 120 });
  const response = await storageFetch(url, { method: "DELETE" });
  if (!response.ok && response.status !== 404) {
    throw new ApiError(503, "storage_unavailable", `对象存储 DELETE 失败：HTTP ${response.status}`);
  }
}
