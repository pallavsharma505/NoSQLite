import { Document, DocumentId, QueryFilter, QueryOptions, IndexDefinition, IndexOptions } from '../types.js';
import { DocumentStorage } from './document-storage.js';
import { IndexManager } from '../indexing/indexer.js';
import { QueryPlanner } from '../query/planner.js';
import { ValidationError } from '../errors.js';
import * as crypto from 'crypto';

/**
 * Collection provides MongoDB-compatible API for document operations
 */
export class Collection {
  private indexManager: IndexManager;
  private queryPlanner: QueryPlanner;

  constructor(
    private name: string,
    private storage: DocumentStorage,
    dataDir: string
  ) {
    this.indexManager = new IndexManager(dataDir, name);
    this.queryPlanner = new QueryPlanner(this.indexManager, this.storage);
  }

  /**
   * Initialize the collection
   */
  async initialize(): Promise<void> {
    await this.indexManager.initialize();
  }

  /**
   * Insert a single document
   */
  async insertOne(document: Omit<Document, '_id'> & { _id?: DocumentId }): Promise<{ 
    insertedId: DocumentId;
    acknowledged: boolean;
  }> {
    // Generate _id if not provided
    if (!document._id) {
      document._id = this.generateId();
    }

    const doc = document as Document;
    
    // Validate document
    this.validateDocument(doc);

    try {
      // Store in storage engine
      await this.storage.put(doc._id!, doc);

      // Update indexes
      await this.indexManager.insertDocument(doc);

      return {
        insertedId: doc._id!,
        acknowledged: true
      };

    } catch (error) {
      throw new ValidationError(`Failed to insert document: ${error}`);
    }
  }

  /**
   * Insert multiple documents
   */
  async insertMany(documents: (Omit<Document, '_id'> & { _id?: DocumentId })[]): Promise<{
    insertedIds: DocumentId[];
    insertedCount: number;
    acknowledged: boolean;
  }> {
    const insertedIds: DocumentId[] = [];
    
    for (const document of documents) {
      if (!document._id) {
        document._id = this.generateId();
      }

      const doc = document as Document;
      this.validateDocument(doc);

      try {
        await this.storage.put(doc._id!, doc);
        await this.indexManager.insertDocument(doc);
        insertedIds.push(doc._id!);
      } catch (error) {
        console.error(`Failed to insert document ${doc._id}:`, error);
        // In a real implementation, you might want to handle partial failures differently
      }
    }

    return {
      insertedIds,
      insertedCount: insertedIds.length,
      acknowledged: true
    };
  }

  /**
   * Find documents matching a filter
   */
  async find(filter: QueryFilter = {}, options: QueryOptions = {}): Promise<Document[]> {
    try {
      // Create and execute query plan
      const plan = this.queryPlanner.createPlan(filter, options);
      const documents = await this.queryPlanner.executePlan(plan, filter, options);

      // Apply projection if specified
      if (options.projection) {
        return documents.map(doc => this.applyProjection(doc, options.projection!));
      }

      return documents;

    } catch (error) {
      throw new ValidationError(`Find operation failed: ${error}`);
    }
  }

  /**
   * Find a single document
   */
  async findOne(filter: QueryFilter = {}, options: QueryOptions = {}): Promise<Document | null> {
    const limitedOptions = { ...options, limit: 1 };
    const documents = await this.find(filter, limitedOptions);
    return documents.length > 0 ? documents[0]! : null;
  }

  /**
   * Find a document by ID
   */
  async findById(id: DocumentId): Promise<Document | null> {
    try {
      return await this.storage.get(id);
    } catch (error) {
      console.error(`Failed to find document by ID ${id}:`, error);
      return null;
    }
  }

  /**
   * Update a single document
   */
  async updateOne(
    filter: QueryFilter,
    update: Record<string, any>,
    options: { upsert?: boolean } = {}
  ): Promise<{
    matchedCount: number;
    modifiedCount: number;
    upsertedId?: DocumentId;
    acknowledged: boolean;
  }> {
    const document = await this.findOne(filter);

    if (!document) {
      if (options.upsert) {
        // Create new document
        const newDoc = this.applyUpdate({}, update);
        newDoc._id = this.generateId();
        
        // Apply filter fields to the new document
        Object.assign(newDoc, filter);
        
        await this.insertOne(newDoc);
        
        return {
          matchedCount: 0,
          modifiedCount: 0,
          upsertedId: newDoc._id,
          acknowledged: true
        };
      }

      return {
        matchedCount: 0,
        modifiedCount: 0,
        acknowledged: true
      };
    }

    const oldDoc = { ...document };
    const updatedDoc = this.applyUpdate(document, update);

    try {
      // Update in storage
      await this.storage.put(document._id!, updatedDoc);

      // Update indexes
      await this.indexManager.updateDocument(oldDoc, updatedDoc);

      return {
        matchedCount: 1,
        modifiedCount: 1,
        acknowledged: true
      };

    } catch (error) {
      throw new ValidationError(`Update operation failed: ${error}`);
    }
  }

