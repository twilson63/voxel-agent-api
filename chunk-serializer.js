#!/usr/bin/env node

/**
 * Chunk Serializer
 * Binary encoding/decoding for chunk data to reduce bandwidth
 */

export class ChunkSerializer {
  // Version for future compatibility
  static VERSION = 1;

  // Encode chunk to binary
  static serialize(chunk) {
    if (!chunk) return new Uint8Array(0);

    const { x, z, blocks, dirty } = chunk;

    // Write header: [version, chunkX (int32), chunkZ (int32), dirty (boolean), blockCount (uint32)]
    const headerSize = 2 + 4 + 4 + 1 + 4;
    const buffer = new Uint8Array(headerSize);

    let offset = 0;

    // Version
    buffer[offset++] = this.VERSION;

    // Chunk X
    buffer.writeUInt32LE(x, offset);
    offset += 4;

    // Chunk Z
    buffer.writeUInt32LE(z, offset);
    offset += 4;

    // Dirty flag
    buffer[offset++] = dirty ? 1 : 0;

    // Block count
    buffer.writeUInt32LE(blocks.length, offset);
    offset += 4;

    // Write blocks
    for (const block of blocks) {
      buffer.writeUInt16LE(block.x, offset);
      offset += 2;

      buffer.writeUInt16LE(block.y, offset);
      offset += 2;

      buffer.writeUInt16LE(block.z, offset);
      offset += 2;

      // Block type (0-255)
      const type = this.blockTypeToIndex(block.type);
      if (type === -1) continue; // Skip unknown block types

      buffer[offset++] = type;
    }

    return buffer;
  }

  // Decode binary to chunk
  static deserialize(data) {
    if (!data || data.length < 2) return null;

    let offset = 0;

    // Read version
    const version = data[offset++];
    if (version !== this.VERSION) {
      console.warn(`Unknown chunk version: ${version}`);
      return null;
    }

    // Read chunk X
    if (offset + 4 > data.length) return null;
    const chunkX = data.readUInt32LE(offset);
    offset += 4;

    // Read chunk Z
    if (offset + 4 > data.length) return null;
    const chunkZ = data.readUInt32LE(offset);
    offset += 4;

    // Read dirty flag
    if (offset + 1 > data.length) return null;
    const dirty = data[offset++] === 1;

    // Read block count
    if (offset + 4 > data.length) return null;
    const blockCount = data.readUInt32LE(offset);
    offset += 4;

    // Read blocks
    const blocks = [];
    for (let i = 0; i < blockCount && offset < data.length; i++) {
      if (offset + 6 > data.length) break; // Minimum 2 bytes + type

      const x = data.readUInt16LE(offset);
      offset += 2;

      const y = data.readUInt16LE(offset);
      offset += 2;

      const z = data.readUInt16LE(offset);
      offset += 2;

      const typeIndex = data[offset++];
      const type = this.blockTypeFromIndex(typeIndex);

      if (type) {
        blocks.push({ x, y, z, type });
      }
    }

    return { x: chunkX, z: chunkZ, blocks, dirty };
  }

  // Block type to index (for compression)
  static blockTypeToIndex(type) {
    const typeMap = {
      'grass': 0,
      'dirt': 1,
      'stone': 2,
      'water': 3,
      'wood': 4,
      'brick': 5,
      'glass': 6
    };
    return typeMap[type] || -1;
  }

  // Index to block type
  static blockTypeFromIndex(index) {
    const typeMap = [
      'grass', 'dirt', 'stone', 'water', 'wood', 'brick', 'glass'
    ];
    return typeMap[index] || null;
  }

  // Calculate size in bytes
  static calculateSize(blockCount) {
    // Header: 2 (version) + 12 (chunk X, Z + dirty + block count)
    // + blockCount * (6 bytes: x(2) + y(2) + z(2)) + blockCount * 1 byte (type)
    return 14 + blockCount * 7;
  }
}

// Helper: uint8 array buffer methods
Uint8Array.prototype.writeUInt32LE = function(value, offset) {
  this[offset] = value & 0xff;
  this[offset + 1] = (value >> 8) & 0xff;
  this[offset + 2] = (value >> 16) & 0xff;
  this[offset + 3] = (value >> 24) & 0xff;
};

Uint8Array.prototype.writeUInt16LE = function(value, offset) {
  this[offset] = value & 0xff;
  this[offset + 1] = (value >> 8) & 0xff;
};
