import { StorageError } from '../types/index.js';
/**
 * Skip List implementation for the Memtable
 * Provides O(log n) average time complexity for search, insert, and delete operations
 * while maintaining sorted order of keys
 */
export class SkipList {
    head;
    maxLevel;
    level;
    size;
    probability = 0.5;
    constructor(maxLevel = 16) {
        this.maxLevel = maxLevel;
        this.level = 0;
        this.size = 0;
        // Create sentinel head node
        this.head = {
            key: '',
            value: { key: '', value: null, timestamp: 0 },
            forward: new Array(maxLevel + 1).fill(null)
        };
    }
    /**
     * Insert or update a key-value pair
     */
    insert(key, value) {
        const update = new Array(this.maxLevel + 1);
        let current = this.head;
        // Find position to insert
        for (let i = this.level; i >= 0; i--) {
            while (current.forward[i] && current.forward[i].key < key) {
                current = current.forward[i];
            }
            update[i] = current;
        }
        current = current.forward[0] || this.head;
        // If key exists, update the value
        if (current && current.key === key && current !== this.head) {
            current.value = value;
            return;
        }
        // Generate random level for new node
        const newLevel = this.randomLevel();
        // If new level is greater than current level, update level
        if (newLevel > this.level) {
            for (let i = this.level + 1; i <= newLevel; i++) {
                update[i] = this.head;
            }
            this.level = newLevel;
        }
        // Create new node
        const newNode = {
            key,
            value,
            forward: new Array(this.maxLevel + 1).fill(null)
        };
        // Update forward pointers
        for (let i = 0; i <= newLevel; i++) {
            const updateNode = update[i];
            if (updateNode) {
                newNode.forward[i] = updateNode.forward[i] ?? null;
                updateNode.forward[i] = newNode;
            }
        }
        this.size++;
    }
    /**
     * Search for a key and return its value
     */
    search(key) {
        let current = this.head;
        // Start from highest level and move down
        for (let i = this.level; i >= 0; i--) {
            while (current.forward[i] && current.forward[i].key < key) {
                current = current.forward[i];
            }
        }
        current = current.forward[0] || this.head;
        if (current && current.key === key && current !== this.head) {
            return current.value;
        }
        return null;
    }
    /**
     * Delete a key (mark as tombstone)
     */
    delete(key) {
        const update = new Array(this.maxLevel + 1);
        let current = this.head;
        // Find the node to delete
        for (let i = this.level; i >= 0; i--) {
            while (current.forward[i] && current.forward[i].key < key) {
                current = current.forward[i];
            }
            update[i] = current;
        }
        current = current.forward[0] || this.head;
        // If key exists, mark as tombstone instead of removing
        if (current && current.key === key && current !== this.head) {
            current.value = {
                key,
                value: null, // null indicates tombstone
                timestamp: Date.now()
            };
            return true;
        }
        return false;
    }
    /**
     * Iterate through all entries in sorted order
     */
    *entries() {
        let current = this.head.forward[0];
        while (current) {
            yield [current.key, current.value];
            current = current.forward[0];
        }
    }
    /**
     * Get all entries as an array (for flushing to SSTable)
     */
    toArray() {
        return Array.from(this.entries());
    }
    /**
     * Get the number of entries
     */
    getSize() {
        return this.size;
    }
    /**
     * Check if the skip list is empty
     */
    isEmpty() {
        return this.size === 0;
    }
    /**
     * Clear all entries
     */
    clear() {
        this.head = {
            key: '',
            value: { key: '', value: null, timestamp: 0 },
            forward: new Array(this.maxLevel + 1).fill(null)
        };
        this.level = 0;
        this.size = 0;
    }
    /**
     * Get iterator for range queries
     */
    *range(startKey, endKey) {
        let current = this.head.forward[0];
        // Skip to start key if specified
        if (startKey) {
            while (current && current.key < startKey) {
                current = current.forward[0];
            }
        }
        // Yield entries until end key
        while (current) {
            if (endKey && current.key > endKey) {
                break;
            }
            yield [current.key, current.value];
            current = current.forward[0];
        }
    }
    /**
     * Generate random level for new node
     */
    randomLevel() {
        let level = 0;
        while (Math.random() < this.probability && level < this.maxLevel) {
            level++;
        }
        return level;
    }
}
/**
 * Memtable implementation using Skip List
 * Provides fast sorted storage for recent writes
 */
