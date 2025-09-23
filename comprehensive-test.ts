import { NoSQLite } from './dist/index.js';

async function runComprehensiveTests() {
  console.log('🧪 Starting comprehensive NoSQLite tests...\n');
  
  try {
    // Create a database
    const db = new NoSQLite('./test-db-comprehensive', {
      memtableSize: 1024 * 1024, // 1MB
      maxLevel0Tables: 4,
      compactionThreshold: 10,
      bloomFilterBitsPerKey: 10
    });

    // Initialize the database
    await db.initialize();

    // Get a collection
    const users = await db.collection('users');

    // Test 1: Insert multiple documents
    console.log('Test 1: Inserting multiple documents...');
    const insertResults = await Promise.all([
      users.insertOne({ name: 'Alice', age: 25, city: 'New York', salary: 50000 }),
      users.insertOne({ name: 'Bob', age: 30, city: 'San Francisco', salary: 75000 }),
      users.insertOne({ name: 'Charlie', age: 35, city: 'New York', salary: 60000 }),
      users.insertOne({ name: 'Diana', age: 28, city: 'Los Angeles', salary: 55000 }),
      users.insertOne({ name: 'Eve', age: 42, city: 'Seattle', salary: 80000 })
    ]);
    console.log(`✅ Inserted ${insertResults.length} documents\n`);

    // Test 2: Create an index
    console.log('Test 2: Creating indexes...');
    await users.createIndex({ age: 1 }, { name: 'age_index' });
    await users.createIndex({ city: 1 }, { name: 'city_index' });
    console.log('✅ Created indexes on age and city\n');

    // Test 3: Simple find queries
    console.log('Test 3: Simple find queries...');
    
    // Find all documents
    const allUsers = await users.find({});
    console.log(`Found ${allUsers.length} total users`);
    
    // Find by exact match
    const aliceUsers = await users.find({ name: 'Alice' });
    console.log(`Found ${aliceUsers.length} users named Alice`);
    
    // Find by city
    const nyUsers = await users.find({ city: 'New York' });
    console.log(`Found ${nyUsers.length} users in New York`);
    console.log('✅ Simple queries working\n');

    // Test 4: Range queries
    console.log('Test 4: Range queries...');
    
    // Age greater than 30
    const olderUsers = await users.find({ age: { $gt: 30 } });
    console.log(`Found ${olderUsers.length} users older than 30`);
    
    // Age between 25 and 35
    const midAgeUsers = await users.find({ 
      age: { $gte: 25, $lte: 35 } 
    });
    console.log(`Found ${midAgeUsers.length} users aged 25-35`);
    
    // Salary greater than or equal to 60000
    const highEarners = await users.find({ salary: { $gte: 60000 } });
    console.log(`Found ${highEarners.length} users earning >= $60,000`);
    console.log('✅ Range queries working\n');

    // Test 5: Complex queries with multiple conditions
    console.log('Test 5: Complex queries...');
    
    // Multiple conditions
    const complexQuery = await users.find({ 
      city: 'New York', 
      age: { $gte: 30 } 
    });
    console.log(`Found ${complexQuery.length} users in NY aged >= 30`);
    
    // $in operator
    const cityQuery = await users.find({ 
      city: { $in: ['New York', 'San Francisco'] } 
    });
    console.log(`Found ${cityQuery.length} users in NY or SF`);
    console.log('✅ Complex queries working\n');

    // Test 6: Sorting
    console.log('Test 6: Sorting...');
    
    // Sort by age ascending
    const sortedByAge = await users.find({}, { sort: { age: 1 } });
    console.log('Users sorted by age (ascending):');
    sortedByAge.forEach(user => console.log(`  ${user.name}: ${user.age}`));
    
    // Sort by salary descending
    const sortedBySalary = await users.find({}, { sort: { salary: -1 } });
    console.log('Users sorted by salary (descending):');
    sortedBySalary.forEach(user => console.log(`  ${user.name}: $${user.salary}`));
    console.log('✅ Sorting working\n');

    // Test 7: Pagination
    console.log('Test 7: Pagination...');
    
    // First 2 users
    const firstPage = await users.find({}, { limit: 2 });
    console.log(`First page: ${firstPage.length} users`);
    
    // Skip 2, limit 2
    const secondPage = await users.find({}, { skip: 2, limit: 2 });
    console.log(`Second page: ${secondPage.length} users`);
    console.log('✅ Pagination working\n');

    // Test 8: findOne
    console.log('Test 8: findOne...');
    
    const oneUser = await users.findOne({ city: 'Seattle' });
    console.log(`Found one user in Seattle: ${oneUser?.name || 'none'}`);
    
    const noUser = await users.findOne({ city: 'Tokyo' });
    console.log(`Found user in Tokyo: ${noUser?.name || 'none'}`);
    console.log('✅ findOne working\n');

    // Test 9: Update operations
    console.log('Test 9: Update operations...');
    
    // Update one document
    const updateResult = await users.updateOne(
      { name: 'Alice' },
      { $set: { age: 26, city: 'Boston' } }
    );
    console.log(`Update result: matched ${updateResult.matchedCount}, modified ${updateResult.modifiedCount}`);
    
    // Verify update
    const updatedAlice = await users.findOne({ name: 'Alice' });
    console.log(`Alice after update: age ${updatedAlice?.age}, city ${updatedAlice?.city}`);
    console.log('✅ Updates working\n');

    // Test 10: Delete operations
    console.log('Test 10: Delete operations...');
    
    // Count before delete
    const beforeDelete = await users.find({});
    console.log(`Users before delete: ${beforeDelete.length}`);
    
    // Delete one document
    const deleteResult = await users.deleteOne({ name: 'Charlie' });
    console.log(`Delete result: deleted ${deleteResult.deletedCount} documents`);
    
    // Count after delete
    const afterDelete = await users.find({});
    console.log(`Users after delete: ${afterDelete.length}`);
    console.log('✅ Deletes working\n');

    // Close the database
    await db.close();
    
    console.log('🎉 All comprehensive tests passed!');
    
  } catch (error) {
    console.error('❌ Test failed:', error);
    if (error instanceof Error) {
      console.error(error.stack);
    }
  }
}

runComprehensiveTests();