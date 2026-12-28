import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

const EOCD_SIGNATURE = 0x06054b50;
const CD_HEADER_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const MAX_EOCD_SEARCH_BYTES = 22 + 0xffff;

/**
 * Compute lowercase hex SHA-256 digest of a file on disk.
 * @param {string} filePath
 * @returns {string}
 */
export function sha256File(filePath) {
  const data = readFileSync(filePath);
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Parse Central Directory entries from a standard (non-ZIP64) ZIP buffer.
 * @param {Buffer} buf
 */
export function readZipEntries(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('ZIP file is empty or truncated (smaller than EOCD header).');
  }

  const minOffset = Math.max(0, buf.length - MAX_EOCD_SEARCH_BYTES);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive: End of Central Directory record not found.');
  }

  const diskNumber = buf.readUInt16LE(eocdOffset + 4);
  const cdDiskNumber = buf.readUInt16LE(eocdOffset + 6);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (diskNumber !== 0 || cdDiskNumber !== 0) {
    throw new Error('Multi-disk ZIP archives are not supported.');
  }
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported for Chrome Web Store validation.');
  }
  if (cdOffset + cdSize > buf.length) {
    throw new Error('Corrupt ZIP archive: Central Directory extends past end of file.');
  }

  const entries = [];
  let offset = cdOffset;
  const cdEnd = cdOffset + cdSize;

  for (let i = 0; i < totalEntries; i++) {
    if (offset + 46 > cdEnd || buf.readUInt32LE(offset) !== CD_HEADER_SIGNATURE) {
      throw new Error(`Corrupt ZIP archive: invalid Central Directory header at index ${i}.`);
    }

    const flags = buf.readUInt16LE(offset + 8);
    const method = buf.readUInt16LE(offset + 10);
    const crc32 = buf.readUInt32LE(offset + 16);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const uncompressedSize = buf.readUInt32LE(offset + 24);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const externalAttributes = buf.readUInt32LE(offset + 38);
    const localHeaderOffset = buf.readUInt32LE(offset + 42);

    const headerEnd = offset + 46 + nameLen + extraLen + commentLen;
    if (headerEnd > cdEnd) {
      throw new Error(`Corrupt ZIP archive: truncated entry metadata at index ${i}.`);
    }

    const name = buf.subarray(offset + 46, offset + 46 + nameLen).toString('utf8');
    entries.push({
      name,
      flags,
      method,
      crc32,
      compressedSize,
      uncompressedSize,
      externalAttributes,
      localHeaderOffset,
    });

    offset = headerEnd;
  }

  return entries;
}

/**
 * Extract raw uncompressed bytes for a single parsed ZIP entry.
 * Supports compression methods 0 (STORE) and 8 (DEFLATE).
 * @param {Buffer} buf
 * @param {ReturnType<typeof readZipEntries>[number]} entry
 * @returns {Buffer}
 */
export function extractZipEntry(buf, entry) {
  const lh = entry.localHeaderOffset;
  if (lh + 30 > buf.length || buf.readUInt32LE(lh) !== LOCAL_HEADER_SIGNATURE) {
    throw new Error(`Corrupt ZIP archive: invalid local file header for "${entry.name}".`);
  }

  const nameLen = buf.readUInt16LE(lh + 26);
  const extraLen = buf.readUInt16LE(lh + 28);
  const dataStart = lh + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;

  if (dataEnd > buf.length) {
    throw new Error(`Corrupt ZIP archive: compressed data truncated for "${entry.name}".`);
  }

  const compressed = buf.subarray(dataStart, dataEnd);
  if (entry.method === 0) {
    return Buffer.from(compressed);
  }
  if (entry.method === 8) {
    return inflateRawSync(compressed);
  }
  throw new Error(
    `Unsupported ZIP compression method (${entry.method}) for "${entry.name}".`
  );
}
