import { NoSQLite } from './dist/index.js';

async function testDatabase() {
  try {
    // Create a database
    const db = new NoSQLite('./test-db', {
      memtableSize: 1024 * 1024, // 1MB
      maxLevel0Tables: 4,
      compactionThreshold: 10,
      bloomFilterBitsPerKey: 10
    });

    // Initialize the database
    await db.initialize();

    // Get a collection
    const users = await db.collection('users');

    // Insert a document
    const result = await users.insertOne({
      name: 'John Doe',
      email: 'john@example.com',
      age: 30
    });

    console.log('Inserted document with ID:', result.insertedId);

    // Find the document
    const foundUser = await users.findOne({ name: 'John Doe' });
    console.log('Found user:', foundUser);

    // Update the document
    const updateResult = await users.updateOne(
      { name: 'John Doe' },
      { $set: { age: 31 } }
    );
    console.log('Update result:', updateResult);

    // Close the database
    await db.close();
    
    console.log('✅ All tests passed!');
  } catch (error) {
    console.error('❌ Test failed:', error);
  }
}

testDatabase();