/**
 * Error classes for NoSQLite
 */

export class NoSQLiteError extends Error {
  constructor(message: string, public code?: string) {
    super(message);
    this.name = 'NoSQLiteError';
  }
}

export class ValidationError extends NoSQLiteError {
  constructor(message: string) {
    super(message, 'VALIDATION_ERROR');
    this.name = 'ValidationError';
  }
}

export class StorageError extends NoSQLiteError {
  constructor(message: string) {
    super(message, 'STORAGE_ERROR');
    this.name = 'StorageError';
  }
}

export class IndexError extends NoSQLiteError {
  constructor(message: string) {
    super(message, 'INDEX_ERROR');
    this.name = 'IndexError';
  }
}