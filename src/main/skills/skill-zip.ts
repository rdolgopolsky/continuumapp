import { deflateRawSync, inflateRawSync } from 'node:zlib';

export interface SafeZipEntry {
  path: string;
  data: Buffer;
}

const MAX_ENTRIES = 200;
const MAX_SINGLE_FILE_BYTES = 1 * 1024 * 1024;
const MAX_TOTAL_BYTES = 5 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 50;
const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu;

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    c = crcTable[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function validateZipEntryPath(rawPath: string): string {
  if (!rawPath || rawPath.includes('\u0000')) {
    throw new Error('Неприпустимий шлях у ZIP-архіві.');
  }
  const normalized = rawPath.replaceAll('\\', '/').replace(/^\.\//u, '');
  if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:/u.test(normalized)) {
    throw new Error('Абсолютний шлях або диск заборонені у ZIP-архіві: ' + rawPath);
  }
  const parts = normalized.split('/').filter(Boolean);
  if (!parts.length) throw new Error('Порожній шлях у ZIP-архіві.');
  for (const part of parts) {
    if (part === '.' || part === '..') {
      throw new Error('Вихід за межі директорії (Zip-Slip) заборонено: ' + rawPath);
    }
    if (/[<>:"|?*\u0000-\u001f]/u.test(part) || WINDOWS_RESERVED_NAME.test(part)) {
      throw new Error('Неприпустиме ім’я файлу у ZIP-архіві: ' + rawPath);
    }
  }
  return parts.join('/');
}

export function readSafeZip(buffer: Buffer): SafeZipEntry[] {
  if (buffer.length < 22) throw new Error('Файл не є коректним ZIP-архівом.');

  let eocdOffset = -1;
  const searchStart = Math.max(0, buffer.length - 65558);
  for (let i = buffer.length - 22; i >= searchStart; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('Не знайдено заголовок центрального каталогу ZIP.');

  const diskNo = buffer.readUInt16LE(eocdOffset + 4);
  const cdDiskNo = buffer.readUInt16LE(eocdOffset + 6);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (diskNo !== 0 || cdDiskNo !== 0) {
    throw new Error('Багатотомні ZIP-архіви не підтримуються.');
  }
  if (totalEntries > MAX_ENTRIES) {
    throw new Error(`ZIP-архів містить забагато файлів (${totalEntries} > ${MAX_ENTRIES}).`);
  }
  if (cdOffset + cdSize > eocdOffset) {
    throw new Error('Пошкоджений центральний каталог ZIP-архіву.');
  }

  const entries: SafeZipEntry[] = [];
  let cursor = cdOffset;
  let totalUncompressed = 0;

  for (let index = 0; index < totalEntries; index++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Пошкоджений запис у центральному каталозі ZIP.');
    }

    const versionMadeBy = buffer.readUInt16LE(cursor + 4);
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const expectedCrc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const externalAttrs = buffer.readUInt32LE(cursor + 38);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const rawName = buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    if ((flags & 0x0001) !== 0) {
      throw new Error('Зашифровані ZIP-архіви заборонені з міркувань безпеки.');
    }

    const unixMode = (externalAttrs >>> 16) & 0o170000;
    const madeByHost = versionMadeBy >> 8;
    if (unixMode === 0o120000 || (madeByHost === 0 && (externalAttrs & 0x400) !== 0)) {
      throw new Error('Символічні посилання у ZIP-архіві заборонені: ' + rawName);
    }

    if (rawName.endsWith('/') || rawName.endsWith('\\')) {
      if (rawName.replace(/[/\\]+$/u, '')) validateZipEntryPath(rawName.replace(/[/\\]+$/u, ''));
      continue;
    }

    const safePath = validateZipEntryPath(rawName);

    if (uncompressedSize > MAX_SINGLE_FILE_BYTES) {
      throw new Error(`Файл «${safePath}» перевищує максимальний розмір (${MAX_SINGLE_FILE_BYTES} байт).`);
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_TOTAL_BYTES) {
      throw new Error(`Сумарний розпакований розмір архіву перевищує ліміт (${MAX_TOTAL_BYTES} байт).`);
    }
    if (uncompressedSize > 4096 && compressedSize > 0 && uncompressedSize / compressedSize > MAX_COMPRESSION_RATIO) {
      throw new Error(`Виявлено підозрілий коефіцієнт стиснення (zip-бомба) у файлі «${safePath}».`);
    }

    if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error('Пошкоджений локальний заголовок файлу в ZIP.');
    }
    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) {
      throw new Error('Розмір стиснених даних виходить за межі ZIP-архіву.');
    }

    const compressed = buffer.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (method === 0) {
      data = Buffer.from(compressed);
    } else if (method === 8) {
      data = inflateRawSync(compressed, { maxOutputLength: MAX_SINGLE_FILE_BYTES + 1 });
    } else {
      throw new Error(`Непідтримуваний метод стиснення ZIP (${method}) для файлу «${safePath}».`);
    }

    if (data.length > MAX_SINGLE_FILE_BYTES) {
      throw new Error(`Розпакований файл «${safePath}» перевищує ліміт розміру.`);
    }
    if (crc32(data) !== expectedCrc) {
      throw new Error(`Контрольна сума CRC32 не збігається для файлу «${safePath}».`);
    }

    entries.push({ path: safePath, data });
  }

  return entries;
}

export function createZip(entries: SafeZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanPath = validateZipEntryPath(entry.path);
    const nameBuf = Buffer.from(cleanPath, 'utf8');
    const crc = crc32(entry.data);
    const compressed = deflateRawSync(entry.data);

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x5421, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    localParts.push(localHeader, compressed);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(0x0314, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}
