import * as fs from 'fs/promises';
import * as path from 'path';
import { createHash } from 'crypto';
import { WALEntry } from '../types.js';
import { StorageError } from '../errors.js';

/**
 * Write-Ahead Log implementation for durability
 * Ensures all operations are persisted before being applied to in-memory structures
 */
export class WriteAheadLog {
  private filePath: string;
  private fileHandle: fs.FileHandle | null = null;
  private isOpen = false;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private dataDir: string, collectionName: string) {
    this.filePath = path.join(dataDir, `${collectionName}.wal`);
  }

  /**
   * Open the WAL file for writing
   */
  async open(): Promise<void> {
    if (this.isOpen) return;

    try {
      // Ensure data directory exists
      await fs.mkdir(this.dataDir, { recursive: true });
      
      // Open file for append mode
      this.fileHandle = await fs.open(this.filePath, 'a');
      this.isOpen = true;
    } catch (error) {
      throw new StorageError(`Failed to open WAL file: ${error}`);
    }
  }

  /**
   * Write a single entry to the WAL
   */
  async writeEntry(entry: WALEntry): Promise<void> {
    if (!this.isOpen || !this.fileHandle) {
      throw new StorageError('WAL is not open');
    }

    // Serialize the entry
    const serialized = this.serializeEntry(entry);
    
    // Add to write queue to ensure ordered writes
    this.writeQueue = this.writeQueue.then(async () => {
      if (!this.fileHandle) return;
      
      const checksum = this.calculateChecksum(serialized);
      const length = serialized.length;
      
      // Create the complete record: [Checksum (4 bytes)][Length (4 bytes)][Data]
      const record = Buffer.alloc(8 + length);
      record.writeUInt32BE(checksum, 0);
      record.writeUInt32BE(length, 4);
      serialized.copy(record, 8);
      
      try {
        await this.fileHandle.write(record);
        await this.fileHandle.sync(); // Force write to disk
      } catch (error) {
        throw new StorageError(`Failed to write WAL entry: ${error}`);
      }
    });

    await this.writeQueue;
  }

  /**
   * Write multiple entries as a batch (atomic)
   */
  async writeBatch(entries: WALEntry[]): Promise<void> {
    if (entries.length === 0) return;

    const firstEntry = entries[0];
    if (!firstEntry) {
      throw new StorageError('Empty entries array');
    }

    const batchStart: WALEntry = {
      type: 'BATCH_START',
      collection: firstEntry.collection || '',
      key: '',
      timestamp: Date.now()
    };

    const batchEnd: WALEntry = {
      type: 'BATCH_END',
      collection: firstEntry.collection || '',
      key: '',
      timestamp: Date.now()
    };

    // Write batch start marker
    await this.writeEntry(batchStart);
    
    // Write all entries
    for (const entry of entries) {
      await this.writeEntry(entry);
    }
    
    // Write batch end marker
    await this.writeEntry(batchEnd);
  }

  /**
   * Read all entries from the WAL for recovery
   */
  async readAllEntries(): Promise<WALEntry[]> {
    try {
      const data = await fs.readFile(this.filePath);
      return this.parseEntries(data);
    } catch (error: any) {
      if (error.code === 'ENOENT') {
        // File doesn't exist, return empty array
        return [];
      }
      throw new StorageError(`Failed to read WAL file: ${error}`);
    }
  }

  /**
   * Check if WAL file exists
   */
  async exists(): Promise<boolean> {
    try {
      await fs.access(this.filePath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Delete the WAL file (after successful flush to SSTable)
   */
  async delete(): Promise<void> {
    try {
      await this.close();
      await fs.unlink(this.filePath);
    } catch (error: any) {
      if (error.code !== 'ENOENT') {
        throw new StorageError(`Failed to delete WAL file: ${error}`);
      }
    }
  }

  /**
   * Close the WAL file
   */
  async close(): Promise<void> {
    if (!this.isOpen) return;

    // Wait for all pending writes to complete
    await this.writeQueue;

    if (this.fileHandle) {
      await this.fileHandle.close();
      this.fileHandle = null;
    }
    
    this.isOpen = false;
  }

  /**
   * Serialize a WAL entry to binary format
   */
  private serializeEntry(entry: WALEntry): Buffer {
    const data = {
      type: entry.type,
      collection: entry.collection,
      key: entry.key,
      value: entry.value ? entry.value.toString('base64') : null,
      timestamp: entry.timestamp
    };
    
    return Buffer.from(JSON.stringify(data), 'utf-8');
  }

  /**
   * Parse entries from binary data
   */
  private parseEntries(data: Buffer): WALEntry[] {
    const entries: WALEntry[] = [];
    let offset = 0;

    while (offset < data.length) {
      try {
        // Read checksum and length
        if (offset + 8 > data.length) break;
        
        const expectedChecksum = data.readUInt32BE(offset);
        const length = data.readUInt32BE(offset + 4);
        offset += 8;

        // Read data
        if (offset + length > data.length) break;
        
        const entryData = data.subarray(offset, offset + length);
        const actualChecksum = this.calculateChecksum(entryData);
        
        // Verify checksum
        if (expectedChecksum !== actualChecksum) {
          throw new StorageError(`Checksum mismatch in WAL entry`);
        }

        // Parse entry
        const parsed = JSON.parse(entryData.toString('utf-8'));
        const entry: WALEntry = {
          type: parsed.type,
          collection: parsed.collection,
          key: parsed.key,
          timestamp: parsed.timestamp
        };

        // Add value if it exists
        if (parsed.value) {
          entry.value = Buffer.from(parsed.value, 'base64');
        }

        entries.push(entry);
        offset += length;
      } catch (error) {
        // Skip corrupted entry and continue
        console.warn(`Skipping corrupted WAL entry at offset ${offset}:`, error);
        offset++;
      }
    }

    return entries;
  }

  /**
   * Calculate CRC32 checksum for data integrity
   */
  private calculateChecksum(data: Buffer): number {
    const hash = createHash('md5');
    hash.update(data);
    const digest = hash.digest();
    return digest.readUInt32BE(0);
  }

  /**
   * Get the size of the WAL file
   */
  async getSize(): Promise<number> {
    try {
      const stats = await fs.stat(this.filePath);
      return stats.size;
    } catch (error: any) {
      if (error.code === 'ENOENT') {
        return 0;
      }
      throw new StorageError(`Failed to get WAL size: ${error}`);
    }
  }

  /**
   * Replay WAL entries for recovery
   * Returns entries grouped by batches
   */
  async replay(): Promise<WALEntry[][]> {
    const entries = await this.readAllEntries();
    const batches: WALEntry[][] = [];
    let currentBatch: WALEntry[] = [];
    let inBatch = false;

    for (const entry of entries) {
      switch (entry.type) {
        case 'BATCH_START':
          if (inBatch) {
            // Unexpected batch start, treat previous entries as a batch
            if (currentBatch.length > 0) {
              batches.push([...currentBatch]);
            }
          }
          currentBatch = [];
          inBatch = true;
          break;

        case 'BATCH_END':
          if (inBatch && currentBatch.length > 0) {
            batches.push([...currentBatch]);
          }
          currentBatch = [];
          inBatch = false;
          break;

        case 'PUT':
        case 'DELETE':
          if (inBatch) {
            currentBatch.push(entry);
          } else {
            // Single operation (not part of a batch)
            batches.push([entry]);
          }
          break;
      }
    }

    // Handle case where file ends while in batch
    if (inBatch && currentBatch.length > 0) {
      batches.push(currentBatch);
    }

    return batches;
  }
}