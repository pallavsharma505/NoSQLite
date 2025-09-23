import { NoSQLite } from './dist/index.js';

async function debugSSTableReading() {
  console.log('🔍 Debugging SSTable range reading...\n');
  
  try {
    const db = new NoSQLite('./sstable-debug', {
      memtableSize: 1024 * 1024,
    });

    await db.initialize();
    const collection = await db.collection('sstable_test');

    // Insert just a few documents to force flush to SSTable
    console.log('Inserting documents...');
    for (let i = 0; i < 5; i++) {
      await collection.insertOne({
        id: i,
        name: `User${i}`,
        value: `test_value_${i}`
      });
    }

    // Force a flush by inserting a lot of data to exceed memtable size
    console.log('Forcing flush to SSTable...');
    const largeData = 'x'.repeat(1000); // 1KB per document
    for (let i = 5; i < 1100; i++) { // This should exceed 1MB and force flush
      await collection.insertOne({
        id: i,
        name: `User${i}`,
        data: largeData
      });
    }

    console.log('Waiting a moment for flush...');
    await new Promise(resolve => setTimeout(resolve, 100));

    // Now test queries
    console.log('\nTesting queries after flush...');
    
    const allDocs = await collection.find({});
    console.log(`Total documents found: ${allDocs.length}`);

    const firstFew = await collection.find({}, { limit: 3 });
    console.log(`First 3 documents:`);
    firstFew.forEach(doc => console.log(`  - ID: ${doc.id}, Name: ${doc.name}`));

    const specificDoc = await collection.findOne({ id: 0 });
    console.log(`Specific document (id: 0): ${specificDoc ? specificDoc.name : 'not found'}`);

    await db.close();
    
  } catch (error) {
    console.error('SSTable debug failed:', error);
    if (error instanceof Error) {
      console.error(error.stack);
    }
  }
}

debugSSTableReading();