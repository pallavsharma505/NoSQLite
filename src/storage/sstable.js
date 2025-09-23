import * as fs from 'fs/promises';
import * as path from 'path';
import { createHash } from 'crypto';
import { StorageError } from '../types/index.js';
/**
 * Simple Bloom Filter implementation
 */
class SimpleBloomFilter {
    bits;
    hashCount;
    size;
    constructor(expectedElements, falsePositiveRate = 0.01) {
        // Calculate optimal size and hash functions
        this.size = Math.ceil(-(expectedElements * Math.log(falsePositiveRate)) / (Math.log(2) ** 2));
        this.hashCount = Math.ceil((this.size / expectedElements) * Math.log(2));
        this.bits = new Uint8Array(Math.ceil(this.size / 8));
    }
    hash(item, seed) {
        const hash = createHash('md5');
        hash.update(item + seed.toString());
        const digest = hash.digest();
        return (digest.readUInt32BE(0) % this.size);
    }
    add(item) {
        for (let i = 0; i < this.hashCount; i++) {
            const bitIndex = this.hash(item, i);
            const byteIndex = Math.floor(bitIndex / 8);
            const bitOffset = bitIndex % 8;
            if (byteIndex < this.bits.length) {
                this.bits[byteIndex] |= (1 << bitOffset);
            }
        }
    }
    test(item) {
        for (let i = 0; i < this.hashCount; i++) {
            const bitIndex = this.hash(item, i);
            const byteIndex = Math.floor(bitIndex / 8);
            const bitOffset = bitIndex % 8;
            if (byteIndex >= this.bits.length || !(this.bits[byteIndex] & (1 << bitOffset))) {
                return false;
            }
        }
        return true;
    }
    serialize() {
        const header = Buffer.alloc(12);
        header.writeUInt32BE(this.size, 0);
        header.writeUInt32BE(this.hashCount, 4);
        header.writeUInt32BE(this.bits.length, 8);
        return Buffer.concat([header, Buffer.from(this.bits)]);
    }
    static deserialize(data) {
        const size = data.readUInt32BE(0);
        const hashCount = data.readUInt32BE(4);
        const bitsLength = data.readUInt32BE(8);
        const bits = new Uint8Array(data.subarray(12, 12 + bitsLength));
        const filter = Object.create(SimpleBloomFilter.prototype);
        filter.size = size;
        filter.hashCount = hashCount;
        filter.bits = bits;
        return filter;
    }
}
/**
 * SSTable (Sorted String Table) implementation
 * Provides persistent, immutable, sorted storage for key-value pairs
 */
