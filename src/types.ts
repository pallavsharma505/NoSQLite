// Type definitions for NoSQLite

/**
 * Represents a document in the database
 */
export interface Document {
  [key: string]: any;
}

/**
 * Unique identifier for documents
 */
export type DocumentId = string;

/**
 * MongoDB-style query filter
 */
export interface QueryFilter {
  [key: string]: any;
}

/**
 * Query options for find operations
 */
export interface QueryOptions {
  limit?: number;
  skip?: number;
  sort?: { [key: string]: 1 | -1 };
  projection?: { [key: string]: 1 | 0 };
}

/**
 * Result of insert operations
 */
export interface InsertResult {
  insertedId: DocumentId;
}

/**
 * Result of insertMany operations
 */
export interface InsertManyResult {
  insertedIds: DocumentId[];
  insertedCount: number;
}

/**
 * Result of update operations
 */
export interface UpdateResult {
  matchedCount: number;
  modifiedCount: number;
  upsertedId?: DocumentId;
}

/**
 * Result of delete operations
 */
export interface DeleteResult {
  deletedCount: number;
}

/**
 * Index definition for creating indexes
 */
export interface IndexDefinition {
  [field: string]: 1 | -1; // 1 for ascending, -1 for descending
}

/**
 * Options for index creation
 */
export interface IndexOptions {
  unique?: boolean;
  sparse?: boolean;
  name?: string;
}

/**
 * Configuration for NoSQLite database
 */
export interface NoSQLiteConfig {
  dataDir: string;
  memtableSize: number;
  maxLevel0Tables: number;
  compactionThreshold: number;
  walSyncInterval: number;
  bloomFilterBitsPerKey: number;
  maxOpenFiles: number;
}

// Storage Layer Types

/**
 * Entry in the memtable (Skip List implementation)
 */
export interface MemtableEntry {
  key: string;
  value: Buffer | null; // null indicates deletion
  timestamp: number;
  type: 'PUT' | 'DELETE';
}

/**
 * Node in Skip List structure
 */
export interface SkipListNode {
  key: string;
  value: MemtableEntry | null;
  timestamp?: number;
  type?: 'PUT' | 'DELETE';
  levels?: number;
  forward: (SkipListNode | null)[];
}

/**
 * Write-Ahead Log entry
 */
export interface WALEntry {
  key: string;
  value?: Buffer | null;
  timestamp: number;
  type: 'PUT' | 'DELETE' | 'BATCH_START' | 'BATCH_END';
  checksum?: string;
  collection?: string;
}

/**
 * SSTable metadata
 */
export interface SSTableMetadata {
  level: number;
  minKey: string;
  maxKey: string;
  entryCount: number;
  keyCount?: number;
  fileSize: number;
  bloomFilter: BloomFilter;
  createdAt: number;
}

/**
 * SSTable index entry for efficient key lookups
 */
export interface SSTableIndexEntry {
  lastKey: string;
  offset: number;
  size: number;
}

/**
 * SSTable index for efficient key lookups
 */
export interface SSTableIndex {
  [key: string]: number; // key -> file offset
}

/**
 * Bloom filter interface
 */
export interface BloomFilter {
  bits: Uint8Array;
  hashCount: number;
  test(key: string): boolean;
  add(key: string): void;
}

// Query Planning Types

/**
 * Query execution plan
 */
export interface QueryPlan {
  type: 'FULL_SCAN' | 'INDEX_SCAN' | 'KEY_LOOKUP' | 'INDEX_RANGE_SCAN';
  steps: QueryStep[];
  estimatedCost: number;
  indexName?: string;
}

/**
 * Individual step in query execution
 */
export interface QueryStep {
  type: 'INDEX_LOOKUP' | 'INDEX_SCAN' | 'INDEX_RANGE_SCAN' | 'FULL_SCAN' | 'FILTER' | 'SORT' | 'LIMIT' | 'PROJECTION';
  field?: string;
  operator?: string;
  value?: any;
  cost?: number;
  estimatedCost?: number;
  indexName?: string;
  filter?: QueryFilter;
  sortOptions?: Record<string, 1 | -1>;
  limit?: number;
  skip?: number;
}

// B-Tree Index Types

/**
 * Node in B-Tree index
 */
export interface BTreeNode {
  isLeaf: boolean;
  keys: string[];
  values: DocumentId[][]; // Array of arrays for leaf nodes to support multiple values per key
  children: BTreeNode[]; // Array for internal nodes
  parent?: BTreeNode;
}

/**
 * B-Tree index structure
 */
export interface BTreeIndex {
  name: string;
  field: string;
  unique: boolean;
  root: BTreeNode;
  degree: number;
}

// Compaction Types

/**
 * Compaction task information
 */
export interface CompactionTask {
  level: number;
  inputTables: string[];
  outputTable: string;
  outputLevel: number;
  estimatedSize: number;
}

/**
 * Compaction statistics
 */
export interface CompactionStats {
  tablesCompacted: number;
  bytesCompacted: number;
  bytesWritten: number;
  duration: number;
}