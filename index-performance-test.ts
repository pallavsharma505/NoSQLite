import { NoSQLite } from './dist/index.js';

async function testIndexPerformance() {
  console.log('🔍 Testing index performance and functionality...\n');
  
  try {
    const db = new NoSQLite('./index-test', {
      memtableSize: 1024 * 1024,
    });

    await db.initialize();
    const collection = await db.collection('index_test');

    // Insert larger dataset to test index performance
    console.log('Inserting test dataset...');
    for (let i = 0; i < 100; i++) {
      await collection.insertOne({
        id: i,
        name: `User${i}`,
        age: 20 + (i % 40), // Ages 20-59
        city: ['New York', 'San Francisco', 'Los Angeles', 'Chicago', 'Seattle'][i % 5],
        salary: 40000 + (i * 1000),
        category: i % 2 === 0 ? 'even' : 'odd'
      });
    }
    console.log('✅ Inserted 100 test documents\n');

    // Create indexes
    console.log('Creating indexes...');
    await collection.createIndex({ age: 1 }, { name: 'age_index' });
    await collection.createIndex({ city: 1 }, { name: 'city_index' });
    await collection.createIndex({ salary: 1 }, { name: 'salary_index' });
    console.log('✅ Created indexes\n');

    // Test various queries
    console.log('Testing queries...');

    // Test 1: Exact match on indexed field
    const nyUsers = await collection.find({ city: 'New York' });
    console.log(`Users in New York: ${nyUsers.length} (expected: 20)`);

    // Test 2: Range query on indexed field
    const youngUsers = await collection.find({ age: { $lt: 30 } });
    console.log(`Users under 30: ${youngUsers.length} (expected: ~25)`);

    // Test 3: Range query with boundaries
    const midAgeUsers = await collection.find({ age: { $gte: 30, $lte: 40 } });
    console.log(`Users aged 30-40: ${midAgeUsers.length} (expected: ~27)`);

    // Test 4: High salary query
    const richUsers = await collection.find({ salary: { $gte: 80000 } });
    console.log(`Users with salary >= $80k: ${richUsers.length} (expected: ~60)`);

    // Test 5: Complex query with multiple conditions
    const complexQuery = await collection.find({ 
      city: 'San Francisco',
      age: { $gte: 35 }
    });
    console.log(`SF users aged >= 35: ${complexQuery.length} (expected: ~5)`);

    // Test 6: $in query
    const techCities = await collection.find({ 
      city: { $in: ['San Francisco', 'Seattle'] } 
    });
    console.log(`Users in tech cities (SF, Seattle): ${techCities.length} (expected: 40)`);

    // Test 7: Verify some specific results
    const specificAgeUsers = await collection.find({ age: 25 });
    console.log(`Users aged exactly 25: ${specificAgeUsers.length}`);
    if (specificAgeUsers.length > 0) {
      console.log(`  First user aged 25: ${specificAgeUsers[0].name} (ID: ${specificAgeUsers[0].id})`);
    }

    await db.close();
    console.log('\n✅ Index performance test completed');
    
  } catch (error) {
    console.error('Index test failed:', error);
    if (error instanceof Error) {
      console.error(error.stack);
    }
  }
}

testIndexPerformance();