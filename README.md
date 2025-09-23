# NoSQLite

A high-performance, disk-based NoSQL database library for Node.js with LSM-Tree architecture and MongoDB-compatible API.

## Features

- **LSM-Tree Storage Architecture**: Write-optimized performance with efficient compaction
- **MongoDB-Compatible API**: Familiar query interface with support for CRUD operations
- **Secondary Indexes**: B-Tree implementation for fast queries
- **Write-Ahead Log (WAL)**: Durability guarantees with configurable sync intervals
- **Background Compaction**: Automatic space optimization and performance maintenance
- **TypeScript Support**: Full type safety and excellent developer experience
- **Skip List Memtable**: Efficient in-memory sorted storage
- **Bloom Filters**: Reduced disk I/O for non-existent keys

## Installation

```bash
npm install nosqlite
```

## Quick Start

```typescript
import { NoSQLite } from 'nosqlite';

// Initialize database
const db = new NoSQLite('./data');
await db.initialize();

// Get a collection
const users = await db.collection('users');

// Insert documents
await users.insertOne({ 
  name: 'Alice', 
  age: 30, 
  email: 'alice@example.com' 
});

// Create indexes for better query performance
await users.createIndex({ age: 1 });

// Query documents
const olderUsers = await users.find({ age: { $gt: 25 } });

// Close database
await db.close();
```

## Architecture

NoSQLite implements a Log-Structured Merge-Tree (LSM-Tree) architecture:

1. **Write Path**: Data flows through WAL → Memtable → SSTables
2. **Read Path**: Query checks Memtable first, then SSTables with Bloom filters
3. **Compaction**: Background process merges SSTables to optimize storage
4. **Indexing**: B-Tree secondary indexes for fast lookups

## License

MIT License - see LICENSE file for details.
