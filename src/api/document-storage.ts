import { Document, DocumentId } from '../types.js';
import { StorageError } from '../errors.js';
import { StorageEngine } from '../storage/engine.js';

/**
 * Document storage wrapper that handles serialization/deserialization
 */
export class DocumentStorage {
  constructor(private storageEngine: StorageEngine) {}

  /**
   * Store a document
   */
  async put(id: DocumentId, document: Document): Promise<void> {
    try {
      const buffer = Buffer.from(JSON.stringify(document), 'utf8');
      await this.storageEngine.put(id, buffer);
    } catch (error) {
      throw new StorageError(`Failed to store document ${id}: ${error}`);
    }
  }

  /**
   * Retrieve a document
   */
  async get(id: DocumentId): Promise<Document | null> {
    try {
      const buffer = await this.storageEngine.get(id);
      if (!buffer) {
        return null;
      }
      
      const documentString = buffer.toString('utf8');
      return JSON.parse(documentString) as Document;
    } catch (error) {
      throw new StorageError(`Failed to retrieve document ${id}: ${error}`);
    }
  }

  /**
   * Delete a document
   */
  async delete(id: DocumentId): Promise<void> {
    try {
      await this.storageEngine.delete(id);
    } catch (error) {
      throw new StorageError(`Failed to delete document ${id}: ${error}`);
    }
  }

  /**
   * Initialize storage
   */
  async initialize(): Promise<void> {
    await this.storageEngine.initialize();
  }

  /**
   * Close storage
   */
  async close(): Promise<void> {
    await this.storageEngine.close();
  }
}