export class Memtable {
    skipList;
    currentSize = 0;
    maxSize;
    isImmutable = false;
    constructor(maxSizeBytes = 4 * 1024 * 1024) {
        this.maxSize = maxSizeBytes;
        this.skipList = new SkipList();
    }
    /**
     * Put a key-value pair into the memtable
     */
    put(key, value, timestamp = Date.now()) {
        if (this.isImmutable) {
            throw new StorageError('Cannot write to immutable memtable');
        }
        const entry = {
            key,
            value,
            timestamp
        };
        // Estimate size (key + value + overhead)
        const entrySize = Buffer.byteLength(key, 'utf8') + value.length + 16; // 16 bytes overhead
        const existingEntry = this.skipList.search(key);
        if (existingEntry && existingEntry.value) {
            // Subtract old entry size
            const oldSize = Buffer.byteLength(existingEntry.key, 'utf8') + existingEntry.value.length + 16;
            this.currentSize -= oldSize;
        }
        this.skipList.insert(key, entry);
        this.currentSize += entrySize;
    }
    /**
     * Get a value by key
     */
    get(key) {
        return this.skipList.search(key);
    }
    /**
     * Delete a key (insert tombstone)
     */
    delete(key, timestamp = Date.now()) {
        if (this.isImmutable) {
            throw new StorageError('Cannot write to immutable memtable');
        }
        const tombstone = {
            key,
            value: null, // null indicates tombstone
            timestamp
        };
        const existingEntry = this.skipList.search(key);
        if (existingEntry && existingEntry.value) {
            // Subtract old entry size, add tombstone size
            const oldSize = Buffer.byteLength(existingEntry.key, 'utf8') + existingEntry.value.length + 16;
            const tombstoneSize = Buffer.byteLength(key, 'utf8') + 16;
            this.currentSize = this.currentSize - oldSize + tombstoneSize;
        }
        else {
            // New tombstone
            const tombstoneSize = Buffer.byteLength(key, 'utf8') + 16;
            this.currentSize += tombstoneSize;
        }
        this.skipList.insert(key, tombstone);
    }
    /**
     * Check if memtable should be flushed
     */
    shouldFlush() {
        return this.currentSize >= this.maxSize;
    }
    /**
     * Get current size in bytes
     */
    getSize() {
        return this.currentSize;
    }
    /**
     * Get number of entries
     */
    getEntryCount() {
        return this.skipList.getSize();
    }
    /**
     * Make memtable immutable (before flushing)
     */
    makeImmutable() {
        this.isImmutable = true;
    }
    /**
     * Check if memtable is immutable
     */
    isMemtableImmutable() {
        return this.isImmutable;
    }
    /**
     * Get all entries for flushing to SSTable
     */
    getAllEntries() {
        return this.skipList.toArray();
    }
    /**
     * Get entries in a range
     */
    getRange(startKey, endKey) {
        return Array.from(this.skipList.range(startKey, endKey));
    }
    /**
     * Check if memtable is empty
     */
    isEmpty() {
        return this.skipList.isEmpty();
    }
    /**
     * Clear all entries (for testing)
     */
    clear() {
        this.skipList.clear();
        this.currentSize = 0;
        this.isImmutable = false;
    }
    /**
     * Get the first key in the memtable
     */
    getFirstKey() {
        const entries = this.skipList.toArray();
        const firstEntry = entries[0];
        return firstEntry ? firstEntry[0] : null;
    }
    /**
     * Get the last key in the memtable
     */
    getLastKey() {
        const entries = this.skipList.toArray();
        const lastEntry = entries[entries.length - 1];
        return lastEntry ? lastEntry[0] : null;
    }
}
