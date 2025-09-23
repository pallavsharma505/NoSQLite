import { StorageError } from '../types/index.js';
/**
 * Document storage wrapper that handles serialization/deserialization
 */
export class DocumentStorage {
    storageEngine;
    constructor(storageEngine) {
        this.storageEngine = storageEngine;
    }
    /**
     * Store a document
     */
    async put(id, document) {
        try {
            const buffer = Buffer.from(JSON.stringify(document), 'utf8');
            await this.storageEngine.put(id, buffer);
        }
        catch (error) {
            throw new StorageError(`Failed to store document ${id}: ${error}`);
        }
    }
    /**
     * Retrieve a document
     */
    async get(id) {
        try {
            const buffer = await this.storageEngine.get(id);
            if (!buffer) {
                return null;
            }
            const documentString = buffer.toString('utf8');
            return JSON.parse(documentString);
        }
        catch (error) {
            throw new StorageError(`Failed to retrieve document ${id}: ${error}`);
        }
    }
    /**
     * Delete a document
     */
    async delete(id) {
        try {
            await this.storageEngine.delete(id);
        }
        catch (error) {
            throw new StorageError(`Failed to delete document ${id}: ${error}`);
        }
    }
    /**
     * Initialize storage
     */
    async initialize() {
        await this.storageEngine.initialize();
    }
    /**
     * Close storage
     */
    async close() {
        await this.storageEngine.close();
    }
}