  /**
   * Update multiple documents
   */
  async updateMany(
    filter: QueryFilter,
    update: Record<string, any>
  ): Promise<{
    matchedCount: number;
    modifiedCount: number;
    acknowledged: boolean;
  }> {
    const documents = await this.find(filter);
    let modifiedCount = 0;

    for (const document of documents) {
      try {
        const oldDoc = { ...document };
        const updatedDoc = this.applyUpdate(document, update);

        await this.storage.put(document._id!, updatedDoc);
        await this.indexManager.updateDocument(oldDoc, updatedDoc);
        modifiedCount++;

      } catch (error) {
        console.error(`Failed to update document ${document._id}:`, error);
      }
    }

    return {
      matchedCount: documents.length,
      modifiedCount,
      acknowledged: true
    };
  }

  /**
   * Replace a single document
   */
  async replaceOne(
    filter: QueryFilter,
    replacement: Omit<Document, '_id'>,
    options: { upsert?: boolean } = {}
  ): Promise<{
    matchedCount: number;
    modifiedCount: number;
    upsertedId?: DocumentId;
    acknowledged: boolean;
  }> {
    const document = await this.findOne(filter);

    if (!document) {
      if (options.upsert) {
        const newDoc = { ...replacement, _id: this.generateId() };
        await this.insertOne(newDoc);
        
        return {
          matchedCount: 0,
          modifiedCount: 0,
          upsertedId: newDoc._id,
          acknowledged: true
        };
      }

      return {
        matchedCount: 0,
        modifiedCount: 0,
        acknowledged: true
      };
    }

    const oldDoc = { ...document };
    const newDoc = { ...replacement, _id: document._id! } as Document;

    try {
      await this.storage.put(document._id!, newDoc);
      await this.indexManager.updateDocument(oldDoc, newDoc);

      return {
        matchedCount: 1,
        modifiedCount: 1,
        acknowledged: true
      };

    } catch (error) {
      throw new ValidationError(`Replace operation failed: ${error}`);
    }
  }

  /**
   * Delete a single document
   */
  async deleteOne(filter: QueryFilter): Promise<{
    deletedCount: number;
    acknowledged: boolean;
  }> {
    const document = await this.findOne(filter);
    
    if (!document) {
      return {
        deletedCount: 0,
        acknowledged: true
      };
    }

    try {
      await this.storage.delete(document._id!);
      await this.indexManager.deleteDocument(document);

      return {
        deletedCount: 1,
        acknowledged: true
      };

    } catch (error) {
      throw new ValidationError(`Delete operation failed: ${error}`);
    }
  }

  /**
   * Delete multiple documents
   */
  async deleteMany(filter: QueryFilter): Promise<{
    deletedCount: number;
    acknowledged: boolean;
  }> {
    const documents = await this.find(filter);
    let deletedCount = 0;

    for (const document of documents) {
      try {
        await this.storage.delete(document._id!);
        await this.indexManager.deleteDocument(document);
        deletedCount++;
      } catch (error) {
        console.error(`Failed to delete document ${document._id}:`, error);
      }
    }

    return {
      deletedCount,
      acknowledged: true
    };
  }

  /**
   * Count documents matching a filter
   */
  async countDocuments(filter: QueryFilter = {}): Promise<number> {
    const documents = await this.find(filter);
    return documents.length;
  }

  /**
   * Create an index
   */
  async createIndex(
    definition: IndexDefinition,
    options: IndexOptions = {}
  ): Promise<string> {
    // Create the index structure
    const indexName = await this.indexManager.createIndex(definition, options);
    
    // Backfill existing documents into the new index
    try {
      const allDocuments = await this.storage.scan();
      
      for (const document of allDocuments) {
        await this.indexManager.insertDocument(document);
      }
      
      console.log(`Backfilled ${allDocuments.length} documents into index '${indexName}'`);
    } catch (error) {
      console.error(`Failed to backfill index '${indexName}':`, error);
      // Don't throw here - the index was created successfully, just not backfilled
    }
    
    return indexName;
  }

  /**
   * Drop an index
   */
  async dropIndex(indexName: string): Promise<boolean> {
    return await this.indexManager.dropIndex(indexName);
  }

  /**
   * List all indexes
   */
  listIndexes(): string[] {
    return this.indexManager.listIndexes();
  }

  /**
   * Get index information
   */
  getIndexInfo(indexName: string) {
    return this.indexManager.getIndexInfo(indexName);
  }

  /**
   * Get collection name
   */
  getName(): string {
    return this.name;
  }

  /**
   * Close the collection
   */
  async close(): Promise<void> {
    await this.indexManager.close();
  }

  /**
   * Generate a new document ID
   */
  private generateId(): DocumentId {
    return crypto.randomBytes(12).toString('hex');
  }

  /**
   * Validate a document
   */
  private validateDocument(document: Document): void {
    if (!document._id) {
      throw new ValidationError('Document must have an _id field');
    }

    if (typeof document._id !== 'string') {
      throw new ValidationError('Document _id must be a string');
    }

    // Add other validation rules as needed
  }

