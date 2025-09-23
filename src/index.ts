/**
 * NoSQLite - A high-performance disk-based NoSQL database with MongoDB-compatible API
 * 
 * Features:
 * - LSM-Tree storage architecture for write-optimized performance
 * - MongoDB-compatible query API
 * - Secondary indexes with B-Tree implementation
 * - Write-Ahead Log (WAL) for durability
 * - Background compaction for space efficiency
 * - TypeScript support with full type safety
 * 
 * @example
 * ```typescript
 * import { NoSQLite } from 'qd-nosqlite';
 * 
 * const db = new NoSQLite('./data');
 * await db.initialize();
 * 
 * const users = await db.collection('users');
 * await users.insertOne({ name: 'John', age: 30 });
 * 
 * const results = await users.find({ age: { $gte: 18 } });
 * console.log(results);
 * 
 * await db.close();
 * ```
 */

export { Database as NoSQLite } from './api/database.js';
export { Collection } from './api/collection.js';

// Re-export types for convenience
export type {
  Document,
  DocumentId,
  QueryFilter,
  QueryOptions,
  IndexDefinition,
  IndexOptions,
  NoSQLiteConfig
} from './types.js';

// Re-export error types
export {
  NoSQLiteError,
  ValidationError,
  StorageError,
  IndexError
} from './errors.js';