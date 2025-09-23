import { SSTable } from './sstable.js';
import { StorageError } from '../types/index.js';
/**
 * Compaction manager handles background compaction of SSTables
 * Implements leveled compaction strategy
 */
export class Compactor {
    dataDir;
    collectionName;
    isCompacting = false;
    compactionQueue = [];
    constructor(dataDir, collectionName) {
        this.dataDir = dataDir;
        this.collectionName = collectionName;
    }
    /**
     * Add a compaction task to the queue
     */
    async scheduleCompaction(task) {
        this.compactionQueue.push(task);
        if (!this.isCompacting) {
            await this.processCompactionQueue();
        }
    }
    /**
     * Check if Level 0 needs compaction
     */
    shouldCompactLevel0(level0Tables) {
        return level0Tables.length >= 4; // Trigger at 4 Level 0 tables
    }
    /**
     * Check if a level needs compaction
     */
    async shouldCompactLevel(level, tablesAtLevel) {
        const maxSizeForLevel = this.getMaxSizeForLevel(level);
        let currentSize = 0;
        for (const table of tablesAtLevel) {
            currentSize += await table.getSize();
        }
        return currentSize > maxSizeForLevel;
    }
    /**
     * Perform Level 0 compaction (all Level 0 tables to Level 1)
     */
    async compactLevel0(level0Tables, level1Tables) {
        if (level0Tables.length === 0)
            return [];
        try {
            this.isCompacting = true;
            // Get key range from Level 0 tables
            const { minKey, maxKey } = await this.getKeyRange(level0Tables);
            // Find overlapping tables in Level 1
            const overlappingLevel1 = await this.findOverlappingTables(level1Tables, minKey, maxKey);
            // All input tables
            const inputTables = [...level0Tables, ...overlappingLevel1];
            // Perform k-way merge
            const mergedEntries = await this.kWayMerge(inputTables);
            // Create new Level 1 tables
            const outputTables = await this.createOutputTables(mergedEntries, 1);
            // Clean up input tables
            await this.cleanupTables(inputTables);
            console.log(`Compacted ${inputTables.length} tables to ${outputTables.length} Level 1 tables`);
            return outputTables;
        }
        finally {
            this.isCompacting = false;
        }
    }
    /**
     * Perform leveled compaction (Level N to Level N+1)
     */
    async compactLevel(sourceLevel, sourceTables, nextLevelTables) {
        if (sourceTables.length === 0)
            return [];
        try {
            this.isCompacting = true;
            // Pick one table from source level (oldest/largest)
            const selectedTable = this.selectTableForCompaction(sourceTables);
            // Get key range
            const metadata = await selectedTable.getMetadata();
            if (!metadata) {
                throw new StorageError('Unable to get metadata for selected table');
            }
            // Find overlapping tables in next level
            const overlappingTables = await this.findOverlappingTables(nextLevelTables, metadata.minKey, metadata.maxKey);
            // All input tables
            const inputTables = [selectedTable, ...overlappingTables];
            // Perform k-way merge
            const mergedEntries = await this.kWayMerge(inputTables);
            // Create new tables at next level
            const outputTables = await this.createOutputTables(mergedEntries, sourceLevel + 1);
            // Clean up input tables
            await this.cleanupTables(inputTables);
            console.log(`Compacted Level ${sourceLevel} -> Level ${sourceLevel + 1}: ` +
                `${inputTables.length} -> ${outputTables.length} tables`);
            return outputTables;
        }
        finally {
            this.isCompacting = false;
        }
    }
    /**
     * K-way merge of multiple SSTables
     */
    async kWayMerge(tables) {
        const iterators = [];
        // Initialize iterators for each table
        for (const table of tables) {
            const entries = await table.getRange();
            iterators.push({ entries, position: 0 });
        }
        const result = [];
        const heap = [];
        // Initialize heap with first entry from each iterator
        for (let i = 0; i < iterators.length; i++) {
            const iterator = iterators[i];
            if (iterator && iterator.entries.length > 0) {
                const firstEntry = iterator.entries[0];
                if (firstEntry) {
                    const [key, entry] = firstEntry;
                    if (key && entry) {
                        heap.push({
                            key,
                            entry,
                            tableIndex: i,
                            position: 0
                        });
                    }
                }
            }
        }
        // Sort heap by key
        heap.sort((a, b) => a.key.localeCompare(b.key));
        let lastKey = null;
        while (heap.length > 0) {
            // Get item with smallest key
            const item = heap.shift();
            if (!item)
                break;
            // Only keep the most recent version of each key (first one we see)
            // Since we process newer tables first, the first occurrence is the newest
            if (item.key !== lastKey) {
                // Skip tombstones in compacted output (they've served their purpose)
                if (item.entry.value !== null) {
                    result.push([item.key, item.entry]);
                }
                lastKey = item.key;
            }
            // Advance the iterator and add next item to heap
            const iterator = iterators[item.tableIndex];
            if (iterator && item.position + 1 < iterator.entries.length) {
                const nextPosition = item.position + 1;
                const nextEntry = iterator.entries[nextPosition];
                if (nextEntry) {
                    const [key, entry] = nextEntry;
                    if (key && entry) {
                        const newItem = {
                            key,
                            entry,
                            tableIndex: item.tableIndex,
                            position: nextPosition
                        };
                        // Insert in sorted order
                        let insertIndex = 0;
                        while (insertIndex < heap.length && heap[insertIndex].key < key) {
                            insertIndex++;
                        }
                        heap.splice(insertIndex, 0, newItem);
                    }
                }
            }
        }
        return result;
    }
    /**
     * Create output tables from merged entries
     */
    async createOutputTables(entries, level) {
        if (entries.length === 0)
            return [];
        const maxTableSize = this.getMaxTableSizeForLevel(level);
        const tables = [];
        let currentEntries = [];
        let currentSize = 0;
        let tableIndex = 0;
        for (const [key, entry] of entries) {
            const entrySize = Buffer.byteLength(key, 'utf8') + (entry.value?.length || 0) + 16;
            // If adding this entry would exceed max size, create a new table
            if (currentSize + entrySize > maxTableSize && currentEntries.length > 0) {
                const tableName = `${this.collectionName}_${Date.now()}_${tableIndex++}_L${level}`;
                const table = new SSTable(this.dataDir, tableName, level);
                await table.write(currentEntries);
                tables.push(table);
                currentEntries = [];
                currentSize = 0;
            }
            currentEntries.push([key, entry]);
            currentSize += entrySize;
        }
        // Create final table if there are remaining entries
        if (currentEntries.length > 0) {
            const tableName = `${this.collectionName}_${Date.now()}_${tableIndex++}_L${level}`;
            const table = new SSTable(this.dataDir, tableName, level);
            await table.write(currentEntries);
            tables.push(table);
        }
        return tables;
    }
    /**
     * Get key range from a set of tables
     */
    async getKeyRange(tables) {
        let minKey = '';
        let maxKey = '';
        for (const table of tables) {
            const metadata = await table.getMetadata();
            if (metadata) {
                if (!minKey || metadata.minKey < minKey) {
                    minKey = metadata.minKey;
                }
                if (!maxKey || metadata.maxKey > maxKey) {
                    maxKey = metadata.maxKey;
                }
            }
        }
        return { minKey, maxKey };
    }
    /**
     * Find tables that overlap with the given key range
     */
    async findOverlappingTables(tables, minKey, maxKey) {
        const overlapping = [];
        for (const table of tables) {
            const metadata = await table.getMetadata();
            if (metadata) {
                // Check if ranges overlap
                if (metadata.maxKey >= minKey && metadata.minKey <= maxKey) {
                    overlapping.push(table);
                }
            }
        }
        return overlapping;
    }
    /**
     * Select a table for compaction (oldest or largest)
     */
    selectTableForCompaction(tables) {
        if (tables.length === 0) {
            throw new StorageError('No tables to select for compaction');
        }
        // For now, just pick the first table
        // Could be improved to pick based on size, age, or other criteria
        const selectedTable = tables[0];
        if (!selectedTable) {
            throw new StorageError('No valid table found for compaction');
        }
        return selectedTable;
    }
    /**
     * Clean up (delete) input tables after successful compaction
     */
    async cleanupTables(tables) {
        await Promise.allSettled(tables.map(table => table.delete()));
    }
    /**
     * Process the compaction queue
     */
    async processCompactionQueue() {
        while (this.compactionQueue.length > 0 && !this.isCompacting) {
            const task = this.compactionQueue.shift();
            if (task) {
                try {
                    await this.executeCompactionTask(task);
                }
                catch (error) {
                    console.error(`Compaction failed: ${error}`);
                }
            }
        }
    }
    /**
     * Execute a specific compaction task
     */
    async executeCompactionTask(task) {
        // Load input tables
        const inputTables = [];
        for (const tableName of task.inputTables) {
            const table = new SSTable(this.dataDir, tableName, task.level);
            if (await table.exists()) {
                inputTables.push(table);
            }
        }
        if (inputTables.length === 0)
            return;
        // Perform merge
        const mergedEntries = await this.kWayMerge(inputTables);
        // Create output tables
        await this.createOutputTables(mergedEntries, task.outputLevel);
        // Clean up input tables
        await this.cleanupTables(inputTables);
    }
    /**
     * Get maximum size for a level (exponential growth)
     */
    getMaxSizeForLevel(level) {
        // Level 1: 10MB, Level 2: 100MB, Level 3: 1GB, etc.
        return 10 * 1024 * 1024 * Math.pow(10, level - 1);
    }
    /**
     * Get maximum table size for a level
     */
    getMaxTableSizeForLevel(_level) {
        // Level 0: 2MB, Level 1+: 2MB
        return 2 * 1024 * 1024;
    }
    /**
     * Check if currently compacting
     */
    isCurrentlyCompacting() {
        return this.isCompacting;
    }
    /**
     * Get compaction queue length
     */
    getQueueLength() {
        return this.compactionQueue.length;
    }
}