  /**
   * Apply update operations to a document
   */
  private applyUpdate(document: Document, update: Record<string, any>): Document {
    const result = { ...document };

    for (const [operator, operand] of Object.entries(update)) {
      switch (operator) {
        case '$set':
          this.applySet(result, operand);
          break;
        case '$unset':
          this.applyUnset(result, operand);
          break;
        case '$inc':
          this.applyIncrement(result, operand);
          break;
        case '$push':
          this.applyPush(result, operand);
          break;
        case '$pull':
          this.applyPull(result, operand);
          break;
        case '$addToSet':
          this.applyAddToSet(result, operand);
          break;
        default:
          // If no operator, treat as $set
          if (operator.startsWith('$')) {
            throw new ValidationError(`Unsupported update operator: ${operator}`);
          }
          this.setNestedValue(result, operator, operand);
      }
    }

    return result;
  }

  /**
   * Apply $set operation
   */
  private applySet(document: Document, fields: Record<string, any>): void {
    for (const [field, value] of Object.entries(fields)) {
      this.setNestedValue(document, field, value);
    }
  }

  /**
   * Apply $unset operation
   */
  private applyUnset(document: Document, fields: Record<string, any>): void {
    for (const field of Object.keys(fields)) {
      this.unsetNestedValue(document, field);
    }
  }

  /**
   * Apply $inc operation
   */
  private applyIncrement(document: Document, fields: Record<string, number>): void {
    for (const [field, increment] of Object.entries(fields)) {
      const currentValue = this.getNestedValue(document, field) || 0;
      this.setNestedValue(document, field, currentValue + increment);
    }
  }

  /**
   * Apply $push operation
   */
  private applyPush(document: Document, fields: Record<string, any>): void {
    for (const [field, value] of Object.entries(fields)) {
      const currentValue = this.getNestedValue(document, field) || [];
      if (!Array.isArray(currentValue)) {
        throw new ValidationError(`Cannot push to non-array field: ${field}`);
      }
      currentValue.push(value);
      this.setNestedValue(document, field, currentValue);
    }
  }

  /**
   * Apply $pull operation
   */
  private applyPull(document: Document, fields: Record<string, any>): void {
    for (const [field, value] of Object.entries(fields)) {
      const currentValue = this.getNestedValue(document, field);
      if (!Array.isArray(currentValue)) {
        continue;
      }
      const filtered = currentValue.filter(item => item !== value);
      this.setNestedValue(document, field, filtered);
    }
  }

  /**
   * Apply $addToSet operation
   */
  private applyAddToSet(document: Document, fields: Record<string, any>): void {
    for (const [field, value] of Object.entries(fields)) {
      const currentValue = this.getNestedValue(document, field) || [];
      if (!Array.isArray(currentValue)) {
        throw new ValidationError(`Cannot add to set of non-array field: ${field}`);
      }
      if (!currentValue.includes(value)) {
        currentValue.push(value);
      }
      this.setNestedValue(document, field, currentValue);
    }
  }

  /**
   * Set nested value using dot notation
   */
  private setNestedValue(obj: any, path: string, value: any): void {
    const parts = path.split('.');
    let current = obj;

    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i]!;
      if (!(part in current) || typeof current[part] !== 'object') {
        current[part] = {};
      }
      current = current[part];
    }

    const lastPart = parts[parts.length - 1]!;
    current[lastPart] = value;
  }

  /**
   * Unset nested value using dot notation
   */
  private unsetNestedValue(obj: any, path: string): void {
    const parts = path.split('.');
    let current = obj;

    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i]!;
      if (!(part in current) || typeof current[part] !== 'object') {
        return; // Path doesn't exist
      }
      current = current[part];
    }

    const lastPart = parts[parts.length - 1]!;
    delete current[lastPart];
  }

  /**
   * Get nested value using dot notation
   */
  private getNestedValue(obj: any, path: string): any {
    const parts = path.split('.');
    let current = obj;

    for (const part of parts) {
      if (current && typeof current === 'object' && part in current) {
        current = current[part];
      } else {
        return undefined;
      }
    }

    return current;
  }

  /**
   * Apply projection to a document
   */
  private applyProjection(document: Document, projection: Record<string, 0 | 1>): Document {
    const isInclusive = Object.values(projection).some(val => val === 1);
    let result: Document = {};

    if (isInclusive) {
      // Inclusive projection: include only specified fields
      for (const [field, include] of Object.entries(projection)) {
        if (include === 1) {
          const value = this.getNestedValue(document, field);
          if (value !== undefined) {
            this.setNestedValue(result, field, value);
          }
        }
      }
      
      // Always include _id unless explicitly excluded
      if (!('_id' in projection) || projection._id !== 0) {
        if (document._id) {
          result._id = document._id;
        }
      }
    } else {
      // Exclusive projection: exclude specified fields
      result = { ...document };
      for (const [field, exclude] of Object.entries(projection)) {
        if (exclude === 0) {
          this.unsetNestedValue(result, field);
        }
      }
    }

    return result;
  }
}