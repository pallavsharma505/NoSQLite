import { NoSQLite } from './dist/index.js';

async function debugDatabase() {
  console.log('🔍 Debugging database storage and retrieval...\n');
  
  try {
    const db = new NoSQLite('./debug-test', {
      memtableSize: 1024 * 1024,
    });

    await db.initialize();
    const collection = await db.collection('test');

    // Insert a simple document
    console.log('Inserting test document...');
    const result = await collection.insertOne({ 
      name: 'Test User', 
      city: 'Test City',
      age: 25 
    });
    console.log('Inserted ID:', result.insertedId);

    // Try to find it back using exact match
    console.log('\nSearching for document with exact match...');
    const found1 = await collection.findOne({ name: 'Test User' });
    console.log('Found by name:', found1);

    // Try to find all documents
    console.log('\nSearching for all documents...');
    const allDocs = await collection.find({});
    console.log('All documents:', allDocs);

    // Try to find by city
    console.log('\nSearching by city...');
    const foundByCity = await collection.find({ city: 'Test City' });
    console.log('Found by city:', foundByCity);

    await db.close();
    
  } catch (error) {
    console.error('Debug failed:', error);
    if (error instanceof Error) {
      console.error(error.stack);
    }
  }
}

debugDatabase();