export class SSTable {
    dataDir;
    tableName;
    level;
    filePath;
    indexPath;
    metadataPath;
    bloomFilterPath;
    index = [];
    metadata = null;
    bloomFilter = null;
    constructor(dataDir, tableName, level = 0) {
        this.dataDir = dataDir;
        this.tableName = tableName;
        this.level = level;
        this.filePath = path.join(dataDir, `${tableName}.sst`);
        this.indexPath = path.join(dataDir, `${tableName}.idx`);
        this.metadataPath = path.join(dataDir, `${tableName}.meta`);
        this.bloomFilterPath = path.join(dataDir, `${tableName}.bloom`);
    }
    /**
     * Write entries to SSTable from a sorted list
     */
    async write(entries) {
        if (entries.length === 0) {
            throw new StorageError('Cannot write empty SSTable');
        }
        try {
            // Ensure data directory exists
            await fs.mkdir(this.dataDir, { recursive: true });
            // Create bloom filter
            this.bloomFilter = new SimpleBloomFilter(entries.length);
            // Write data blocks and build index
            const fileHandle = await fs.open(this.filePath, 'w');
            const indexEntries = [];
            let currentOffset = 0;
            const blockSize = 4096; // 4KB blocks
            let currentBlock = [];
            let currentBlockSize = 0;
            for (const [key, entry] of entries) {
                // Add to bloom filter
                this.bloomFilter.add(key);
                // Estimate entry size
                const valueSize = entry.value ? entry.value.length : 0;
                const entrySize = Buffer.byteLength(key, 'utf8') + valueSize + 16; // 16 bytes overhead
                // If adding this entry would exceed block size, flush current block
                if (currentBlockSize + entrySize > blockSize && currentBlock.length > 0) {
                    const blockData = this.serializeBlock(currentBlock);
                    await fileHandle.write(blockData, 0, blockData.length, currentOffset);
                    // Add to index
                    const lastKey = currentBlock[currentBlock.length - 1]?.[0];
                    if (lastKey) {
                        indexEntries.push({
                            lastKey,
                            offset: currentOffset,
                            size: blockData.length
                        });
                    }
                    currentOffset += blockData.length;
                    currentBlock = [];
                    currentBlockSize = 0;
                }
                currentBlock.push([key, entry]);
                currentBlockSize += entrySize;
            }
            // Write final block if not empty
            if (currentBlock.length > 0) {
                const blockData = this.serializeBlock(currentBlock);
                await fileHandle.write(blockData, 0, blockData.length, currentOffset);
                const lastKey = currentBlock[currentBlock.length - 1]?.[0];
                if (lastKey) {
                    indexEntries.push({
                        lastKey,
                        offset: currentOffset,
                        size: blockData.length
                    });
                }
            }
            await fileHandle.close();
            // Write index
            await this.writeIndex(indexEntries);
            // Write metadata
            const firstKey = entries[0]?.[0] || '';
            const lastKey = entries[entries.length - 1]?.[0] || '';
            const stats = await fs.stat(this.filePath);
            const metadata = {
                level: this.level,
                minKey: firstKey,
                maxKey: lastKey,
                keyCount: entries.length,
                fileSize: stats.size,
                createdAt: Date.now()
            };
            await this.writeMetadata(metadata);
            // Write bloom filter
            await this.writeBloomFilter();
            this.index = indexEntries;
            this.metadata = metadata;
        }
        catch (error) {
            throw new StorageError(`Failed to write SSTable: ${error}`);
        }
    }
    /**
     * Read a value by key from the SSTable
     */
    async get(key) {
        try {
            // Load index if not loaded
            if (this.index.length === 0) {
                await this.loadIndex();
            }
            // Load bloom filter if not loaded
            if (!this.bloomFilter) {
                await this.loadBloomFilter();
            }
            // Check bloom filter first
            if (this.bloomFilter && !this.bloomFilter.test(key)) {
                return null; // Definitely not in this SSTable
            }
            // Find the block that might contain the key
            const blockIndex = this.findBlockIndex(key);
            if (blockIndex === -1) {
                return null;
            }
            // Read and search the block
            const block = await this.readBlock(blockIndex);
            return this.searchBlock(block, key);
        }
        catch (error) {
            throw new StorageError(`Failed to read from SSTable: ${error}`);
        }
    }
    /**
     * Get all entries in a key range
     */
    async getRange(startKey, endKey) {
        const result = [];
        if (this.index.length === 0) {
            await this.loadIndex();
        }
        for (let i = 0; i < this.index.length; i++) {
            const indexEntry = this.index[i];
            if (!indexEntry)
                continue;
            // Skip blocks that are completely before startKey
            if (startKey && indexEntry.lastKey < startKey) {
                continue;
            }
            const block = await this.readBlock(i);
            for (const [key, entry] of block) {
                if (startKey && key < startKey)
                    continue;
                if (endKey && key > endKey)
                    return result;
                result.push([key, entry]);
            }
            // If we've passed endKey, we're done
            if (endKey && indexEntry.lastKey > endKey) {
                break;
            }
        }
        return result;
    }
    /**
     * Load metadata from disk
     */
    async loadMetadata() {
        try {
            const data = await fs.readFile(this.metadataPath);
            this.metadata = JSON.parse(data.toString('utf8'));
            return this.metadata;
        }
        catch (error) {
            if (error.code === 'ENOENT') {
                return null;
            }
            throw new StorageError(`Failed to load SSTable metadata: ${error}`);
        }
    }
    /**
     * Get metadata (load if necessary)
     */
    async getMetadata() {
        if (!this.metadata) {
            await this.loadMetadata();
        }
        return this.metadata;
    }
    /**
     * Check if SSTable exists
     */
    async exists() {
        try {
            await fs.access(this.filePath);
            return true;
        }
        catch {
            return false;
        }
    }
    /**
     * Delete the SSTable and all associated files
     */
    async delete() {
        const files = [this.filePath, this.indexPath, this.metadataPath, this.bloomFilterPath];
        await Promise.allSettled(files.map(file => fs.unlink(file)));
    }
    /**
     * Get file size
     */
    async getSize() {
        try {
            const stats = await fs.stat(this.filePath);
            return stats.size;
        }
        catch {
            return 0;
        }
    }
    serializeBlock(entries) {
        const buffers = [];
        for (const [key, entry] of entries) {
            const keyBuffer = Buffer.from(key, 'utf8');
            const keyLength = keyBuffer.length;
            let valueBuffer = Buffer.alloc(0);
            let valueLength = 0;
            let isTombstone = 0;
            if (entry.value === null) {
                isTombstone = 1;
            }
            else {
                valueBuffer = Buffer.from(entry.value);
                valueLength = valueBuffer.length;
            }
            // Format: [KeyLen(4)][ValueLen(4)][Tombstone(1)][Timestamp(8)][Key][Value]
            const header = Buffer.alloc(17);
            header.writeUInt32BE(keyLength, 0);
            header.writeUInt32BE(valueLength, 4);
            header.writeUInt8(isTombstone, 8);
            header.writeBigUInt64BE(BigInt(entry.timestamp), 9);
            buffers.push(header, keyBuffer, valueBuffer);
        }
        return Buffer.concat(buffers);
    }
    deserializeBlock(data) {
        const entries = [];
        let offset = 0;
        while (offset < data.length) {
            if (offset + 17 > data.length)
                break;
            const keyLength = data.readUInt32BE(offset);
            const valueLength = data.readUInt32BE(offset + 4);
            const isTombstone = data.readUInt8(offset + 8);
            const timestamp = Number(data.readBigUInt64BE(offset + 9));
            offset += 17;
            if (offset + keyLength + valueLength > data.length)
                break;
            const key = data.subarray(offset, offset + keyLength).toString('utf8');
            offset += keyLength;
            let value = null;
            if (!isTombstone && valueLength > 0) {
                value = data.subarray(offset, offset + valueLength);
            }
            offset += valueLength;
            const entry = { key, value, timestamp };
            entries.push([key, entry]);
        }
        return entries;
    }
    async writeIndex(indexEntries) {
        const data = JSON.stringify(indexEntries);
        await fs.writeFile(this.indexPath, data, 'utf8');
    }
    async loadIndex() {
        try {
            const data = await fs.readFile(this.indexPath, 'utf8');
            this.index = JSON.parse(data);
        }
        catch (error) {
            if (error.code !== 'ENOENT') {
                throw new StorageError(`Failed to load SSTable index: ${error}`);
            }
        }
    }
    async writeMetadata(metadata) {
        const data = JSON.stringify(metadata);
        await fs.writeFile(this.metadataPath, data, 'utf8');
    }
    async writeBloomFilter() {
        if (this.bloomFilter) {
            const data = this.bloomFilter.serialize();
            await fs.writeFile(this.bloomFilterPath, data);
        }
    }
    async loadBloomFilter() {
        try {
            const data = await fs.readFile(this.bloomFilterPath);
            this.bloomFilter = SimpleBloomFilter.deserialize(data);
        }
        catch (error) {
            if (error.code !== 'ENOENT') {
                console.warn(`Failed to load bloom filter: ${error}`);
            }
        }
    }
    findBlockIndex(key) {
        // Binary search to find the block that might contain the key
        let left = 0;
        let right = this.index.length - 1;
        while (left <= right) {
            const mid = Math.floor((left + right) / 2);
            const indexEntry = this.index[mid];
            if (!indexEntry)
                break;
            if (key <= indexEntry.lastKey) {
                // Key might be in this block or earlier
                const prevIndex = this.index[mid - 1];
                if (mid === 0 || !prevIndex || key > prevIndex.lastKey) {
                    return mid;
                }
                right = mid - 1;
            }
            else {
                left = mid + 1;
            }
        }
        return -1;
    }
    async readBlock(blockIndex) {
        const indexEntry = this.index[blockIndex];
        if (!indexEntry) {
            return [];
        }
        const fileHandle = await fs.open(this.filePath, 'r');
        const buffer = Buffer.alloc(indexEntry.size);
        await fileHandle.read(buffer, 0, indexEntry.size, indexEntry.offset);
        await fileHandle.close();
        return this.deserializeBlock(buffer);
    }
    searchBlock(block, key) {
        // Binary search within the block
        let left = 0;
        let right = block.length - 1;
        while (left <= right) {
            const mid = Math.floor((left + right) / 2);
            const entry = block[mid];
            if (!entry)
                break;
            const [entryKey, entryValue] = entry;
            if (entryKey === key) {
                return entryValue;
            }
            else if (entryKey < key) {
                left = mid + 1;
            }
            else {
                right = mid - 1;
            }
        }
        return null;
    }
    /**
     * Get the table name
     */
    getTableName() {
        return this.tableName;
    }
    /**
     * Get the file path
     */
    getFilePath() {
        return this.filePath;
    }
    /**
     * Get the level
     */
    getLevel() {
        return this.level;
    }
}
