import { Collection } from './collection.js';
import { DocumentStorage } from './document-storage.js';
import { StorageEngine } from '../storage/engine.js';
import { Compactor } from '../storage/compactor.js';
import { NoSQLiteConfig } from '../types.js';
import { ValidationError } from '../errors.js';
import * as fs from 'fs/promises';
import * as path from 'path';

/**
 * Main Database class that manages collections and storage engines
 */
export class Database {
  private collections = new Map<string, Collection>();
  private storageEngines = new Map<string, StorageEngine>();
  private compactors = new Map<string, Compactor>();
  private config: NoSQLiteConfig;

  constructor(
    private dataDir: string,
    config: Partial<NoSQLiteConfig> = {}
  ) {
    // Default configuration
    this.config = {
      dataDir: this.dataDir,
      memtableSize: 64 * 1024 * 1024, // 64MB
      maxLevel0Tables: 4,
      compactionThreshold: 10,
      walSyncInterval: 1000,
      bloomFilterBitsPerKey: 10,
      maxOpenFiles: 1000,
      ...config
    };
  }

  /**
   * Initialize the database
   */
  async initialize(): Promise<void> {
    try {
      // Create data directory
      await fs.mkdir(this.dataDir, { recursive: true });
      
      // Create subdirectories
      await fs.mkdir(path.join(this.dataDir, 'collections'), { recursive: true });
      await fs.mkdir(path.join(this.dataDir, 'indexes'), { recursive: true });
      await fs.mkdir(path.join(this.dataDir, 'wal'), { recursive: true });

      console.log(`Database initialized at ${this.dataDir}`);

    } catch (error) {
      throw new ValidationError(`Failed to initialize database: ${error}`);
    }
  }

  /**
   * Get or create a collection
   */
  async collection(name: string): Promise<Collection> {
    if (this.collections.has(name)) {
      return this.collections.get(name)!;
    }

    try {
      // Create storage engine for the collection
      const collectionDataDir = path.join(this.dataDir, 'collections', name);
      await fs.mkdir(collectionDataDir, { recursive: true });

      const storageEngine = new StorageEngine(collectionDataDir, name, this.config);
      await storageEngine.initialize();

      // Create document storage wrapper
      const documentStorage = new DocumentStorage(storageEngine);
      await documentStorage.initialize();

      // Create collection
      const collection = new Collection(name, documentStorage, this.dataDir);
      await collection.initialize();

      // Create compactor for the collection
      const compactor = new Compactor(collectionDataDir, name);

      // Store references
      this.collections.set(name, collection);
      this.storageEngines.set(name, storageEngine);
      this.compactors.set(name, compactor);

      console.log(`Collection '${name}' created`);
      return collection;

    } catch (error) {
      throw new ValidationError(`Failed to create collection '${name}': ${error}`);
    }
  }

  /**
   * Drop a collection
   */
  async dropCollection(name: string): Promise<boolean> {
    const collection = this.collections.get(name);
    if (!collection) {
      return false;
    }

    try {
      // Close collection and storage
      await collection.close();
      
      const storageEngine = this.storageEngines.get(name);
      if (storageEngine) {
        await storageEngine.close();
      }

      // Remove from maps
      this.collections.delete(name);
      this.storageEngines.delete(name);
      this.compactors.delete(name);

      // Remove data directory
      const collectionDataDir = path.join(this.dataDir, 'collections', name);
      await fs.rm(collectionDataDir, { recursive: true, force: true });

      // Remove index directory
      const indexDataDir = path.join(this.dataDir, 'indexes', name);
      await fs.rm(indexDataDir, { recursive: true, force: true });

      console.log(`Collection '${name}' dropped`);
      return true;

    } catch (error) {
      console.error(`Failed to drop collection '${name}':`, error);
      return false;
    }
  }

  /**
   * List all collections
   */
  async listCollections(): Promise<string[]> {
    try {
      const collectionsDir = path.join(this.dataDir, 'collections');
      const entries = await fs.readdir(collectionsDir, { withFileTypes: true });
      return entries
        .filter(entry => entry.isDirectory())
        .map(entry => entry.name);
    } catch (error: any) {
      if (error.code === 'ENOENT') {
        return [];
      }
      throw new ValidationError(`Failed to list collections: ${error}`);
    }
  }

  /**
   * Get database statistics
   */
  async getStats(): Promise<{
    collections: number;
    totalSize: number;
    memtableSize: number;
    sstableCount: number;
  }> {
    const stats = {
      collections: this.collections.size,
      totalSize: 0,
      memtableSize: 0,
      sstableCount: 0
    };

    for (const [name, storageEngine] of this.storageEngines) {
      try {
        const engineStats = await storageEngine.getStats();
        stats.totalSize += engineStats.totalSize;
        stats.memtableSize += engineStats.memtableSize;
        stats.sstableCount += engineStats.sstableCount;
      } catch (error) {
        console.error(`Failed to get stats for collection '${name}':`, error);
      }
    }

    return stats;
  }

  /**
   * Trigger compaction for a collection
   */
  async compact(collectionName?: string): Promise<void> {
    // Compaction would be implemented here
    // For now, just log the request
    if (collectionName) {
      console.log(`Compaction requested for collection '${collectionName}'`);
    } else {
      console.log('Compaction requested for all collections');
    }
  }

  /**
   * Close the database
   */
  async close(): Promise<void> {
    console.log('Closing database...');

    // Close all collections
    const closePromises: Promise<void>[] = [];

    for (const collection of this.collections.values()) {
      closePromises.push(collection.close());
    }

    for (const storageEngine of this.storageEngines.values()) {
      closePromises.push(storageEngine.close());
    }

    await Promise.all(closePromises);

    // Clear maps
    this.collections.clear();
    this.storageEngines.clear();
    this.compactors.clear();

    console.log('Database closed');
  }

  /**
   * Get database configuration
   */
  getConfig(): NoSQLiteConfig {
    return { ...this.config };
  }

  /**
   * Update database configuration
   */
  updateConfig(newConfig: Partial<NoSQLiteConfig>): void {
    this.config = { ...this.config, ...newConfig };
  }
}