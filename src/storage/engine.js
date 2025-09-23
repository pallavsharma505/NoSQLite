import { Memtable } from './memtable.js';
import { SSTable } from './sstable.js';
import { WriteAheadLog } from './wal.js';
import { StorageError } from '../types/index.js';
import * as fs from 'fs/promises';
import * as path from 'path';
/**
 * Storage Engine manages the read/write path through Memtable and SSTables
 * Implements the LSM-Tree architecture
 */
export class StorageEngine {
    activeMemtable;
    immutableMemtables = [];
    sstables = [];
    wal;
    dataDir;
    collectionName;
    config;
    nextSSTableId = 0;
    constructor(dataDir, collectionName, config = {}) {
        this.dataDir = dataDir;
        this.collectionName = collectionName;
        // Default configuration
        this.config = {
            dataDir,
            memtableSize: config.memtableSize ?? 4 * 1024 * 1024, // 4MB
            maxLevel0Tables: config.maxLevel0Tables ?? 10,
            compactionThreshold: config.compactionThreshold ?? 4,
            walSyncInterval: config.walSyncInterval ?? 1000,
            bloomFilterBitsPerKey: config.bloomFilterBitsPerKey ?? 10,
            maxOpenFiles: config.maxOpenFiles ?? 1000
        };
        this.activeMemtable = new Memtable(this.config.memtableSize);
        this.wal = new WriteAheadLog(this.dataDir, this.collectionName);
    }
    /**
     * Initialize the storage engine
     */
    async initialize() {
        try {
            // Ensure data directory exists
            await fs.mkdir(this.dataDir, { recursive: true });
            // Open WAL
            await this.wal.open();
            // Recover from WAL if it exists
            await this.recoverFromWAL();
            // Load existing SSTables
            await this.loadSSTables();
            // Find next SSTable ID
            this.nextSSTableId = await this.getNextSSTableId();
        }
        catch (error) {
            throw new StorageError(`Failed to initialize storage engine: ${error}`);
        }
    }
    /**
     * Put a key-value pair
     */
    async put(key, value, timestamp = Date.now()) {
        try {
            // Write to WAL first for durability
            const walEntry = {
                type: 'PUT',
                collection: this.collectionName,
                key,
                value,
                timestamp
            };
            await this.wal.writeEntry(walEntry);
            // Write to active memtable
            this.activeMemtable.put(key, value, timestamp);
            // Check if memtable should be flushed
            if (this.activeMemtable.shouldFlush()) {
                await this.flushMemtable();
            }
        }
        catch (error) {
            throw new StorageError(`Failed to put key-value pair: ${error}`);
        }
    }
    /**
     * Get a value by key
     */
    async get(key) {
        try {
            // 1. Check active memtable first
            let entry = this.activeMemtable.get(key);
            if (entry) {
                return entry.value; // null means tombstone (deleted)
            }
            // 2. Check immutable memtables (from newest to oldest)
            for (const memtable of this.immutableMemtables) {
                entry = memtable.get(key);
                if (entry) {
                    return entry.value; // null means tombstone (deleted)
                }
            }
            // 3. Check SSTables (from newest to oldest)
            for (const sstable of this.sstables) {
                entry = await sstable.get(key);
                if (entry) {
                    return entry.value; // null means tombstone (deleted)
                }
            }
            // Key not found
            return null;
        }
        catch (error) {
            throw new StorageError(`Failed to get value for key: ${error}`);
        }
    }
    /**
     * Delete a key (insert tombstone)
     */
    async delete(key, timestamp = Date.now()) {
        try {
            // Write to WAL first
            const walEntry = {
                type: 'DELETE',
                collection: this.collectionName,
                key,
                timestamp
            };
            await this.wal.writeEntry(walEntry);
            // Insert tombstone in active memtable
            this.activeMemtable.delete(key, timestamp);
            // Check if memtable should be flushed
            if (this.activeMemtable.shouldFlush()) {
                await this.flushMemtable();
            }
        }
        catch (error) {
            throw new StorageError(`Failed to delete key: ${error}`);
        }
    }
    /**
     * Batch operations (atomic)
     */
    async batch(operations) {
        if (operations.length === 0)
            return;
        try {
            const timestamp = Date.now();
            const walEntries = operations.map(op => {
                const entry = {
                    type: op.type,
                    collection: this.collectionName,
                    key: op.key,
                    timestamp: op.timestamp ?? timestamp
                };
                if (op.value !== undefined) {
                    entry.value = op.value;
                }
                return entry;
            });
            // Write all operations to WAL as a batch
            await this.wal.writeBatch(walEntries);
            // Apply operations to memtable
            for (const operation of operations) {
                const opTimestamp = operation.timestamp ?? timestamp;
                if (operation.type === 'PUT' && operation.value) {
                    this.activeMemtable.put(operation.key, operation.value, opTimestamp);
                }
                else if (operation.type === 'DELETE') {
                    this.activeMemtable.delete(operation.key, opTimestamp);
                }
            }
            // Check if memtable should be flushed
            if (this.activeMemtable.shouldFlush()) {
                await this.flushMemtable();
            }
        }
        catch (error) {
            throw new StorageError(`Failed to execute batch operations: ${error}`);
        }
    }
    /**
     * Get all entries in a key range
     */
    async getRange(startKey, endKey) {
        const resultMap = new Map();
        try {
            // Collect from all sources, keeping the most recent version of each key
            const sources = [
                this.activeMemtable,
                ...this.immutableMemtables,
                ...this.sstables
            ];
            for (const source of sources) {
                let entries;
                if (source instanceof Memtable) {
                    entries = source.getRange(startKey, endKey);
                }
                else {
                    entries = await source.getRange(startKey, endKey);
                }
                for (const [key, entry] of entries) {
                    const existing = resultMap.get(key);
                    if (!existing || entry.timestamp > existing.timestamp) {
                        resultMap.set(key, { value: entry.value, timestamp: entry.timestamp });
                    }
                }
            }
            // Convert to sorted array, filtering out tombstones
            const result = [];
            const sortedKeys = Array.from(resultMap.keys()).sort();
            for (const key of sortedKeys) {
                const entry = resultMap.get(key);
                if (entry) {
                    result.push([key, entry.value]);
                }
            }
            return result;
        }
        catch (error) {
            throw new StorageError(`Failed to get range: ${error}`);
        }
    }
    /**
     * Flush active memtable to SSTable
     */
    async flushMemtable() {
        if (this.activeMemtable.isEmpty()) {
            return;
        }
        try {
            // Make current memtable immutable
            this.activeMemtable.makeImmutable();
            this.immutableMemtables.push(this.activeMemtable);
            // Create new active memtable
            this.activeMemtable = new Memtable(this.config.memtableSize);
            // Flush the immutable memtable in background
            await this.flushImmutableMemtable();
        }
        catch (error) {
            throw new StorageError(`Failed to flush memtable: ${error}`);
        }
    }
    /**
     * Flush immutable memtable to SSTable
     */
    async flushImmutableMemtable() {
        const memtable = this.immutableMemtables.shift();
        if (!memtable)
            return;
        try {
            const entries = memtable.getAllEntries();
            if (entries.length === 0)
                return;
            // Create new SSTable
            const sstableName = `${this.collectionName}_${this.nextSSTableId++}_L0`;
            const sstable = new SSTable(this.dataDir, sstableName, 0);
            // Write entries to SSTable
            await sstable.write(entries);
            // Add to SSTables list (insert at beginning for Level 0)
            this.sstables.unshift(sstable);
            // Delete WAL after successful flush
            if (this.immutableMemtables.length === 0) {
                await this.wal.delete();
                await this.wal.open(); // Reopen for new writes
            }
            console.log(`Flushed memtable to SSTable: ${sstableName}`);
            // Trigger compaction if needed
            await this.maybeTriggerCompaction();
        }
        catch (error) {
            // If flush fails, put memtable back
            this.immutableMemtables.unshift(memtable);
            throw new StorageError(`Failed to flush immutable memtable: ${error}`);
        }
    }
    /**
     * Check if compaction should be triggered
     */
    async maybeTriggerCompaction() {
        const level0Tables = this.sstables.filter(table => table.getLevel() === 0);
        if (level0Tables.length >= this.config.maxLevel0Tables) {
            console.log(`Triggering compaction: ${level0Tables.length} Level 0 tables`);
            // TODO: Implement compaction in next phase
        }
    }
    /**
     * Recover from WAL on startup
     */
    async recoverFromWAL() {
        if (!(await this.wal.exists())) {
            return;
        }
        try {
            const batches = await this.wal.replay();
            for (const batch of batches) {
                for (const entry of batch) {
                    if (entry.type === 'PUT' && entry.value) {
                        this.activeMemtable.put(entry.key, entry.value, entry.timestamp);
                    }
                    else if (entry.type === 'DELETE') {
                        this.activeMemtable.delete(entry.key, entry.timestamp);
                    }
                }
            }
            console.log(`Recovered ${batches.length} batches from WAL`);
        }
        catch (error) {
            throw new StorageError(`Failed to recover from WAL: ${error}`);
        }
    }
    /**
     * Load existing SSTables from disk
     */
    async loadSSTables() {
        try {
            const files = await fs.readdir(this.dataDir);
            const sstableFiles = files
                .filter(file => file.endsWith('.sst') && file.startsWith(this.collectionName))
                .sort(); // Load in order
            for (const file of sstableFiles) {
                const basename = path.basename(file, '.sst');
                const parts = basename.split('_');
                if (parts.length >= 3) {
                    const lastPart = parts[parts.length - 1];
                    const level = lastPart ? parseInt(lastPart.substring(1)) || 0 : 0;
                    const sstable = new SSTable(this.dataDir, basename, level);
                    if (await sstable.exists()) {
                        this.sstables.push(sstable);
                    }
                }
            }
            // Sort SSTables by level and creation time
            this.sstables.sort((a, b) => {
                if (a.getLevel() !== b.getLevel()) {
                    return a.getLevel() - b.getLevel();
                }
                // Within same level, newer tables first for Level 0, older first for others
                return a.getLevel() === 0 ? -1 : 1;
            });
            console.log(`Loaded ${this.sstables.length} SSTables`);
        }
        catch (error) {
            if (error.code !== 'ENOENT') {
                throw new StorageError(`Failed to load SSTables: ${error}`);
            }
        }
    }
    /**
     * Get next SSTable ID
     */
    async getNextSSTableId() {
        let maxId = 0;
        try {
            const files = await fs.readdir(this.dataDir);
            for (const file of files) {
                if (file.endsWith('.sst') && file.startsWith(this.collectionName)) {
                    const match = file.match(/_(\d+)_L\d+\.sst$/);
                    if (match && match[1]) {
                        const id = parseInt(match[1]);
                        maxId = Math.max(maxId, id);
                    }
                }
            }
        }
        catch (error) {
            if (error.code !== 'ENOENT') {
                console.warn(`Failed to determine next SSTable ID: ${error}`);
            }
        }
        return maxId + 1;
    }
    /**
     * Close the storage engine
     */
    async close() {
        try {
            // Flush any remaining data
            if (!this.activeMemtable.isEmpty()) {
                await this.flushMemtable();
                // Wait for all immutable memtables to flush
                while (this.immutableMemtables.length > 0) {
                    await this.flushImmutableMemtable();
                }
            }
            // Close WAL
            await this.wal.close();
            console.log('Storage engine closed successfully');
        }
        catch (error) {
            throw new StorageError(`Failed to close storage engine: ${error}`);
        }
    }
    /**
     * Get storage statistics
     */
    async getStats() {
        let totalSize = 0;
        for (const sstable of this.sstables) {
            totalSize += await sstable.getSize();
        }
        return {
            memtableSize: this.activeMemtable.getSize(),
            memtableEntries: this.activeMemtable.getEntryCount(),
            immutableMemtables: this.immutableMemtables.length,
            sstableCount: this.sstables.length,
            totalSize
        };
    }
}
