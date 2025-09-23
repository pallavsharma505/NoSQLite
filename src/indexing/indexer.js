import { BTree } from './btree.js';
import { IndexError } from '../types/index.js';
import * as fs from 'fs/promises';
import * as path from 'path';
/**
 * Index manager handles all secondary indexes for a collection
 */
export class IndexManager {
    collectionName;
    indexes = new Map();
    dataDir;
    constructor(baseDataDir, collectionName) {
        this.collectionName = collectionName;
        this.dataDir = path.join(baseDataDir, 'indexes', collectionName);
    }
    /**
     * Initialize the index manager
     */
    async initialize() {
        try {
            await fs.mkdir(this.dataDir, { recursive: true });
            // Load existing indexes
            await this.loadExistingIndexes();
        }
        catch (error) {
            throw new IndexError(`Failed to initialize index manager: ${error}`);
        }
    }
    /**
     * Create a new index
     */
    async createIndex(definition, options = {}) {
        // Generate index name
        const indexName = options.name || this.generateIndexName(definition);
        if (this.indexes.has(indexName)) {
            throw new IndexError(`Index '${indexName}' already exists`);
        }
        try {
            // Create B-Tree for the index
            const btree = new BTree(this.dataDir, indexName);
            await btree.initialize();
            // Store index metadata
            const indexInfo = {
                btree,
                definition,
                options
            };
            this.indexes.set(indexName, indexInfo);
            // Save index metadata
            await this.saveIndexMetadata(indexName, definition, options);
            console.log(`Created index '${indexName}' for collection '${this.collectionName}'`);
            return indexName;
        }
        catch (error) {
            throw new IndexError(`Failed to create index '${indexName}': ${error}`);
        }
    }
    /**
     * Drop an index
     */
    async dropIndex(indexName) {
        const indexInfo = this.indexes.get(indexName);
        if (!indexInfo) {
            return false;
        }
        try {
            // Drop the B-Tree
            await indexInfo.btree.drop();
            // Remove from memory
            this.indexes.delete(indexName);
            // Remove metadata file
            const metadataPath = path.join(this.dataDir, `${indexName}.meta`);
            await fs.unlink(metadataPath).catch(() => {
                // Ignore if file doesn't exist
            });
            console.log(`Dropped index '${indexName}'`);
            return true;
        }
        catch (error) {
            throw new IndexError(`Failed to drop index '${indexName}': ${error}`);
        }
    }
    /**
     * Update indexes when a document is inserted
     */
    async insertDocument(document) {
        if (!document._id) {
            throw new IndexError('Document must have an _id');
        }
        const documentId = document._id;
        for (const [indexName, indexInfo] of this.indexes) {
            try {
                const fieldValues = this.extractFieldValues(document, indexInfo.definition);
                for (const value of fieldValues) {
                    await indexInfo.btree.insert(value, documentId);
                }
                await indexInfo.btree.save();
            }
            catch (error) {
                console.error(`Failed to update index '${indexName}' for insert:`, error);
            }
        }
    }
    /**
     * Update indexes when a document is updated
     */
    async updateDocument(oldDocument, newDocument) {
        if (!oldDocument._id || !newDocument._id) {
            throw new IndexError('Documents must have an _id');
        }
        const documentId = oldDocument._id;
        for (const [indexName, indexInfo] of this.indexes) {
            try {
                // Remove old values
                const oldValues = this.extractFieldValues(oldDocument, indexInfo.definition);
                for (const value of oldValues) {
                    await indexInfo.btree.delete(value, documentId);
                }
                // Add new values
                const newValues = this.extractFieldValues(newDocument, indexInfo.definition);
                for (const value of newValues) {
                    await indexInfo.btree.insert(value, documentId);
                }
                await indexInfo.btree.save();
            }
            catch (error) {
                console.error(`Failed to update index '${indexName}' for update:`, error);
            }
        }
    }
    /**
     * Update indexes when a document is deleted
     */
    async deleteDocument(document) {
        if (!document._id) {
            throw new IndexError('Document must have an _id');
        }
        const documentId = document._id;
        for (const [indexName, indexInfo] of this.indexes) {
            try {
                const fieldValues = this.extractFieldValues(document, indexInfo.definition);
                for (const value of fieldValues) {
                    await indexInfo.btree.delete(value, documentId);
                }
                await indexInfo.btree.save();
            }
            catch (error) {
                console.error(`Failed to update index '${indexName}' for delete:`, error);
            }
        }
    }
    /**
     * Find documents using an index
     */
    async findByIndex(indexName, value) {
        const indexInfo = this.indexes.get(indexName);
        if (!indexInfo) {
            throw new IndexError(`Index '${indexName}' not found`);
        }
        return await indexInfo.btree.search(value);
    }
    /**
     * Find documents using range query on an index
     */
    async findByIndexRange(indexName, minValue, maxValue) {
        const indexInfo = this.indexes.get(indexName);
        if (!indexInfo) {
            throw new IndexError(`Index '${indexName}' not found`);
        }
        const results = await indexInfo.btree.searchRange(minValue, maxValue);
        const documentIds = [];
        for (const result of results) {
            documentIds.push(...result.documentIds);
        }
        // Remove duplicates
        return [...new Set(documentIds)];
    }
    /**
     * Get the best index for a query filter
     */
    getBestIndexForQuery(filter) {
        for (const [indexName, indexInfo] of this.indexes) {
            const fields = Object.keys(indexInfo.definition);
            for (const field of fields) {
                if (field in filter) {
                    const value = filter[field];
                    // Check for exact match
                    if (typeof value !== 'object' || value === null) {
                        return {
                            indexName,
                            field,
                            value,
                            isRange: false
                        };
                    }
                    // Check for range queries
                    if (value.$gt !== undefined || value.$gte !== undefined ||
                        value.$lt !== undefined || value.$lte !== undefined) {
                        return {
                            indexName,
                            field,
                            value,
                            isRange: true
                        };
                    }
                    // Check for $in queries
                    if (Array.isArray(value.$in)) {
                        return {
                            indexName,
                            field,
                            value: value.$in,
                            isRange: false
                        };
                    }
                }
            }
        }
        return null;
    }
    /**
     * List all indexes
     */
    listIndexes() {
        return Array.from(this.indexes.keys());
    }
    /**
     * Get index information
     */
    getIndexInfo(indexName) {
        const indexInfo = this.indexes.get(indexName);
        if (!indexInfo) {
            return null;
        }
        return {
            definition: indexInfo.definition,
            options: indexInfo.options
        };
    }
    /**
     * Extract field values from a document based on index definition
     */
    extractFieldValues(document, definition) {
        const values = [];
        for (const fieldPath of Object.keys(definition)) {
            const value = this.getNestedValue(document, fieldPath);
            if (value !== undefined) {
                values.push(value);
            }
        }
        return values;
    }
    /**
     * Get nested value from document using dot notation
     */
    getNestedValue(obj, path) {
        const parts = path.split('.');
        let current = obj;
        for (const part of parts) {
            if (current && typeof current === 'object' && part in current) {
                current = current[part];
            }
            else {
                return undefined;
            }
        }
        return current;
    }
    /**
     * Generate index name from definition
     */
    generateIndexName(definition) {
        const fields = Object.keys(definition);
        const directions = Object.values(definition);
        const name = fields.join('_') + '_' + directions.join('_');
        return name.replace(/[^a-zA-Z0-9_]/g, '_');
    }
    /**
     * Save index metadata to disk
     */
    async saveIndexMetadata(indexName, definition, options) {
        const metadata = {
            name: indexName,
            definition,
            options,
            createdAt: Date.now()
        };
        const metadataPath = path.join(this.dataDir, `${indexName}.meta`);
        await fs.writeFile(metadataPath, JSON.stringify(metadata, null, 2), 'utf8');
    }
    /**
     * Load existing indexes from disk
     */
    async loadExistingIndexes() {
        try {
            const files = await fs.readdir(this.dataDir);
            const metadataFiles = files.filter(file => file.endsWith('.meta'));
            for (const file of metadataFiles) {
                try {
                    const metadataPath = path.join(this.dataDir, file);
                    const metadataContent = await fs.readFile(metadataPath, 'utf8');
                    const metadata = JSON.parse(metadataContent);
                    const indexName = metadata.name;
                    const btree = new BTree(this.dataDir, indexName);
                    if (await btree.exists()) {
                        await btree.initialize();
                        this.indexes.set(indexName, {
                            btree,
                            definition: metadata.definition,
                            options: metadata.options || {}
                        });
                        console.log(`Loaded index '${indexName}'`);
                    }
                }
                catch (error) {
                    console.error(`Failed to load index from ${file}:`, error);
                }
            }
        }
        catch (error) {
            if (error.code !== 'ENOENT') {
                throw new IndexError(`Failed to load existing indexes: ${error}`);
            }
        }
    }
    /**
     * Close all indexes
     */
    async close() {
        for (const [indexName, indexInfo] of this.indexes) {
            try {
                await indexInfo.btree.save();
            }
            catch (error) {
                console.error(`Failed to save index '${indexName}' on close:`, error);
            }
        }
    }
}
